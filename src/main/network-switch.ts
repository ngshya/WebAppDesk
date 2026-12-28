/**
 * The switch that cuts the network for every session of the app.
 *
 * New connections are refused in two ways, so one mistake is not enough: each
 * request is cancelled, and the proxy is an address where nobody answers. The
 * network emulation of Electron is not used: it lets background workers out.
 * `closeAllConnections` leaves the connections in use open, so the pages must be
 * closed by the desk, and the workers are stopped here.
 */
import { session, WebContentsView, type Session } from 'electron';
import type { ProxyConfig } from '../core/proxy.js';
import { within } from '../core/wait.js';

const ALL = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };
/** Nothing listens on port 1. Without the second part, this computer would be reached without the proxy. */
const NOWHERE: ProxyConfig = { mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:1', proxyBypassRules: '<-loopback>' };

let isCut = false;
const watched = new Set<Session>();

export const isNetworkCut = (): boolean => isCut;
/** The proxy to set now: the one chosen, or none that works. */
export const allowedProxy = (chosen: ProxyConfig): ProxyConfig => (isCut ? NOWHERE : chosen);

/** From now on the switch acts on this session too. Whoever sets its proxy must ask `allowedProxy`. */
export function watchSession(own: Session): void {
  watched.add(own);
  // While the network is on, the requests of the sites are not touched at all.
  if (isCut) refuse(own);
}
/** For a session that is used for a moment. It may be used again, when the network is back. */
export function forgetSession(own: Session): void {
  watched.delete(own);
  if (isCut) own.webRequest.onBeforeRequest(ALL, null);
}

function refuse(own: Session): void {
  own.webRequest.onBeforeRequest(ALL, isCut ? (_details, callback) => callback({ cancel: true }) : null);
}

/** Refuses every new connection, at once. Those in use end with `endConnections`, when the pages are closed. */
export function cutNetwork(): void {
  isCut = true;
  for (const own of [session.defaultSession, ...watched]) {
    refuse(own);
    void own.setProxy(NOWHERE);
  }
}

/** Ends what goes on without a page: connections at rest, and the workers that sites leave behind. */
export async function endConnections(): Promise<void> {
  await Promise.all([...watched].map(async (own) => {
    await own.closeAllConnections();
    if (Object.keys(own.serviceWorkers.getAllRunning()).length > 0) await stopWorkers(own);
  }));
}

/** Electron has no call for it. An empty page asks Chromium, for all the workers of its session. */
async function stopWorkers(own: Session): Promise<void> {
  const { webContents } = new WebContentsView({ webPreferences: { session: own, sandbox: true } });
  try {
    await webContents.loadURL('about:blank');
    webContents.debugger.attach();
    await within(3_000, webContents.debugger.sendCommand('ServiceWorker.enable'), null);
    await within(3_000, webContents.debugger.sendCommand('ServiceWorker.stopAllWorkers'), null);
  } finally {
    webContents.close();
  }
}

/** Allows connections again. The proxies of the workspaces are set by the desk, which knows them. */
export async function restoreNetwork(): Promise<void> {
  isCut = false;
  for (const own of [session.defaultSession, ...watched]) refuse(own);
  await session.defaultSession.setProxy({ mode: 'system' });
}
