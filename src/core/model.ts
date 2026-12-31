/** Data model shared by the main process, the interface and the tests. */
import type { OfflineMatch, OfflinePage, OfflinePreview, OfflineRule, OfflineSettings, OfflineState } from './offline.js';
import type { Language } from './i18n.js';
import type { ThemeLook } from './palettes.js';
import type { PowerState, Saving } from './power.js';

/** An isolated group of services: same cookies, sign-ins and cache. */
export interface Workspace {
  readonly id: string;
  name: string;
  /** Color shown in the bar, as `#RRGGBB`. */
  color: string;
  proxy: ProxySettings;
  /** Its services are folded away in the bar. */
  collapsed: boolean;
  /** Outside these hours it is silent and asleep. Null is always. */
  scheduleId: string | null;
  /** Sites that the user has allowed to use the microphone or the camera, without asking again. */
  media: MediaGrant[];
}

/** `site` is the whole origin, such as `https://claude.ai`: another port or `http` is another site. */
export interface MediaGrant { site: string; kind: 'audio' | 'video' }

/** How a workspace reaches the internet. Passwords are asked, never saved. */
export interface ProxySettings {
  mode: 'system' | 'direct' | 'fixed' | 'pac';
  /** `host:port` for a fixed proxy, or the address of a PAC file. */
  address: string;
  /** Sites reached without the proxy, separated by commas. */
  bypass: string;
}

/** One web app inside one workspace. */
export interface Service {
  readonly id: string;
  name: string;
  /** Two or three letters shown on the tile. */
  code: string;
  workspaceId: string;
  /** Page opened first, and by "Back to start". */
  startUrl: string;
  /** Links that stay inside the window, e.g. `claude.ai/*`. */
  keep: string[];
  /** Sign-in pages that also stay inside, e.g. `accounts.google.com/*`. */
  auth: string[];
  /** Whether this service may show notifications. */
  notify: boolean;
  /** Hours in which it may show them, or null for always. */
  scheduleId: string | null;
  muted: boolean;
  /** A chat, mail or a site that the app does not know: asleep, it could miss something. */
  messages: boolean;
  /** Minutes without use before hibernation: 0 is never, null is the general choice. */
  hibernateAfter: number | null;
  /** Minutes between two checks while it sleeps: 0 is never, null is the general choice. */
  checkEvery: number | null;
  /** Minutes without use before going back to the start page: 0 is never. */
  homeAfter: number;
  /** Inverts the colors of a site that has no dark theme. */
  forceDark: boolean;
  /** Picture of the site, the initials, or an image of the user. */
  icon: 'site' | 'initials' | 'own';
  /** "Always awake": never put to sleep to save memory or energy, also with little charge. */
  awakeOnBattery: boolean;
  /** Opened at least once: only then is it worth checking while it sleeps. */
  used: boolean;
}

/** Hours of one day, as `HH:MM`. An end before the start passes midnight. */
export interface DayHours { on: boolean; from: string; to: string }

/** Named hours, one entry per day from Monday to Sunday. */
export interface Schedule { readonly id: string; name: string; days: DayHours[] }

/** One line of the notification filter. */
export interface Rule {
  readonly id: string;
  /** Words to look for. `*` stands for any text. */
  text: string;
  action: 'pass' | 'highlight';
  /** Services it applies to. Empty means all. */
  serviceIds: string[];
  /** Also outside the hours of the service. */
  anytime: boolean;
}

export interface BarSettings { position: 'left' | 'right' | 'top'; size: number }

/** Choices of the energy saver. Times are in minutes and 0 is never. */
export interface PowerSettings {
  mode: 'auto' | 'always' | 'never';
  /** Sleep of services with messages, and of the others. */
  sleepChatsAfter: number;
  sleepOthersAfter: number;
  checkEvery: number;
  /** Charge, in percent, below which all sleep but those always awake. */
  lowLevel: number;
  lowSleepChatsAfter: number;
  lowSleepOthersAfter: number;
  lowCheckEvery: number;
}

