/** The page of one service, with the rules that keep it in its place. */
import {
  BrowserWindow, dialog, nativeTheme, WebContentsView,
  type BaseWindow, type Session, type WebContents, type WebPreferences,
} from 'electron';
import { crashDelay, describeLoadError, RETRIES, retryDelay } from '../core/errors.js';
import { mark, t } from '../core/i18n.js';
import { isComplete } from '../core/idle.js';
import { decideNavigation, decidePopup, matchesAny } from '../core/links.js';
import type { Service, ServiceStatus } from '../core/model.js';
import { unreadOf } from '../core/notifications.js';
import { PASSKEY_FEATURE } from '../core/passkeys.js';
import { usesOwnIdentity } from '../core/user-agent.js';
import { within } from '../core/wait.js';
import { addContextMenu } from './context-menu.js';

/** Enough for any sign-in; stops a page that opens windows without end. */
const MAX_POPUPS = 5;
/** Longest time the last view covers a page that is waking up. */
const MAX_WAKE_MS = 20_000;
/** Longest wait for an answer of a page. Drawing an icon can take three seconds. */
const ANSWER_MS = 5_000;
/** Scripts of the app run apart from those of the page, which cannot see them. */
const PRIVATE_WORLD = 999;
const BY_ITSELF = mark('The app tries again by itself.');
/** Inverts everything, then pictures and videos again. */
export const DARK_CSS = `html { filter: invert(1) hue-rotate(180deg) !important; background: #fff !important; }
  img, video, canvas, picture, [style*="background-image"] { filter: invert(1) hue-rotate(180deg) !important; }`;

export interface PageOptions {
  service: Service;
  session: Session;
  /** Ends when the session can be used. */
  ready: Promise<void>;
  ownUserAgent: string;
  preload: string;
  /** Page to open first, usually the start page. */
  url: string;
  /** The service comes back from hibernation. */
  waking: boolean;
  /** Length of its text before sleeping, or 0: it tells when the page is complete. */
  lengthBefore: number;
  window: BaseWindow;
  openExternal: (url: string) => void;
  onChange: () => void;
  onNavigate: () => void;
  /** The page has the focus: surely by the user only when there was a click. */
  onFocus: (byClick: boolean) => void;
  /** The page has declared its icons. */
  onIcons: (declared: string[]) => void;
}

type LiveStatus = Pick<ServiceStatus, 'loading' | 'unread' | 'url' | 'error' | 'audible' | 'waking'>;

export class ServiceView {
  /** Replaced when the user edits the service. */
  service: Service;
  readonly view: WebContentsView;
  /** Kept here because the view forgets it when the page closes. */
  readonly contents: WebContents;
  readonly status: LiveStatus;
  /** Last time the user did something in it. */
  lastUse = Date.now();
  /** Last key pressed in it, or 0. */
  lastTyped = 0;
  readonly #options: PageOptions;
  readonly #popups = new Set<BrowserWindow>();
  /** Windows hidden by Privacy mode or by the lock, to show again later. */
  #hidden: BrowserWindow[] | null = null;
  #usesMedia = false;
  /** Unread count given by the site itself, or null. */
  #badge: number | null = null;
  #title = '';
  #trimmed = false;
  #declaredIcons: string[] = [];
  #iconTimer: NodeJS.Timeout | undefined;
  #darkKey: string | null = null;
  /** Failed loads in a row. */
  #tries = 0;
  /** Times of the crashes. */
  #crashes: number[] = [];
  #retryTimer: NodeJS.Timeout | undefined;
  /** The page did not answer the last time that it was asked something. */
  #isStuck = false;
  /** An error is shown, and a new try is waiting. */
  #isWaiting = false;
  /** Tried enough without the network: only the user, or the network that comes back, opens it. */
  #gaveUp = false;

