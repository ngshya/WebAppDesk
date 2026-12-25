/** One isolated browser session for each workspace. */
import { dialog, session, systemPreferences, type BaseWindow, type Session } from 'electron';
import { CertificateLog, describeCertificate } from '../core/certificates.js';
import type { Service } from '../core/model.js';
import { withoutPasskeys } from '../core/passkeys.js';
import { decidePermission } from '../core/permissions.js';
import { GOOGLE_SIGN_IN } from '../core/user-agent.js';
import { USE_CHROMIUM_RESULT } from './certificate-check.js';

export interface WorkspaceSession {
  readonly session: Session;
  readonly certificates: CertificateLog;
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
}

export function createWorkspaceSession(options: Options): WorkspaceSession {
  // "persist:" keeps cookies and sign-ins on disk, in a folder of its own.
  const own = session.fromPartition(`persist:workspace-${options.workspaceId}`);
  const certificates = new CertificateLog();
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
  /** Answers about microphone and camera, kept until the app is closed. */
  const answers = new Map<string, Promise<boolean>>();
  const refused = new Set<string>();

  // Asked when a page uses a feature.
  own.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const origin = 'securityOrigin' in details && details.securityOrigin ? details.securityOrigin : details.requestingUrl;
    const decision = decidePermission(permission, origin, keep());
    if (decision !== 'ask') return callback(decision === 'allow');

    const kinds = 'mediaTypes' in details ? [...(details.mediaTypes ?? [])].sort() : [];
    // Without a kind it is a screen or tab capture: not offered in this version.
    if (kinds.length === 0) return callback(false);
    const host = new URL(origin).host;
    const key = `${host} ${kinds.join('+')}`;
    // Pages often ask several times in a row: one question is enough.
    let answer = answers.get(key);
    if (!answer) {
      answer = askForMedia(options.window, host, kinds);
      answers.set(key, answer);
    }
    void answer.then((granted) => {
      if (!granted) refused.add(host);
      callback(granted);
    }, () => callback(false));
  });

  // Asked when a page only wants to know whether it could use a feature.
  own.setPermissionCheckHandler((_contents, permission, origin) => {
    const decision = decidePermission(permission, origin, keep());
    return decision === 'allow' || (decision === 'ask' && !refused.has(new URL(origin).host));
  });

  // USB, serial, HID and Bluetooth devices are never offered to web pages.
  own.setDevicePermissionHandler(() => false);

  return { session: own, certificates };
}

/** Asks the user, then macOS, for microphone or camera. */
async function askForMedia(window: BaseWindow, host: string, kinds: string[]): Promise<boolean> {
  const names = kinds.map((kind) => (kind === 'video' ? 'camera' : 'microphone')).join(' and ');
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: `Let ${host} use the ${names}?`,
    detail: 'The answer is valid until you quit WebAppDesk.',
    buttons: ['Allow', "Don't allow"],
    // Enter and Esc both choose the safe answer.
    defaultId: 1,
    cancelId: 1,
  });
  if (response !== 0) return false;
  if (process.platform !== 'darwin') return true;
  for (const kind of kinds) {
    if (!(await systemPreferences.askForMediaAccess(kind === 'video' ? 'camera' : 'microphone'))) return false;
  }
  return true;
}
