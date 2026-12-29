/** Connects configuration, pages and interface. The only owner of the state. */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app, BaseWindow, clipboard, dialog, nativeTheme, net, powerMonitor, session, shell, systemPreferences, type BrowserWindow, type Session, type WebContents,
} from 'electron';
import { certificateForPage } from '../core/certificates.js';
import { askTargets, newChatOf, readQuestion } from '../core/ask.js';
import { addService, addServices, addWorkspace, moveService, moveWorkspace, parseNewService, removeService, removeWorkspace, updateService, updateWorkspace } from '../core/config.js';
import { hasFavorite, moveFavorite, removeFavorite, toggleFavorite } from '../core/favorites.js';
import { pageBounds, TITLE_BAR_HEIGHT, type Bounds } from '../core/layout.js';
import { RateLimiter } from '../core/limiter.js';
import { decideNavigation, isSiteOf, matchesAny } from '../core/links.js';
import { language, loadLanguage, resolveLanguage, t } from '../core/i18n.js';
import type { AppState, Command, Config, Favorite, Result, Service } from '../core/model.js';
import { networkKey } from '../core/network.js';
import { allowsUnread, isQuiet } from '../core/notifications.js';
import { mayUpdate } from '../core/offline.js';
import { addMedia } from '../core/permissions.js';
import { makePalette } from '../core/palettes.js';
import { toProxyConfig, type ProxyConfig } from '../core/proxy.js';
import { isRecord } from '../core/read.js';
import { isInsideHours } from '../core/schedule.js';
import { parseSettings } from '../core/settings.js';
import { closeSplit, isOnScreen, openBeside, paneBounds, RATIO_MAX, RATIO_MIN, show, type Side } from '../core/split.js';
import { saveConfig } from '../core/store.js';
import { cleanUserAgent, usesOwnIdentity } from '../core/user-agent.js';
import { within } from '../core/wait.js';
import { askPage } from './asker.js';
import { chooseBackup, saveBackup } from './backup-files.js';
import { BrowserPanel } from './browser-panel.js';
import { CertificateWatch } from './certificate-watch.js';
import { Downloads } from './downloads.js';
import { Energy } from './energy.js';
import { Finder } from './finder.js';
import { Icons } from './icons.js';
import { readOpenAtLogin, setOpenAtLogin } from './login-item.js';
import { Logins } from './logins.js';
import { cutNetwork, endConnections, restoreNetwork } from './network-switch.js';
import { Notices } from './notices.js';
import { Offline } from './offline.js';
import { OfflineRules } from './offline-rules.js';
import { PinStore } from './pin-store.js';
import { SearchPanel } from './search-panel.js';
import { type PageOptions, ServiceView } from './service-view.js';
import { Sleeper } from './sleeper.js';
import { WindowFit } from './window-fit.js';
import { applyProxy, applySpellcheck, createWorkspaceSession, type WorkspaceSession } from './workspace-session.js';

/** After the start, before the services used the last time open out of sight. */
const START_MS = 5_000;
/** The network needs a moment after the computer wakes up. */
const AFTER_RESUME_MS = 3_000;
const PAGE_PRELOAD = join(dirname(fileURLToPath(import.meta.url)), 'page-preload.cjs');

/** Date of this version, written by the build. The app works also without it. */
const RELEASED = ((): string | null => {
  try {
    const { date } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'release.json'), 'utf8')) as { date: unknown };
    return typeof date === 'string' ? date : null;
  } catch {
    return null;
  }
})();

/** Unread count sent by a site: only a sensible number is believed. */
const readCount = (value: unknown): number =>
  typeof value === 'number' && value > 0 ? Math.min(99_999, Math.floor(value)) : 0;

/** Session of the offline pages that use no sign-in. No workspace has this name: theirs are random. */
const VISITOR = 'offline-visitor';

