/**
 * Offline reading: which pages are saved, when, and which copies are kept.
 *
 * A rule says where to start and how far to follow the links. Each run of a
 * rule makes an edition: a set of pictures of pages, with their links and text.
 */
import { isId, isRecord, isText, readBoolean, readList, readNumber } from './read.js';

export type Look = 'light' | 'dark';

/** What to save of a site. Kept with the settings: the copies are apart. */
export interface OfflineRule {
  readonly id: string;
  /** Service whose sign-in is used, or empty for a site that is opened as a visitor. */
  serviceId: string;
  name: string;
  /** Page to start from. */
  url: string;
  /** How many links away from the first page. 0 is only that page. */
  depth: number;
  maxPages: number;
  maxMb: number;
  /** Width of the pages, fixed: a picture cannot adapt later. */
  width: number;
  look: Look | 'both';
  /** Editions to keep. */
  keep: number;
  /** Hours between two updates. 0 is only by hand. */
  every: number;
  /** With once a day: at what time, as `HH:MM`. Null is a day after the last one. */
  time: string | null;
  /** Pages asked by the user, saved once with the next edition. */
  extra: string[];
}

export interface OfflineSettings {
  /** Space for all the copies. */
  limitMb: number;
  onBattery: boolean;
  /** Mark all the links, not only the one under the pointer. */
  showLinks: boolean;
  /** Their section in the bar shows only its title. */
  folded: boolean;
  /** Longest rest between two pages, in seconds: one of `REST_CHOICES`. */
  rest: number;
  /** Pages read at the same time, up to `PARALLEL_MAX`. */
  parallel: number;
  /** Minutes without a click or a key, after which the pages can be read: one of `UNUSED_CHOICES`. */
  unused: number;
}

/** Rectangle in the page: left, top, width, height. */
export type Box = [number, number, number, number];

/** One picture of a page, cut in strips because a picture has a largest size. */
export interface Shot {
  width: number;
  height: number;
  /** Height of each strip, from the top. */
  strips: number[];
  links: Array<{ url: string; boxes: Box[] }>;
  /** Pieces of text with their place, one for each line. */
  runs: Array<[...Box, string]>;
}

/** An edition, as the interface lists it. */
export interface EditionInfo {
  id: string;
  at: number;
  pages: number;
  /** Pages for each number of links from the first one. */
  levels: number[];
  pinned: number;
  /** Stopped before the end. */
  complete: boolean;
}

export interface OfflineRun extends Progress {
  /** Written on the disk until now. */
  bytes: number;
  ruleId: string;
  /** Interrupted because the user is back. */
  waiting: boolean;
  /** Asked by the user, who wants to follow it. */
  byHand: boolean;
}

/** Pages at the same number of links from the first one. */
export interface LevelProgress {
  done: number;
  total: number;
  /** No page still to read can add others here. */
  isSure: boolean;
}

/** How far an update is. */
export interface Progress {
  done: number;
  total: number;
  /** The total can no longer grow: every page that brings links has been read. */
  isSure: boolean;
  /** Part already done, from 0 to 1. */
  share: number;
  /** Null when there is not enough to tell. */
  minutesLeft: number | null;
  /** The same numbers for each level: the first page, the pages that it links to, and so on. */
  levels: LevelProgress[];
}

export interface OfflineState {
  /** Editions of each rule, the newest first. */
  editions: Record<string, EditionInfo[]>;
  /** Space taken by all the copies. */
  bytes: number;
  run: OfflineRun | null;
  /** Why the last update of a rule did not end well. */
  problems: Record<string, string>;
  /** Rules whose update is late: the app was in use or closed. */
  late: string[];
}

/** A page of a copy, ready to be drawn. */
export interface OfflinePage {
  ruleId: string;
  editionId: string;
  url: string;
  title: string;
  at: number;
  pinned: boolean;
  shots: Partial<Record<Look, OfflineShot>>;
}
export interface OfflineShot {
  width: number;
  height: number;
  strips: Array<{ address: string; height: number }>;
  runs: Shot['runs'];
  links: Array<{
    url: string;
    boxes: Box[];
    /** The saved page behind it, or null. */
    page: { ruleId: string; editionId: string; title: string; read: boolean } | null;
    /** It can be saved with the next update. */
    canAsk: boolean;
  }>;
}

export interface OfflineMatch { ruleId: string; editionId: string; url: string; title: string; text: string; at: number }