  constructor(options: PageOptions) {
    this.#options = options;
    this.service = options.service;
    this.status = { loading: true, unread: 0, url: options.url, error: null, audible: false, waking: options.waking };
    // A page that loads by itself, to look for news or to reload, must not take
    // the cursor from where the user is writing. `Desk` gives it to a page that is opened.
    this.view = new WebContentsView({ webPreferences: { ...this.#preferences(), focusOnNavigation: false } });
    this.contents = this.view.webContents;
    this.view.setBackgroundColor('#ffffff');
    // Set before the first load: changing it later would reload the page.
    if (usesOwnIdentity(options.service.startUrl)) this.contents.setUserAgent(options.ownUserAgent);
    this.#guard(this.contents);
    this.#follow();
    this.#load(options.url);
    if (options.waking) void this.#waitUntilComplete();
  }

  /** Microphone or camera granted to this page, and sound playing: a call. */
  get inCall(): boolean {
    return this.#usesMedia && this.isPlaying;
  }

  /** Some sound, even if muted, in the page or in one of its windows. */
  get isPlaying(): boolean {
    return this.#allContents().some((item) => item.isCurrentlyAudible());
  }

  /** It opened a window that is still there: closing the page would close it too, with what is written in it. */
  get hasWindows(): boolean {
    return this.#popups.size > 0;
  }

  /** The page and the windows that it opened. */
  #allContents(): WebContents[] {
    return [this.contents, ...[...this.#popups].map((popup) => popup.webContents)].filter((item) => !item.isDestroyed());
  }

  noteMedia(): void {
    this.#usesMedia = true;
  }

  setBadge(count: number): void {
    this.#badge = count;
    this.#update({ unread: unreadOf(this.#badge, this.#title) });
  }

  /** Called when the page is shown again. */
  touch(): void {
    this.lastUse = Date.now();
    this.#trimmed = false;
  }

  /**
   * Asks the page to give back the memory that it can do without. It goes on
   * working. Done once each time it is left, because it costs some processor.
   */
  async trim(): Promise<void> {
    const { debugger: channel } = this.contents;
    if (this.#trimmed || channel.isAttached()) return;
    this.#trimmed = true;
    try {
      channel.attach();
      await within(ANSWER_MS, channel.sendCommand('Memory.simulatePressureNotification', { level: 'critical' }), null);
      await within(ANSWER_MS, channel.sendCommand('HeapProfiler.collectGarbage'), null);
    } catch {
      // The page closed in the meantime: its memory is already free.
    } finally {
      if (channel.isAttached()) channel.detach();
    }
  }

  /** Opens a page of the service. */
  open(url: string): void {
    this.#tries = 0;
    this.#load(url);
  }

  /** Opens the preset address. */
  home(): void {
    this.#tries = 0;
    this.#load(this.service.startUrl);
  }

  /** Reloads the page, or opens it again after an error. */
  reload(): void {
    if (this.status.error) this.#load(this.status.url);
    else this.contents.reload();
  }

  /** The network is back: no need to wait for the next try. */
  retryNow(): void {
    if (!this.#isWaiting && !this.#gaveUp) return;
    // Something has changed: it deserves all its tries again.
    this.#tries = 0;
    this.#load(this.status.url, true);
  }

  /** Closes the page and its windows, and frees their memory. */
  close(): void {
    clearTimeout(this.#iconTimer);
    for (const popup of this.#popups) popup.destroy();
    if (!this.contents.isDestroyed()) {
      // A stuck page would leave its process running, and the next page of the
      // same site would be put in it and be stuck too.
      if (this.#isStuck) this.contents.forcefullyCrashRenderer();
      this.contents.close();
    }
    this.#stopRetry();
  }

  owns(contents: WebContents): boolean {
    return contents === this.contents || [...this.#popups].some((popup) => popup.webContents === contents);
  }

  /** Processes of the page, of its frames and of its windows. */
  processIds(): number[] {
    return [...new Set(this.#allContents().flatMap((item) => {
      try {
        return item.mainFrame.framesInSubtree.map((frame) => frame.osProcessId);
      } catch {
        return []; // A page that has just crashed has no process.
      }
    }))].filter((pid) => pid > 0);
  }

  /** Hides or shows again the extra windows of the service. */
  cover(covered: boolean): void {
    if (covered && !this.#hidden) {
      this.#hidden = [...this.#popups].filter((popup) => popup.isVisible());
      for (const popup of this.#hidden) popup.hide();
    } else if (!covered && this.#hidden) {
      for (const popup of this.#hidden) if (!popup.isDestroyed()) popup.showInactive();
      this.#hidden = null;
    }
  }

  /** Opens the current page a second time, in a window that can be moved. */
  openCopy(): void {
    const copy = new BrowserWindow({ width: 760, height: 720, autoHideMenuBar: true, webPreferences: this.#preferences() });
    if (usesOwnIdentity(this.service.startUrl)) copy.webContents.setUserAgent(this.#options.ownUserAgent);
    this.#adopt(copy);
    copy.loadURL(this.status.url).catch(() => undefined);
  }

  /** Picture of the page for hibernation, or null when it cannot be taken. */
  async capture(): Promise<string | null> {
    if (this.status.error || this.status.waking) return null;
    const image = await this.contents.capturePage().catch(() => null);
    return image && !image.isEmpty() ? `data:image/jpeg;base64,${image.toJPEG(72).toString('base64')}` : null;
  }

  /** Amount of text in the page. */
  async textLength(): Promise<number> {
    return Number(await this.runBeside('document.body ? document.body.innerText.length : 0') ?? 0);
  }

  /** Tells whether the page shows a progress bar, as many loading screens do. */
  async #hasProgress(): Promise<boolean> {
    return Boolean(await this.runBeside(`[...document.querySelectorAll('progress, [role=progressbar]')].some((bar) => bar.checkVisibility())`));
  }

  /** Tells whether the user is writing something that has not been sent. */
  async hasUnsentText(): Promise<boolean> {
    // Only the field in use counts: many sites have others always filled in.
    const answer = await this.runBeside(`(() => {
      const field = document.activeElement;
      if (!field) return false;
      if (field.isContentEditable) return field.textContent.trim() !== '';
      return ['INPUT', 'TEXTAREA'].includes(field.tagName) && String(field.value).trim() !== '';
    })()`);
    // A page that does not answer may hold some: only the user can close it.
    return answer === undefined || Boolean(answer);
  }

  /** Applies or removes the forced dark colors. */
  async applyDark(): Promise<void> {
    const wanted = this.service.forceDark && nativeTheme.shouldUseDarkColors;
    if (this.#darkKey) await this.contents.removeInsertedCSS(this.#darkKey).catch(() => undefined);
    this.#darkKey = wanted ? await this.contents.insertCSS(DARK_CSS).catch(() => null) : null;
  }

  /**
   * Runs a script of the app beside the page. The site cannot see it.
   *
   * @returns Its result, null after an error, or undefined when the page does not answer.
   */
  async runBeside(code: string): Promise<unknown> {
    const answer = await within(ANSWER_MS, this.contents.executeJavaScriptInIsolatedWorld(PRIVATE_WORLD, [{ code }]).catch(() => null), undefined);
    // While it loads, the script only waits for its turn.
    this.#isStuck = answer === undefined && !this.status.loading;
    return answer;
  }

  #stopRetry(): void {
    clearTimeout(this.#retryTimer);
    this.#isWaiting = this.#gaveUp = false;
  }

  /** @returns Whether a new try will be made. */
  #retryLater(delay: number | null): boolean {
    this.#stopRetry();
    if (delay === null) return false;
    this.#isWaiting = true;
    this.#retryTimer = setTimeout(() => this.#load(this.status.url, true), delay);
    return true;
  }

  /** @param quietly The message stays until the page answers, or it would flicker at each try. */
  #load(url: string, quietly = false): void {
    this.#stopRetry();
    this.#update(quietly ? { loading: true, url } : { error: null, loading: true, url });
    this.#options.ready.then(
      // The failure is already reported by `did-fail-load`.
      () => this.contents.isDestroyed() ? undefined : this.contents.loadURL(url).catch(() => undefined),
      () => this.#update({ error: t('The proxy of this workspace could not be set.'), loading: false }),
    );
  }

  /**
   * Ends the waking state when the page looks complete: loaded, with some text,
   * and the same amount of it for a while, or nearly as much as before. Many sites go on drawing for seconds
   * after the browser says that they are loaded, or show a loading screen of their own.
   */
  async #waitUntilComplete(): Promise<void> {
    const deadline = Date.now() + MAX_WAKE_MS;
    const lengths: number[] = [];
    let hasProgress = false;
    while (Date.now() < deadline && !isComplete(lengths, this.#options.lengthBefore, this.status.loading, hasProgress)) {
      await new Promise((done) => setTimeout(done, 200));
      if (this.contents.isDestroyed()) return;
      if (this.status.error) break;
      // Signed out: the sign-in page must be seen at once.
      if (!this.status.loading && !matchesAny(this.contents.getURL(), this.service.keep)) break;
      lengths.push(await this.textLength());
      hasProgress = await this.#hasProgress();
    }
    this.#update({ waking: false });
  }

  #update(change: Partial<LiveStatus>): void {
    Object.assign(this.status, change);
    this.#options.onChange();
  }

  /** Web pages get no access to Node, to the app or to its bridge. */
  #preferences(): WebPreferences {
    return {
      session: this.#options.session,
      preload: this.#options.preload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      safeDialogs: true,
      disableBlinkFeatures: PASSKEY_FEATURE,
      // Keeps the compiled code of the sites on disk from the first visit.
      // Measured together with less compact code: pages wake up 20% sooner.
      v8CacheOptions: 'bypassHeatCheck',
      // Whether it really works is decided by the session.
      spellcheck: true,
    };
  }

  /** Keeps the status in step with the page. */
  #follow(): void {
    const { contents } = this;
    contents.on('did-start-loading', () => this.#update({ loading: true }));
    contents.on('did-stop-loading', () => {
      this.#update({ loading: false });
      this.#offerIcons();
    });
    contents.on('page-title-updated', (_event, title) => {
      this.#title = title;
      this.#update({ unread: unreadOf(this.#badge, title) });
    });
    contents.on('page-favicon-updated', (_event, declared) => {
      // Not repeated when the next page has the same ones: they are kept.
      this.#declaredIcons = declared;
      this.#offerIcons();
    });
    contents.on('audio-state-changed', (event) => {
      // Listening is a use: the wait before sleeping starts when the sound ends.
      // Without this, the silence between two songs could be enough.
      this.lastUse = Date.now();
      this.#update({ audible: event.audible });
    });
    contents.on('input-event', (_event, input) => {
      // The system also sends movements that nobody made, as when a page is hidden.
      if (['mouseMove', 'mouseEnter', 'mouseLeave'].includes(input.type)) return;
      this.lastUse = Date.now();
      // Not every system reports the focus of a page inside a window.
      if (input.type === 'mouseDown') this.#options.onFocus(true);
      if (input.type === 'rawKeyDown' || input.type === 'keyDown') this.lastTyped = this.lastUse;
    });
    contents.on('dom-ready', () => {
      this.#darkKey = null;
      void this.applyDark();
    });
    contents.on('did-navigate', (_event, url) => {
      this.#usesMedia = false;
      this.#tries = 0;
      // The count belonged to the page before.
      this.#badge = null;
      this.#update({ url, error: null });
      this.#options.onNavigate();
    });
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) this.#update({ url });
    });
    contents.on('did-fail-load', (_event, code, name, url, isMainFrame) => {
      const error = isMainFrame ? describeLoadError(code, name) : null;
      if (!error) return;
      const again = this.#retryLater(retryDelay(code, this.#tries));
      // It would have been tried again, if it had not been done enough.
      this.#gaveUp = !again && retryDelay(code, 0) !== null;
      this.#tries += 1;
      const next = again ? t(BY_ITSELF) : this.#gaveUp ? t('The app has already tried again {count} times: now try by hand.', { count: RETRIES }) : '';
      this.#update({ error: `${error} ${next}`.trim(), loading: false, url });
      this.#options.onNavigate();
    });
    contents.on('render-process-gone', () => {
      this.#crashes = [...this.#crashes, Date.now()].slice(-10);
      // In the background nobody would notice, and its messages would be lost.
      const again = this.#retryLater(crashDelay(this.#crashes, Date.now()));
      this.#update({ error: `${t('The page stopped working.')} ${again ? t(BY_ITSELF) : t('It happens too often: try again by hand.')}`, loading: false, unread: 0, audible: false });
    });
    contents.on('focus', () => this.#options.onFocus(false));
  }

  /**
   * Offers the icons of the page a moment after the last change. The title, with
   * the unread count, and the icons arrive separately and in any order.
   */
  #offerIcons(): void {
    clearTimeout(this.#iconTimer);
    this.#iconTimer = setTimeout(() => {
      if (!this.contents.isDestroyed() && !this.status.loading) this.#options.onIcons(this.#declaredIcons);
    }, 1200);
  }

  /** Applies the link rules to the page and to every window it opens. */
  #guard(contents: WebContents, popup?: BrowserWindow): void {
    const { openExternal } = this.#options;
    addContextMenu(contents, openExternal);

    // Links and scripts that change page. Redirects are left alone: company
    // sign-ins go through sites that cannot be listed in advance.
    contents.on('will-navigate', (event) => {
      const decision = decideNavigation(event.url, contents.getURL(), this.service);
      if (decision === 'stay') return;
      event.preventDefault();
      if (decision === 'external') openExternal(event.url);
      // An empty window that only had to open the browser is no longer useful.
      if (popup && ['', 'about:blank'].includes(contents.getURL())) popup.close();
    });

    contents.setWindowOpenHandler(({ url, disposition }) => {
      const decision = decidePopup(url, contents.getURL(), this.service, disposition);
      if (decision === 'external') openExternal(url);
      if (decision === 'here') contents.loadURL(url).catch(() => undefined);
      // While covered, a new window would show what must stay hidden.
      if (decision !== 'window' || this.#popups.size >= MAX_POPUPS || this.#hidden) return { action: 'deny' };
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { webPreferences: this.#preferences(), autoHideMenuBar: true, minWidth: 320, minHeight: 320 },
      };
    });
    contents.on('did-create-window', (child) => this.#adopt(child));

    // Without this, a page with unsent text would silently refuse to move.
    contents.on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync(this.#options.window, {
        type: 'question', message: t('Leave this page of {name}?', { name: this.service.name }), detail: t('Unsent text may be lost.'),
        buttons: [t('Leave'), t('Stay')], defaultId: 1, cancelId: 1,
      });
      // Here "prevent" means: ignore the refusal of the page.
      if (choice === 0) event.preventDefault();
    });
  }

  /** Follows a window that belongs to the service. */
  #adopt(child: BrowserWindow): void {
    this.#popups.add(child);
    child.on('closed', () => {
      this.#popups.delete(child);
      // It was in use until now: the wait before sleeping starts here.
      this.lastUse = Date.now();
    });
    // These windows have no address bar: the title always starts with the
    // site, so a fake sign-in page cannot hide where it comes from.
    child.on('page-title-updated', (event, title) => {
      event.preventDefault();
      const url = child.webContents.getURL();
      child.setTitle(`${URL.canParse(url) ? new URL(url).host : ''} | ${title}`);
    });
    child.webContents.setAudioMuted(this.contents.isAudioMuted());
    this.#guard(child.webContents, child);
  }

  /** Mutes the page and its windows. */
  mute(muted: boolean): void {
    for (const contents of [this.contents, ...[...this.#popups].map((popup) => popup.webContents)]) {
      if (contents.isAudioMuted() !== muted) contents.setAudioMuted(muted);
    }
  }
}