export class Desk {
  #config: Config;
  #panelOpen = false;
  readonly browser: BrowserPanel;
  readonly search: SearchPanel;
  #openAtLogin = readOpenAtLogin();
  #wasOnline = true;
  #network = networkKey(os.networkInterfaces());
  #resting: string[] = [];
  /** Last change of what is on the screen. */
  #shownAt = 0;
  #wasQuiet = false;
  #saveFailed = false;
  #publishing = false;
  #privacy = false;
  #locked: boolean;
  readonly #finder = new Finder(() => this.#publish());
  /** Pages left a moment ago: they stay visible, under the new one, for their picture. */
  readonly #leaving = new Set<string>();
  readonly logins = new Logins(() => this.#publish());
  readonly #views = new Map<string, ServiceView>();
  readonly #windows = new Map<string, BaseWindow>();
  readonly #sessions = new Map<string, WorkspaceSession>();
  readonly energy = new Energy(() => this.#config.settings, () => this.#publish());
  readonly sleeper: Sleeper;
  readonly #icons: Icons;
  readonly #fetchingIcons = new Set<string>();
  readonly #downloads = new Downloads(() => this.#publish());
  readonly #pin: PinStore;
  readonly offline: Offline;
  readonly offlineRules: OfflineRules;
  /** Last click or key in the app, or its return to the front. */
  #lastInput = Date.now();
  readonly fit: WindowFit;
  readonly #ownUserAgent = app.userAgentFallback;
  readonly #userAgent = cleanUserAgent(app.userAgentFallback);
  readonly #certificates = new CertificateWatch({
    userAgent: this.#userAgent, logins: this.logins,
    pageOf: (id) => this.#views.get(id),
    proxy: (id) => this.#proxy(id),
    record: (id, info) => this.#sessions.get(id)?.certificates.record(info),
    onChange: () => this.#publish(),
  });
  /** Ten links in ten seconds: more than a person, less than a broken page. */
  readonly #externalLimit = new RateLimiter(10, 10_000);
  readonly notices = new Notices({
    facts: (service) => this.#noticeFacts(service),
    show: () => this.show(),
    open: (serviceId) => {
      this.show();
      if (!this.covered) this.select(serviceId);
      return !this.covered;
    },
    onChange: () => this.#publish(),
  });
  readonly #timers: NodeJS.Timeout[];

  /** Called when the menus must show another state. */
  onMenuChange: () => void = () => undefined;
  /** Unread messages of all, for the icon in the system bar. Zero while the app is covered. */
  onUnread: (count: number) => void = () => undefined;

