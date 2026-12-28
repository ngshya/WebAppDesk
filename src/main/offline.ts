/**
 * Offline reading: makes the editions, keeps them on disk and reads them again.
 *
 * Folder of an edition: `index.json` with the list of its pages, and for each
 * page and each theme a small file with links and text, and the pictures.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { link, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { net, type Session } from 'electron';
import { t } from '../core/i18n.js';
import {
  mayGoOn, editionsToDelete, excerpt, isDue, isPageToSave, OfflineQueue, pageKey, progressOf, REFUSED_MS, restMs, RETRY_MS, type EditionInfo, type Look, type OfflineMatch, type OfflinePage, type OfflinePreview,
  type OfflineRule, type OfflineSettings, type OfflineShot, type OfflineState, type Progress, type Shot,
} from '../core/offline.js';
import { isId, isRecord } from '../core/read.js';
import { UI_ORIGIN } from '../core/ui-files.js';
import { isNetworkCut } from './network-switch.js';
import { Camera, CameraError, type Capture } from './offline-camera.js';

/** Failures in a row after which it is the network, or the site, and not the page. */
const MAX_FAILURES = 3;
const NEW = '.new-';
const LOOKS: readonly Look[] = ['light', 'dark'];

interface StoredPage {
  /** Number of its files. */
  n: number;
  url: string;
  /** Addresses that lead here, as given by `pageKey`. */
  keys: string[];
  title: string;
  looks: Look[];
  pinned: boolean;
  read: boolean;
  /** Links from the first page. */
  depth: number;
}
interface Edition { id: string; at: number; complete: boolean; pages: StoredPage[] }
/** What is written for a theme of a page, with the print of each strip to find equal ones. */
/** Without a type the pictures are webp, as they were until version 0.11. */
type StoredShot = Shot & { prints: string[]; type?: 'jpg' };

interface Hooks {
  rules: () => readonly OfflineRule[];
  settings: () => OfflineSettings;
  /** Session of the workspace, once its proxy is set, and an identity when the site wants another one. */
  open: (rule: OfflineRule) => Promise<{ session: Session; userAgent: string | null }>;
  /** Nobody uses the app, and the battery allows it. */
  mayUpdate: () => boolean;
  /** Last time that the user did something in the app. */
  lastInput: () => number;
  /** Pages asked by the user that are now saved. */
  onSaved: (ruleId: string, urls: string[]) => void;
  onChange: () => void;
}

interface Run { rule: OfflineRule; byHand: boolean; /** When the user asked for it. */ askedAt: number; /** Written until now. */ bytes: number; progress: Progress; waiting: boolean; stopped: boolean; abort: AbortController }

/** Waits, but no longer than the signal allows. */
const pause = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((done) => {
  if (signal?.aborted) return done();
  const end = (): void => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', end);
    done();
  };
  const timer = setTimeout(end, ms);
  signal?.addEventListener('abort', end);
});

export class Offline {
  readonly #editions = new Map<string, Edition[]>();
  readonly #problems = new Map<string, string>();
  /** When the app may try a rule again by itself. */
  readonly #notBefore = new Map<string, number>();
  #run: Run | null = null;
  /** Ends with the present update. */
  #ended: Promise<unknown> = Promise.resolve();
  #preview: AbortController | null = null;
  #bytes = 0;
  #closed = false;

  constructor(private readonly folder: string, private readonly hooks: Hooks) {
    mkdirSync(folder, { recursive: true });
    const known = new Set(hooks.rules().map((rule) => rule.id));
    for (const ruleId of readdirSync(folder)) {
      // Rules that no longer exist, for example after a backup was restored.
      if (!known.has(ruleId)) rmSync(join(folder, ruleId), { recursive: true, force: true });
      else this.#editions.set(ruleId, this.#readEditions(ruleId));
    }
    void this.#measure();
  }