/** Choices that are not about a single service. */
export interface Settings {
  /** Language of the interface. `system` is that of the computer, when the app knows it. */
  language: Language | 'system';
  theme: 'system' | 'light' | 'dark' | 'black';
  /** Colors of each theme: the key of a palette or a color as `#rrggbb`. */
  palettes: Record<ThemeLook, string>;
  bar: BarSettings;
  /** The address and its buttons are in the bar of the window. */
  addressBar: boolean;
  /** Keep running, with notifications, after the window is closed. */
  keepRunning: boolean;
  /** Without it the window comes back by opening the app again. */
  trayIcon: boolean;
  /** Shortcut for Privacy mode that works in every app. */
  globalShortcut: boolean;
  muted: boolean;
  schedules: Schedule[];
  filter: { enabled: boolean; otherwise: 'hide' | 'silent'; rules: Rule[] };
  /** Minutes of inactivity of the computer before locking. 0 is never. */
  lockAfter: number;
  /** Minutes without use before a service sleeps, for those without a choice of their own: with messages, and the others. */
  sleepChatsAfter: number;
  hibernateAfter: number;
  /** The same outside the hours of its workspace. 0 is no difference. */
  restAfter: number;
  /** Minutes between two checks of a sleeping service. 0 is never. */
  checkEvery: number;
  /** Blur the last view shown while a service wakes up. */
  blurLastView: boolean;
  spellcheck: { enabled: boolean; languages: string[] };
  /** Do not disturb: null is off, 0 is until it is turned off, otherwise the end time. */
  quietUntil: number | null;
  /** The user has cut the network. It stays so after a restart. */
  networkOff: boolean;
  /** Memory in MB above which the least used services sleep. 0 is no limit. */
  memoryLimit: number;
  /** Minutes in which a service just used is left alone, whatever the memory. */
  graceAfter: number;
  askDownload: boolean;
  /** Notifications say which service and who, not what. */
  hideMessages: boolean;
  /** The two services that get a question written on Home. Null is found by the app. */
  ask: { left: string | null; right: string | null; send: boolean };
  /** What is on the screen when the app starts. */
  startWith: 'home' | 'last';
  power: PowerSettings;
  offline: OfflineSettings;
}

/** Two services side by side. The active one is one of them. */
export interface SplitView {
  left: string;
  right: string;
  /** Part of the width taken by the left one. */
  ratio: number;
}

/** Shown on the Home page: one service, or two side by side. */
export interface Favorite { left: string; right: string | null }

/** Everything saved on disk. It never holds cookies, passwords or messages. */
export interface Config {
  version: 1;
  workspaces: Workspace[];
  services: Service[];
  /** The service in use. Null is the Home page. */
  activeServiceId: string | null;
  split: SplitView | null;
  favorites: Favorite[];
  /** What to save for offline reading. The copies are in files of their own. */
  offline: OfflineRule[];
  /** Last size of the window, or null for the default one. */
  window: { width: number; height: number } | null;
  settings: Settings;
}

/**
 * Outcome of the certificate check for one site.
 *
 * - `public`: issued by an authority that browsers trust by default.
 * - `local`: trusted only because its authority was added to this computer.
 *   This is how company proxies and antivirus programs read traffic.
 * - `invalid`: refused, the page is not shown.
 * - `none`: plain http, nothing is encrypted.
 * - `unknown`: not checked yet.
 */
export type CertificateVerdict = 'public' | 'local' | 'invalid' | 'none' | 'unknown';

/** Certificate details of the page that is open now. */
export interface CertificateInfo {
  verdict: CertificateVerdict;
  host: string;
  subject: string;
  issuer: string;
  /** Certificate names from the site up to the root authority. */
  chain: string[];
  /** Times in milliseconds since 1970. */
  validFrom: number;
  validTo: number;
  fingerprint: string;
  /** When the check was made, in milliseconds since 1970. */
  checkedAt: number;
}

