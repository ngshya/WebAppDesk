/**
 * What the tests on the real application share. They use small local sites
 * instead of real services: no account is needed and nothing is sent to anyone.
 *
 * Each test starts from a new app with a new folder, so it can run alone and
 * one that fails does not take the others with it.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach } from 'node:test';
import electronPath from 'electron';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import type { AppState, Config, DeskActions, Service } from '../../src/core/model.js';
import { defaultSettings } from '../../src/core/settings.js';

/** Data folder of the app of this test. */
export let folder = '';
export let configPath = '';
export const servers: Server[] = [];
export let app: ElectronApplication;
export let ui: Page;
export let site = '';
export let login = '';
export let secure = '';

/** Title of every local page. The number is its unread count. */
export let title = '(4) Site';
export const setTitle = (value: string): void => { title = value; };

/** An address written in a page as text, never as HTML. */
export const asText = (text: string): string => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

export const page: RequestListener = (request, response) => {
  if (request.url === '/icon.svg') {
    response.setHeader('content-type', 'image/svg+xml');
    return void response.end('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>parent.hacked = 1</script><rect width="10" height="10" fill="red"/></svg>');
  }
  if (request.url === '/favicon.ico') return void response.writeHead(404).end();
  if (request.url === '/file') {
    response.setHeader('content-disposition', 'attachment; filename="report.pdf"');
    return void response.end('content');
  }
  if (request.url === '/worker.js') {
    response.setHeader('content-type', 'text/javascript');
    // Like Telegram: it asks which ones are there before it shows another, and closes those already read.
    return void response.end(`const allowed = async () => [Notification.permission, (await navigator.permissions.query({ name: 'notifications' })).state].join();
    onnotificationclick = (event) => event.waitUntil((async () => {
      const [page] = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Many sites tell the page which chat to open only after this.
      (await page.focus()).postMessage('open ' + event.notification.data.id);
    })());
    onmessage = async (event) => {
      if (event.data === 'allowed') return event.source.postMessage(await allowed());
      const tags = async (filter) => (await registration.getNotifications(filter)).map((item) => item.tag + item.data.id).join();
      const before = await tags();
      for (const id of [1, 2]) await registration.showNotification('from worker', { tag: 'chat', data: { id } });
      await registration.showNotification('from worker', { tag: 'other', data: { id: 3 } });
      const [all, one] = [await tags(), await tags({ tag: 'chat' })];
      for (const item of await registration.getNotifications()) item.close();
      event.source.postMessage([before, all, one, await tags()].join(' | '));
    };`);
  }
  response.setHeader('content-type', 'text/html');
  // Like WhatsApp: loaded for the browser, but for a while it shows only its own loading screen.
  if (request.url === '/splash') {
    return void response.end(`<title>${title}</title><body>Loading your chats <progress></progress>
      <script>setTimeout(() => { document.body.textContent = 'message '.repeat(400); }, 3000)</script>`);
  }
  response.end(`<title>${title}</title><link rel="icon" href="/icon.svg"><h1>${asText(request.url ?? '')}</h1>`);
};

export const listen = async (server: Server): Promise<number> => {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};

/** Only where nothing tells the end: to see that something does not happen. */
export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Waits for a condition, because pages load in their own time. */
export async function until<T>(read: () => Promise<T>, wanted: (value: T) => boolean, what: string, limit = 10_000, step = 60): Promise<T> {
  const deadline = Date.now() + limit;
  for (;;) {
    const value = await read();
    if (wanted(value)) return value;
    if (Date.now() > deadline) throw new Error(`${what}: last value ${JSON.stringify(value)}`);
    await pause(step);
  }
}

/** The timers of the main process: see clock.cts. */
export const clock = {
  /** Does now what the app does each time that these seconds pass. */
  ring: async (seconds: number): Promise<void> => {
    const count = await app.evaluate(({}, period) => (globalThis as unknown as { clock: { ring: (ms: number) => number } }).clock.ring(period), seconds * 1_000);
    assert.ok(count > 0, `the app does something every ${seconds} seconds`);
  },
  /** From now on waits of these lengths, in milliseconds, last as told. */
  hurry: (waits: Record<number, number>): Promise<void> => app.evaluate(({}, value) => { Object.assign((globalThis as unknown as { clock: { hurry: object } }).clock.hurry, value); }, waits),
  /** The waits made shorter until now. */
  begun: (): Promise<number[]> => app.evaluate(() => (globalThis as unknown as { clock: { begun: number[] } }).clock.begun),
  /** Moves the time of the day forward. */
  skip: (minutes: number): Promise<void> => app.evaluate(({}, ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms; }, minutes * 60_000),
};

