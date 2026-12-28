/** Connects configuration, pages and interface. The only owner of the state. */
import { randomUUID } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app, BaseWindow, clipboard, dialog, nativeTheme, net, Notification, powerMonitor, screen, session, shell, systemPreferences,
  type AuthInfo, type BrowserWindow, type Session, type WebContents,
} from 'electron';
import { createBackup, readBackup } from '../core/backup.js';
import { certificateForPage } from '../core/certificates.js';
import { addService, addServices, addWorkspace, moveService, moveWorkspace, parseNewService, removeService, removeWorkspace, updateService, updateWorkspace } from '../core/config.js';
import { hasFavorite, moveFavorite, removeFavorite, toggleFavorite } from '../core/favorites.js';
import { checkForecast, idleAction, shouldCheck, sleepForecast, type CheckFacts, type IdleFacts } from '../core/idle.js';
import { BROWSER_BAR_HEIGHT, pageBounds, TITLE_BAR_HEIGHT, withWidth, type Bounds } from '../core/layout.js';
import { RateLimiter } from '../core/limiter.js';
import { decideNavigation, isSiteOf, matchesAny } from '../core/links.js';
import { attributeMemory, chooseToSleep } from '../core/memory.js';
import { language, loadLanguage, resolveLanguage, t } from '../core/i18n.js';
import type { AppState, Command, Config, Favorite, Forecast, LoginRequest, MemoryReport, NotificationRecord, Result, Service } from '../core/model.js';
import { allowsUnread, decideNotification, isQuiet } from '../core/notifications.js';
import { isPageToSave, mayUpdate, pageKey, readOfflineRule, typedAddress, type OfflinePreview } from '../core/offline.js';
import { makePalette } from '../core/palettes.js';
import { readPower, savingFor, sleepTimes, type PowerState, type Saving } from '../core/power.js';
import { toProxyConfig, type ProxyConfig } from '../core/proxy.js';
import { isRecord } from '../core/read.js';
import { isInsideHours } from '../core/schedule.js';
import { parseSettings } from '../core/settings.js';
import { closeSplit, isOnScreen, openBeside, paneBounds, RATIO_MAX, RATIO_MIN, show, type Side } from '../core/split.js';
import { saveConfig } from '../core/store.js';
import { cleanUserAgent, usesOwnIdentity } from '../core/user-agent.js';
import { within } from '../core/wait.js';
import { checkCertificate } from './certificate-check.js';
import { Downloads } from './downloads.js';
import { Icons } from './icons.js';
import { readOpenAtLogin, setOpenAtLogin } from './login-item.js';
import { EMPTY, MiniBrowser } from './mini-browser.js';
import { Offline } from './offline.js';
import { PinStore } from './pin-store.js';
import { ServiceView } from './service-view.js';
import { measureProcesses, usesGpu } from './usage.js';
import { applyProxy, applySpellcheck, createWorkspaceSession, type WorkspaceSession } from './workspace-session.js';

/** A site is not checked again by itself before this time. */
const CHECK_EVERY_MS = 30 * 60_000;
/** Time given to a sleeping service to receive its news, once it is loaded. */
const NEWS_MS = 15_000;
/** After the start, before the services used the last time open out of sight. */
const START_MS = 5_000;
/** How long a service got ready in advance waits for the click. */
const PREPARE_MS = 15_000;
/** The network needs a moment after the computer wakes up. */
const AFTER_RESUME_MS = 3_000;
const MAX_NOTIFICATIONS = 200;
const PAGE_PRELOAD = join(dirname(fileURLToPath(import.meta.url)), 'page-preload.cjs');

/** Unread count sent by a site: only a sensible number is believed. */
const readCount = (value: unknown): number =>
  typeof value === 'number' && value > 0 ? Math.min(99_999, Math.floor(value)) : 0;

interface PendingLogin { request: LoginRequest; key: string; answer: (user?: string, password?: string) => void }

/** Session of the offline pages that use no sign-in. No workspace has this name: theirs are random. */
const VISITOR = 'offline-visitor';

export class Desk {
  #config: Config;
  #panelOpen = false;
  /** The small browser: open without a page, with one, or closed. */
  #browser: MiniBrowser | 'empty' | null = null;
  #openAtLogin = readOpenAtLogin();
  #wasOnline = true;
  #resting: string[] = [];
  /** Last change of what is on the screen. */
  #shownAt = 0;
  /** Services with "Always awake" that are closed only because of the app: they must open again. */
  readonly #owed: Set<string>;
  /** Services used before the restart: each opens once, then sleeps as usual. */
  readonly #toStart: Set<string>;
  #wasQuiet = false;
  #saveFailed = false;
  #publishing = false;
  #privacy = false;
  #locked: boolean;
  #heldBack = 0;
  #memory: MemoryReport | null = null;
  #find: AppState['find'] = null;
  #findText = '';
  #findRepeated = false;
  #notifications: NotificationRecord[] = [];
  /** Notifications on the screen. */
  readonly #onScreen = new Set<Notification>();
  #refused = false;
  #lastNotification = 0;
  /** Pages left a moment ago: they stay visible, under the new one, for their picture. */
  readonly #leaving = new Set<string>();
  #logins: PendingLogin[] = [];
  #lastLogin = 0;
  readonly #credentials = new Map<string, { user: string; password: string }>();
  readonly #views = new Map<string, ServiceView>();
  readonly #windows = new Map<string, BaseWindow>();
  readonly #sessions = new Map<string, WorkspaceSession>();
  /** Last picture and address of each service. In memory only, never on disk. */
  readonly #lastViews = new Map<string, { image: string | null; url: string; length: number }>();
  /** Sleeping services, with the time of their last check and their unread count. */
  readonly #hibernated = new Map<string, { at: number; unread: number }>();
  /** Service woken up for a moment, only to look for news. One at a time. */
  #checking: string | null = null;
  /** Last answer of the browser about the battery. */
  #battery: { charging: boolean; level: number } | null = null;
  #power: PowerState = { onBattery: false, level: null };
  #saving: Saving = 'normal';
  /** Services on the screen, asleep because the window was hidden: they wake up with it. */
  readonly #asleepWithWindow = new Set<string>();
  #limitTimer: NodeJS.Timeout | undefined;
  /** The page out of sight is only getting ready for a click, not looking for news. */
  #isPreparing = false;
  readonly #icons: Icons;
  readonly #fetchingIcons = new Set<string>();
  readonly #checkedAt = new Map<string, number>();
  readonly #downloads = new Downloads(() => this.#publish());
  readonly #pin: PinStore;
  readonly offline: Offline;
  /** Last click or key in the app, or its return to the front. */
  #lastInput = Date.now();
  /** Window before it was fitted to an offline page, and its width since then. */
  #fitted: { before: Bounds; wasMaximized: boolean; width: number } | null = null;
  readonly #ownUserAgent = app.userAgentFallback;
  readonly #userAgent = cleanUserAgent(app.userAgentFallback);
  /** Ten links in ten seconds: more than a person, less than a broken page. */
  readonly #externalLimit = new RateLimiter(10, 10_000);
  readonly #notificationLimit = new RateLimiter(20, 10_000);
  readonly #timers: NodeJS.Timeout[];

  /** Called when the menus must show another state. */
  onMenuChange: () => void = () => undefined;

