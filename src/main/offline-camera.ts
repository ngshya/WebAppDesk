/**
 * Takes the pictures of pages for offline reading, in a window that nobody sees.
 *
 * It uses the session of the workspace, so the site knows the user, but none of
 * its permissions: no sound, no notifications, no downloads, no new windows.
 */
import { BrowserWindow, nativeImage, type Session, type WebContents } from 'electron';
import { isHumanCheck, isSameSite, isTooMuch, ownAddress, type Box, type FoundLink, type Look, type Shot } from '../core/offline.js';
import { within } from '../core/wait.js';
import { DARK_CSS } from './service-view.js';

/** Height of the window in which the page believes to be. */
const SCREEN = 900;
/** Some pages have no end. */
const MAX_HEIGHT = 20_000;
/** Drawing a strip needs memory: short ones are also read one at a time. */
const STRIP = 1_500;
/** Twice the size, for screens with small points. */
const SCALE = 2;
const LOAD_MS = 25_000;
const STEP_MS = 20_000;
/** Scripts of the app run apart from those of the page. */
const WORLD = 999;
const cameras = new Set<WebContents>();

/** From now on this page may ask nothing: no permissions, downloads or passwords. */
export function markQuiet(contents: WebContents): void {
  cameras.add(contents);
  contents.once('destroyed', () => cameras.delete(contents));
}
/** The page belongs to offline reading: it may ask nothing to the user. */
export const isCamera = (contents: WebContents | null | undefined): boolean => contents !== null && contents !== undefined && cameras.has(contents);

/**
 * Why a page was not saved. `skip` concerns only this page; the others end the
 * whole update: no network, or the site wants to know whether a person reads,
 * or `busy`, it asks to slow down.
 */
export class CameraError extends Error {
  constructor(readonly kind: 'skip' | 'network' | 'human' | 'busy') { super(kind); }
}

export interface Picture { shot: Shot; strips: Buffer[]; forced: boolean }
export interface Capture { url: string; title: string; links: FoundLink[]; pictures: Partial<Record<Look, Picture>>; /** When the site was left in peace, on the clock of `performance`. */ leftAt: number }

interface Options { width: number; looks: readonly Look[]; signal: AbortSignal; /** Only the first screen, small. */ preview?: boolean }

export class Camera {
  readonly #window: BrowserWindow;
  readonly #contents: WebContents;