/** Live status of a service. Never saved. */
export interface ServiceStatus {
  opened: boolean;
  loading: boolean;
  unread: number;
  url: string;
  error: string | null;
  certificate: CertificateInfo | null;
  /** Other sites contacted by the same workspace whose certificate is not public. */
  otherLocalHosts: string[];
  audible: boolean;
  hibernated: boolean;
  /** Loading again: the last view is shown until the page is complete. */
  waking: boolean;
  /** Shown in a window of its own. */
  detached: boolean;
  /** Asleep, but open for a moment to look for news. */
  checking: boolean;
  /** Address of its icon inside the app, or null to show the initials. */
  icon: string | null;
}

/** Why a notification was shown or not. */
export type NotificationReason = 'shown' | 'privacy' | 'quiet' | 'service' | 'filter' | 'hours' | 'system';

/** One line of the notification list. Kept in memory only. */
export interface NotificationRecord {
  id: number;
  serviceId: string;
  title: string;
  body: string;
  at: number;
  reason: NotificationReason;
  highlight: boolean;
}

export interface DownloadInfo {
  id: number;
  name: string;
  received: number;
  /** 0 when the site does not say it. */
  total: number;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  canOpen: boolean;
}

export interface MemoryReport {
  totalKb: number;
  /** Processor use of the whole app, as a percentage of one core. */
  cpu: number;
  /** Memory of the app itself, without the services. */
  appKb: number;
  appCpu: number;
  /** Services that share a process are in the same row. */
  rows: Array<{ serviceIds: string[]; kb: number; cpu: number }>;
  /** Whether pages are drawn by the graphics card. */
  gpu: boolean;
}

/** A site or a proxy that asks for a user name and a password. */
export interface LoginRequest { id: number; host: string; isProxy: boolean }

/** What the interface receives every time something changes. */
export interface AppState {
  platform: string;
  /** Number of this version of the app. */
  version: string;
  /** Its date as `YYYY-MM-DD`, or null when it is not known. */
  released: string | null;
  /** The language in use. */
  language: Language;
  config: Config;
  status: Record<string, ServiceStatus>;
  privacy: boolean;
  /** Notifications held back since Privacy mode was turned on. */
  heldBack: number;
  locked: boolean;
  hasPin: boolean;
  touchId: boolean;
  downloads: DownloadInfo[];
  notifications: NotificationRecord[];
  memory: MemoryReport | null;
  /** Workspaces outside their hours. */
  resting: string[];
  /** The app starts at login, or null where it cannot. */
  openAtLogin: boolean | null;
  /** The system refused the last notification. */
  notificationsRefused: boolean;
  /** Do not disturb is on now. */
  quiet: boolean;
  power: PowerState & { saving: Saving };
  login: LoginRequest | null;
  offline: OfflineState;
  /** The pages that answer a question, or null. They are of no service, and are not saved. */
  search: SearchState | null;
  /** The small browser, or null when it is closed. */
  browser: BrowserState | null;
  /** Result of the search in the page, or null when it is closed. */
  find: { matches: number; current: number } | null;
  /** Dictionaries that can be chosen. Empty where the system decides. */
  dictionaries: string[];
}

export interface SearchState {
  question: string;
  /** False while the user looks at a service. */
  isShown: boolean;
  /** From left to right. */
  pages: Array<{ name: string; loading: boolean; error: string | null }>;
}

/** Page of the small browser where a site is looked at before it is saved. */
export interface BrowserState {
  url: string;
  title: string;
  loading: boolean;
  error: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
}

/**
 * What happens next to a service that is left alone.
 *
 * - `sleep`, `check`: it sleeps, or is checked for news, in these minutes.
 * - `used`: on the screen. `busy`: loading, with sound or with unsent text.
 * - `awake`: it never sleeps by itself. `unchecked`: it never looks for news.
 * - `closed`: it does not look for news now, outside its hours.
 */