  #readEditions(ruleId: string): Edition[] {
    const editions: Edition[] = [];
    for (const id of readdirSync(join(this.folder, ruleId))) {
      const edition = id.startsWith(NEW) ? null : readEdition(join(this.folder, ruleId, id), id);
      if (edition) editions.push(edition);
      // Interrupted by the end of the app, or damaged.
      else rmSync(join(this.folder, ruleId, id), { recursive: true, force: true });
    }
    return editions.sort((a, b) => b.at - a.at);
  }

  // ---- State ---------------------------------------------------------------------

  state(): OfflineState {
    const editions: Record<string, EditionInfo[]> = {};
    const late: string[] = [];
    for (const rule of this.hooks.rules()) {
      const own = this.#editions.get(rule.id) ?? [];
      editions[rule.id] = own.map(({ id, at, complete, pages }) => ({ id, at, complete, pages: pages.length, levels: countLevels(pages), pinned: pages.filter((page) => page.pinned).length }));
      if (this.#run?.rule.id !== rule.id && isDue(rule, own[0]?.at ?? 0, 0, Date.now())) late.push(rule.id);
    }
    const run = this.#run && { ruleId: this.#run.rule.id, waiting: this.#run.waiting, byHand: this.#run.byHand, bytes: this.#run.bytes, ...this.#run.progress };
    return { editions, bytes: this.#bytes, run, problems: Object.fromEntries(this.#problems), late };
  }

  /** Counts the space. A picture shared by two editions counts once. */
  async #measure(): Promise<void> {
    const seen = new Set<string>();
    let bytes = 0;
    for (const [ruleId, editions] of [...this.#editions]) {
      for (const { id } of [...editions]) {
        const size = await sizeOf(join(this.folder, ruleId, id), seen);
        bytes += size;
      }
    }
    this.#bytes = bytes;
    this.hooks.onChange();
  }

  // ---- Updates --------------------------------------------------------------------

  /** Starts the update of a rule that is late, when nobody uses the app. Called from time to time. */
  tick(): void {
    if (this.#run || isNetworkCut() || !this.hooks.mayUpdate() || !net.isOnline()) return;
    const rule = this.hooks.rules().find((item) => isDue(item, this.#editions.get(item.id)?.[0]?.at ?? 0, this.#notBefore.get(item.id) ?? 0, Date.now()));
    if (rule) void this.update(rule.id, false);
  }

  #mayGoOn(run: Run): boolean {
    return run.byHand ? mayGoOn(Date.now(), this.hooks.lastInput(), run.askedAt, this.hooks.settings()) : this.hooks.mayUpdate();
  }

  /** The app is being used: the pages that were being read are left, and read again later. */
  giveWay(): void {
    if (this.#run && !this.#run.waiting && !this.#mayGoOn(this.#run)) this.#run.abort.abort();
  }

  stop(ruleId?: string): void {
    if (!this.#run || (ruleId && this.#run.rule.id !== ruleId)) return;
    this.#run.stopped = true;
    this.#run.abort.abort();
  }

  /** Before deleting a folder nobody may still write in it. */
  async #stopAndWait(ruleId: string): Promise<void> {
    if (this.#run?.rule.id !== ruleId) return;
    this.stop();
    await this.#ended;
  }

  /** Leaves the sites, also for a preview. */
  leave(): void {
    this.stop();
    this.#preview?.abort();
  }

  close(): void {
    this.#closed = true;
    this.leave();
  }

  /** Makes a new edition. The old ones stay until it is ready. */
  async update(ruleId: string, byHand: boolean): Promise<void> {
    if (isNetworkCut()) return;
    const rule = this.hooks.rules().find((item) => item.id === ruleId);
    if (!rule || this.#closed) return;
    if (this.#run) {
      // Waiting for a quiet moment: now it is the user who wants it.
      if (this.#run.rule.id === ruleId && byHand) Object.assign(this.#run, { byHand, askedAt: Date.now() });
      else if (byHand) this.#problems.set(ruleId, t('Another update is running. Try again when it ends.'));
      return this.hooks.onChange();
    }
    const run: Run = this.#run = { rule, byHand, askedAt: Date.now(), bytes: 0, progress: { done: 0, total: 1, isSure: false, share: 0, minutesLeft: null, levels: [] }, waiting: false, stopped: false, abort: new AbortController() };
    this.#notBefore.set(ruleId, Date.now() + RETRY_MS);
    this.#problems.delete(ruleId);
    this.hooks.onChange();
    try {
      const made = this.#make(run);
      this.#ended = made.catch(() => null);
      const problem = await made;
      if (problem) this.#problems.set(ruleId, problem);
    } catch (error) {
      // A full disk, for example.
      this.#problems.set(ruleId, `${t('The copy was not saved.')} ${error instanceof Error ? error.message : ''}`.trim());
    }
    // It ends only when the old copies are gone and the space is counted.
    try {
      if (!this.#closed) await this.#clean();
    } finally {
      this.#run = null;
    }
    if (!this.#closed) this.hooks.onChange();
  }

  /** @returns What went wrong, or null. */
  async #make(run: Run): Promise<string | null> {
    const { rule } = run;
    const id = String(Date.now());
    const folder = join(this.folder, rule.id, NEW + id);
    await mkdir(folder, { recursive: true });
    const queue = new OfflineQueue(rule);
    const edition: Edition = { id, at: Number(id), complete: false, pages: [] };
    const limit = rule.maxMb * 1_000_000;
    const { session, userAgent } = await this.hooks.open(rule);
    const { parallel } = this.hooks.settings();
    /** Addresses that led to a page known with another one. */
    const twins: Array<{ key: string; to: string }> = [];
    let problem: string | null = null;
    /** Nobody begins another page. */
    let isOver = false;
    let isBroken = false;
    let failures = 0;
    /** Time spent on pages and rests, without the waits for the user. */
    let activeMs = 0;

    /** Something that concerns all the pages: those being read are left. */
    const breakOff = (): void => {
      isOver = true;
      isBroken = true;
      run.abort.abort();
    };
    /** Reads one page after the other. Several of these work side by side. */
    const work = async (): Promise<void> => {
      let camera: Camera | null = null;
      try {
        while (!run.stopped && !isOver) {
          if (run.bytes > limit && !queue.isEmpty) {
            problem = t('The space for one copy is over: the last pages are missing.');
            isOver = true;
            break;
          }
          const next = queue.next();
          if (!next) {
            if (!queue.isReading) break;
            await pause(100);
            continue;
          }
          if (!this.#mayGoOn(run)) {
            queue.giveBack(next);
            camera?.close();
            camera = null;
            await this.#wait(run);
            continue;
          }
          if (run.abort.signal.aborted) run.abort = new AbortController();
          // Its own: another one can take its place while this page is read.
          const { signal } = run.abort;
          const start = performance.now();
          camera ??= new Camera(session, userAgent);
          let capture: Capture;
          try {
            capture = await camera.capture(next.url, { width: rule.width, looks: looksOf(rule), signal });
          } catch (error) {
            if (!(error instanceof CameraError)) {
              if (!signal.aborted) throw error;
              queue.giveBack(next);
              continue;
            }
            failures = error.kind === 'skip' ? 0 : failures + 1;
            // Asking again at once would only make it worse.
            if (error.kind === 'busy' || error.kind === 'human') this.#notBefore.set(rule.id, Date.now() + REFUSED_MS);
            const isFirst = edition.pages.length === 0 && next.depth === 0;
            if (isFirst || error.kind === 'busy' || failures >= MAX_FAILURES || (error.kind === 'network' && !net.isOnline())) {
              problem = { busy: t('The site asks to slow down. The app stopped and leaves it in peace for some hours.'), skip: (rule.serviceId ? t('The first page could not be opened. Open the service and check that you are signed in.') : t('The first page could not be opened. Check its address.')), network: t('The network did not answer.'), human: t('The site asks to check that you are a person. Open it, answer, then try again.') }[error.kind];
              breakOff();
              break;
            }
            queue.drop(next);
            await pause(restMs(Math.random(), this.hooks.settings().rest), signal);
            activeMs += (performance.now() - start) / parallel;
            continue;
          }
          failures = 0;
          // Two links can lead to the same page.
          if (pageKey(capture.url) !== next.key && queue.know(capture.url)) {
            twins.push({ key: next.key, to: pageKey(capture.url)! });
            queue.drop(next);
          } else {
            const keys = [...new Set([next.key, pageKey(capture.url)!])];
            const page: StoredPage = { n: edition.pages.length, url: capture.url, keys, title: capture.title || capture.url, looks: LOOKS.filter((look) => capture.pictures[look]), pinned: false, read: false, depth: next.depth };
            // Before it is written: the number of its files is taken from now on.
            edition.pages.push(page);
            // Added only after the wait: other pages are counted in the meantime.
            const written = await this.#savePage(folder, rule.id, page, capture);
            run.bytes += written;
            queue.add(capture.links, next);
          }
          const show = (): void => {
            run.progress = progressOf(edition.pages.length, queue, rule.maxPages, activeMs + (performance.now() - start) / parallel);
            this.hooks.onChange();
          };
          show();
          // Nobody waits for a rest after the last page. One being read could still add others.
          if (queue.isEmpty && (queue.isSure || !queue.isReading)) continue;
          await pause(restMs(Math.random(), this.hooks.settings().rest, performance.now() - capture.leftAt), signal);
          // With the rest in it, the time left is the right one.
          show();
          activeMs += (performance.now() - start) / parallel;
        }
      } catch (error) {
        // A full disk, for example: the others must not go on writing.
        breakOff();
        throw error;
      } finally {
        camera?.close();
      }
    };
    const ends = await Promise.allSettled(Array.from({ length: parallel }, work));
    const failed = ends.find((end) => end.status === 'rejected');
    if (failed) throw failed.reason;
    edition.complete = !run.stopped && !isBroken;
    for (const { key, to } of twins) edition.pages.find((page) => page.keys.includes(to))?.keys.push(key);
    // Removed in the meantime, with its folder.
    if (this.#closed || edition.pages.length === 0 || !existsSync(folder)) {
      await rm(folder, { recursive: true, force: true });
      return problem;
    }
    writeIndex(folder, edition);
    renameSync(folder, join(this.folder, rule.id, id));
    this.#editions.set(rule.id, [edition, ...(this.#editions.get(rule.id) ?? [])]);
    const saved = new Set(edition.pages.flatMap((page) => page.keys));
    this.hooks.onSaved(rule.id, rule.extra.filter((url) => saved.has(pageKey(url)!)));
    return problem;
  }

  /** Waits until nobody uses the app, or the user asks to go on, or to stop. */
  async #wait(run: Run): Promise<void> {
    run.waiting = true;
    this.hooks.onChange();
    while (!run.stopped && !this.#mayGoOn(run)) await pause(1_000);
    run.waiting = false;
    this.hooks.onChange();
  }

  /** @returns The bytes written. A strip equal to that of the edition before is shared with it. */
  async #savePage(folder: string, ruleId: string, page: StoredPage, capture: Capture): Promise<number> {
    let bytes = 0;
    const before = this.#editions.get(ruleId)?.[0];
    const old = before?.pages.find((item) => item.keys.includes(page.keys[0]!));
    for (const look of page.looks) {
      const { shot, strips } = capture.pictures[look]!;
      const oldFolder = before && join(this.folder, ruleId, before.id);
      const oldShot = old && oldFolder ? await readShot(oldFolder, old.n, look) : null;
      // Equal strips are of the same type too.
      const known = oldShot?.type === 'jpg' ? oldShot.prints ?? [] : [];
      const prints = strips.map((strip) => createHash('sha256').update(strip).digest('base64url'));
      for (const [index, strip] of strips.entries()) {
        const path = join(folder, `${page.n}.${look}.${index}.jpg`);
        const same = known.indexOf(prints[index]!);
        // One file with two names: deleting an edition leaves it to the other.
        const isShared = same !== -1 && await link(join(oldFolder!, `${old!.n}.${look}.${same}.jpg`), path).then(() => true, () => false);
        if (isShared) continue;
        await writeFile(path, strip, { mode: 0o600 });
        bytes += strip.length;
      }
      const text = JSON.stringify({ ...shot, prints, type: 'jpg' } satisfies StoredShot);
      await writeFile(join(folder, `${page.n}.${look}.json`), text, { mode: 0o600 });
      bytes += text.length;
    }
    return bytes;
  }

  /** Shows how the first page would be saved. */
  async preview(rule: OfflineRule): Promise<OfflinePreview> {
    if (isNetworkCut()) return { error: t('The network is off'), links: 0, pictures: [] };
    this.#preview?.abort();
    const own = this.#preview = new AbortController();
    const { session, userAgent } = await this.hooks.open(rule);
    const camera = new Camera(session, userAgent);
    try {
      const capture = await camera.capture(rule.url, { width: rule.width, looks: looksOf(rule), signal: own.signal, preview: true });
      return {
        error: null, links: new Set(capture.links.filter((item) => isPageToSave(item.url, rule.url)).map((item) => pageKey(item.url))).size,
        pictures: LOOKS.flatMap((look) => {
          const picture = capture.pictures[look];
          return picture ? [{ look, forced: picture.forced, image: `data:image/jpeg;base64,${picture.strips[0]!.toString('base64')}` }] : [];
        }),
      };
    } catch (error) {
      const kind = error instanceof CameraError ? error.kind : 'skip';
      return { links: 0, pictures: [], error: { busy: t('The site asks to slow down. Try again later.'), skip: t('The page could not be opened.'), network: t('The network did not answer.'), human: t('The site asks to check that you are a person. Open it, answer, then try again.') }[kind] };
    } finally {
      camera.close();
    }
  }

  // ---- Copies ------------------------------------------------------------------------

  /** Deletes the editions that are too many. */
  async #clean(): Promise<void> {
    const rules = new Map(this.hooks.rules().map((rule) => [rule.id, rule]));
    const stored = [];
    const seen = new Set<string>();
    for (const [ruleId, editions] of this.#editions) {
      for (const { id, at, complete, pages } of editions) {
        // With only pinned pages left it no longer counts as an edition.
        if (pages.every((page) => page.pinned) && !complete) continue;
        stored.push({ ruleId, id, at, complete, bytes: await sizeOf(join(this.folder, ruleId, id), seen) });
      }
    }
    for (const { ruleId, id } of editionsToDelete(stored, (ruleId) => rules.get(ruleId)?.keep ?? 1, this.hooks.settings().limitMb * 1_000_000)) this.#dropEdition(ruleId, id, true);
    await this.#measure();
  }

  /** Applies a smaller number of editions, or less space. */
  async refresh(): Promise<void> {
    if (!this.#run) await this.#clean();
  }

  #dropEdition(ruleId: string, id: string, keepPinned: boolean): void {
    const editions = this.#editions.get(ruleId) ?? [];
    const edition = editions.find((item) => item.id === id);
    if (!edition) return;
    const folder = join(this.folder, ruleId, id);
    const pinned = keepPinned ? edition.pages.filter((page) => page.pinned) : [];
    if (pinned.length === 0) {
      rmSync(folder, { recursive: true, force: true });
      this.#editions.set(ruleId, editions.filter((item) => item !== edition));
      return;
    }
    const numbers = new Set(pinned.map((page) => String(page.n)));
    for (const name of readdirSync(folder)) if (name !== 'index.json' && !numbers.has(name.split('.')[0]!)) rmSync(join(folder, name), { force: true });
    edition.pages = pinned;
    edition.complete = false;
    writeIndex(folder, edition);
  }

  async removeEdition(ruleId: unknown, id: unknown): Promise<void> {
    if (typeof ruleId !== 'string' || typeof id !== 'string') return;
    this.#dropEdition(ruleId, id, false);
    await this.#measure();
  }

  /** Deletes the copies of a rule that has been removed. */
  async forget(ruleId: string): Promise<void> {
    await this.#stopAndWait(ruleId);
    this.#editions.delete(ruleId);
    this.#problems.delete(ruleId);
    this.#notBefore.delete(ruleId);
    await rm(join(this.folder, ruleId), { recursive: true, force: true });
    await this.#measure();
  }

  /** Deletes all the copies. The rules stay. */
  async empty(): Promise<void> {
    const now = Date.now();
    for (const ruleId of this.hooks.rules().map((rule) => rule.id)) {
      await this.#stopAndWait(ruleId);
      this.#editions.delete(ruleId);
      // Emptied on purpose: the app must not fill them again at once.
      this.#notBefore.set(ruleId, now + RETRY_MS);
      await rm(join(this.folder, ruleId), { recursive: true, force: true });
    }
    await this.#measure();
  }

  get hasPinned(): boolean {
    return [...this.#editions.values()].flat().some((edition) => edition.pages.some((page) => page.pinned));
  }

  pin(ruleId: unknown, id: unknown, url: unknown, on: boolean): void {
    const found = this.#find(ruleId, id, url);
    if (!found) return;
    found.page.pinned = on;
    writeIndex(join(this.folder, found.ruleId, found.edition.id), found.edition);
    this.hooks.onChange();
  }

  #find(ruleId: unknown, id: unknown, url: unknown): { ruleId: string; edition: Edition; page: StoredPage } | null {
    if (typeof ruleId !== 'string') return null;
    const edition = this.#editions.get(ruleId)?.find((item) => item.id === id);
    const key = typeof url === 'string' ? pageKey(url) : null;
    const page = url === null ? edition?.pages[0] : edition?.pages.find((item) => key !== null && item.keys.includes(key));
    return edition && page ? { ruleId, edition, page } : null;
  }

  /** Reads a page, with the saved page behind each link: of this edition, or else the newest one. */
  async page(ruleId: unknown, id: unknown, url: unknown): Promise<OfflinePage | null> {
    const found = this.#find(ruleId, id, url);
    if (!found) return null;
    const { edition, page } = found;
    const rule = this.hooks.rules().find((item) => item.id === found.ruleId);
    const folder = join(this.folder, found.ruleId, edition.id);
    const targets = new Map<string, NonNullable<OfflineShot['links'][number]['page']>>();
    // Written over each other: the nearest is the last.
    const own = (this.#editions.get(found.ruleId) ?? []).map((item) => [found.ruleId, item] as const);
    const all = [...this.#editions].flatMap(([other, editions]) => editions.map((item) => [other, item] as const)).sort((a, b) => a[1].at - b[1].at);
    for (const [other, item] of [...all, ...own.toReversed(), [found.ruleId, edition] as const]) {
      for (const target of item.pages) for (const key of target.keys) targets.set(key, { ruleId: other, editionId: item.id, title: target.title, read: target.read });
    }
    const shots: OfflinePage['shots'] = {};
    for (const look of page.looks) {
      const shot = await readShot(folder, page.n, look);
      if (!shot) continue;
      const links = new Map<string, OfflineShot['links'][number]>();
      for (const { url: to, boxes } of shot.links) {
        const key = pageKey(to);
        if (!key || page.keys.includes(key)) continue;
        // Picture, title and summary of an article are one link for who reads.
        const same = links.get(key);
        if (same) same.boxes.push(...boxes);
        else links.set(key, { url: to, boxes: [...boxes], page: targets.get(key) ?? null, canAsk: rule !== undefined && isPageToSave(to, rule.url) });
      }
      shots[look] = {
        width: shot.width, height: shot.height, runs: shot.runs, links: [...links.values()],
        strips: shot.strips.map((height, index) => ({ height, address: `${UI_ORIGIN}/offline/${found.ruleId}/${edition.id}/${page.n}.${look}.${index}.${shot.type === 'jpg' ? 'jpg' : 'webp'}` })),
      };
    }
    if (!page.read) {
      page.read = true;
      writeIndex(folder, edition);
    }
    return { ruleId: found.ruleId, editionId: edition.id, url: page.url, title: page.title, at: edition.at, pinned: page.pinned, shots };
  }

  /** Reads a picture, from the address given with its page. */
  async read(address: string): Promise<Buffer | null> {
    const match = /^\/offline\/([A-Za-z0-9-]{1,64})\/(\d{1,16})\/(\d{1,4}\.(?:light|dark)\.\d{1,3}\.(?:jpg|webp))$/.exec(new URL(address).pathname);
    return match ? readFile(join(this.folder, match[1]!, match[2]!, match[3]!)).catch(() => null) : null;
  }

  /** Looks for some words in the newest copy of each page. */
  async search(wanted: unknown): Promise<OfflineMatch[]> {
    if (typeof wanted !== 'string' || wanted.trim().length < 2) return [];
    const seen = new Set<string>();
    const matches: OfflineMatch[] = [];
    const all = [...this.#editions].flatMap(([ruleId, editions]) => editions.map((edition) => ({ ruleId, edition }))).sort((a, b) => b.edition.at - a.edition.at);
    for (const { ruleId, edition } of all) {
      for (const page of edition.pages) {
        if (matches.length >= 50) return matches;
        if (seen.has(page.keys[0]!)) continue;
        for (const key of page.keys) seen.add(key);
        const shot = await readShot(join(this.folder, ruleId, edition.id), page.n, page.looks[0]!);
        const text = excerpt([page.title, ...(shot?.runs ?? []).map((run) => run[4])].join(' '), wanted);
        if (text) matches.push({ ruleId, editionId: edition.id, url: page.url, title: page.title, text, at: edition.at });
      }
    }
    return matches;
  }
}

/** How many pages are at each level. */
function countLevels(pages: readonly StoredPage[]): number[] {
  const levels = [0, 0, 0, 0];
  for (const page of pages) levels[page.depth]! += 1;
  return levels.slice(0, levels.findLastIndex((count) => count > 0) + 1);
}

const looksOf = (rule: OfflineRule): readonly Look[] => (rule.look === 'both' ? LOOKS : [rule.look]);

/** Through a temporary file, so a crash never leaves half a list. */
function writeIndex(folder: string, edition: Edition): void {
  const path = join(folder, 'index.json');
  writeFileSync(`${path}.tmp`, JSON.stringify(edition), { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

function readEdition(folder: string, id: string): Edition | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(folder, 'index.json'), 'utf8'));
    if (!isId(id) || !isRecord(value) || typeof value.at !== 'number' || !Array.isArray(value.pages) || value.pages.length === 0) return null;
    const isPage = (page: unknown): page is StoredPage => isRecord(page) && Number.isInteger(page.n) && [0, 1, 2, 3].includes(page.depth as number) && typeof page.url === 'string' && typeof page.title === 'string'
      && Array.isArray(page.keys) && page.keys.length > 0 && Array.isArray(page.looks) && page.looks.length > 0 && page.looks.every((look) => LOOKS.includes(look as Look));
    return value.pages.every(isPage) ? { id, at: value.at, complete: value.complete === true, pages: value.pages } : null;
  } catch {
    return null;
  }
}

async function readShot(folder: string, n: number, look: Look): Promise<StoredShot | null> {
  try {
    return JSON.parse(await readFile(join(folder, `${n}.${look}.json`), 'utf8')) as StoredShot;
  } catch {
    return null;
  }
}

/** Bytes of the files not yet in `seen`. */
async function sizeOf(folder: string, seen: Set<string>): Promise<number> {
  let bytes = 0;
  for (const name of await readdir(folder).catch(() => [])) {
    const info = await stat(join(folder, name), { bigint: true }).catch(() => null);
    const key = info && `${info.dev}:${info.ino}`;
    if (!info || !key || seen.has(key)) continue;
    seen.add(key);
    bytes += Number(info.size);
  }
  return bytes;
}