export interface OfflinePreview {
  error: string | null;
  /** Links that the rule would follow from the first page. */
  links: number;
  pictures: Array<{ look: Look; image: string; forced: boolean }>;
}

export const KEEP_CHOICES = [1, 3, 7, 14] as const;
export const EVERY_CHOICES = [0, 2, 6, 24] as const;
export const PAGES_MAX = 5_000;
export const MB_MAX = 20_000;
/** What is proposed for a new site. */
export const NEW_RULE = { depth: 2, maxPages: 1_000, maxMb: 5_000, look: 'dark', keep: 1, every: 0, time: '07:00' } as const;
export const WIDTH_MIN = 400;
export const WIDTH_MAX = 1600;
/** Without a click or a key for this time the app is not in use, in minutes. */
export const UNUSED_CHOICES = [1, 2, 5, 10, 30];
/** The click that starts it ends a moment later. */
const CLICK_MS = 1_000;
/** After an update that failed, the next one waits. */
export const RETRY_MS = 30 * 60_000;
/** After a site has asked to slow down, or who is reading, it is left in peace for longer. */
export const REFUSED_MS = 6 * 3_600_000;
/** Each page that is read is a whole window, with its memory: a computer rarely gains from more than a few. */
export const PARALLEL_MAX = 64;
/** Longest rests between two pages that can be chosen, in seconds. */
export const REST_CHOICES = [0, 3, 6, 15];
/** The shortest rest is a third of the longest. */
export const shortestRest = (longest: number): number => longest / 3;
/**
 * Rest between two pages, never the same: the site must not feel the app.
 * What has passed since the last page asked something to the site counts too.
 */
export const restMs = (random: number, longest: number, passed = 0): number =>
  Math.max(0, Math.round((shortestRest(longest) + random * (longest - shortestRest(longest))) * 1_000 - passed));

export const defaultOfflineSettings = (): OfflineSettings => ({ limitMb: 10_000, onBattery: false, showLinks: false, folded: false, rest: 3, parallel: 4, unused: 5 });

export function readOfflineSettings(value: unknown): OfflineSettings {
  const base = defaultOfflineSettings();
  if (!isRecord(value)) return base;
  return {
    limitMb: readNumber(value.limitMb, 100, 100_000, base.limitMb),
    onBattery: readBoolean(value.onBattery, base.onBattery),
    showLinks: readBoolean(value.showLinks, base.showLinks),
    folded: readBoolean(value.folded, base.folded),
    rest: REST_CHOICES.find((most) => most === value.rest) ?? base.rest,
    parallel: Number.isInteger(value.parallel) ? readNumber(value.parallel, 1, PARALLEL_MAX, base.parallel) : base.parallel,
    unused: UNUSED_CHOICES.find((minutes) => minutes === value.unused) ?? base.unused,
  };
}

function webUrl(address: unknown): URL | null {
  if (typeof address !== 'string' || address.length > 4000 || !URL.canParse(address)) return null;
  const url = new URL(address);
  return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
}

/** Reads a rule from the disk or from the interface. Null when it cannot be used. */
export function readOfflineRule(value: unknown): OfflineRule | null {
  if (!isRecord(value) || !isId(value.id) || (value.serviceId !== '' && !isId(value.serviceId)) || !isText(value.name, 100)) return null;
  const url = webUrl(value.url);
  if (!url) return null;
  const pick = (given: unknown, choices: readonly number[], fallback: number): number => (choices.includes(given as number) ? given as number : fallback);
  return {
    id: value.id, serviceId: value.serviceId, name: value.name.trim(), url: url.href,
    depth: readNumber(value.depth, 0, 3, NEW_RULE.depth),
    maxPages: readNumber(value.maxPages, 1, PAGES_MAX, NEW_RULE.maxPages),
    maxMb: readNumber(value.maxMb, 50, MB_MAX, NEW_RULE.maxMb),
    width: readNumber(value.width, WIDTH_MIN, WIDTH_MAX, 1200),
    look: value.look === 'light' || value.look === 'both' ? value.look : NEW_RULE.look,
    keep: pick(value.keep, KEEP_CHOICES, NEW_RULE.keep),
    every: pick(value.every, EVERY_CHOICES, NEW_RULE.every),
    time: typeof value.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time) ? value.time : null,
    extra: readList(value.extra, (item) => webUrl(item)?.href ?? null, 50),
  };
}

