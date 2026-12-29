/** One isolated browser session for each workspace. */
import { desktopCapturer, dialog, session, systemPreferences, type BaseWindow, type DownloadItem, type Session, type WebContents } from 'electron';
import { CertificateLog, describeCertificate } from '../core/certificates.js';
import { mark, t } from '../core/i18n.js';
import { isSiteOf } from '../core/links.js';
import type { MediaGrant, Service, Settings } from '../core/model.js';
import { withoutPasskeys } from '../core/passkeys.js';
import { decidePermission, hasMedia } from '../core/permissions.js';
import type { ProxyConfig } from '../core/proxy.js';
import { GOOGLE_SIGN_IN } from '../core/user-agent.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowedProxy, watchSession } from './network-switch.js';
import { isCamera } from './offline-camera.js';
import { USE_CHROMIUM_RESULT } from './certificate-check.js';

const WORKER_PRELOAD = join(dirname(fileURLToPath(import.meta.url)), 'worker-preload.cjs');

export interface WorkspaceSession {
  readonly session: Session;
  readonly certificates: CertificateLog;
  /** Ends when the proxy is set. Nothing may be loaded before. */
  ready: Promise<void>;
}

/** Changes the proxy and drops the connections made without it. */
export function applyProxy(own: WorkspaceSession, proxy: ProxyConfig): void {
  own.ready = own.session.setProxy(allowedProxy(proxy)).then(() => own.session.closeAllConnections());
}

/** Turns the spell checker on or off. */
export function applySpellcheck(own: Session, choice: Settings['spellcheck']): void {
  own.setSpellCheckerEnabled(choice.enabled);
  // macOS finds the language by itself. Elsewhere this downloads dictionaries,
  // so it happens only after the user has chosen them.
  if (process.platform !== 'darwin' && choice.enabled) {
    own.setSpellCheckerLanguages(choice.languages.filter((code) => own.availableSpellCheckerLanguages.includes(code)));
  }
}

interface Options {
  workspaceId: string;
  userAgent: string;
  /** Full identity, with the names of the app and of Electron. */
  ownUserAgent: string;
  window: BaseWindow;
  /** Current services of the workspace: they can change while the app runs. */
  services: () => Service[];
  onCertificate: () => void;
  proxy: ProxyConfig;
  spellcheck: Settings['spellcheck'];
  onDownload: (item: DownloadItem) => void;
  onMedia: (contents: WebContents) => void;
  /** Sites of the workspace that may use microphone or camera without asking. The user can change them at any time. */
  media: () => readonly MediaGrant[];
  /** The user has allowed a site: from now on it does not ask. */
  onAllowed: (site: string, kinds: Array<MediaGrant['kind']>) => void;
  /** A background worker of a site wants to show a notification or a count. */
  onWorker: (scope: string, channel: 'page-notification' | 'page-badge', data: unknown, reply: (id: unknown) => void) => void;
  /** Whether a notification that did not pass through the page may be shown. */
  allowsUnread: (contents: WebContents | null, origin: string) => boolean;
}