/** A battery, or a plug, that this computer may not have. */
export async function power(onBattery: boolean, level: number): Promise<void> {
  await app.evaluate(({ powerMonitor }, on) => { powerMonitor.isOnBatteryPower = () => on; }, onBattery);
  await call('reportBattery', !onBattery, level);
}

/** Adds a service with a page of its own. Quiet ones can get a question. @returns Its id. */
export async function addSite(name: string, url: string, { quiet = false, keep = `${new URL(url).host}/*` } = {}): Promise<string> {
  assert.deepEqual(await call('addService', { name, code: name.slice(0, 2), workspaceId: 'w', startUrl: url, keep: [keep], auth: [] }), { ok: true });
  const { id } = (await state()).config.services.findLast((item) => item.name === name)!;
  if (quiet) await call('updateService', id, { messages: false });
  return id;
}

/** Calls an action of the interface, as its buttons do. */
export const call = <T = unknown>(name: keyof DeskActions, ...args: unknown[]): Promise<T> =>
  ui.evaluate(([action, values]) => (window as unknown as { desk: Record<string, (...items: unknown[]) => unknown> }).desk[action]!(...values),
    [name, args] as const) as Promise<T>;
export const state = (): Promise<AppState> => call<AppState>('getState');
/** Answers the next system dialogs with the button at this position. */
export const answerDialogs = (response: number): Promise<void> => app.evaluate(({ dialog }, value) => {
  dialog.showMessageBox = (async () => ({ response: value, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
}, response);
/** Where the page on the screen is. One that is only being prepared waits in the corner, with one pixel inside. */
export const placeOfPage = () => app.evaluate(({ BrowserWindow }) => {
  const window = BrowserWindow.getAllWindows()[0]!;
  const [width] = window.getContentSize() as [number, number];
  return window.contentView.children.filter((view) => view.getVisible()).map((view) => view.getBounds()).find((bounds) => bounds.x < width - 1);
});
/** Shows a notification from the page and returns what the app decided. */
export async function notifyFrom(title: string, body: string): Promise<string | undefined> {
  const before = (await state()).notifications[0]?.id ?? 0;
  await inPage(site, `new Notification(${JSON.stringify(title)}, { body: ${JSON.stringify(body)} }); 1`);
  const next = await until(state, (value) => (value.notifications[0]?.id ?? 0) > before, 'notification');
  return next.notifications[0]?.reason;
}

/** Runs code inside the page of a service, as the site itself would. */
export const inPage = (url: string, code: string): Promise<unknown> =>
  app.evaluate(({ webContents }, [address, script]) => {
    const contents = webContents.getAllWebContents().find((item) => item.getURL().startsWith(address!));
    if (!contents) throw new Error(`no page at ${address}`);
    return contents.executeJavaScript(script!, true);
  }, [url, code]);

export const urls = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().map((item) => item.getURL()));
export const opened = () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);

/** Tile of a service. Its label can end with the unread count. */
export const tile = (name: string) => ui.locator('nav').getByRole('button', { name: new RegExp(`^${name}(, \\d+ unread)?$`) });

export async function open(name: string): Promise<void> {
  await tile(name).click();
  await until(state, (value) => {
    const service = value.config.services.find((item) => item.name === name)!;
    const status = value.status[service.id];
    return value.config.activeServiceId === service.id && status?.opened === true && !status.loading;
  }, `opening ${name}`);
}

/** Runs code in the page of "Site work". That of "Site personal" has the same address, so the session decides. */
export const inWork = (code: string): Promise<unknown> =>
  app.evaluate(({ session, webContents }, [address, script]) => webContents.getAllWebContents()
    .find((item) => item.getURL().startsWith(address!) && item.session === session.fromPartition('persist:workspace-w'))!.executeJavaScript(script!, true), [site, code]);

/** Leaves on the page of work what a sign-in leaves. Later it must be there, or be gone. */
export async function signIn(): Promise<void> {
  await open('Site work');
  await inWork(`document.cookie = 'account=work; max-age=9999'; localStorage.account = 'work'`);
}

/** @param flags More options for the browser engine. */
export async function launch({ locked = false, flags = [] as string[] } = {}): Promise<void> {
  app = await _electron.launch({
    executablePath: electronPath as unknown as string,
    args: ['-r', fileURLToPath(new URL('clock.cjs', import.meta.url)), '.', `--user-data-dir=${folder}`, ...flags],
    timeout: 20_000,
    // The driver would otherwise force light colors on every page.
    colorScheme: null,
  });
  ui = await app.firstWindow();
  await (locked ? ui.getByRole('heading', { name: 'WebAppDesk is locked' }) : tile('Site work')).waitFor();
  ui.setDefaultTimeout(10_000);
  // Links to the outside are recorded instead of opening a real browser.
  await app.evaluate(({ Notification, shell }) => {
    const list: string[] = [];
    (globalThis as unknown as { opened: string[] }).opened = list;
    shell.openExternal = async (url: string) => { list.push(url); };
    // This computer may have no notifications at all: here they always succeed.
    Notification.isSupported = () => true;
    Notification.prototype.show = function show() { setTimeout(() => this.emit('show', {})); };
  });
}

before(async () => {
  // The app always uses the sandbox, and the sandbox never starts as root.
  assert.notEqual(process.getuid?.(), 0, 'Run these tests as a normal user, not as root.');
  site = `http://localhost:${await listen(createServer(page))}`;
  login = `http://localhost:${await listen(createServer(page))}`;
  // A certificate that nobody trusts, as in a crude interception.
  const keys = mkdtempSync(join(tmpdir(), 'wad-keys-'));
  const [key, cert] = [join(keys, 'key.pem'), join(keys, 'cert.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  secure = `https://localhost:${await listen(createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, page) as unknown as Server)}`;
  rmSync(keys, { recursive: true });
});

/** Two workspaces, with the same site in both and one with a wrong certificate. */
function firstConfig(): Config {
  const service = (id: string, name: string, workspaceId: string, base: string): Service => ({
    id, name, code: id.toUpperCase(), workspaceId, startUrl: `${base}/start`,
    keep: [`${new URL(base).host}/*`], auth: [`${new URL(login).host}/*`],
    notify: true, scheduleId: null, muted: false, messages: true, hibernateAfter: null, homeAfter: 0, forceDark: false,
    checkEvery: null, icon: 'site', used: false, awakeOnBattery: false,
  });
  return {
    version: 1, activeServiceId: null, split: null, favorites: [], offline: [], window: null, settings: { ...defaultSettings(), language: 'en', startWith: 'last' },
    workspaces: [{ id: 'w', name: 'Work', color: '#F4B942', proxy: { mode: 'direct', address: '', bypass: '' }, collapsed: false, scheduleId: null, media: [] }, { id: 'p', name: 'Personal', color: '#7FD0BA', proxy: { mode: 'direct', address: '', bypass: '' }, collapsed: false, scheduleId: null, media: [] }],
    services: [service('sw', 'Site work', 'w', site), service('sp', 'Site personal', 'p', site), service('bad', 'Broken certificate', 'w', secure)],
  };
}

beforeEach(async () => {
  title = '(4) Site';
  folder = mkdtempSync(join(tmpdir(), 'wad-e2e-'));
  configPath = join(folder, 'config.json');
  writeFileSync(configPath, JSON.stringify(firstConfig()));
  await launch();
});

afterEach(async () => {
  await app.close();
  const errors = join(folder, 'errors.log');
  assert.equal(existsSync(errors) ? readFileSync(errors, 'utf8') : '', '', 'nothing went wrong behind the scenes');
  // Processes of the browser can still be writing for a moment.
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

after(() => {
  for (const server of servers) { server.closeAllConnections(); server.close(); }
});