  constructor(private readonly window: BrowserWindow, private readonly configPath: string, config: Config) {
    this.#config = config;
    // Before any session is made.
    if (this.networkOff) cutNetwork();
    this.fit = new WindowFit(window);
    this.browser = new BrowserPanel(window, {
      session: async () => (await this.#identity('')).session,
      clear: async () => {
        const { run } = this.offline.state();
        // An update that goes on would write new cookies at once.
        if (run && this.offlineRules.find(run.ruleId)?.serviceId === '') this.offline.stop();
        await this.#clearWorkspace(VISITOR);
      },
      isCovered: () => this.covered || this.networkOff,
      onPage: (contents) => this.#noteUse(contents),
      onChange: () => { if (this.browser.isOpen) this.search.hide(); this.#layout(); this.#publish(); },
    });
    this.search = new SearchPanel(window, {
      newPage: (service, onFocus) => {
        const page = this.#makePage(service, { url: newChatOf(service), onFocus });
        this.window.contentView.addChildView(page.view);
        return page;
      },
      onChange: () => { this.#layout(); this.#publish(); },
    });
    this.#pin = new PinStore(join(dirname(configPath), 'pin.json'));
    this.#icons = new Icons(join(dirname(configPath), 'icons'));
    this.#icons.clean(config.services.map((item) => item.id));
    this.sleeper = new Sleeper({
      window, views: this.#views, energy: this.energy, notices: this.notices,
      config: () => this.#config,
      resting: () => this.#resting,
      isCovered: () => this.covered,
      isNetworkOff: () => this.networkOff,
      isOnScreen: (id) => this.isOnScreen(id),
      isApart: (id) => this.#windows.has(id),
      isInSight: () => !this.covered && !this.#panelOpen && !this.#isBehind && window.isVisible(),
      session: (id) => this.#session(id),
      open: (service, isOutOfSight) => this.#open(service, isOutOfSight),
      close: (id) => this.#closePage(id),
      attach: (id) => this.attach(id),
      select: (id) => this.select(id),
      onChange: this.#publish,
    });
    this.offline = new Offline(join(dirname(configPath), 'offline'), {
      rules: () => this.#config.offline,
      settings: () => this.#config.settings.offline,
      open: (rule) => this.#identity(rule.serviceId),
      mayUpdate: () => mayUpdate({
        now: Date.now(), lastInput: this.#lastInput, isPlaying: this.#allPages().some((page) => page.isPlaying),
        onBattery: this.energy.power.onBattery, isLow: this.energy.saving === 'low',
      }, this.#config.settings.offline),
      lastInput: () => this.#lastInput,
      onSaved: (ruleId, urls) => {
        if (urls.length > 0) this.offlineRules.change(ruleId, (rule) => ({ ...rule, extra: rule.extra.filter((url) => !urls.includes(url)) }));
      },
      onChange: this.#publish,
    });
    this.offlineRules = new OfflineRules(window, this.offline, {
      rules: () => this.#config.offline,
      save: (offline) => this.#apply({ ...this.#config, offline }),
      hasService: (id) => this.#service(id) !== undefined, isLocked: () => this.#locked,
    });
    this.#noteUse(window.webContents);
    window.on('focus', () => this.#used());
    this.#resting = this.#readResting();
    // With a PIN the app always starts locked.
    this.#locked = this.#pin.exists;
    nativeTheme.themeSource = this.#themeSource();
    this.#paintFrame();
    nativeTheme.on('updated', () => { this.#paintFrame(); for (const page of this.#allPages()) void page.applyDark(); });
    window.on('resize', () => this.#layout());
    powerMonitor.on('lock-screen', () => { if (this.#config.settings.lockAfter > 0) this.lock(); });
    powerMonitor.on('resume', () => setTimeout(() => this.#onOtherNetwork(), AFTER_RESUME_MS));
    for (const name of ['show', 'restore'] as const) window.on(name as 'show', () => this.sleeper.wakeWithWindow());
    this.energy.update();
    this.#timers = [
      setInterval(() => { this.energy.update(); void this.sleeper.checkIdle(); this.offline.tick(); }, 30_000),
      setInterval(() => { this.#checkLock(); this.#checkQuiet(); this.#checkNetwork(); }, 5_000),
      setInterval(() => { this.#checkResting(); void this.sleeper.openOwed().then(() => this.sleeper.checkSleeping()); }, 60_000),
      // Measuring costs something too: it is done often only while its panel is open.
      setInterval(() => { if (this.#views.size > 1 || this.window.isFocused()) void this.sleeper.measure().then(() => this.sleeper.respectLimit()); }, 90_000),
      setTimeout(() => void this.sleeper.measure(), 8_000),
      // The service on the screen comes first.
      setTimeout(() => void this.sleeper.openOwed(), START_MS),
    ];
  }

  // ---- State ---------------------------------------------------------------

  get privacy(): boolean { return this.#privacy; }
  get locked(): boolean { return this.#locked; }
  get hasPin(): boolean { return this.#pin.exists; }
  get quiet(): boolean { return isQuiet(this.#config.settings, Date.now()); }
  get networkOff(): boolean { return this.#config.settings.networkOff; }
  get workspaces(): Config['workspaces'] { return this.#config.workspaces; }
  get settings(): Config['settings'] { return this.#config.settings; }
  get services(): readonly Service[] { return this.#config.services; }
  /** Nothing of the services may be seen. */
  get covered(): boolean { return this.#privacy || this.#locked; }
  /** The small browser or the answers are over the pages of the services. */
  get #isBehind(): boolean { return this.browser.isOpen || this.search.isShown; }
  #allPages(): ServiceView[] { return [...this.#views.values(), ...this.search.pages]; }

  state(): AppState {
    const status: AppState['status'] = {};
    for (const service of this.#config.services) {
      const page = this.#views.get(service.id);
      const checking = this.sleeper.checking === service.id && !this.sleeper.isPreparing;
      const preparing = this.sleeper.checking === service.id && this.sleeper.isPreparing;
      const asleep = this.sleeper.asleep.get(service.id);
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
      platform: process.platform, version: app.getVersion(), released: RELEASED, language: language(),
      config: this.#config, status,
      privacy: this.#privacy, heldBack: this.notices.heldBack, locked: this.#locked, hasPin: this.#pin.exists,
      touchId: process.platform === 'darwin' && systemPreferences.canPromptTouchID(),
      downloads: this.#downloads.list(), notifications: this.notices.list, memory: this.sleeper.memory,
      quiet: this.quiet, resting: this.#resting, openAtLogin: this.#openAtLogin, notificationsRefused: this.notices.isRefused,
      power: { ...this.energy.power, saving: this.energy.saving },
      login: this.logins.first, find: this.#finder.state, offline: this.offline.state(),
      browser: this.browser.state, search: this.search.state,
      dictionaries: process.platform === 'darwin' ? [] : session.defaultSession.availableSpellCheckerLanguages,
    };
    if (!this.#locked) return base;
    // While locked the interface does not even receive what it must not show.
    const { settings } = this.#config;
    return {
      ...base, status: {}, downloads: [], notifications: [], memory: null, login: null, find: null, resting: [], browser: null, search: null, offline: { editions: {}, bytes: 0, run: null, problems: {}, late: [] },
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
      const unread = this.covered ? 0 : Object.values(state.status).reduce((total, item) => total + item.unread, 0);
      app.setBadgeCount(unread);
      this.onUnread(unread);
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
      if (service && id !== activeServiceId && !this.networkOff) this.#open(service);
    }
    if (activeServiceId) this.select(activeServiceId);
    // The one on the screen comes first.
    setTimeout(() => void this.sleeper.openOwed(), 3_000);
  }

  /** Leaves the services, which go on under their usual rules, and shows the Home page. */
  goHome(): void {
    this.stopFind();
    this.browser.close();
    this.search.hide();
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

  /** The session where the pages of a rule are opened, and the name with which they are asked for. */
  async #identity(serviceId: string): Promise<{ session: Session; userAgent: string | null }> {
    const service = this.#service(serviceId);
    if (!service && serviceId !== '') throw new Error('Unknown service');
    const own = this.#session(service?.workspaceId ?? VISITOR);
    await own.ready;
    return { session: own.session, userAgent: service && usesOwnIdentity(service.startUrl) ? this.#ownUserAgent : null };
  }

  openOnline(ruleId: unknown, url: unknown): void {
    const rule = typeof ruleId === 'string' ? this.offlineRules.find(ruleId) : undefined;
    if (!rule || typeof url !== 'string' || this.covered || this.networkOff) return;
    const service = this.#service(rule.serviceId);
    // Here, where the copies are made: a question about privacy is answered for them too.
    if (!service) return void this.browser.open(url);
    if (!matchesAny(url, service.keep)) return this.#openExternal(url);
    this.select(service.id);
    this.#views.get(service.id)?.open(url);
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

  /** Opens a new page for each of the chosen services, side by side, and writes the question there. */
  async ask(input: unknown): Promise<Result> {
    const question = readQuestion(input);
    const targets = askTargets(this.#config);
    if (!question || targets.length === 0) return { ok: false, error: t('Add Claude, ChatGPT or another assistant first.') };
    if (this.networkOff) return { ok: false, error: t('The network is off') };
    if (this.covered) return { ok: false, error: '' };
    this.stopFind();
    this.browser.close();
    const pages = this.search.open(question, targets);
    const { send } = this.#config.settings.ask;
    const isOpen = (page: ServiceView): boolean => this.search.pages.includes(page);
    const outcomes = await Promise.all(pages.map((page) => askPage(page, question, send, () => isOpen(page) && !this.covered)));
    // Closed by the user, or replaced by another question: there is nothing to tell.
    if (!pages.every(isOpen)) return { ok: true };
    const missing = targets.flatMap(({ name }, index) => {
      const outcome = outcomes[index]!;
      if (outcome === 'done') return [];
      return {
        page: t('{name} did not open a new chat.', { name }), window: t('{name} shows a window of its own: look at it first.', { name }),
        box: t('No box to write in was found in {name}.', { name }), text: t('There is already a text in {name}.', { name }),
        write: t('{name} did not take the text.', { name }),
      }[outcome];
    });
    if (missing.length === 0) return { ok: true };
    void clipboard.writeText(question);
    return { ok: false, error: [...missing, t('The question is copied: paste it there.')].join(' ') };
  }

  searchGo(where: unknown, index?: unknown): void {
    if (this.covered) return;
    this.stopFind();
    if (where === 'show') { this.browser.close(); this.search.show(); }
    if (where === 'close') this.search.close();
    if (where === 'reload') this.search.reload(index);
    if (where !== 'reload' && !this.#panelOpen) this.active?.contents.focus();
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
    if (this.search.isShown) this.stopFind();
    this.browser.close();
    this.search.hide();
    this.#shownAt = Date.now();
    for (const id of this.#views.keys()) if (this.isOnScreen(id) && !isOnScreen(next, id)) void this.#leave(id);
    if (serviceId !== this.#config.activeServiceId) this.stopFind();
    const isNew = !this.#views.has(serviceId) || this.sleeper.checking === serviceId;
    // Being checked at this very moment: it simply stays open.
    if (this.sleeper.checking === serviceId) this.sleeper.keepOpen(serviceId);
    // The page is created at the first click: unused services cost no memory.
    if (!this.#views.has(serviceId) && !this.networkOff) this.#open(service);
    this.#views.get(serviceId)?.touch();
    this.#apply({
      ...this.#config, activeServiceId: serviceId, split: next.split,
      services: service.used ? this.#config.services : this.#config.services.map((item) => (item === service ? { ...item, used: true } : item)),
    });
    this.#windows.get(serviceId)?.focus();
    // Pages never take the keyboard by themselves: see `focusOnNavigation`.
    if (isNew && !this.covered && !this.#panelOpen) this.#views.get(serviceId)?.contents.focus();
    this.#publish();
    void this.#certificates.visit(serviceId);
  }

  /** Takes a picture of the page before hiding it: a hidden page has none. */
  async #leave(serviceId: string): Promise<void> {
    const page = this.#views.get(serviceId);
    if (!page || this.covered || this.#windows.has(serviceId)) return;
    // Reading is a use too, and leaves no other trace: the wait starts now.
    page.lastUse = Date.now();
    this.#leaving.add(serviceId);
    await within(400, this.sleeper.picture(serviceId, page), undefined);
    this.#leaving.delete(serviceId);
    this.#layout();
  }

  /** Opens the service at a position of the bar, counting from 0. */
  selectAt(index: number): void {
    const ordered = this.#config.workspaces.flatMap((workspace) =>
      this.#config.services.filter((service) => service.workspaceId === workspace.id));
    const service = ordered[index];
    if (service && !this.covered) this.select(service.id);
  }

  #open(service: Service, checking = false): ServiceView {
    // Without a last view there is nothing to show while it wakes up.
    const waking = checking || (this.sleeper.asleep.has(service.id) && this.sleeper.lastViews.has(service.id));
    if (!checking) this.sleeper.asleep.delete(service.id);
    // After hibernation the service comes back where it was, if still allowed.
    const last = waking ? this.sleeper.lastViews.get(service.id)?.url : undefined;
    const page = this.#makePage(service, {
      waking,
      lengthBefore: this.sleeper.lastViews.get(service.id)?.length ?? 0,
      url: last && matchesAny(last, service.keep) ? last : service.startUrl,
      onNavigate: () => void this.#certificates.visit(service.id),
      onFocus: (byClick) => {
        // In split view a click in a page makes it the one in use. A page that
        // has just opened can take the focus by itself: that does not count.
        if (!byClick && Date.now() - this.#shownAt < 2_000) return;
        if (this.isSplit && this.isOnScreen(service.id) && service.id !== this.#config.activeServiceId
          && !this.covered && !this.#panelOpen && !this.#isBehind && !this.#windows.has(service.id)) this.select(service.id);
      },
      onIcons: (declared) => void this.#updateIcon(service.id, declared),
    });
    this.#views.set(service.id, page);
    // A page being checked goes below the one in use.
    this.window.contentView.addChildView(page.view, checking ? 0 : undefined);
    return page;
  }

  /** A page with the sign-ins and the rules of a service. Who asks for it decides where it goes. */
  #makePage(service: Service, options: Pick<PageOptions, 'url' | 'onFocus'> & Partial<PageOptions>): ServiceView {
    const own = this.#session(service.workspaceId);
    const page = new ServiceView({
      waking: false, lengthBefore: 0, onNavigate: () => undefined, onIcons: () => undefined,
      ...options, service,
      session: own.session,
      ready: own.ready,
      ownUserAgent: this.#ownUserAgent,
      preload: PAGE_PRELOAD,
      window: this.window,
      openExternal: (url) => this.#openExternal(url),
      onChange: this.#publish,
    });
    this.#noteUse(page.contents);
    page.contents.on('found-in-page', (_event, result) => this.#finder.found(page.contents, result));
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
        media: () => this.#config.workspaces.find((item) => item.id === workspaceId)?.media ?? [],
        onAllowed: (site, kinds) => {
          const workspace = this.#config.workspaces.find((item) => item.id === workspaceId);
          if (workspace) this.updateWorkspace(workspaceId, { media: addMedia(workspace.media, site, kinds) });
        },
        onWorker: (scope, channel, data, reply) => {
          // Pages of the same site share the worker: the one that is open is the one to show.
          const sharing = services().filter((item) => isSiteOf(scope, item.keep));
          const service = sharing.find((item) => this.#views.has(item.id)) ?? sharing[0];
          if (!service) return;
          if (channel === 'page-badge') this.#views.get(service.id)?.setBadge(readCount(data));
          else this.notices.receive(service, data, reply);
        },
        allowsUnread: (contents, origin) => {
          // Windows of a service would repeat what its page already shows.
          const page = contents ? this.#owner(contents) : undefined;
          if (page && page.contents !== contents) return false;
          return services().filter((service) => isSiteOf(origin, service.keep))
            .every((service) => allowsUnread(this.#noticeFacts(service)));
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
    return this.#allPages().find((page) => page.owns(contents));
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
    this.browser.place(area, !covered && !this.#panelOpen);
    this.search.place(area, !covered && !this.#panelOpen, covered);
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
      const checking = id === this.sleeper.checking;
      const visible = !covered && (checking || (!this.#panelOpen && !this.#isBehind && ((active && page.status.error === null) || this.#leaving.has(id))));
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
    if (this.search.isShown) return this.search.active;
    const focused = [...this.#windows].find(([, own]) => own.isFocused())?.[0];
    return this.#views.get(focused ?? this.#config.activeServiceId ?? '');
  }

  /** What the shortcut reloads: the small browser covers the services. */
  reload(): void {
    if (this.browser.isOpen) this.browser.go('reload');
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
    if (!open && this.browser.isOpen) return this.browser.focus();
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
    if (!service || this.covered || this.networkOff || this.#windows.has(serviceId)) return;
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

  // ---- Open pages ------------------------------------------------

  isOpen(serviceId: string): boolean { return this.#views.has(serviceId) && this.sleeper.checking !== serviceId; }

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

  /** What decides on the notifications of a service at this moment. */
  #noticeFacts(service: Service): Parameters<typeof allowsUnread>[0] {
    return { service, ...this.#workspace(service), settings: this.#config.settings, privacy: this.#privacy, locked: this.#locked, now: new Date() };
  }

  // ---- Network -------------------------------------------------------------------

  #checkNetwork(): void {
    const online = net.isOnline();
    const network = networkKey(os.networkInterfaces());
    // A VPN that connects opens sites that were not there, and nothing else tells it.
    if (online && (!this.#wasOnline || network !== this.#network)) this.#onOtherNetwork();
    this.#wasOnline = online;
    this.#network = network;
  }

  /**
   * Cuts the network for the whole app, or asks and gives it back.
   *
   * Cutting never asks: who does it is in a hurry. First nothing new can go out,
   * then the pages are closed, because only so what they have open ends for sure,
   * calls included. The offline copies stay: they are files.
   */
  async setNetworkOff(off: boolean): Promise<void> {
    if (off === this.networkOff) return;
    if (!off) return this.#giveNetworkBack();
    cutNetwork();
    this.#applyNetwork(true);
    this.offline.leave();
    this.#downloads.cancelAll();
    this.browser.close();
    this.search.close();
    // The last view of what is on the screen, if it comes at once. The others have theirs.
    const seen = this.covered || this.#panelOpen ? [] : [...this.#views].filter(([id, page]) => this.isOnScreen(id) && !page.status.waking);
    await within(300, Promise.all(seen.map(([id, page]) => this.sleeper.picture(id, page))), undefined);
    for (const id of [...this.#views.keys()]) this.sleeper.sleepNow(id);
    this.stopFind();
    this.#publish();
    await endConnections();
  }

  async #giveNetworkBack(): Promise<void> {
    if (this.#locked) return;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: t('Turn the network back on?'), detail: t('The services connect again.'),
      buttons: [t('Turn on'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    // It may have been locked, or already turned on, in the meantime.
    if (response !== 0 || !this.networkOff || this.#locked) return;
    await restoreNetwork();
    for (const [id, own] of this.#sessions) applyProxy(own, this.#proxy(id));
    this.#applyNetwork(false);
    const { split, activeServiceId } = this.#config;
    for (const id of split ? [split.left, split.right] : []) {
      const service = this.#service(id);
      if (service && id !== activeServiceId) this.#open(service);
    }
    if (activeServiceId) this.select(activeServiceId);
    void this.sleeper.openOwed();
  }

  #applyNetwork(networkOff: boolean): void {
    this.#apply({ ...this.#config, settings: { ...this.#config.settings, networkOff } });
  }

  /** It may be another network, with somebody else in the middle: what is on the screen is checked at once, the rest when it is opened. */
  #onOtherNetwork(): void {
    this.#retryAll();
    this.#certificates.forget();
    for (const id of this.#views.keys()) if (this.isOnScreen(id)) void this.#certificates.visit(id);
  }

  #retryAll(): void {
    for (const page of this.#allPages()) page.retryNow();
  }

  #closePage(serviceId: string): void {
    const page = this.#views.get(serviceId);
    if (!page) return;
    this.attach(serviceId);
    this.window.contentView.removeChildView(page.view);
    this.#views.delete(serviceId);
    this.sleeper.pageClosed(serviceId);
    page.close();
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
    if (page) this.notices.receive(page.service, data, (id) => { if (!contents.isDestroyed()) contents.send('page-notification-click', id); });
  }

  /** The site gives its own unread count. */
  badge(contents: WebContents, count: unknown): void {
    [...this.#views.values()].find((item) => item.contents === contents)?.setBadge(readCount(count));
  }

  // ---- Privacy, lock and sound -----------------------------------------------

  setPrivacy(on: boolean): void {
    if (on === this.#privacy) return;
    if (on) this.notices.heldBack = 0;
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
    this.browser.close();
    this.search.close();
    for (const id of [...this.#views.keys()]) this.#closePage(id);
    // First the sign-ins, then the PIN: if something fails, the app stays locked.
    for (const { id } of [...this.#config.workspaces, { id: VISITOR }]) await this.#clearWorkspace(id);
    this.sleeper.forgetAll();
    // They were made with those sign-ins.
    await this.offline.empty();
    this.notices.list = [];
    this.#downloads.forgetAll();
    this.logins.forgetAll();
    this.#pin.remove();
    // Signed out: there is nothing to look for in any of them.
    this.#config = {
      ...this.#config, activeServiceId: null, split: null, services: this.#config.services.map((item) => ({ ...item, used: false })),
      workspaces: this.#config.workspaces.map((item) => ({ ...item, media: [] })),
    };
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
    for (const page of this.#allPages()) {
      // Privacy mode and do not disturb never interrupt a call.
      page.mute(this.#config.settings.muted || page.service.muted || ((this.#privacy || this.quiet) && !page.inCall));
    }
  }

  // ---- Find, downloads, sign-in to proxies -------------------------------------

  find(text: unknown, forward: unknown): void {
    const page = this.active;
    if (!page || typeof text !== 'string') return;
    if (text) this.#finder.find(page.contents, text.slice(0, 200), forward !== false);
    else this.stopFind();
  }

  stopFind(): void {
    this.#finder.stop((this.search.isShown ? this.search.active : this.#views.get(this.#config.activeServiceId ?? ''))?.contents);
  }

  download(id: unknown, action: unknown): void {
    if (typeof id === 'number' && typeof action === 'string') this.#downloads.act(id, action);
  }

  // ---- Certificates --------------------------------------------------------

  async checkCertificate(): Promise<Result> {
    const active = this.#config.activeServiceId;
    return active ? this.#certificates.check(active) : { ok: false, error: t('Open a service first.') };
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
    // Locked in the meantime, by the time that passed.
    if (response !== 0 || this.#locked) return false;
    this.#forget(service.id);
    this.#apply(removeService(this.#config, service.id));
    return true;
  }

  #forget(serviceId: string): void {
    if (this.search.pages.some((page) => page.service.id === serviceId)) this.search.close();
    this.#closePage(serviceId);
    for (const rule of this.#config.offline) if (rule.serviceId === serviceId) void this.offline.forget(rule.id);
    this.sleeper.forget(serviceId);
    this.#icons.forget(serviceId);
    this.notices.forget(serviceId);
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
      this.#certificates.forget(id);
      if (this.search.pages.some((page) => page.service.workspaceId === id)) this.search.close();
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
    const { result: allowed } = removeWorkspace(this.#config, workspace.id);
    if (!allowed.ok) return allowed;
    const ownServices = (): Service[] => this.#config.services.filter((item) => item.workspaceId === workspace.id);
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning', message: t('Delete {name}?', { name: workspace.name }),
      detail: t('This removes {count} services and signs out of all of them on this computer. It cannot be undone.', { count: ownServices().length }),
      buttons: [t('Delete'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0 || this.#locked) return { ok: true };
    for (const service of ownServices()) this.#forget(service.id);
    // Only now: something else may have changed while the question was open.
    const { config, result } = removeWorkspace(this.#config, workspace.id);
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
    // The network has an action of its own, which also closes the pages.
    const settings = parseSettings({ ...this.#config.settings, ...change, networkOff: this.networkOff });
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
    this.energy.update();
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

  exportBackup(): Promise<Result> { return saveBackup(this.window, this.#config); }

  async importBackup(): Promise<Result> {
    const answer = await chooseBackup(this.window);
    if (!('config' in answer)) return answer;
    if (this.#locked) return { ok: true };
    const { config } = answer;
    this.browser.close();
    this.search.close();
    for (const id of [...this.#views.keys()]) this.#closePage(id);
    const gone = this.#config.workspaces.filter((item) => !config.workspaces.some((other) => other.id === item.id));
    for (const workspace of gone) await this.#clearWorkspace(workspace.id);
    this.#sessions.clear();
    this.sleeper.forgetAll();
    this.notices.list = [];
    const lost = this.#config.offline.filter((rule) => !config.offline.some((other) => other.id === rule.id));
    // A backup must not give the network back.
    this.#apply({ ...config, settings: { ...config.settings, networkOff: this.networkOff }, window: this.#config.window });
    for (const rule of lost) await this.offline.forget(rule.id);
    this.#refresh();
    this.#followLanguage();
    return { ok: true };
  }

  /** Remembers the window size. Called while the window is closing. */
  saveWindow(): void {
    this.#config = { ...this.#config, window: this.fit.ownSize };
    this.#save();
  }

  /** Closes every page together with the windows it opened. */
  close(): void {
    for (const timer of this.#timers) clearInterval(timer);
    this.sleeper.stop();
    this.offline.close();
    this.browser.close();
    this.search.close();
    for (const own of [...this.#windows.values()]) own.close();
    for (const page of this.#views.values()) page.close();
    this.#views.clear();
  }
}