/** Rules of services that exist, or of none, without repeated ids. */
export function readOfflineRules(value: unknown, serviceIds: readonly string[]): OfflineRule[] {
  const rules = readList(value, readOfflineRule, 100).filter((rule) => rule.serviceId === '' || serviceIds.includes(rule.serviceId));
  return rules.filter((rule, index) => rules.findIndex((other) => other.id === rule.id) === index);
}

// ---- Which links ------------------------------------------------------------------

/** Parts of an address that only tell where the reader comes from. */
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_[ce]id|igshid|ref|ref_src|referr?er\w*|cmpid|yclid|\w*position)$/i;
/** These choose another page of a list, also when the site says that it is the same. */
const PAGING = /^(p|pg|page|paged|pagina|offset|start)$/i;
/** Second level names under which anybody can have a site, as in `bbc.co.uk`. */
const SHARED = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'or', 'ne', 'gob', 'gouv']);
/**
 * Following these could sign the user out, or change something. The words are
 * compared with whole parts of the address: `/login-spid` is one, `/loginov` is not.
 */
const ACTIONS = /^(log-?(in|out|off)|sign-?(in|out|off|up)|sso|oauth2?|auth|register|registrati|registrazione|subscribe|unsubscribe|abbonati|esci|accedi|disconnetti|cart|carrello|checkout|basket|delete|remove|print|stampa)$/i;
/** Here also the beginning counts: `/login-spid`, `/logout.php`. In the others it could be the title of an article. */
const SIGN = /^(login|logout|logoff|signin|signout)\b/i;
const FILES = /\.(pdf|zip|gz|rar|7z|dmg|exe|msi|deb|apk|iso|mp3|m4a|ogg|wav|mp4|m4v|mov|avi|webm|m3u8|docx?|xlsx?|pptx?|csv|jpe?g|png|gif|webp|avif|svg|ico|xml|rss|atom|json|js|css|ics|epub)$/i;

/** The address that somebody has written, as a browser reads it: without the first part it is https. */
export function typedAddress(text: string): string | null {
  const given = text.trim();
  if (!given || /\s/.test(given)) return null;
  const url = webUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? given : `https://${given}`);
  return url && (url.hostname.includes('.') || url.hostname === 'localhost') ? url.href : null;
}

/** What makes two addresses the same page: not the scheme, the part after `#`, or the tracking. */
export function pageKey(address: string): string | null {
  const url = webUrl(address);
  if (!url) return null;
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name);
  return `${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}`;
}

/**
 * The address without what does not matter, when the site itself tells it with
 * a canonical link. That is often wrong, for example the home for every page:
 * it is believed only about the part after `?`.
 */
export function ownAddress(address: string, canonical: string | null): string {
  const [url, other] = [webUrl(address), webUrl(canonical)];
  const path = (item: URL): string => item.pathname.replace(/\/+$/, '');
  if (!url || !other || !isSameSite(address, canonical!) || path(url) !== path(other)) return address;
  const isOtherPage = [...url.searchParams.keys()].some((name) => PAGING.test(name) && url.searchParams.get(name) !== other.searchParams.get(name));
  return isOtherPage ? address : `${url.origin}${url.pathname}${other.search}`;
}

/** The domain, without its subdomains. Numbers and single names stay whole. */
function siteOf(url: URL): string {
  const labels = url.hostname.split('.');
  if (labels.length < 3 || /^[\d.]+$|:/.test(url.hostname)) return url.host;
  const size = labels.at(-1)!.length === 2 && SHARED.has(labels.at(-2)!) ? 3 : 2;
  return `${labels.slice(-size).join('.')}${url.port && `:${url.port}`}`;
}

export function isSameSite(address: string, other: string): boolean {
  const [first, second] = [webUrl(address), webUrl(other)];
  return first !== null && second !== null && siteOf(first) === siteOf(second);
}

/** Tells whether a link is a page to read: of the same site, and that changes nothing. */
export function isPageToSave(address: string, start: string): boolean {
  const url = webUrl(address);
  if (!url || !isSameSite(address, start) || FILES.test(url.pathname)) return false;
  const isAction = (part: string): boolean => SIGN.test(part) || ACTIONS.test(part.replace(/\.\w+$/, ''));
  return !url.pathname.split('/').some(isAction) && ![...url.searchParams].flat().some((part) => ACTIONS.test(part));
}

export interface FoundLink { url: string; text: string }
interface Wanted { url: string; key: string; depth: number }