  constructor(session: Session, userAgent: string | null) {
    // Drawn out of the screen: it works also while the app is hidden.
    this.#window = new BrowserWindow({
      show: false, width: 1200, height: SCREEN,
      webPreferences: {
        session, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
        disableDialogs: true, spellcheck: false, autoplayPolicy: 'document-user-activation-required', backgroundThrottling: false,
      },
    });
    const contents = this.#contents = this.#window.webContents;
    markQuiet(contents);
    if (userAgent) contents.setUserAgent(userAgent);
    contents.setAudioMuted(true);
    // Each step waits for a frame: with few of them the pictures are slow.
    contents.setFrameRate(30);
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // Here "prevent" means: ignore the refusal of the page to go away.
    contents.on('will-prevent-unload', (event) => event.preventDefault());
  }

  close(): void {
    if (!this.#window.isDestroyed()) this.#window.destroy();
  }

  async #send(command: string, parameters: object = {}): Promise<Record<string, unknown>> {
    const answer = await within(STEP_MS, this.#contents.debugger.sendCommand(command, parameters) as Promise<Record<string, unknown>>, null);
    if (!answer) throw new CameraError('skip');
    return answer;
  }

  /** Runs a script of the app beside the page, which cannot see it. */
  async #run<T>(code: string, limit = STEP_MS): Promise<T> {
    const answer = await within(limit, this.#contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]) as Promise<T>, null);
    if (answer === null) throw new CameraError('skip');
    return answer;
  }

  /** Opens a page, reads its links and its text, and takes its pictures. */
  async capture(url: string, { width, looks, signal, preview = false }: Options): Promise<Capture> {
    const contents = this.#contents;
    try {
      if (!contents.debugger.isAttached()) {
        // An empty page first: the size cannot be set without any.
        await contents.loadURL('about:blank');
        contents.debugger.attach();
      }
      await this.#send('Emulation.setDeviceMetricsOverride', { width, height: SCREEN, deviceScaleFactor: SCALE, mobile: false });
      // A bar that is there only at times would move everything.
      await this.#send('Emulation.setScrollbarsHidden', { hidden: true });
      await this.#setLook(looks[0]!);
      await this.#open(url, signal);
      signal.throwIfAborted();
      await this.#orStop(signal, this.#run(preview ? SETTLE : SCROLL, SCROLL_MS + STEP_MS));
      const leftAt = performance.now();
      if (!preview) await contents.insertCSS(STILL_CSS);
      const pictures: Capture['pictures'] = {};
      let first: Collected | null = null;
      for (const [index, look] of looks.entries()) {
        signal.throwIfAborted();
        if (index > 0) {
          await this.#setLook(look);
          await this.#run('new Promise((done) => setTimeout(() => done(1), 500))');
        }
        // A site without a dark theme: its colors are turned around, as in "Force dark colors".
        const forced = look === 'dark' && await this.#isBright();
        if (forced) await contents.insertCSS(DARK_CSS);
        await this.#run(HIDE_BARS);
        const found = await this.#run<Collected>(collect(width, preview ? SCREEN : MAX_HEIGHT));
        first ??= found;
        const strips: Buffer[] = [];
        const heights: number[] = [];
        for (let top = 0; top < found.height; top += STRIP) {
          signal.throwIfAborted();
          const height = Math.min(STRIP, found.height - top);
          const clip = { x: 0, y: top, width, height, scale: preview ? 0.4 : 1 };
          // The app itself compresses it, and meanwhile nothing else moves: webp is
          // smaller, but takes ten times as long.
          const { data } = await this.#send('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: true, clip });
          strips.push(Buffer.from(String(data), 'base64'));
          heights.push(height);
        }
        pictures[look] = { forced, strips, shot: { width, height: found.height, strips: heights, links: found.links.map(({ url: to, boxes }) => ({ url: to, boxes })), runs: found.runs } };
      }
      return { url: ownAddress(contents.getURL(), first?.canonical ?? null), title: contents.getTitle().slice(0, 300), links: first?.links ?? [], pictures, leftAt };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CameraError) throw error;
      // The page closed or crashed while it was being read.
      throw new CameraError('skip');
    }
  }

  /** The user is back: a long wait is left at once. */
  async #orStop(signal: AbortSignal, work: Promise<unknown>): Promise<void> {
    let stop = (): void => undefined;
    const stopped = new Promise<void>((done) => { stop = done; signal.addEventListener('abort', stop); });
    await Promise.race([work, stopped]).finally(() => signal.removeEventListener('abort', stop));
    signal.throwIfAborted();
  }

  async #setLook(look: Look): Promise<void> {
    await this.#send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: look }] });
  }

  async #open(url: string, signal: AbortSignal): Promise<void> {
    const contents = this.#contents;
    let status = 0;
    let stop = (): void => undefined;
    const note = (_event: unknown, _url: string, code: number): void => { status = code; };
    contents.on('did-navigate', note);
    try {
      const outcome = await within(LOAD_MS, new Promise<string>((done) => {
        stop = () => done('stopped');
        signal.addEventListener('abort', stop);
        contents.loadURL(url).then(() => done('ok'), (error: { code?: string }) => done(error.code ?? 'failed'));
      }), 'slow');
      signal.throwIfAborted();
      if (/^ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_|ADDRESS_UNREACHABLE|PROXY_|CONNECTION_)/.test(outcome)) throw new CameraError('network');
      // Aborted: the page went elsewhere by itself, and that may be the page to read.
      if (outcome === 'ERR_ABORTED') await new Promise((done) => setTimeout(done, 3_000));
      if (isTooMuch(status)) throw new CameraError('busy');
      if (isHumanCheck(status, contents.getTitle())) throw new CameraError('human');
      // Nothing arrived, an error, or a place out of the site such as a sign-in.
      if (status === 0 || status >= 400 || !isSameSite(contents.getURL(), url)) throw new CameraError('skip');
      if (await this.#run<boolean>(HAS_CHALLENGE)) throw new CameraError('human');
    } finally {
      contents.off('did-navigate', note);
      signal.removeEventListener('abort', stop);
    }
  }

  /** Tells whether what is on the screen is more light than dark. */
  async #isBright(): Promise<boolean> {
    const { data } = await this.#send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 400, height: SCREEN, scale: 0.05 } });
    const pixels = nativeImage.createFromBuffer(Buffer.from(String(data), 'base64')).toBitmap();
    let sum = 0;
    for (let at = 0; at < pixels.length; at += 4) sum += (pixels[at]! + pixels[at + 1]! + pixels[at + 2]!) / 3;
    return sum / (pixels.length / 4) > 140;
  }
}