export function createWorkspaceSession(options: Options): WorkspaceSession {
  // "persist:" keeps cookies and sign-ins on disk, in a folder of its own.
  const own = session.fromPartition(`persist:workspace-${options.workspaceId}`);
  const certificates = new CertificateLog();
  const result: WorkspaceSession = { session: own, certificates, ready: Promise.resolve() };
  watchSession(own);
  applyProxy(result, options.proxy);
  applySpellcheck(own, options.spellcheck);
  // Workers are apart from the pages: they need a script and a channel of their own.
  if (!own.getPreloadScripts().some((script) => script.filePath === WORKER_PRELOAD)) {
    own.registerPreloadScript({ type: 'service-worker', filePath: WORKER_PRELOAD });
  }
  own.serviceWorkers.removeAllListeners('running-status-changed');
  own.serviceWorkers.on('running-status-changed', ({ runningStatus, versionId }) => {
    if (runningStatus !== 'starting') return;
    const worker = own.serviceWorkers.getWorkerFromVersionID(versionId);
    for (const channel of ['page-notification', 'page-badge'] as const) {
      worker?.ipc.on(channel, (_event, data: unknown) => options.onWorker(worker.scope, channel, data, (id) => {
        if (!worker.isDestroyed()) worker.send('page-notification-click', id);
      }));
    }
  });
  // The same session is prepared again after a backup is restored.
  own.removeAllListeners('will-download');
  own.on('will-download', (event, item, contents) => {
    if (isCamera(contents)) event.preventDefault();
    else options.onDownload(item);
  });
  own.setUserAgent(options.userAgent);

  // Google accepts the real identity on its sign-in pages, not the cleaned one.
  own.webRequest.onBeforeSendHeaders({ urls: GOOGLE_SIGN_IN }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, 'User-Agent': options.ownUserAgent } });
  });

  // Pages and frames only: other files have no use for the rule.
  own.webRequest.onHeadersReceived({ urls: ['<all_urls>'], types: ['mainFrame', 'subFrame'] }, (details, callback) => {
    callback({ responseHeaders: withoutPasskeys(details.responseHeaders) });
  });

  // Only observes: the decision always stays with Chromium.
  own.setCertificateVerifyProc((request, callback) => {
    certificates.record(describeCertificate(request));
    options.onCertificate();
    callback(USE_CHROMIUM_RESULT);
  });

  const keep = (): string[] => options.services().flatMap((service) => service.keep);
  /** Questions about microphone and camera that are open now. */
  const asking = new Map<string, Promise<boolean>>();
  /** What was refused, until the app is closed. Without this a page could ask without end. */
  const refused = new Set<string>();
  /** One question about the screen at a time: a yes must not be used by another request. */
  let isAskingScreen = false;

  // Asked when a page uses a feature.
  own.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (isCamera(contents)) return callback(false);
    const origin = 'securityOrigin' in details && details.securityOrigin ? details.securityOrigin : details.requestingUrl;
    const decision = decidePermission(permission, origin, keep());
    if (decision !== 'ask') return callback(decision === 'allow');
    if (permission === 'display-capture') {
      if (isAskingScreen) return callback(false);
      isAskingScreen = true;
      // The answer is not kept, and the list of what to share comes after it.
      // The old way (chromeMediaSource) looks the same from here, but skips the list.
      void askForRecording(options.window, new URL(origin).host).then(callback, () => callback(false)).finally(() => { isAskingScreen = false; });
      return;
    }

    const kinds = 'mediaTypes' in details ? [...(details.mediaTypes ?? [])].sort() : [];
    // Without a kind it is an old way to record the screen without asking.
    if (kinds.length === 0) return callback(false);
    const site = new URL(origin).origin;
    const key = `${site} ${kinds.join('+')}`;
    // Pages often ask several times in a row: one question is enough.
    let answer = asking.get(key);
    if (!answer) {
      const isKnown = hasMedia(options.media(), site, kinds);
      if (!isKnown && refused.has(key)) return callback(false);
      // macOS is asked each time: there the user can take it back from the whole app.
      answer = (isKnown ? allowedBySystem(kinds) : askForMedia(options.window, new URL(origin).host, kinds)).then((granted) => {
        if (granted && !isKnown) options.onAllowed(site, kinds);
        if (!granted && !isKnown) refused.add(key);
        return granted;
      }).finally(() => asking.delete(key));
      asking.set(key, answer);
    }
    void answer.then((granted) => {
      if (granted) options.onMedia(contents);
      callback(granted);
    }, () => callback(false));
  });

  // Asked when a page only wants to know whether it could use a feature.
  own.setPermissionCheckHandler((contents, permission, origin) => {
    if (isCamera(contents)) return false;
    // Pages use the app's own notifications (see page-preload). What arrives
    // here comes from frames and background workers.
    if (permission === 'notifications' && !options.allowsUnread(contents, origin)) return false;
    const decision = decidePermission(permission, origin, keep());
    if (decision !== 'ask') return decision === 'allow';
    const site = new URL(origin).origin;
    return options.media().some((item) => item.site === site) || ![...refused].some((key) => key.startsWith(`${site} `));
  });

  // USB, serial, HID and Bluetooth devices are never offered to web pages.
  own.setDevicePermissionHandler(() => false);

  // Screen sharing: the system shows its own list, or the app a simple one.
  own.setDisplayMediaRequestHandler((request, callback) => {
    // An empty answer would be an error: null is how Electron says "refused".
    const refuse = (): void => callback(null as unknown as Electron.Streams);
    const host = isSiteOf(request.securityOrigin, keep()) ? new URL(request.securityOrigin).host : null;
    if (!host) return refuse();
    askForScreen(options.window, host).then((video) => (video ? callback({ video }) : refuse()), refuse);
  }, { useSystemPicker: true });

  return result;
}

/** Asks the user, then macOS, for microphone or camera. */
async function askForMedia(window: BaseWindow, host: string, kinds: ReadonlyArray<MediaGrant['kind']>): Promise<boolean> {
  const [camera, microphone] = [kinds.includes('video'), kinds.some((kind) => kind !== 'video')];
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    // Whole sentences: the words around the names change in some languages.
    message: t(camera && microphone ? mark('Let {host} use the camera and the microphone?') : camera ? mark('Let {host} use the camera?') : mark('Let {host} use the microphone?'), { host }),
    detail: t('If you allow it, it does not ask again. You can take it back in Settings, Privacy.'),
    buttons: [t('Allow'), t('Do not allow')],
    // Enter and Esc both choose the safe answer.
    defaultId: 1,
    cancelId: 1,
  });
  return response === 0 && allowedBySystem(kinds);
}

/** macOS has a permission of its own for the whole app. It shows a question only the first time. */
async function allowedBySystem(kinds: ReadonlyArray<MediaGrant['kind']>): Promise<boolean> {
  if (process.platform !== 'darwin') return true;
  for (const kind of kinds) {
    if (!(await systemPreferences.askForMediaAccess(kind === 'video' ? 'camera' : 'microphone'))) return false;
  }
  return true;
}

/** Asks before a site records the screen, in any way. */
async function askForRecording(window: BaseWindow, host: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: t('Let {host} record your screen?', { host }),
    detail: t('Most sites then let you choose what to share. A few record the whole screen at once.'),
    buttons: [t('Allow'), t('Do not allow')],
    defaultId: 1,
    cancelId: 1,
  });
  return response === 0;
}

/** Lets the user choose what to share, where the system has no list. */
async function askForScreen(window: BaseWindow, host: string): Promise<Electron.DesktopCapturerSource | null> {
  const sources = (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).slice(0, 12);
  const { response } = await dialog.showMessageBox(window, {
    type: 'question', message: t('What do you want to share with {host}?', { host }),
    buttons: [t('Cancel'), ...sources.map((source) => source.name.slice(0, 60))], defaultId: 0, cancelId: 0,
  });
  return sources[response - 1] ?? null;
}