export type Forecast = { kind: 'sleep' | 'check'; minutes: number } | { kind: 'used' | 'busy' | 'awake' | 'unchecked' | 'closed' };

/** Fields the user fills in to add a service. */
export type NewService = Pick<Service, 'name' | 'code' | 'workspaceId' | 'startUrl' | 'keep' | 'auth'>;

/** Result of an action that the user can get wrong. */
export type Result = { ok: true } | { ok: false; error: string };

/** Requests sent by the menus to the interface. */
export type Command = { name: 'find' | 'switch' | 'settings' | 'beside' | 'address' }
  | { name: 'edit'; serviceId: string }
  /** Opens the choices to save the page of a service. */
  | { name: 'offline'; serviceId: string; url: string; title: string }
  | { name: 'copies' }
  /** Reads the newest copy of a rule, or opens its choices. */
  | { name: 'offline-rule'; ruleId: string; action: 'read' | 'edit' };

/** Actions of the interface. The preload script offers exactly these. */
export interface DeskActions {
  getState(): Promise<AppState>;
  select(serviceId: string): Promise<void>;
  home(): Promise<void>;
  reload(): Promise<void>;
  /** Opens a service beside the one in use. */
  openBeside(serviceId: string): Promise<void>;
  closeSplit(): Promise<void>;
  /** Leaves the services and shows the Home page. */
  goHome(): Promise<void>;
  openFavorite(index: number): Promise<void>;
  addFavorite(serviceId: string): Promise<void>;
  /** Opens the menu of a favorite at the pointer. */
  favoriteMenu(index: number): Promise<void>;
  /** Changes the part of the width taken by the left page. */
  resizeSplit(ratio: number): Promise<void>;
  /** Hides the page while something of the interface must be seen. */
  setPanelOpen(open: boolean): Promise<void>;
  /** Opens the menu of a service at the pointer. */
  serviceMenu(serviceId: string): Promise<void>;
  addService(service: NewService): Promise<Result>;
  /** Adds several at once, or none. They are not opened. */
  addServices(services: NewService[]): Promise<Result>;
  updateService(serviceId: string, change: Partial<Service>): Promise<Result>;
  removeService(serviceId: string): Promise<boolean>;
  /** Puts a service before another one, or last when `beforeId` is null. */
  moveService(serviceId: string, beforeId: string | null): Promise<void>;
  /** Puts a workspace before another one, or last when `beforeId` is null. */
  moveWorkspace(workspaceId: string, beforeId: string | null): Promise<void>;
  /** Opens the menu of a workspace at the pointer. */
  workspaceMenu(workspaceId: string): Promise<void>;
  addWorkspace(name: string, color: string): Promise<Result>;
  updateWorkspace(workspaceId: string, change: Partial<Workspace>): Promise<Result>;
  removeWorkspace(workspaceId: string): Promise<Result>;
  updateSettings(change: Partial<Settings>): Promise<void>;
  setOpenAtLogin(on: boolean): Promise<Result>;
  /** Makes a new connection to the open site and reads its certificate. */
  checkCertificate(): Promise<Result>;
  hibernate(serviceId: string): Promise<void>;
  /** Puts to sleep all but the open one, those with sound and those with unsent text. */
  hibernateOthers(): Promise<void>;
  /** Measures memory and processor now. */
  measure(): Promise<void>;
  /** Lets the user choose an image of the computer as icon. */
  chooseIcon(serviceId: string): Promise<Result>;
  /** The pointer rests on a service: it can start to wake up. */
  prepare(serviceId: string): Promise<void>;
  /** Tells what happens next to a service, or null when there is nothing to say. */
  forecast(serviceId: string): Promise<Forecast | null>;
  /** Last view of a service as a `data:` address, or null. */
  lastView(serviceId: string): Promise<string | null>;
  detach(serviceId: string): Promise<void>;
  attach(serviceId: string): Promise<void>;
  setPrivacy(on: boolean): Promise<void>;
  /** Opens a new page for each of the chosen services, and writes the question there. */
  ask(question: string): Promise<Result>;
  /** Shows the answers again, closes them, or loads one of the pages again. */
  searchGo(where: 'show' | 'close' | 'reload', index?: number): Promise<void>;
  /** Closes every page and refuses every connection, or asks and allows them again. */
  setNetworkOff(off: boolean): Promise<void>;
  /** Opens the menu with the durations of do not disturb. */
  quietMenu(): Promise<void>;
  /** Opens the menu of the app, where the system has no place for it. */
  appMenu(): Promise<void>;
  /** Copies the address of the open page. */
  copyAddress(): Promise<void>;
  lock(): Promise<void>;
  unlock(pin: string): Promise<Result>;
  unlockWithTouchId(): Promise<Result>;
  /** Sets, changes or (with null) removes the PIN. */
  setPin(current: string, next: string | null): Promise<Result>;
  /** Signs out of every service and removes the PIN. */
  forgotPin(): Promise<void>;
  find(text: string, forward: boolean): Promise<void>;
  stopFind(): Promise<void>;
  download(id: number, action: 'open' | 'show' | 'cancel' | 'forget'): Promise<void>;
  clearNotifications(): Promise<void>;
  /** Shows a test notification and tells whether the system accepted it. */
  testNotification(): Promise<Result>;
  /** Opens the notification settings of the system. */
  openSystemNotifications(): Promise<void>;
  /** What the browser knows of the battery: Electron does not know the charge. */
  reportBattery(charging: boolean, level: number): Promise<void>;
  answerLogin(id: number, user: string | null, password: string): Promise<void>;
  /** Adds or changes what to save for offline reading. */
  saveOfflineRule(rule: OfflineRule): Promise<Result>;
  /** Opens an address in the small browser, or with an empty one only its bar. */
  browse(url: string): Promise<void>;
  browserGo(where: 'back' | 'forward' | 'reload' | 'close'): Promise<void>;
  /** Asks, then deletes cookies, sign-ins and cache of the small browser. */
  resetBrowser(): Promise<void>;
  /** Menu of an offline page, from its place in the bar. */
  offlineMenu(ruleId: string): Promise<void>;
  /** Asks, then deletes a rule with its copies. */
  removeOfflineRule(ruleId: string): Promise<void>;
  /** Shows how the first page would be saved. */
  previewOffline(rule: OfflineRule): Promise<OfflinePreview>;
  /** Makes a new edition now, also while the app is in use. */
  updateOffline(ruleId: string): Promise<void>;
  /** Ends the update. What has been saved until now stays. */
  stopOffline(): Promise<void>;
  /** Deletes one edition. */
  removeEdition(ruleId: string, editionId: string): Promise<void>;
  /** Asks, then deletes all the copies. The rules stay. */
  emptyOffline(): Promise<void>;
  /** A page of a copy: the first one without an address, or null when it is not there. */
  offlinePage(ruleId: string, editionId: string, url: string | null): Promise<OfflinePage | null>;
  /** Keeps a page also when its edition goes away. */
  pinOffline(ruleId: string, editionId: string, url: string, on: boolean): Promise<void>;
  searchOffline(text: string): Promise<OfflineMatch[]>;
  /** Saves a page with the next update of a rule. */
  askOffline(ruleId: string, url: string): Promise<void>;
  /** Opens a page of a copy on its site. */
  openOnline(ruleId: string, url: string): Promise<void>;
  /** Gives the inside of the window this width, or with null, when the reader closes, the one that it had before. */
  fitWindow(width: number | null): Promise<void>;
  exportBackup(): Promise<Result>;
  importBackup(): Promise<Result>;
}

export interface DeskApi extends DeskActions {
  onState(listener: (state: AppState) => void): void;
  onCommand(listener: (command: Command) => void): void;
}