interface Collected { height: number; canonical: string | null; links: Array<FoundLink & { boxes: Box[] }>; runs: Shot['runs'] }

/** A page that is nearly empty but for the question of a protection service. */
const HAS_CHALLENGE = `document.body !== null && document.body.innerText.length < 600
  && document.querySelector('iframe[src*="challenges.cloudflare.com"], iframe[src*="captcha"], #challenge-form, .g-recaptcha, .h-captcha') !== null`;

const PICTURES = `await Promise.race([
    Promise.all([...document.images].filter((image) => !image.complete && image.checkVisibility()).map((image) => new Promise((done) => {
      image.addEventListener('load', done, { once: true });
      image.addEventListener('error', done, { once: true });
    }))), pause(4000)]);
  await pause(250);
  return true;`;
const PAUSE = 'const pause = (ms) => new Promise((done) => setTimeout(done, ms));';
const SETTLE = `(async () => { ${PAUSE} await pause(700); ${PICTURES} })()`;

/** A carousel can turn while the strips are taken: without the passage, it shows one image or the other. */
const STILL_CSS = '*, ::before, ::after { transition-duration: 0s !important; transition-delay: 0s !important; }';
/** Longest time given to a page that goes on adding things. */
const SCROLL_MS = 25_000;

/**
 * Goes down the page as a reader does, then back. Many pages load pictures and
 * text only when they are near, and some add more each time the end is reached:
 * there it waits a little, and goes on if the page has become longer.
 */
const SCROLL = `(async () => {
  ${PAUSE}
  const page = document.documentElement;
  const end = Date.now() + ${SCROLL_MS};
  const isLate = () => Date.now() > end;
  // Also empty places that are filled later change one of these.
  const look = () => page.scrollHeight + '/' + document.getElementsByTagName('*').length + '/' + (document.body?.textContent.length ?? 0);
  const quiet = async (still, most) => {
    let seen = look();
    let since = Date.now();
    for (const limit = since + most; Date.now() - since < still && Date.now() < limit && !isLate();) {
      await pause(100);
      const now = look();
      if (now !== seen) { seen = now; since = Date.now(); }
    }
  };
  for (let y = 0; y < ${MAX_HEIGHT} && !isLate();) {
    scrollTo({ top: y, behavior: 'instant' });
    await pause(150);
    if (y + innerHeight < page.scrollHeight) { y += 600; continue; }
    const before = page.scrollHeight;
    await quiet(1500, 5000);
    if (page.scrollHeight <= before) break;
  }
  scrollTo({ top: 0, behavior: 'instant' });
  // Those of a carousel wait for a turn that may come during the picture.
  for (const image of document.querySelectorAll('img[loading=lazy]')) image.loading = 'eager';
  await quiet(400, 2000);
  ${PICTURES}
})()`;