  constructor(private readonly window: BrowserWindow, private readonly configPath: string, config: Config) {
    this.#config = config;
    this.#pin = new PinStore(join(dirname(configPath), 'pin.json'));
    this.#icons = new Icons(join(dirname(configPath), 'icons'));
    this.#icons.clean(config.services.map((item) => item.id));
    this.offline = new Offline(join(dirname(configPath), 'offline'), {
      rules: () => this.#config.offline,
      settings: () => this.#config.settings.offline,
      open: (rule) => this.#identity(rule.serviceId),
      mayUpdate: () => mayUpdate({
        now: Date.now(), lastInput: this.#lastInput, isPlaying: [...this.#views.values()].some((page) => page.isPlaying),
        onBattery: this.#power.onBattery, isLow: this.#saving === 'low',
      }, this.#config.settings.offline),
      lastInput: () => this.#lastInput,
      onSaved: (ruleId, urls) => {
        if (urls.length > 0) this.#changeRule(ruleId, (rule) => ({ ...rule, extra: rule.extra.filter((url) => !urls.includes(url)) }));
      },
      onChange: this.#publish,
    });
    this.#noteUse(window.webContents);
    window.on('focus', () => this.#used());
    // Services used before the restart are asleep until their turn to open.
    for (const service of config.services) if (service.used) this.#hibernated.set(service.id, { at: 0, unread: 0 });
    this.#toStart = new Set(this.#hibernated.keys());
    this.#owed = new Set(config.services.filter((service) => service.awakeOnBattery && service.used).map((service) => service.id));
    this.#resting = this.#readResting();
    // With a PIN the app always starts locked.
    this.#locked = this.#pin.exists;
    nativeTheme.themeSource = this.#themeSource();
    this.#paintFrame();
    nativeTheme.on('updated', () => { this.#paintFrame(); for (const page of this.#views.values()) void page.applyDark(); });
    window.on('resize', () => this.#layout());
    powerMonitor.on('lock-screen', () => { if (this.#config.settings.lockAfter > 0) this.lock(); });
    powerMonitor.on('resume', () => setTimeout(() => this.#retryAll(), AFTER_RESUME_MS));
    // Linux gives no such warning: there the timer below is enough.
    if (process.platform !== 'linux') {
      powerMonitor.on('on-ac', () => this.updatePower());
      powerMonitor.on('on-battery', () => this.updatePower());
    }
    for (const name of ['show', 'restore'] as const) window.on(name as 'show', () => this.#wakeWithWindow());
    this.updatePower();
    this.#timers = [
      setInterval(() => { this.updatePower(); void this.#checkIdle(); this.offline.tick(); }, 30_000),
      setInterval(() => { this.#checkLock(); this.#checkQuiet(); this.#checkNetwork(); }, 5_000),
      setInterval(() => { this.#checkResting(); void this.#openOwed().then(() => this.#checkSleeping()); }, 60_000),
      // Measuring costs something too: it is done often only while its panel is open.
      setInterval(() => { if (this.#views.size > 1 || this.window.isFocused()) void this.measure().then(() => this.#respectLimit()); }, 90_000),
      setTimeout(() => void this.measure(), 8_000),
      // The service on the screen comes first.
      setTimeout(() => void this.#openOwed(), START_MS),
    ];
  }

  // ---- State ---------------------------------------------------------------

  get privacy(): boolean { return this.#privacy; }
  get locked(): boolean { return this.#locked; }
  get hasPin(): boolean { return this.#pin.exists; }
  get quiet(): boolean { return isQuiet(this.#config.settings, Date.now()); }
  get workspaces(): Config['workspaces'] { return this.#config.workspaces; }
  get settings(): Config['settings'] { return this.#config.settings; }
  get services(): readonly Service[] { return this.#config.services; }
  /** Nothing of the services may be seen. */
  get covered(): boolean { return this.#privacy || this.#locked; }

  state(): AppState {
    const status: AppState['status'] = {};
    for (const service of this.#config.services) {
      const page = this.#views.get(service.id);
      const checking = this.#checking === service.id && !this.#isPreparing;
      const preparing = this.#checking === service.id && this.#isPreparing;
      const asleep = this.#hibernated.get(service.id);
      const log = this.#sessions.get(service.workspaceId)?.certificates;
      const certificate = page && log ? certificateForPage(page.status.url, log) : null;
      status[service.id] = {
        ...(page?.status ?? { loading: false, unread: 0, url: service.startUrl, error: null, audible: false, waking: false }),
        ...(checking || preparing ? { waking: false, loading: false, error: null } : {}),
        // While asleep, what counts is what was found at the last check.
        unread: Math.max(page?.status.unread ?? 0, asleep?.unread ?? 0),
        opened: page !== undefined && !checking && !preparing,
        hibernated: asleep !== undefined,
        checking,
        icon: this.#icons.address(service),
        detached: this.#windows.has(service.id),
        certificate,
        otherLocalHosts: log?.otherLocalHosts(certificate?.host ?? '') ?? [],
      };
    }
    const base: AppState = {
      platform: process.platform, language: language(),
      config: this.#config, status,
      privacy: this.#privacy, heldBack: this.#heldBack, locked: this.#locked, hasPin: this.#pin.exists,
      touchId: process.platform === 'darwin' && systemPreferences.canPromptTouchID(),
      downloads: this.#downloads.list(), notifications: this.#notifications, memory: this.#memory,
      quiet: this.quiet, resting: this.#resting, openAtLogin: this.#openAtLogin, notificationsRefused: this.#refused,
      power: { ...this.#power, saving: this.#saving },
      login: this.#logins[0]?.request ?? null, find: this.#find, offline: this.offline.state(),
      browser: this.#browser === 'empty' ? EMPTY : this.#browser?.state ?? null,
      dictionaries: process.platform === 'darwin' ? [] : session.defaultSession.availableSpellCheckerLanguages,
    };
    if (!this.#locked) return base;
    // While locked the interface does not even receive what it must not show.
    const { settings } = this.#config;
    return {
      ...base, status: {}, downloads: [], notifications: [], memory: null, login: null, find: null, resting: [], browser: null, offline: { editions: {}, bytes: 0, run: null, problems: {}, late: [] },
      config: { ...this.#config, workspaces: [], services: [], activeServiceId: null, split: null, favorites: [], offline: [], settings: { ...settings, filter: { ...settings.filter, rules: [] } } },
    };
  }

  /** Sends the state to the interface, once for many changes close together. */
  readonly #publish = (): void => {
    if (this.#publishing) return;
    this.#publishing = true;
    // A page that loads changes dozens of times in a second.
    setTimeout(() => {
      this.#publishing = false;
      if (this.window.isDestroyed()) return;
      this.#layout();
      this.#applySound();
      const state = this.state();
      this.window.webContents.send('state', state);
      // The app icon shows the total, where the system supports it.
      const unread = Object.values(state.status).reduce((total, item) => total + item.unread, 0);
      app.setBadgeCount(this.covered ? 0 : unread);
    }, 40);
  };

  /** Asks the interface to open one of its panels. */
  command(command: Command): void {
    if (this.covered) return;
    this.show();
    this.window.webContents.focus();
    this.window.webContents.send('command', command);
  }

  show(): void {
    if (this.window.isMinimized()) this.window.restore();
    this.window.show();
  }

  #apply(config: Config): void {
    if (config === this.#config) return;
    this.#config = config;
    this.#save();
    this.#publish();
    this.onMenuChange();
  }

  #save(): void {
    try {
      saveConfig(this.configPath, this.#config);
      this.#saveFailed = false;
    } catch (error) {
      // Told once: a full disk must not open a dialog at every click.
      if (!this.#saveFailed) dialog.showErrorBox(t('Settings not saved'), String(error));
      this.#saveFailed = true;
    }
  }

  #service(id: unknown): Service | undefined {
    return this.#config.services.find((item) => item.id === id);
  }

  // ---- Pages ---------------------------------------------------------------

  /** Opens what was on the screen, then what must stay awake. Called when the interface is ready. */
  start(): void {
    if (this.#config.settings.startWith === 'home') this.#apply({ ...this.#config, activeServiceId: null, split: null });
    const { activeServiceId, split } = this.#config;
    for (const id of split ? [split.left, split.right] : []) {
      const service = this.#service(id);
      if (service && id !== activeServiceId) this.#open(service);
    }
    if (activeServiceId) this.select(activeServiceId);
    // The one on the screen comes first.
    setTimeout(() => void this.#openOwed(), 3_000);
  }

  /** Leaves the services, which go on under their usual rules, and shows the Home page. */
  goHome(): void {
    this.#closeBrowser();
    if (this.covered || !this.#config.activeServiceId) return;
    for (const id of this.#views.keys()) if (this.isOnScreen(id)) void this.#leave(id);
    this.stopFind();
    this.#shownAt = Date.now();
    this.#apply({ ...this.#config, activeServiceId: null, split: null });
    this.window.webContents.focus();
  }

  // ---- Offline reading ------------------------------------------------------------

  /** Notices that somebody uses the app. */
  #noteUse(contents: WebContents): void {
    // The system also sends movements that nobody made.
    contents.on('input-event', (_event, input) => { if (!['mouseMove', 'mouseEnter', 'mouseLeave'].includes(input.type)) this.#used(); });
  }

  #used(): void {
    this.#lastInput = Date.now();
    this.offline.giveWay();
  }

  #changeRule(ruleId: string, change: (rule: Config['offline'][number]) => Config['offline'][number]): void {
    this.#apply({ ...this.#config, offline: this.#config.offline.map((rule) => (rule.id === ruleId ? change(rule) : rule)) });
  }

  /** The session where the pages of a rule are opened, and the name with which they are asked for. */
  async #identity(serviceId: string): Promise<{ session: Session; userAgent: string | null }> {
    const service = this.#service(serviceId);
    if (!service && serviceId !== '') throw new Error('Unknown service');
    const own = this.#session(service?.workspaceId ?? VISITOR);
    await own.ready;
    return { session: own.session, userAgent: service && usesOwnIdentity(service.startUrl) ? this.#ownUserAgent : null };
  }

  /**
   * Opens an address in the small browser. Its session is its own: what is
   * signed in there has nothing to do with the workspaces.
   */
  async browse(address: unknown): Promise<void> {
    if (typeof address !== 'string' || this.covered) return;
    const url = typedAddress(address);
    if (!url) {
      if (address === '' && !this.#browser) { this.#browser = 'empty'; this.#layout(); this.#publish(); }
      return;
    }
    if (this.#browser instanceof MiniBrowser) return this.#browser.open(url);
    this.#browser = 'empty';
    this.#layout();
    const { session: own } = await this.#identity('');
    // Closed, or replaced by another request, in the meantime.
    if (this.#browser !== 'empty' || this.covered || this.window.isDestroyed()) return;
    const page = this.#browser = new MiniBrowser(own, () => { this.#layout(); this.#publish(); });
    this.#noteUse(page.contents);
    this.window.contentView.addChildView(page.view);
    page.open(url);
    this.#layout();
    this.#publish();
  }

  /** Asks, then makes the small browser as new. The page that is open is opened again. */
  async resetBrowser(): Promise<void> {
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: t('Reset the small browser?'),
      detail: t('Its cookies, sign-ins, answers about privacy and cache are deleted. The workspaces and the offline copies stay.'),
      buttons: [t('Reset'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return;
    const { run } = this.offline.state();
    // An update that goes on would write new cookies at once.
    if (run && this.offlineRule(run.ruleId)?.serviceId === '') this.offline.stop();
    const url = this.#browser instanceof MiniBrowser ? this.#browser.state.url : null;
    this.#closeBrowser();
    await this.#clearWorkspace(VISITOR);
    if (url) await this.browse(url);
  }

  browserGo(where: unknown): void {
    if (where === 'close') this.#closeBrowser();
    else if (this.#browser instanceof MiniBrowser && (where === 'back' || where === 'forward' || where === 'reload')) this.#browser.go(where);
  }

  #dropBrowser(page: MiniBrowser): void {
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(page.view);
    page.close();
  }

  #closeBrowser(): void {
    const old = this.#browser;
    if (!old) return;
    this.#browser = null;
    if (old instanceof MiniBrowser) this.#dropBrowser(old);
    this.#layout();
    this.#publish();
  }

  offlineRule(ruleId: string): Config['offline'][number] | undefined {
    return this.#config.offline.find((rule) => rule.id === ruleId);
  }

  /** The sign-in of a service that exists, or none at all. */
  #mayOpen(rule: Config['offline'][number]): boolean {
    return rule.serviceId === '' || this.#service(rule.serviceId) !== undefined;
  }

  saveOfflineRule(value: unknown): Result {
    const rule = readOfflineRule(value);
    if (!rule || !this.#mayOpen(rule)) return { ok: false, error: t('Check the name and the address of the first page.') };
    const { offline } = this.#config;
    if (offline.some((item) => item.id === rule.id)) this.#changeRule(rule.id, (old) => ({ ...rule, serviceId: old.serviceId, extra: old.extra }));
    else if (offline.length >= 100) return { ok: false, error: t('There are too many. Remove one first.') };
    else this.#apply({ ...this.#config, offline: [...offline, rule] });
    void this.offline.refresh();
    return { ok: true };
  }

  async removeOfflineRule(ruleId: string): Promise<void> {
    const rule = this.#config.offline.find((item) => item.id === ruleId);
    if (!rule) return;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: t('Remove {name} from offline reading?', { name: rule.name }), detail: t('Its copies are deleted, also the pages that you keep.'),
      buttons: [t('Remove'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return;
    this.#apply({ ...this.#config, offline: this.#config.offline.filter((item) => item.id !== ruleId) });
    await this.offline.forget(ruleId);
  }

  async emptyOffline(): Promise<void> {
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning', message: t('Delete all the offline copies?'),
      detail: [t('The choices stay: the copies come back with the next update.'), this.offline.hasPinned && t('Also the pages that you keep are deleted.')].filter(Boolean).join(' '),
      buttons: [t('Delete'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response === 0) await this.offline.empty();
  }

  async previewOffline(value: unknown): Promise<OfflinePreview> {
    const rule = readOfflineRule(value);
    if (!rule || !this.#mayOpen(rule)) return { error: t('Check the name and the address of the first page.'), links: 0, pictures: [] };
    return this.offline.preview(rule);
  }

  askOffline(ruleId: unknown, url: unknown): void {
    if (typeof ruleId !== 'string' || typeof url !== 'string') return;
    this.#changeRule(ruleId, (rule) => !isPageToSave(url, rule.url) ? rule : readOfflineRule({ ...rule, extra: [...rule.extra.filter((item) => pageKey(item) !== pageKey(url)), url].slice(-50) }) ?? rule);
  }

  openOnline(ruleId: unknown, url: unknown): void {
    const rule = typeof ruleId === 'string' ? this.offlineRule(ruleId) : undefined;
    if (!rule || typeof url !== 'string' || this.covered) return;
    const service = this.#service(rule.serviceId);
    // Here, where the copies are made: a question about privacy is answered for them too.
    if (!service) return void this.browse(url);
    if (!matchesAny(url, service.keep)) return this.#openExternal(url);
    this.select(service.id);
    this.#views.get(service.id)?.open(url);
  }

  /**
   * Makes the window as wide as an offline page needs, so it is read as it was
   * saved. Then it goes back, unless the user has changed it in the meantime.
   */
  async fitWindow(width: unknown): Promise<void> {
    const { window } = this;
    if (width === null) {
      void this.#freePictures();
      const fitted = this.#fitted;
      this.#fitted = null;
      if (!fitted || window.isMaximized() || window.isFullScreen() || window.getBounds().width !== fitted.width) return;
      window.setBounds(fitted.before);
      if (fitted.wasMaximized) window.maximize();
      return;
    }
    if (typeof width !== 'number' || !Number.isFinite(width) || width < 300 || width > 5_000) return;
    // On some systems the window leaves the whole screen little by little.
    const leave = (name: 'leave-full-screen' | 'unmaximize', go: () => void): Promise<unknown> =>
      within(1_500, new Promise<void>((done) => { window.once(name as 'unmaximize', () => done()); go(); }), null);
    const wasMaximized = window.isMaximized();
    if (window.isFullScreen()) await leave('leave-full-screen', () => window.setFullScreen(false));
    if (window.isMaximized()) await leave('unmaximize', () => window.unmaximize());
    if (window.isDestroyed()) return;
    const bounds = window.getBounds();
    const frame = bounds.width - window.getContentSize()[0]!;
    window.setBounds(withWidth(bounds, width + frame, screen.getDisplayMatching(bounds).workArea));
    this.#fitted = { before: this.#fitted?.before ?? bounds, wasMaximized: this.#fitted?.wasMaximized ?? wasMaximized, width: window.getBounds().width };
  }

  /**
   * After an offline page is closed the browser keeps its pictures, hundreds of
   * MB, until the computer is short of memory. This tells it that it is.
   */
  async #freePictures(): Promise<void> {
    const { debugger: channel } = this.window.webContents;
    if (channel.isAttached()) return;
    try {
      channel.attach();
      // The first level empties the pictures, the second also what held them.
      for (const level of ['moderate', 'critical']) await within(2_000, channel.sendCommand('Memory.simulatePressureNotification', { level }), null);
    } catch {
      // Only memory that goes back later.
    } finally {
      if (!this.window.isDestroyed() && channel.isAttached()) channel.detach();
    }
  }

  /** Reads a picture of a copy for the interface. Nothing while the app is covered. */
  async readOffline(address: string): Promise<Buffer | null> {
    return this.covered ? null : this.offline.read(address);
  }

  /** What the interface needs to propose a new copy of the page of a service. */
  offlineCommand(serviceId: string): void {
    const service = this.#service(serviceId);
    if (!service) return;
    const page = this.#views.get(serviceId);
    this.command({ name: 'offline', serviceId, url: page?.status.url ?? service.startUrl, title: page?.contents.getTitle().replace(/^\s*\(\d+\+?\)\s*/, '').slice(0, 100) || service.name });
  }

  // ---- Favorites -----------------------------------------------------------------

  get favorites(): readonly Favorite[] { return this.#config.favorites; }
  /** The two services on the screen, in the form of a favorite. */
  get pair(): Favorite | null {
    const { split } = this.#config;
    return split && { left: split.left, right: split.right };
  }
  isFavorite(favorite: Favorite): boolean { return hasFavorite(this.#config, favorite); }
  toggleFavorite(favorite: Favorite): void { this.#apply(toggleFavorite(this.#config, favorite)); }
  moveFavorite(index: number, by: -1 | 1): void { this.#apply(moveFavorite(this.#config, index, by)); }
  removeFavorite(index: number): void { this.#apply(removeFavorite(this.#config, index)); }

  addFavorite(serviceId: string): void {
    const favorite = { left: serviceId, right: null };
    if (this.#service(serviceId) && !this.isFavorite(favorite)) this.toggleFavorite(favorite);
  }

  openFavorite(index: unknown): void {
    const favorite = typeof index === 'number' ? this.#config.favorites[index] : undefined;
    if (!favorite || this.covered) return;
    this.#show({ ...this.#config, activeServiceId: favorite.left, split: null }, favorite.left);
    if (favorite.right) this.openBeside(favorite.right, 'right');
  }

  isOnScreen(serviceId: string): boolean { return isOnScreen(this.#config, serviceId); }
  /** Whether a service can be opened on this side: not alone, and not already there. */
  canOpenAt(serviceId: string, side: Side): boolean {
    const { split, activeServiceId } = this.#config;
    return split ? split[side] !== serviceId : activeServiceId !== null && activeServiceId !== serviceId;
  }

  get isSplit(): boolean { return this.#config.split !== null; }

  /** Opens a service beside the one in use, on the side chosen by the user. */
  openBeside(serviceId: string, side?: Side): void {
    if (!this.#service(serviceId) || this.covered) return;
    const next = openBeside(this.#config, serviceId, side);
    if (next !== this.#config) this.#show(next, serviceId);
  }

  closeSplit(): void {
    const { activeServiceId } = this.#config;
    if (this.#config.split && activeServiceId) this.#show(closeSplit(this.#config), activeServiceId);
  }

  resizeSplit(ratio: unknown): void {
    const { split } = this.#config;
    if (!split || typeof ratio !== 'number' || Number.isNaN(ratio)) return;
    this.#apply({ ...this.#config, split: { ...split, ratio: Math.min(RATIO_MAX, Math.max(RATIO_MIN, ratio)) } });
  }

  select(serviceId: string): void {
    if (this.#service(serviceId)) this.#show(show(this.#config, serviceId), serviceId);
  }

  /** Applies a change of what is on the screen. The service becomes the one in use. */
  #show(next: Config, serviceId: string): void {
    const service = this.#service(serviceId)!;
    this.#closeBrowser();
    this.#shownAt = Date.now();
    for (const id of this.#views.keys()) if (this.isOnScreen(id) && !isOnScreen(next, id)) void this.#leave(id);
    if (serviceId !== this.#config.activeServiceId) this.stopFind();
    const isNew = !this.#views.has(serviceId) || this.#checking === serviceId;
    // Being checked at this very moment: it simply stays open.
    if (this.#checking === serviceId) this.#keepOpen(serviceId);
    // The page is created at the first click: unused services cost no memory.
    if (!this.#views.has(serviceId)) this.#open(service);
    this.#views.get(serviceId)!.touch();
    this.#apply({
      ...this.#config, activeServiceId: serviceId, split: next.split,
      services: service.used ? this.#config.services : this.#config.services.map((item) => (item === service ? { ...item, used: true } : item)),
    });
    this.#windows.get(serviceId)?.focus();
    // Pages never take the keyboard by themselves: see `focusOnNavigation`.
    if (isNew && !this.covered && !this.#panelOpen) this.#views.get(serviceId)?.contents.focus();
    this.#publish();
    void this.#autoCheck(serviceId);
  }

  /** Takes a picture of the page before hiding it: a hidden page has none. */
  async #leave(serviceId: string): Promise<void> {
    const page = this.#views.get(serviceId);
    if (!page || this.covered || this.#windows.has(serviceId)) return;
    // Reading is a use too, and leaves no other trace: the wait starts now.
    page.lastUse = Date.now();
    this.#leaving.add(serviceId);
    await within(400, this.#picture(serviceId, page), undefined);
    this.#leaving.delete(serviceId);
    this.#layout();
  }

  async #picture(serviceId: string, page: ServiceView): Promise<void> {
    const image = await page.capture();
    if (image) this.#lastViews.set(serviceId, { image, url: page.status.url, length: await page.textLength() });
  }

  /** Opens the service at a position of the bar, counting from 0. */
  selectAt(index: number): void {
    const ordered = this.#config.workspaces.flatMap((workspace) =>
      this.#config.services.filter((service) => service.workspaceId === workspace.id));
    const service = ordered[index];
    if (service && !this.covered) this.select(service.id);
  }

  #open(service: Service, checking = false): ServiceView {
    const own = this.#session(service.workspaceId);
    // Without a last view there is nothing to show while it wakes up.
    const waking = checking || (this.#hibernated.has(service.id) && this.#lastViews.has(service.id));
    if (!checking) this.#hibernated.delete(service.id);
    // After hibernation the service comes back where it was, if still allowed.
    const last = waking ? this.#lastViews.get(service.id)?.url : undefined;
    const page = new ServiceView({
      service, waking,
      lengthBefore: this.#lastViews.get(service.id)?.length ?? 0,
      url: last && matchesAny(last, service.keep) ? last : service.startUrl,
      session: own.session,
      ready: own.ready,
      ownUserAgent: this.#ownUserAgent,
      preload: PAGE_PRELOAD,
      window: this.window,
      openExternal: (url) => this.#openExternal(url),
      onChange: this.#publish,
      onNavigate: () => void this.#autoCheck(service.id),
      onFocus: (byClick) => {
        // In split view a click in a page makes it the one in use. A page that
        // has just opened can take the focus by itself: that does not count.
        if (!byClick && Date.now() - this.#shownAt < 2_000) return;
        if (this.isSplit && this.isOnScreen(service.id) && service.id !== this.#config.activeServiceId
          && !this.covered && !this.#panelOpen && !this.#browser && !this.#windows.has(service.id)) this.select(service.id);
      },
      onIcons: (declared) => void this.#updateIcon(service.id, declared),
    });
    this.#noteUse(page.contents);
    page.contents.on('found-in-page', (_event, result) => {
      if (!this.#find) return;
      // The first search in a new page can end before its text is ready:
      // nothing found is believed only the second time.
      if (result.finalUpdate && result.matches === 0 && !this.#findRepeated) {
        this.#findRepeated = true;
        setTimeout(() => { if (this.#find && !page.contents.isDestroyed()) page.contents.findInPage(this.#findText, { findNext: true }); }, 150);
        return;
      }
      this.#find = { matches: result.matches, current: result.activeMatchOrdinal };
      this.#publish();
    });
    this.#views.set(service.id, page);
    // A page being checked goes below the one in use.
    this.window.contentView.addChildView(page.view, checking ? 0 : undefined);
    return page;
  }

  #session(workspaceId: string): WorkspaceSession {
    let own = this.#sessions.get(workspaceId);
    if (!own) {
      const services = (): Service[] => this.#config.services.filter((item) => item.workspaceId === workspaceId);
      own = createWorkspaceSession({
        workspaceId, services,
        userAgent: this.#userAgent,
        ownUserAgent: this.#ownUserAgent,
        window: this.window,
        proxy: this.#proxy(workspaceId),
        spellcheck: this.#config.settings.spellcheck,
        onCertificate: this.#publish,
        onDownload: (item) => this.#downloads.add(item, this.#config.settings.askDownload),
        onMedia: (contents) => this.#owner(contents)?.noteMedia(),
        onWorker: (scope, channel, data, reply) => {
          // Pages of the same site share the worker: the one that is open is the one to show.
          const sharing = services().filter((item) => isSiteOf(scope, item.keep));
          const service = sharing.find((item) => this.#views.has(item.id)) ?? sharing[0];
          if (!service) return;
          if (channel === 'page-badge') this.#views.get(service.id)?.setBadge(readCount(data));
          else this.#receive(service, data, reply);
        },
        allowsUnread: (contents, origin) => {
          // Windows of a service would repeat what its page already shows.
          const page = contents ? this.#owner(contents) : undefined;
          if (page && page.contents !== contents) return false;
          return services().filter((service) => isSiteOf(origin, service.keep))
            .every((service) => allowsUnread({ service, ...this.#workspace(service), settings: this.#config.settings, privacy: this.#privacy, locked: this.#locked, now: new Date() }));
        },
      });
      this.#sessions.set(workspaceId, own);
    }
    return own;
  }

  #proxy(workspaceId: string): ProxyConfig {
    // It belongs to no workspace: it goes out as the other programs of the computer do.
    if (workspaceId === VISITOR) return { mode: 'system' };
    const workspace = this.#config.workspaces.find((item) => item.id === workspaceId);
    // The settings have been checked: null here is a mistake of the app, and
    // going out without the chosen proxy would be the worst answer.
    const proxy = workspace && toProxyConfig(workspace.proxy);
    if (!proxy) throw new Error('Unknown proxy');
    return proxy;
  }

  #owner(contents: WebContents): ServiceView | undefined {
    return [...this.#views.values()].find((page) => page.owns(contents));
  }

  /** Shows the active page and hides the others. */
  #layout(): void {
    if (this.window.isDestroyed()) return;
    const [width = 0, height = 0] = this.window.getContentSize();
    const area = pageBounds(width, height, this.#config.settings.bar);
    const { split, activeServiceId } = this.#config;
    const panes = split && paneBounds(area, split.ratio);
    /** A page being left keeps the place of the one that replaces it. */
    const placeOf = (id: string): Bounds => {
      if (!split || !panes) return area;
      return (id === split.left || (id !== split.right && activeServiceId === split.left)) ? panes[0] : panes[1];
    };
    const { covered } = this;
    if (this.#browser instanceof MiniBrowser) {
      this.#browser.view.setBounds({ ...area, y: area.y + BROWSER_BAR_HEIGHT, height: Math.max(0, area.height - BROWSER_BAR_HEIGHT) });
      // Under it there is the reason, when it could not be opened.
      this.#browser.view.setVisible(!covered && !this.#panelOpen && this.#browser.state.error === null);
    }
    for (const [id, page] of this.#views) {
      page.cover(covered);
      const own = this.#windows.get(id);
      if (own) {
        const [ownWidth = 0, ownHeight = 0] = own.getContentSize();
        page.view.setBounds({ x: 0, y: 0, width: ownWidth, height: ownHeight });
        page.view.setVisible(!covered);
        continue;
      }
      // Pages are drawn above the interface, so dialogs and messages of the
      // interface can be seen only while the page is hidden.
      const bounds = placeOf(id);
      const active = this.isOnScreen(id);
      const checking = id === this.#checking;
      const visible = !covered && (checking || (!this.#panelOpen && !this.#browser && ((active && page.status.error === null) || this.#leaving.has(id))));
      // A page that wakes up leaves only one pixel in the corner of the window.
      // Completely outside, the browser would treat it as hidden and give it no
      // size, and many sites draw nothing until they are seen. Meanwhile the
      // interface shows the last view.
      const aside = { ...bounds, x: width - 1, y: height - 1 };
      page.view.setBounds(page.status.waking || checking ? aside : bounds);
      page.view.setVisible(visible);
      // Only while the old page is still there: each call redraws the window.
      if (visible && id === activeServiceId && this.#leaving.size > 0) this.window.contentView.addChildView(page.view);
    }
  }

  /** The page that menus and shortcuts act on. */
  get active(): ServiceView | undefined {
    if (this.covered) return undefined;
    const focused = [...this.#windows].find(([, own]) => own.isFocused())?.[0];
    return this.#views.get(focused ?? this.#config.activeServiceId ?? '');
  }

  /** What the shortcut reloads: the small browser covers the services. */
  reload(): void {
    if (this.#browser) this.browserGo('reload');
    else this.active?.reload();
  }

  /** Copies the address of a service, or of the one in use. */
  copyAddress(serviceId?: string): void {
    const page = serviceId ? this.#views.get(serviceId) : this.active;
    if (page && !this.covered) void clipboard.writeText(page.status.url);
  }

  setPanelOpen(open: boolean): void {
    this.#panelOpen = open;
    this.#layout();
    if (!open && this.#browser) { if (this.#browser instanceof MiniBrowser) this.#browser.contents.focus(); return; }
    // Keyboard shortcuts of dialogs must reach the interface, not the page.
    if (open) this.window.webContents.focus();
    else this.active?.contents.focus();
  }

  openInBrowser(serviceId: string): void {
    const page = this.#views.get(serviceId);
    if (page) this.#openExternal(page.status.url);
  }

  #openExternal(url: string): void {
    // Checked again here, because this is the only door to the computer.
    if (decideNavigation(url, '', { keep: [], auth: [] }) !== 'external') return;
    if (this.#externalLimit.take()) shell.openExternal(url).catch(() => undefined);
  }

  // ---- Separate windows ----------------------------------------------------

  /** Moves the page of a service to a window of its own. */
  detach(serviceId: string): void {
    const service = this.#service(serviceId);
    if (!service || this.covered || this.#windows.has(serviceId)) return;
    if (!this.#views.has(serviceId)) this.select(serviceId);
    const page = this.#views.get(serviceId)!;
    const own = new BaseWindow({ width: 900, height: 720, minWidth: 360, minHeight: 320, title: service.name, autoHideMenuBar: true });
    this.#windows.set(serviceId, own);
    this.window.contentView.removeChildView(page.view);
    own.contentView.addChildView(page.view);
    own.on('resize', () => this.#layout());
    own.on('close', () => this.#comeBack(serviceId, own));
    this.#publish();
  }

  /** Brings the page back to the main window. */
  attach(serviceId: string): void {
    this.#windows.get(serviceId)?.close();
  }

  #comeBack(serviceId: string, own: BaseWindow): void {
    // The page must leave the window before it closes, or it would close too.
    const page = this.#views.get(serviceId);
    if (page) {
      own.contentView.removeChildView(page.view);
      if (!this.window.isDestroyed()) this.window.contentView.addChildView(page.view);
    }
    this.#windows.delete(serviceId);
    this.#publish();
  }

  openCopy(serviceId: string): void {
    if (!this.covered) this.#views.get(serviceId)?.openCopy();
  }

  // ---- Hibernation and memory ------------------------------------------------

  isOpen(serviceId: string): boolean { return this.#views.has(serviceId) && this.#checking !== serviceId; }

  /**
   * Closes the page and keeps its last view.
   *
   * @param byApp Not asked by the user: a service with "Always awake" opens again
   *   as soon as the reason ends.
   */
  async hibernate(serviceId: string, byApp = false): Promise<void> {
    const page = this.#views.get(serviceId);
    if (!page || this.#checking === serviceId) return;
    this.attach(serviceId);
    const { url, unread } = page.status;
    if (this.isOnScreen(serviceId) && !this.covered && !this.#panelOpen && !this.#browser && this.window.isVisible()) {
      // A page that does not answer must not stop the others from sleeping.
      await within(1500, this.#picture(serviceId, page), undefined);
    }
    // The address is always the latest, even when the picture is older.
    const last = this.#lastViews.get(serviceId);
    // Not yet awake, it would leave the length of a loading screen, and the next time that would pass for the page.
    const length = page.status.waking && last ? last.length : await page.textLength();
    this.#lastViews.set(serviceId, { image: last?.image ?? null, url, length });
    // Another click may have closed it while the picture was being taken.
    if (this.#views.get(serviceId) !== page) return;
    this.#closePage(serviceId);
    this.#hibernated.set(serviceId, { at: Date.now(), unread });
    if (byApp && page.service.awakeOnBattery) this.#owed.add(serviceId);
    else this.#owed.delete(serviceId);
    this.#publish();
  }

  /**
   * Opens out of sight, one at a time, the services that must stay awake, and
   * after a restart also the others: once, so their messages arrive.
   */
  async #openOwed(): Promise<void> {
    for (const id of new Set([...this.#owed, ...this.#toStart])) {
      if (this.#checking || this.#saving === 'low' || this.window.isDestroyed()) return;
      const service = this.#service(id);
      if (!service?.awakeOnBattery || this.#views.has(id)) this.#owed.delete(id);
      // Opened by the user, or already checked.
      if (!service || this.#views.has(id) || this.#hibernated.get(id)?.at !== 0) this.#toStart.delete(id);
      const isStart = this.#toStart.has(id);
      if (!service || (!this.#owed.has(id) && !isStart)) continue;
      if (this.#resting.includes(service.workspaceId)) continue;
      if (!this.#owed.has(id)) {
        await this.measure();
        const { memoryLimit } = this.#config.settings;
        // Without room, or without knowing, it only looks for news and closes.
        if (this.covered || (memoryLimit > 0 && (this.#memory?.totalKb ?? Infinity) > memoryLimit * 1024)) {
          await this.checkNow(id);
          this.#toStart.delete(id);
          continue;
        }
        // The user did something while the memory was measured.
        if (this.#checking || this.#views.has(id) || !this.#service(id)) continue;
      }
      this.#checking = id;
      this.#isPreparing = true;
      const page = this.#open(service, true);
      // A site must believe that it is seen at least once, or it may not start.
      while (this.#checking === id && page.status.waking) await new Promise((done) => setTimeout(done, 250));
      // Opened or removed by the user in the meantime.
      if (this.#checking !== id || this.#views.get(id) !== page) continue;
      this.#owed.delete(id);
      this.#toStart.delete(id);
      this.#keepOpen(id);
      if (isStart) this.#announceStart(service, page);
    }
  }

  /** Tells what arrived while the app was closed, when the site does not do it itself. */
  #announceStart(service: Service, page: ServiceView): void {
    const before = this.#lastNotification;
    setTimeout(() => {
      const { unread } = page.status;
      if (!service.messages || unread === 0 || this.#views.get(service.id) !== page || this.isOnScreen(service.id)) return;
      if (!this.#notifications.some((item) => item.id > before && item.serviceId === service.id)) this.#announce(service, '', t('{count} unread', { count: unread }), () => undefined);
    }, NEWS_MS);
  }

  // ---- Hours of the workspaces -------------------------------------------------

  #readResting(): string[] {
    const { workspaces, settings } = this.#config;
    return workspaces.filter((item) => !isInsideHours([item.scheduleId], settings.schedules, new Date())).map((item) => item.id);
  }

  #checkResting(): void {
    const resting = this.#readResting();
    if (resting.join() === this.#resting.join()) return;
    this.#resting = resting;
    this.#publish();
  }

  /** Workspace of a service, in the form asked by the rules of notifications. */
  #workspace(service: Service): { workspace?: Config['workspaces'][number] } {
    const workspace = this.#config.workspaces.find((item) => item.id === service.workspaceId);
    return workspace ? { workspace } : {};
  }

  // ---- Network -------------------------------------------------------------------

  #checkNetwork(): void {
    const online = net.isOnline();
    if (online && !this.#wasOnline) this.#retryAll();
    this.#wasOnline = online;
  }

  #retryAll(): void {
    for (const page of this.#views.values()) page.retryNow();
  }

  /** What decides the checks of a sleeping service. */
  #checkFacts(service: Service, lastCheck: number): CheckFacts {
    const { settings } = this.#config;
    return {
      now: Date.now(), lastCheck, every: sleepTimes(service, settings, this.#saving).checkEvery, notify: service.notify,
      open: isInsideHours([service.scheduleId, this.#workspace(service).workspace?.scheduleId ?? null], settings.schedules, new Date()),
    };
  }

  /** Sleeping services whose check is due, first the one that has waited the longest. */
  #dueForCheck(): string[] {
    return [...this.#hibernated].sort((a, b) => a[1].at - b[1].at).filter(([id, { at }]) => {
      const service = this.#service(id);
      // One that is only being prepared for a click still waits for its check.
      return service && (!this.#views.has(id) || id === this.#checking) && shouldCheck(this.#checkFacts(service, at));
    }).map(([id]) => id);
  }

  /** Looks for news in the sleeping service that has waited the longest. */
  async #checkSleeping(): Promise<void> {
    if (this.#checking) return;
    const [due] = this.#dueForCheck();
    if (due) await this.checkNow(due);
  }

  /** Tells what happens next to a service, with the same facts that will decide it. */
  async forecast(serviceId: string): Promise<Forecast | null> {
    const service = this.#service(serviceId);
    if (!service || this.covered) return null;
    // The computer may have been plugged in, or unplugged, a moment ago.
    this.updatePower();
    const isChecking = this.#checking === serviceId;
    const page = this.#views.get(serviceId);
    if (page && !isChecking) {
      const facts = this.#idleFacts(serviceId, page);
      return sleepForecast({ ...facts, busy: facts.busy || (!facts.active && await page.hasUnsentText()) });
    }
    const asleep = this.#hibernated.get(serviceId);
    if (!asleep || (isChecking && !this.#isPreparing)) return null;
    return checkForecast(this.#checkFacts(service, asleep.at), Math.max(0, this.#dueForCheck().indexOf(serviceId)));
  }

  /** Opens a sleeping service out of sight, reads its news and closes it again. */
  async checkNow(serviceId: string): Promise<void> {
    const service = this.#service(serviceId);
    const asleep = this.#hibernated.get(serviceId);
    if (this.#checking || !service || !asleep || this.#views.has(serviceId)) return;
    this.#isPreparing = false;
    this.#checking = serviceId;
    const before = this.#lastNotification;
    const page = this.#open(service, true);
    this.#publish();
    const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
    while (this.#checking === serviceId && page.status.waking) await pause(250);
    if (page.status.error === null) for (let waited = 0; waited < NEWS_MS && this.#checking === serviceId; waited += 250) await pause(250);
    // The user opened or removed it in the meantime: it is no longer a check.
    if (this.#checking !== serviceId || this.#views.get(serviceId) !== page) return;
    if (page.isPlaying) return this.#keepOpen(serviceId);

    // After an error the old count is still the best answer.
    const unread = page.status.error === null ? page.status.unread : asleep.unread;
    this.#checking = null;
    this.#closePage(serviceId);
    this.#hibernated.set(serviceId, { at: Date.now(), unread });
    // Many sites do not announce what arrived before they were opened.
    const announced = this.#notifications.some((item) => item.id > before && item.serviceId === serviceId);
    if (unread > asleep.unread && !announced) this.#announce(service, '', t('{count} unread', { count: unread }), () => undefined);
    this.#publish();
  }

  /**
   * The pointer rests on a service: a click is likely, so it starts to load.
   * Without a click it goes back to sleep as it was.
   */
  async prepare(serviceId: string): Promise<void> {
    const service = this.#service(serviceId);
    if (!service?.used || this.covered || this.#views.has(serviceId)) return;
    // This costs nearly nothing, so it is done in any case.
    const own = this.#session(service.workspaceId);
    // Never before the proxy is set: the connection would go out without it.
    void own.ready.then(() => own.session.preconnect({ url: service.startUrl, numSockets: 2 }), () => undefined);
    if (this.#checking || this.#saving !== 'normal' || !this.#hibernated.has(serviceId)) return;
    this.#checking = serviceId;
    this.#isPreparing = true;
    const page = this.#open(service, true);
    await new Promise((done) => setTimeout(done, PREPARE_MS));
    // Opened by the user, or removed.
    if (this.#checking !== serviceId || this.#views.get(serviceId) !== page) return;
    this.#closePage(serviceId);
    this.#publish();
  }

  /** Turns a check into a normal opening. */
  #keepOpen(serviceId: string): void {
    this.#isPreparing = false;
    this.#checking = null;
    this.#hibernated.delete(serviceId);
    this.#publish();
  }

  /** Puts to sleep all but the open one, those with sound and those with unsent text. */
  async hibernateOthers(): Promise<void> {
    for (const [id, page] of [...this.#views]) {
      if (!this.isOnScreen(id) && !page.isPlaying && !await page.hasUnsentText()) await this.hibernate(id);
    }
  }

  lastView(serviceId: string): string | null {
    return this.#lastViews.get(serviceId)?.image ?? null;
  }

  #closePage(serviceId: string): void {
    const page = this.#views.get(serviceId);
    if (!page) return;
    this.attach(serviceId);
    this.window.contentView.removeChildView(page.view);
    this.#views.delete(serviceId);
    if (this.#checking === serviceId) {
      this.#checking = null;
      this.#isPreparing = false;
    }
    page.close();
  }

  // ---- Energy ------------------------------------------------------------------

  /** Reads the power state again and applies what changes. */
  updatePower(): void {
    const power = readPower(process.platform, powerMonitor.isOnBatteryPower(), this.#battery);
    const saving = savingFor(this.#config.settings.power, power, this.#saving);
    const changed = saving !== this.#saving || power.level !== this.#power.level || power.onBattery !== this.#power.onBattery;
    this.#power = power;
    this.#saving = saving;
    if (changed) this.#publish();
  }

  reportBattery(charging: unknown, level: unknown): void {
    if (typeof charging !== 'boolean' || typeof level !== 'number') return;
    this.#battery = { charging, level };
    this.updatePower();
  }

  /** Opens again what went to sleep while the window was hidden. */
  #wakeWithWindow(): void {
    const active = this.#config.activeServiceId;
    for (const id of this.#asleepWithWindow) {
      const service = this.#service(id);
      if (service && id !== active && this.isOnScreen(id) && this.#hibernated.has(id) && !this.#views.has(id)) this.#open(service);
    }
    if (active && this.#asleepWithWindow.has(active) && this.#hibernated.has(active)) this.select(active);
    this.#asleepWithWindow.clear();
  }

  /** Puts one service to sleep when the app uses too much memory. */
  async #respectLimit(): Promise<void> {
    if (!this.#memory) return;
    const { memoryLimit, graceAfter } = this.#config.settings;
    const pages = await Promise.all([...this.#views].filter(([id]) => id !== this.#checking).map(async ([id, page]) => ({
      id, lastUse: page.lastUse, lastTyped: page.lastTyped, quiet: !page.service.messages,
      isProtected: this.isOnScreen(id) || this.#windows.has(id) || page.service.awakeOnBattery
        || this.#isBusy(page) || await page.hasUnsentText(),
    })));
    const chosen = chooseToSleep(pages, { totalKb: this.#memory.totalKb, limitKb: memoryLimit * 1024, now: Date.now(), graceMinutes: graceAfter });
    if (!chosen) return;
    await this.hibernate(chosen, true);
    // Another one may be needed, but only after measuring what this one freed.
    clearTimeout(this.#limitTimer);
    this.#limitTimer = setTimeout(() => void this.measure().then(() => this.#respectLimit()), 25_000);
  }

  /** A call, some sound, or a page still loading. */
  #isBusy(page: ServiceView): boolean {
    return page.isPlaying || page.status.waking || page.status.loading;
  }

  /** What decides whether an open service sleeps or goes back to its start page. */
  #idleFacts(id: string, page: ServiceView): IdleFacts {
    // While saving, a page that nobody can see is not in use, even if it is open.
    const seen = this.#saving === 'normal' || (this.window.isVisible() && !this.window.isMinimized());
    const { service } = page;
    const { hibernateAfter } = sleepTimes(service, this.#config.settings, this.#saving);
    const resting = this.#resting.includes(service.workspaceId);
    const { restAfter } = this.#config.settings;
    return {
      now: Date.now(), lastUse: page.lastUse,
      active: (seen && this.isOnScreen(id)) || this.#windows.has(id),
      busy: this.#isBusy(page),
      hibernateAfter: resting && restAfter ? Math.min(hibernateAfter || restAfter, restAfter) : hibernateAfter,
      homeAfter: service.homeAfter,
      atStart: page.status.url === service.startUrl,
    };
  }

  async #checkIdle(): Promise<void> {
    for (const [id, page] of [...this.#views]) {
      if (id === this.#checking) continue;
      const facts = this.#idleFacts(id, page);
      if (!facts.active && !facts.busy && facts.now - page.lastUse > 60_000) await page.trim();
      const action = idleAction(facts);
      if (!action || await page.hasUnsentText()) continue;
      if (action === 'hibernate') {
        if (this.isOnScreen(id)) this.#asleepWithWindow.add(id);
        await this.hibernate(id, true);
      }
      else {
        page.home();
        // Some start pages change address by themselves: wait a whole period.
        page.lastUse = Date.now();
      }
    }
  }

  async measure(): Promise<void> {
    if (this.covered) return;
    const processes = await measureProcesses();
    if (this.window.isDestroyed()) return;
    const report = attributeMemory(processes, [...this.#views].map(([id, page]) => ({ id, pids: page.processIds() })));
    this.#memory = { ...report, gpu: usesGpu() };
    this.#publish();
  }

  // ---- Icons -----------------------------------------------------------------

  async #updateIcon(serviceId: string, declared: string[]): Promise<void> {
    const page = this.#views.get(serviceId);
    if (!page || this.#fetchingIcons.has(serviceId) || !this.#icons.needsSite(serviceId)) return;
    const { url, unread } = page.status;
    // A sign-in page has the icon of someone else, and with unread messages
    // many sites draw a number on theirs.
    if (unread > 0 || !matchesAny(url, page.service.keep)) return;
    const own = this.#sessions.get(page.service.workspaceId);
    if (!own) return;
    this.#fetchingIcons.add(serviceId);
    const saved = await this.#icons.fetchSite(serviceId, url, declared, own.session, (code) => page.runBeside(code)).catch(() => false);
    this.#fetchingIcons.delete(serviceId);
    if (saved) this.#publish();
  }

  /** @returns The icon for the interface, unless the app is locked. */
  readIcon(address: string): Promise<Buffer | null> {
    return this.#locked ? Promise.resolve(null) : this.#icons.read(address);
  }

  async chooseIcon(serviceId: string): Promise<Result> {
    if (!this.#service(serviceId)) return { ok: false, error: t('The service could not be read.') };
    const { canceled, filePaths: [path] } = await dialog.showOpenDialog(this.window, {
      properties: ['openFile'], filters: [{ name: t('Images'), extensions: ['png', 'jpg', 'jpeg'] }],
    });
    if (canceled || !path) return { ok: false, error: '' };
    try {
      if (!this.#icons.saveOwn(serviceId, path)) return { ok: false, error: t('This image cannot be used. Choose a PNG or JPEG file.') };
    } catch (error) {
      return { ok: false, error: `${t('The image could not be read.')} ${String(error)}` };
    }
    return this.updateService(serviceId, { icon: 'own' });
  }

  // ---- Notifications ---------------------------------------------------------

  /** A page wants to show a notification. */
  notify(contents: WebContents, data: unknown): void {
    const page = [...this.#views.values()].find((item) => item.contents === contents);
    if (page) this.#receive(page.service, data, (id) => { if (!contents.isDestroyed()) contents.send('page-notification-click', id); });
  }

  /** The site gives its own unread count. */
  badge(contents: WebContents, count: unknown): void {
    [...this.#views.values()].find((item) => item.contents === contents)?.setBadge(readCount(count));
  }

  /** Reads a notification of a page or of a worker. The data can be anything. */
  #receive(service: Service, data: unknown, reply: (id: unknown) => void): void {
    if (!isRecord(data) || !Number.isInteger(data.id) || !this.#notificationLimit.take()) return;
    const title = String(data.title ?? '').slice(0, 300);
    const body = String(data.body ?? '').slice(0, 2000);
    this.#announce(service, title, body, () => reply(data.id), data.silent === true);
  }

  /** Decides on a notification, writes it in the list and shows it if allowed. */
  #announce(service: Service, title: string, body: string, onOpen: () => void, silent = false): void {
    const decision = decideNotification({
      title, body, service, ...this.#workspace(service), settings: this.#config.settings, privacy: this.#privacy, locked: this.#locked, now: new Date(),
    });
    if (decision.reason === 'privacy') this.#heldBack += 1;
    this.#lastNotification += 1;
    this.#notifications = [
      { id: this.#lastNotification, serviceId: service.id, title, body, at: Date.now(), reason: decision.reason, highlight: decision.highlight },
      ...this.#notifications,
    ].slice(0, MAX_NOTIFICATIONS);
    this.#publish();
    if (!decision.show) return;

    const id = this.#lastNotification;
    void this.#display({
      title: decision.hideText ? 'WebAppDesk' : `${decision.highlight ? '★ ' : ''}${title || service.name}`,
      body: decision.hideText ? t('New notification from {name}', { name: service.name }) : body,
      silent: decision.silent || silent,
    }, () => {
      this.show();
      if (this.covered) return;
      this.select(service.id);
      onOpen();
    }).then((shown) => {
      if (shown) return;
      // The list must not say "shown" of something that nobody has seen.
      this.#notifications = this.#notifications.map((item) => (item.id === id ? { ...item, reason: 'system' } : item));
      this.#publish();
    });
  }

  /**
   * Hands a notification to the system.
   *
   * @returns False when the system refuses it: on macOS for an app without a
   *   signature, or one that the user has not allowed. It says so only here.
   */
  #display(content: { title: string; body: string; silent: boolean }, onClick: () => void): Promise<boolean> {
    if (!Notification.isSupported()) return Promise.resolve(false);
    return new Promise((done) => {
      const notification = new Notification(content);
      // Kept until it closes: once forgotten, a click on it would do nothing.
      this.#onScreen.add(notification);
      if (this.#onScreen.size > 50) this.#onScreen.delete(this.#onScreen.values().next().value!);
      const finish = (shown: boolean): void => {
        if (this.#refused === shown) {
          this.#refused = !shown;
          this.#publish();
        }
        done(shown);
      };
      notification.on('show', () => finish(true));
      notification.on('failed', (_event, reason) => {
        this.#onScreen.delete(notification);
        console.error(`Notification refused by the system: ${reason}`);
        finish(false);
      });
      notification.on('close', () => this.#onScreen.delete(notification));
      notification.on('click', () => {
        this.#onScreen.delete(notification);
        onClick();
      });
      notification.show();
    });
  }

  async testNotification(): Promise<Result> {
    // Some systems answer nothing when a notification is held back.
    const silence = new Promise<null>((done) => setTimeout(() => done(null), 4000));
    const shown = await Promise.race([this.#display({ title: 'WebAppDesk', body: t('Notifications work.'), silent: false }, () => this.show()), silence]);
    if (shown) return { ok: true };
    return { ok: false, error: shown === null ? t('The system gave no answer. Check its notification settings.') : t('The system refused the notification. Check that WebAppDesk is allowed in its notification settings.') };
  }

  openSystemNotifications(): void {
    // Fixed addresses: nothing from a page can reach this point.
    const address = { darwin: 'x-apple.systempreferences:com.apple.Notifications-Settings.extension', win32: 'ms-settings:notifications' }[process.platform as string];
    if (address) shell.openExternal(address).catch(() => undefined);
  }

  clearNotifications(): void {
    this.#notifications = [];
    this.#publish();
  }

  // ---- Privacy, lock and sound -----------------------------------------------

  setPrivacy(on: boolean): void {
    if (on === this.#privacy) return;
    if (on) this.#heldBack = 0;
    this.#privacy = on;
    this.#afterCover();
  }

  lock(): void {
    if (!this.#pin.exists || this.#locked) return;
    this.#locked = true;
    this.#afterCover();
  }

  unlock(pin: unknown): Result {
    if (typeof pin !== 'string') return { ok: false, error: t('Wrong PIN.') };
    const result = this.#pin.check(pin);
    if (result.ok) this.#uncover();
    return result;
  }

  async unlockWithTouchId(): Promise<Result> {
    try {
      await systemPreferences.promptTouchID(t('unlock WebAppDesk'));
    } catch {
      return { ok: false, error: t('Fingerprint not recognized. Use the PIN.') };
    }
    this.#uncover();
    return { ok: true };
  }

  #uncover(): void {
    this.#locked = false;
    this.#afterCover();
  }

  setPin(current: unknown, next: unknown): Result {
    if (typeof current !== 'string' || (next !== null && typeof next !== 'string')) return { ok: false, error: t('The PIN could not be read.') };
    const result = this.#pin.set(current, next);
    this.#publish();
    this.onMenuChange();
    return result;
  }

  /** The PIN cannot be recovered: what it protected is removed with it. */
  async forgotPin(): Promise<void> {
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning', message: t('Remove the PIN and sign out everywhere?'),
      detail: t('You will have to sign in again to every service. Workspaces, services and settings stay.'),
      buttons: [t('Sign out everywhere'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return;
    this.#closeBrowser();
    for (const id of [...this.#views.keys()]) this.#closePage(id);
    // First the sign-ins, then the PIN: if something fails, the app stays locked.
    for (const { id } of [...this.#config.workspaces, { id: VISITOR }]) await this.#clearWorkspace(id);
    this.#lastViews.clear();
    // They were made with those sign-ins.
    await this.offline.empty();
    this.#toStart.clear();
    this.#hibernated.clear();
    this.#notifications = [];
    this.#credentials.clear();
    this.#pin.remove();
    // Signed out: there is nothing to look for in any of them.
    this.#config = { ...this.#config, activeServiceId: null, split: null, services: this.#config.services.map((item) => ({ ...item, used: false })) };
    this.#save();
    this.#uncover();
  }

  #afterCover(): void {
    this.#leaving.clear();
    this.stopFind();
    // At once, without waiting for the next publication.
    this.#layout();
    this.#applySound();
    if (this.covered) this.window.webContents.focus();
    this.#publish();
    this.onMenuChange();
  }

  /** Turns do not disturb on (0 is until turned off, or an end time) or off (null). */
  setQuiet(until: number | null): void {
    this.updateSettings({ quietUntil: until });
  }

  /** Notices when the time of do not disturb ends. */
  #checkQuiet(): void {
    if (this.quiet === this.#wasQuiet) return;
    this.#wasQuiet = this.quiet;
    if (!this.quiet && this.#config.settings.quietUntil !== null) this.setQuiet(null);
    this.#applySound();
    this.#publish();
    this.onMenuChange();
  }

  #checkLock(): void {
    const { lockAfter } = this.#config.settings;
    if (lockAfter > 0 && !this.#locked && powerMonitor.getSystemIdleTime() >= lockAfter * 60) this.lock();
  }

  #applySound(): void {
    for (const page of this.#views.values()) {
      // Privacy mode and do not disturb never interrupt a call.
      page.mute(this.#config.settings.muted || page.service.muted || ((this.#privacy || this.quiet) && !page.inCall));
    }
  }

  // ---- Find, downloads, sign-in to proxies -------------------------------------

  find(text: unknown, forward: unknown): void {
    const page = this.active;
    if (!page || typeof text !== 'string') return;
    if (!text) return this.stopFind();
    this.#find ??= { matches: 0, current: 0 };
    const words = text.slice(0, 200);
    if (words !== this.#findText) this.#findRepeated = false;
    this.#findText = words;
    page.contents.findInPage(words, { forward: forward !== false, findNext: true });
  }

  stopFind(): void {
    if (!this.#find) return;
    this.#find = null;
    this.#findText = '';
    this.#views.get(this.#config.activeServiceId ?? '')?.contents.stopFindInPage('keepSelection');
    this.#publish();
  }

  download(id: unknown, action: unknown): void {
    if (typeof id === 'number' && typeof action === 'string') this.#downloads.act(id, action);
  }

  /** A proxy or a site asks for a password. It is kept until the app is closed. */
  askLogin(info: AuthInfo, answer: PendingLogin['answer']): void {
    this.#lastLogin += 1;
    this.#logins.push({
      request: { id: this.#lastLogin, host: `${info.host}:${info.port}`, isProxy: info.isProxy },
      key: `${info.isProxy ? 'proxy' : 'site'} ${info.host}:${info.port}`, answer,
    });
    this.#publish();
  }

  answerLogin(id: unknown, user: unknown, password: unknown): void {
    const pending = this.#logins.find((item) => item.request.id === id);
    if (!pending) return;
    const given = typeof user === 'string' && typeof password === 'string' ? { user, password } : null;
    if (given) this.#credentials.set(pending.key, given);
    // A page opens many connections: one answer is enough for all of them.
    for (const item of this.#logins.filter((other) => other.key === pending.key)) {
      if (given) item.answer(given.user, given.password);
      else item.answer();
    }
    this.#logins = this.#logins.filter((item) => item.key !== pending.key);
    this.#publish();
  }

  // ---- Certificates --------------------------------------------------------

  async checkCertificate(): Promise<Result> {
    const active = this.#config.activeServiceId;
    return active ? this.#check(active) : { ok: false, error: t('Open a service first.') };
  }

  async #autoCheck(serviceId: string): Promise<void> {
    const url = this.#views.get(serviceId)?.status.url;
    if (!url || !URL.canParse(url)) return;
    const last = this.#checkedAt.get(new URL(url).hostname) ?? -Infinity;
    if (Date.now() - last >= CHECK_EVERY_MS) await this.#check(serviceId);
  }

  async #check(serviceId: string): Promise<Result> {
    const service = this.#service(serviceId);
    const url = this.#views.get(serviceId)?.status.url;
    if (!service || !url?.startsWith('https:')) return { ok: false, error: t('This page has no certificate.') };
    const { hostname } = new URL(url);
    this.#checkedAt.set(hostname, Date.now());
    const info = await checkCertificate({
      address: url, userAgent: this.#userAgent, proxy: this.#proxy(service.workspaceId),
      findLogin: (host, port) => this.#credentials.get(`proxy ${host}:${port}`),
    });
    if (!info) {
      // Not a result: the next visit tries again.
      this.#checkedAt.delete(hostname);
      return { ok: false, error: t('The site did not answer. The details above are from the last check.') };
    }
    this.#sessions.get(service.workspaceId)?.certificates.record(info);
    this.#publish();
    return { ok: true };
  }

  // ---- Changes asked by the interface ----------------------------------------

  addService(input: unknown): Result {
    const service = parseNewService(input);
    if (!service) return { ok: false, error: t('The service could not be read.') };
    const { config, result } = addService(this.#config, service, randomUUID);
    const added = config.activeServiceId;
    // The new one becomes active through `select`, which also leaves the old one.
    this.#apply(result.ok ? { ...config, activeServiceId: this.#config.activeServiceId } : config);
    if (result.ok && added) this.select(added);
    return result;
  }

  /** Adds the services chosen from the list. Only one alone is opened at once. */
  addServices(input: unknown): Result {
    const services = Array.isArray(input) && input.length <= 100 ? input.map(parseNewService) : [];
    if (services.length === 0 || !services.every((item) => item !== null)) return { ok: false, error: t('The services could not be read.') };
    if (services.length === 1) return this.addService(services[0]);
    const { config, result } = addServices(this.#config, services, randomUUID);
    this.#apply(config);
    return result;
  }

  updateService(serviceId: unknown, change: unknown): Result {
    const { config, result } = updateService(this.#config, String(serviceId), change);
    this.#apply(config);
    const page = this.#views.get(String(serviceId));
    const service = this.#service(serviceId);
    if (result.ok && page && service) {
      page.service = service;
      this.#windows.get(service.id)?.setTitle(service.name);
      void page.applyDark();
    }
    return result;
  }

  async removeService(serviceId: unknown): Promise<boolean> {
    const service = this.#service(serviceId);
    if (!service) return false;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: t('Remove {name}?', { name: service.name }),
      detail: t('Its sign-in stays in the workspace. To delete it, sign out of the site first.'),
      buttons: [t('Remove'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return false;
    this.#forget(service.id);
    this.#apply(removeService(this.#config, service.id));
    return true;
  }

  #forget(serviceId: string): void {
    this.#closePage(serviceId);
    for (const rule of this.#config.offline) if (rule.serviceId === serviceId) void this.offline.forget(rule.id);
    this.#hibernated.delete(serviceId);
    this.#owed.delete(serviceId);
    this.#lastViews.delete(serviceId);
    this.#icons.forget(serviceId);
    this.#notifications = this.#notifications.filter((item) => item.serviceId !== serviceId);
  }

  moveService(serviceId: unknown, beforeId: unknown): void {
    if (typeof serviceId !== 'string' || (beforeId !== null && typeof beforeId !== 'string')) return;
    this.#apply(moveService(this.#config, serviceId, beforeId));
  }

  moveWorkspace(workspaceId: unknown, beforeId: unknown): void {
    if (typeof workspaceId !== 'string' || (beforeId !== null && typeof beforeId !== 'string')) return;
    this.#apply(moveWorkspace(this.#config, workspaceId, beforeId));
  }

  addWorkspace(name: unknown, color: unknown): Result {
    if (typeof name !== 'string' || typeof color !== 'string') return { ok: false, error: t('The workspace could not be read.') };
    const { config, result } = addWorkspace(this.#config, name, color, randomUUID);
    this.#apply(config);
    return result;
  }

  updateWorkspace(workspaceId: unknown, change: unknown): Result {
    const id = String(workspaceId);
    const before = JSON.stringify(this.#config.workspaces.find((item) => item.id === id)?.proxy);
    const { config, result } = updateWorkspace(this.#config, id, change);
    this.#apply(config);
    this.#checkResting();
    const own = this.#sessions.get(id);
    if (result.ok && own && before !== JSON.stringify(config.workspaces.find((item) => item.id === id)?.proxy)) {
      applyProxy(own, this.#proxy(id));
      // Pages must not go on with what they received the old way.
      for (const service of config.services.filter((item) => item.workspaceId === id)) {
        void own.ready.then(() => this.#views.get(service.id)?.reload());
      }
    }
    return result;
  }

  async removeWorkspace(workspaceId: unknown): Promise<Result> {
    const workspace = this.#config.workspaces.find((item) => item.id === workspaceId);
    if (!workspace) return { ok: false, error: t('The workspace could not be read.') };
    const { config, result } = removeWorkspace(this.#config, workspace.id);
    if (!result.ok) return result;
    const services = this.#config.services.filter((item) => item.workspaceId === workspace.id);
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning', message: t('Delete {name}?', { name: workspace.name }),
      detail: t('This removes {count} services and signs out of all of them on this computer. It cannot be undone.', { count: services.length }),
      buttons: [t('Delete'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return { ok: true };
    for (const service of services) this.#forget(service.id);
    this.#apply(config);
    await this.#clearWorkspace(workspace.id);
    return result;
  }

  /** Deletes cookies, sign-ins and files of a workspace. */
  async #clearWorkspace(workspaceId: string): Promise<void> {
    const own = session.fromPartition(`persist:workspace-${workspaceId}`);
    await Promise.all([own.clearStorageData(), own.clearCache(), own.clearAuthCache()]);
    this.#sessions.delete(workspaceId);
  }

  updateSettings(change: unknown): void {
    if (!isRecord(change)) return;
    const settings = parseSettings({ ...this.#config.settings, ...change });
    // Hours that no longer exist are removed from the services too.
    const free = <T extends { scheduleId: string | null }>(item: T): T =>
      (item.scheduleId && !settings.schedules.some((other) => other.id === item.scheduleId) ? { ...item, scheduleId: null } : item);
    this.#apply({ ...this.#config, settings, services: this.#config.services.map(free), workspaces: this.#config.workspaces.map(free) });
    this.#refresh();
    this.#followLanguage();
    // The space may be less than before.
    if ('offline' in change) void this.offline.refresh();
  }

  /** Puts the chosen language in use. The interface reads it when it finds it in the state. */
  #followLanguage(): void {
    const wanted = resolveLanguage(this.#config.settings.language, app.getPreferredSystemLanguages());
    if (wanted === language()) return;
    void loadLanguage(wanted).then(() => { this.onMenuChange(); this.#publish(); });
  }

  setOpenAtLogin(on: boolean): Result {
    const result = setOpenAtLogin(on);
    this.#openAtLogin = readOpenAtLogin();
    this.#publish();
    return result;
  }

  /** Brings everything in step with new settings. */
  #refresh(): void {
    this.#checkResting();
    this.#checkQuiet();
    this.updatePower();
    nativeTheme.themeSource = this.#themeSource();
    this.#paintFrame();
    for (const own of this.#sessions.values()) applySpellcheck(own.session, this.#config.settings.spellcheck);
    for (const [id, page] of this.#views) page.service = this.#service(id) ?? page.service;
  }

  /** Gives the buttons of the window, drawn by the system, the colors of the bar around them. macOS has its own. */
  #paintFrame(): void {
    if (process.platform === 'darwin') return;
    const { theme, palettes } = this.#config.settings;
    const look = !nativeTheme.shouldUseDarkColors ? 'light' : theme === 'black' ? 'black' : 'dark';
    const colors = makePalette(look, palettes[look]);
    this.window.setTitleBarOverlay({ color: colors.nav, symbolColor: colors['nav-ink'], height: TITLE_BAR_HEIGHT });
  }

  #themeSource(): typeof nativeTheme.themeSource {
    const { theme } = this.#config.settings;
    // Sites know only light and dark: black is a darker look of the app.
    return theme === 'black' ? 'dark' : theme;
  }

  // ---- Backup --------------------------------------------------------------

  async exportBackup(): Promise<Result> {
    const { canceled, filePath } = await dialog.showSaveDialog(this.window, { defaultPath: 'webappdesk-backup.json', filters: [{ name: t('Backup'), extensions: ['json'] }] });
    if (canceled || !filePath) return { ok: true };
    try {
      await writeFile(filePath, createBackup(this.#config), { mode: 0o600 });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: `${t('The backup was not saved.')} ${String(error)}` };
    }
  }

  async importBackup(): Promise<Result> {
    const { canceled, filePaths } = await dialog.showOpenDialog(this.window, { properties: ['openFile'], filters: [{ name: t('Backup'), extensions: ['json'] }] });
    const [path] = filePaths;
    if (canceled || !path) return { ok: true };
    const refused: Result = { ok: false, error: t('This file is not a valid WebAppDesk backup. Nothing was changed.') };
    // A real backup is a few kilobytes.
    const text = await stat(path).then((info) => (info.size < 5_000_000 ? readFile(path, 'utf8') : ''), () => '');
    const config = readBackup(text);
    if (!config) return refused;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: t('Replace the current settings?'),
      detail: t('The backup has {workspaces} workspaces and {services} services. Workspaces that are not in it are deleted, with their sign-ins.', { workspaces: config.workspaces.length, services: config.services.length }),
      buttons: [t('Replace'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return { ok: true };
    this.#closeBrowser();
    for (const id of [...this.#views.keys()]) this.#closePage(id);
    const gone = this.#config.workspaces.filter((item) => !config.workspaces.some((other) => other.id === item.id));
    for (const workspace of gone) await this.#clearWorkspace(workspace.id);
    this.#sessions.clear();
    this.#owed.clear();
    this.#toStart.clear();
    this.#hibernated.clear();
    this.#lastViews.clear();
    this.#notifications = [];
    const lost = this.#config.offline.filter((rule) => !config.offline.some((other) => other.id === rule.id));
    this.#apply({ ...config, window: this.#config.window });
    for (const rule of lost) await this.offline.forget(rule.id);
    this.#refresh();
    this.#followLanguage();
    return { ok: true };
  }

  /** Remembers the window size. Called while the window is closing. */
  saveWindow(): void {
    // The width of an offline page is not the one that the user chose.
    const { width, height } = this.#fitted?.before ?? this.window.getNormalBounds();
    this.#config = { ...this.#config, window: { width, height } };
    this.#save();
  }

  /** Closes every page together with the windows it opened. */
  close(): void {
    for (const timer of this.#timers) clearInterval(timer);
    clearTimeout(this.#limitTimer);
    this.offline.close();
    if (this.#browser instanceof MiniBrowser) this.#browser.close();
    this.#browser = null;
    for (const own of [...this.#windows.values()]) own.close();
    for (const page of this.#views.values()) page.close();
    this.#views.clear();
  }
}