/**
 * Pages still to save, the nearest to the first one before the others. Several
 * can be read at the same time: each is given out by `next`, and comes back
 * with `add` when it is saved, or with `drop` or `giveBack`.
 */
export class OfflineQueue {
  readonly #levels: Wanted[][] = [[], [], [], []];
  readonly #known = new Set<string>();
  readonly #takenAt = [0, 0, 0, 0];
  /** Given out, and not back yet. */
  readonly #open = new Set<Wanted>();

  constructor(private readonly rule: OfflineRule) {
    for (const url of [rule.url, ...rule.extra]) this.#put(url, url === rule.url ? 0 : 1);
  }

  get #taken(): number {
    return this.#takenAt.reduce((total, count) => total + count, 0);
  }

  /** Pages of each level, down to the last one that the rule follows. */
  get levels(): LevelProgress[] {
    let room = this.rule.maxPages;
    let isSure = true;
    const levels: LevelProgress[] = [];
    // Pages asked by the user are at level 1 also when no link is followed.
    const last = Math.max(this.rule.depth, this.rule.extra.length > 0 ? 1 : 0);
    for (let level = 0; level <= last; level += 1) {
      const open = [...this.#open].filter((page) => page.depth === level).length;
      const [done, waiting] = [this.#takenAt[level]! - open, this.#levels[level]!.length + open];
      // The nearest pages are read first: the others get the places that are left.
      const total = Math.min(room, done + waiting);
      levels.push({ done, total, isSure });
      room -= total;
      isSure &&= waiting === 0 || room === 0;
    }
    return levels;
  }

  #put(url: string, level: number, depth = level): void {
    const key = pageKey(url);
    if (!key || this.#known.has(key)) return;
    this.#known.add(key);
    this.#levels[level]!.push({ url, key, depth });
  }

  /** Pages of the edition, as far as it is known now. */
  get total(): number {
    return Math.min(this.rule.maxPages, this.#taken + this.#levels.flat().length);
  }

  /** Nothing more can be added: only pages without followed links are left, or there is no room. */
  get isSure(): boolean {
    return this.total >= this.rule.maxPages || [...this.#levels.flat(), ...this.#open].every((page) => page.depth >= this.rule.depth);
  }

  /** No page is left to give out. Those being read can still add some. */
  get isEmpty(): boolean {
    return this.#taken >= this.rule.maxPages || this.#levels.every((level) => level.length === 0);
  }

  /** Some pages are being read: they can still add others, or leave their place. */
  get isReading(): boolean {
    return this.#open.size > 0;
  }

  /** @returns A page to read, or null when there is none for now: it is the end only if none is being read. */
  next(): Wanted | null {
    // The first page alone: if it does not open there is nothing to save.
    if (this.#taken >= this.rule.maxPages || [...this.#open].some((page) => page.depth === 0)) return null;
    const next = this.#levels.find((level) => level.length > 0)?.shift() ?? null;
    if (next) {
      this.#takenAt[next.depth]! += 1;
      this.#open.add(next);
    }
    return next;
  }

  /** Interrupted: it is the next one again. */
  giveBack(page: Wanted): void {
    this.drop(page);
    this.#levels[page.depth]!.unshift(page);
  }

  /** The page cannot be saved: another one takes its place. */
  drop(page: Wanted): void {
    this.#open.delete(page);
    this.#takenAt[page.depth]! -= 1;
  }

  /** Another address turned out to be this page. */
  know(url: string): boolean {
    const key = pageKey(url);
    if (!key || this.#known.has(key)) return true;
    this.#known.add(key);
    return false;
  }

  /** The page is saved: adds its links. Those with a long text come first: they are articles, the others are menus. */
  add(links: readonly FoundLink[], from: Wanted): void {
    this.#open.delete(from);
    if (from.depth >= this.rule.depth) return;
    const wanted = links.filter((link) => isPageToSave(link.url, this.rule.url));
    const isArticle = (link: FoundLink): boolean => link.text.trim().length >= 25;
    const articles = new Set(wanted.filter(isArticle).map((link) => pageKey(link.url)));
    const isFirst = (link: FoundLink): boolean => articles.has(pageKey(link.url));
    for (const link of [...wanted.filter(isFirst), ...wanted.filter((item) => !isFirst(item))]) this.#put(link.url, from.depth + 1);
  }
}

/** Tells whether the site asks who is reading. The app then stops: that answer belongs to the user. */
export function isHumanCheck(status: number, title: string): boolean {
  return status === 403 || /^(just a moment|attention required|are you a robot|verify you are human|access denied)/i.test(title.trim());
}

/** Too many requests: the site asks to slow down. */
export const isTooMuch = (status: number): boolean => status === 429;

/**
 * Tells how far an update is. While links are still being discovered the part
 * is counted on the largest total, so the bar never goes back.
 */
export function progressOf(done: number, queue: Pick<OfflineQueue, 'total' | 'isSure' | 'levels'>, maxPages: number, activeMs: number): Progress {
  const total = Math.max(done, queue.total);
  const isSure = queue.isSure && done > 0;
  // The first page alone says little about the time of the others.
  const minutesLeft = isSure && done >= 2 ? Math.ceil(activeMs / done * (total - done) / 60_000) : null;
  return { done, total, isSure, share: Math.min(1, done / Math.max(1, isSure ? total : maxPages)), minutesLeft, levels: queue.levels };
}

// ---- When and how many --------------------------------------------------------------

/** Last time that the clock has shown this time, as `HH:MM`. */
function lastAt(time: string, now: number): number {
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  const date = new Date(now);
  date.setHours(hours, minutes, 0, 0);
  // By the calendar: two days a year do not have 24 hours.
  if (date.getTime() > now) date.setDate(date.getDate() - 1);
  return date.getTime();
}

/** Tells whether a copy is old. One that could not be made at its time is made as soon as possible. */
export function isDue(rule: OfflineRule, lastEdition: number, notBefore: number, now: number): boolean {
  if (rule.every === 0 || now < notBefore) return false;
  return rule.every === 24 && rule.time ? lastEdition < lastAt(rule.time, now) : now - lastEdition >= rule.every * 3_600_000;
}

export interface UseFacts {
  now: number;
  /** Last click or key in the app, or its return to the front. */
  lastInput: number;
  isPlaying: boolean;
  onBattery: boolean;
  /** Low battery. */
  isLow: boolean;
}

/** Automatic updates must never be felt: only while nobody uses the app. */
export function mayUpdate(facts: UseFacts, settings: OfflineSettings): boolean {
  return facts.now - facts.lastInput >= settings.unused * 60_000 && !facts.isPlaying && !facts.isLow && (!facts.onBattery || settings.onBattery);
}

/** An update started by hand: it begins at once, but it is not felt either. */
export const mayGoOn = (now: number, lastInput: number, askedAt: number, settings: OfflineSettings): boolean =>
  lastInput <= askedAt + CLICK_MS || now - lastInput >= settings.unused * 60_000;

export interface StoredEdition { ruleId: string; id: string; at: number; bytes: number; complete: boolean }

/**
 * Chooses the editions to delete: those beyond the number of their rule, then
 * the oldest of all while the space is too much. The last whole edition of each
 * rule always stays, also after a newer one that was interrupted.
 */
export function editionsToDelete(editions: readonly StoredEdition[], keepOf: (ruleId: string) => number, limitBytes: number): StoredEdition[] {
  const newest = [...editions].sort((a, b) => b.at - a.at);
  const untouchable = new Set<StoredEdition>();
  for (const ruleId of new Set(newest.map((item) => item.ruleId))) {
    const own = newest.filter((item) => item.ruleId === ruleId);
    untouchable.add(own.find((item) => item.complete) ?? own[0]!);
  }
  const counts = new Map<string, number>();
  const gone = newest.filter((item) => {
    const count = (counts.get(item.ruleId) ?? 0) + 1;
    counts.set(item.ruleId, count);
    return count > keepOf(item.ruleId) && !untouchable.has(item);
  });
  let bytes = newest.reduce((total, item) => total + (gone.includes(item) ? 0 : item.bytes), 0);
  for (const item of newest.toReversed()) {
    if (bytes <= limitBytes) break;
    if (gone.includes(item) || untouchable.has(item)) continue;
    gone.push(item);
    bytes -= item.bytes;
  }
  return gone;
}

/** Text as it is compared in a search: without capitals and accents. */
export const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The words around the first match, or null. */
export function excerpt(text: string, wanted: string): string | null {
  const needle = plain(wanted.trim());
  // Accents can change the length: the place is good enough to cut around it.
  const at = needle ? plain(text).indexOf(needle) : -1;
  if (at === -1) return null;
  const start = Math.max(0, at - 50);
  return `${start > 0 ? '…' : ''}${text.slice(start, at + needle.length + 90).trim()}${at + needle.length + 90 < text.length ? '…' : ''}`;
}