/**
 * Hides the bars that stay still while the page moves, as adverts and cookie
 * notices: in one long picture they would cover the text. Not those at the top,
 * and not what covers most of the page: a paywall must stay what it is.
 */
const HIDE_BARS = `(() => {
  // What is still moving goes to its place at once. Without an end it cannot.
  for (const item of document.getAnimations()) { try { item.finish(); } catch { /* It never ends. */ } }
  for (const item of document.querySelectorAll('body *')) {
    if (getComputedStyle(item).position !== 'fixed') continue;
    const { top, width, height } = item.getBoundingClientRect();
    if (top > 10 && width * height < innerWidth * innerHeight * 0.4) item.style.setProperty('visibility', 'hidden', 'important');
  }
  return true;
})()`;

/** Reads where links and lines of text are. */
const collect = (width: number, maxHeight: number): string => `(() => {
  const height = Math.max(1, Math.min(${maxHeight}, Math.ceil(document.documentElement.scrollHeight)));
  const end = Date.now() + 6000;
  const box = (rect) => [rect.x + scrollX, rect.y + scrollY, rect.width, rect.height].map((value) => Math.round(value * 10) / 10);
  const isSeen = ([x, y, w, h]) => w > 2 && h > 2 && x < ${width} && y < height && x + w > 0 && y + h > 0;
  const shared = (a, b, side) => Math.max(0, Math.min(a[side] + a[side + 2], b[side] + b[side + 2]) - Math.max(a[side], b[side]));
  // Mostly inside: the line that holds a picture comes out a little below it.
  const holds = (a, b) => a !== b && a[2] * a[3] >= b[2] * b[3] && shared(a, b, 0) * shared(a, b, 1) >= b[2] * b[3] * 0.7;
  const options = { opacityProperty: true, visibilityProperty: true };
  const links = [];
  for (const link of document.querySelectorAll('a[href]')) {
    if (links.length >= 3000) break;
    if (!/^https?:/.test(link.href) || link.hasAttribute('download') || !link.checkVisibility(options)) continue;
    // A link can hold pictures and titles larger than itself.
    const rects = [...link.getClientRects(), ...[...link.querySelectorAll('img, picture, video, h1, h2, h3, h4, p, div')].slice(0, 20).map((item) => item.getBoundingClientRect())];
    const all = rects.map(box).filter(isSeen);
    const boxes = all.filter((one, index) => !all.some((other, place) => holds(other, one) && (!holds(one, other) || place < index))).slice(0, 30);
    if (boxes.length > 0) links.push({ url: link.href.slice(0, 4000), text: (link.innerText || link.title || '').trim().slice(0, 200), boxes });
  }
  const runs = [];
  const add = (rect, text) => { const at = box(rect); if (isSeen(at) && text.trim()) runs.push([...at, text.trim().slice(0, 500)]); };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (runs.length < 20000 && Date.now() < end && walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data.trim() || !node.parentElement?.checkVisibility(options)) continue;
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    if (rects.length <= 1) { if (rects[0]) add(rects[0], node.data.replace(/\\s+/g, ' ')); continue; }
    // On several lines: the words of each one are put together.
    let line = null;
    for (const word of node.data.matchAll(/\\S+/g)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const rect = range.getBoundingClientRect();
      if (line && Math.abs(line.y - rect.y) < 3 && rect.x >= line.x) {
        line.width = rect.right - line.x;
        line.text += ' ' + word[0];
      } else {
        if (line) add(line, line.text);
        line = { x: rect.x, y: rect.y, width: rect.width, height: rect.height, text: word[0] };
      }
    }
    if (line) add(line, line.text);
  }
  return { height, canonical: document.querySelector('link[rel=canonical]')?.href?.slice(0, 4000) || null, links, runs };
})()`;
