/**
 * Tests on the real application, with small local sites instead of real
 * services: no account is needed and nothing is sent to anyone.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test as run } from 'node:test';
import electronPath from 'electron';
import { _electron, type ElectronApplication, type Locator, type Page } from 'playwright-core';
import type { AppState, Config, DeskActions, Service } from '../../src/core/model.js';
import { defaultSettings } from '../../src/core/settings.js';

/**
 * The tests are in three parts of about two minutes, each of which starts from
 * a new app. `E2E_PART=2` runs only the second, so that more computers can work
 * at the same time. Without it, all of them run one after the other.
 */
const PARTS = 3;
const wanted = process.env.E2E_PART ? Number(process.env.E2E_PART) : null;
if (wanted !== null && !(Number.isInteger(wanted) && wanted >= 1 && wanted <= PARTS)) throw new Error(`E2E_PART goes from 1 to ${PARTS}`);
/** Part of the tests that follow. The last test belongs to every part. */
let part: number | 'every' = 1;
type Body = () => Promise<void>;
function test(name: string, ...rest: [Body] | [{ timeout: number }, Body]): void {
  if (wanted !== null && part !== 'every' && part !== wanted) return;
  const [body, options] = rest.length === 1 ? [rest[0], {}] : [rest[1], rest[0]];
  void run(name, options, body);
}

const folder = mkdtempSync(join(tmpdir(), 'wad-e2e-'));
const configPath = join(folder, 'config.json');
const servers: Server[] = [];
let app: ElectronApplication;
let ui: Page;
let site = '';
let login = '';
let secure = '';

/** Title of every local page. The number is its unread count. */
let title = '(4) Site';

const page: RequestListener = (request, response) => {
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
    return void response.end(`onmessage = (event) => registration.showNotification('from worker')
      .then(() => event.source.postMessage('shown'), () => event.source.postMessage('refused'));`);
  }
  response.setHeader('content-type', 'text/html');
  // Like WhatsApp: loaded for the browser, but for a while it shows only its own loading screen.
  if (request.url === '/splash') {
    return void response.end(`<title>${title}</title><body>Loading your chats <progress></progress>
      <script>setTimeout(() => { document.body.textContent = 'message '.repeat(400); }, 3000)</script>`);
  }
  response.end(`<title>${title}</title><link rel="icon" href="/icon.svg"><h1>${request.url}</h1>`);
};

const listen = async (server: Server): Promise<number> => {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};

/** Waits for a condition, because pages load in their own time. */
async function until<T>(read: () => Promise<T>, wanted: (value: T) => boolean, what: string, limit = 10_000): Promise<T> {
  const deadline = Date.now() + limit;
  for (;;) {
    const value = await read();
    if (wanted(value)) return value;
    if (Date.now() > deadline) throw new Error(`${what}: last value ${JSON.stringify(value)}`);
    await new Promise((done) => setTimeout(done, 60));
  }
}

/** Calls an action of the interface, as its buttons do. */
const call = <T = unknown>(name: keyof DeskActions, ...args: unknown[]): Promise<T> =>
  ui.evaluate(([action, values]) => (window as unknown as { desk: Record<string, (...items: unknown[]) => unknown> }).desk[action]!(...values),
    [name, args] as const) as Promise<T>;
const state = (): Promise<AppState> => call<AppState>('getState');
/** Answers the next system dialogs with the button at this position. */
const answerDialogs = (response: number): Promise<void> => app.evaluate(({ dialog }, value) => {
  dialog.showMessageBox = (async () => ({ response: value, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
}, response);
/** Where the page on the screen is. One that is only being prepared waits in the corner, with one pixel inside. */
const placeOfPage = () => app.evaluate(({ BrowserWindow }) => {
  const window = BrowserWindow.getAllWindows()[0]!;
  const [width] = window.getContentSize() as [number, number];
  return window.contentView.children.filter((view) => view.getVisible()).map((view) => view.getBounds()).find((bounds) => bounds.x < width - 1);
});
/** Shows a notification from the page and returns what the app decided. */
async function notifyFrom(title: string, body: string): Promise<string | undefined> {
  const before = (await state()).notifications[0]?.id ?? 0;
  await inPage(site, `new Notification(${JSON.stringify(title)}, { body: ${JSON.stringify(body)} }); 1`);
  const next = await until(state, (value) => (value.notifications[0]?.id ?? 0) > before, 'notification');
  return next.notifications[0]?.reason;
}

/** Runs code inside the page of a service, as the site itself would. */
const inPage = (url: string, code: string): Promise<unknown> =>
  app.evaluate(({ webContents }, [address, script]) => {
    const contents = webContents.getAllWebContents().find((item) => item.getURL().startsWith(address!));
    if (!contents) throw new Error(`no page at ${address}`);
    return contents.executeJavaScript(script!, true);
  }, [url, code]);

const urls = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().map((item) => item.getURL()));
const opened = () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);

/** Tile of a service. Its label can end with the unread count. */
const tile = (name: string) => ui.locator('nav').getByRole('button', { name: new RegExp(`^${name}(, \\d+ unread)?$`) });

async function open(name: string): Promise<void> {
  await tile(name).click();
  await until(state, (value) => {
    const service = value.config.services.find((item) => item.name === name)!;
    const status = value.status[service.id];
    return value.config.activeServiceId === service.id && status?.opened === true && !status.loading;
  }, `opening ${name}`);
}

/** Runs code in the page of "Site work". That of "Site personal" has the same address, so the session decides. */
const inWork = (code: string): Promise<unknown> =>
  app.evaluate(({ session, webContents }, [address, script]) => webContents.getAllWebContents()
    .find((item) => item.getURL().startsWith(address!) && item.session === session.fromPartition('persist:workspace-w'))!.executeJavaScript(script!, true), [site, code]);

/** Leaves on the page of work what a sign-in leaves. Later it must be there, or be gone. */
async function signIn(): Promise<void> {
  await open('Site work');
  await inWork(`document.cookie = 'account=work; max-age=9999'; localStorage.account = 'work'`);
}

async function launch({ locked = false } = {}): Promise<void> {
  app = await _electron.launch({
    executablePath: electronPath as unknown as string,
    args: ['.', `--user-data-dir=${folder}`],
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
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  secure = `https://localhost:${await listen(createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, page) as unknown as Server)}`;

  const service = (id: string, name: string, workspaceId: string, base: string): Service => ({
    id, name, code: id.toUpperCase(), workspaceId, startUrl: `${base}/start`,
    keep: [`${new URL(base).host}/*`], auth: [`${new URL(login).host}/*`],
    notify: true, scheduleId: null, muted: false, messages: true, hibernateAfter: null, homeAfter: 0, forceDark: false,
    checkEvery: null, icon: 'site', used: false, awakeOnBattery: false,
  });
  const config: Config = {
    version: 1, activeServiceId: null, split: null, favorites: [], offline: [], window: null, settings: { ...defaultSettings(), language: 'en', startWith: 'last' },
    workspaces: [{ id: 'w', name: 'Work', color: '#F4B942', proxy: { mode: 'direct', address: '', bypass: '' }, collapsed: false, scheduleId: null }, { id: 'p', name: 'Personal', color: '#7FD0BA', proxy: { mode: 'direct', address: '', bypass: '' }, collapsed: false, scheduleId: null }],
    services: [service('sw', 'Site work', 'w', site), service('sp', 'Site personal', 'p', site), service('bad', 'Broken certificate', 'w', secure)],
  };
  mkdirSync(folder, { recursive: true });
  writeFileSync(configPath, JSON.stringify(config));
  await launch();
});

after(async () => {
  await app?.close();
  for (const server of servers) { server.closeAllConnections(); server.close(); }
});

test('the same site has separate sign-ins in two workspaces', async () => {
  await signIn();
  await open('Site personal');
  // The newest page is the personal one: ask both, one must be empty.
  const seen = await app.evaluate(({ webContents }, address) => Promise.all(
    webContents.getAllWebContents().filter((item) => item.getURL().startsWith(address))
      .map((item) => item.executeJavaScript(`document.cookie + '|' + localStorage.account`))), site);
  assert.deepEqual(seen.sort(), ['account=work|work', '|undefined']);
});

test('nothing is loaded before the first click, and unread counts appear', async () => {
  const value = await state();
  assert.equal(value.status.bad?.opened, false);
  await until(state, (item) => item.status.sw?.unread === 4, 'unread');
});

test('pages of services cannot reach Node, the app or its bridge', async () => {
  assert.deepEqual(await inPage(site, `[typeof require, typeof process, typeof module, typeof window.desk]`),
    ['undefined', 'undefined', 'undefined', 'undefined']);
  const identity = String(await inPage(site, 'navigator.userAgent'));
  assert.doesNotMatch(identity, /electron|webappdesk/i);
  assert.match(identity, /Chrome\/\d+/);
});

test('links: own pages stay, others open the browser, dangerous ones nothing', async () => {
  await open('Site personal');
  await inPage(site, `location.href = '/inside'`);
  await until(urls, (list) => list.includes(`${site}/inside`), 'inner link');
  await inPage(`${site}/inside`, `location.href = 'https://outside.example/x'`);
  await until(opened, (list) => list.includes('https://outside.example/x'), 'outer link');
  await inPage(`${site}/inside`, `window.open('file:///etc/passwd'); window.open('smb://host/x'); 1`);
  await new Promise((done) => setTimeout(done, 300));
  assert.deepEqual(await opened(), ['https://outside.example/x']);
  assert.ok((await urls()).includes(`${site}/inside`), 'the page did not move');
});

test('"Back to start" returns to the preset address', async () => {
  await ui.getByRole('button', { name: 'Back to start' }).click();
  await until(urls, (list) => !list.includes(`${site}/inside`), 'start page');
});

test('a sign-in opens in its own window and can answer the page', async () => {
  await inPage(site, `window.answer = ''; addEventListener('message', (e) => { window.answer = e.data }); window.open('${login}/signin', 'x', 'width=400,height=400'); 1`);
  await until(urls, (list) => list.includes(`${login}/signin`), 'sign-in window');
  await until(() => inPage(`${login}/signin`, 'document.readyState'), (value) => value === 'complete', 'sign-in page');
  await inPage(`${login}/signin`, `opener.postMessage('done', '*'); window.close(); 1`);
  // Two pages show the same site: look for the answer in either one.
  await until(() => app.evaluate(({ webContents }, address) => Promise.all(webContents.getAllWebContents()
    .filter((item) => item.getURL().startsWith(address)).map((item) => item.executeJavaScript('window.answer'))), site),
  (list) => list.includes('done'), 'answer');
});

test('permissions: notifications yes, position no', async () => {
  assert.equal(await inPage(site, 'Notification.permission'), 'granted');
  const position = `new Promise((done) => navigator.geolocation.getCurrentPosition(() => done('yes'), (e) => done(e.code)))`;
  assert.equal(await inPage(site, position), 1);
});

test('a passkey request ends at once instead of waiting forever', async () => {
  const code = `Promise.race([
    navigator.credentials.get({ publicKey: { challenge: new Uint8Array(8), timeout: 60000 } }).then(() => 'answered', (e) => e.name),
    new Promise((done) => setTimeout(() => done('waiting'), 3000)),
  ]).then((result) => [typeof PublicKeyCredential, result])`;
  assert.deepEqual(await inPage(site, code), ['undefined', 'NotAllowedError']);
});

test('certificate: plain http is reported as not encrypted', async () => {
  await ui.getByRole('button', { name: /not encrypted/i }).waitFor();
});

test('certificate: an untrusted one blocks the page and explains why', async () => {
  await open('Broken certificate');
  const value = await until(state, (item) => item.status.bad?.certificate?.verdict === 'invalid', 'verdict');
  assert.match(value.status.bad?.error ?? '', /certificate/i);
  await ui.getByRole('button', { name: /not valid/i }).click();
  await ui.getByRole('dialog').getByText('localhost', { exact: true }).first().waitFor();
  // Checking again must end without errors in the main process.
  await app.evaluate(() => {
    const list: string[] = [];
    (globalThis as unknown as { failures: string[] }).failures = list;
    process.on('uncaughtException', (error) => { list.push(error.message); });
  });
  for (let round = 0; round < 3; round += 1) {
    await ui.getByRole('button', { name: 'Check now' }).click();
    await ui.getByRole('button', { name: 'Check now' }).and(ui.locator(':enabled')).waitFor();
  }
  assert.deepEqual(await app.evaluate(() => (globalThis as unknown as { failures: string[] }).failures), []);
  await ui.getByRole('button', { name: 'Close' }).click();
});

/** Crashes the personal page only. */
const crash = () => app.evaluate(({ session, webContents }, address) => {
  for (const item of webContents.getAllWebContents()) {
    if (item.getURL().startsWith(address) && item.session === session.fromPartition('persist:workspace-p')) item.forcefullyCrashRenderer();
  }
}, site);

test('a crashed page comes back by itself, but not for ever', { timeout: 60_000 }, async () => {
  await open('Site personal');
  for (let round = 0; round < 3; round += 1) {
    await crash();
    await until(state, (item) => /by itself/.test(item.status.sp?.error ?? ''), 'crash message');
    await until(state, (item) => item.status.sp?.error === null && !item.status.sp.loading, 'recovery');
  }
  await crash();
  await until(state, (item) => /too often/.test(item.status.sp?.error ?? ''), 'left alone');
  await new Promise((done) => setTimeout(done, 2500));
  assert.match((await state()).status.sp?.error ?? '', /too often/);
  await ui.getByRole('button', { name: 'Try again' }).click();
  await until(state, (item) => item.status.sp?.error === null && !item.status.sp.loading, 'recovery by hand');
});

test('a page that found no network is opened when the network is back', { timeout: 60_000 }, async () => {
  const first = createServer(page);
  const port = await listen(first);
  await new Promise((done) => first.close(done));
  await call('addService', { name: 'Later', code: 'LA', workspaceId: 'w', startUrl: `http://localhost:${port}/`, keep: [`localhost:${port}/*`], auth: [] });
  const status = async () => { const value = await state(); return value.status[value.config.services.find((item) => item.name === 'Later')!.id]; };
  await until(status, (value) => /by itself/.test(value?.error ?? ''), 'error');
  const second = createServer(page);
  servers.push(second);
  await new Promise<void>((done) => second.listen(port, '127.0.0.1', done));
  await until(status, (value) => value?.error === null && value.unread === 4, 'opened by itself');
  await answerDialogs(0);
  await call('removeService', (await state()).config.activeServiceId);
});

test('a custom service is added from the dialog, also twice, and the two pages are apart', async () => {
  const fill = async (name: string, workspace: string, path: string) => {
    await ui.getByRole('button', { name: 'Add service' }).click();
    await ui.getByRole('button', { name: 'Another site' }).click();
    await ui.getByRole('dialog').getByLabel('Name').fill(name);
    await ui.getByLabel('Start address').fill(`${login}${path}`);
    await ui.locator('[name=workspaceId]').selectOption({ label: workspace });
    assert.equal(await ui.locator('[name=keep]').inputValue(), `${new URL(login).host}/*`);
    await ui.getByRole('button', { name: 'Add', exact: true }).click();
  };
  await fill('Forum', 'Work', '/home');
  await open('Forum');
  await fill('Forum two', 'Work', '/topic');
  await open('Forum two');
  await inPage(`${login}/topic`, `localStorage.shared = 'yes'; 1`);
  assert.equal(await inPage(`${login}/home`, 'localStorage.shared'), 'yes', 'one sign-in for both');
  // Side by side, each with its own page.
  const { config } = await state();
  const [first, second] = ['Forum', 'Forum two'].map((name) => config.services.find((item) => item.name === name)!.id) as [string, string];
  await call('openBeside', first);
  const value = await until(state, (item) => item.config.split !== null, 'split view');
  assert.deepEqual([value.status[first]?.url, value.status[second]?.url], [`${login}/home`, `${login}/topic`]);
  await call('closeSplit');
  // Removing one leaves the other, with its sign-in.
  await answerDialogs(0);
  await call('removeService', second);
  assert.equal(await inPage(`${login}/home`, 'localStorage.shared'), 'yes');
});

test('services are chosen from the list, for both workspaces in one go', async () => {
  await ui.getByRole('button', { name: 'Add service' }).click();
  const dialog = ui.locator('#pick-dialog');
  await dialog.getByLabel('Workspace').selectOption({ label: 'Work' });
  await dialog.getByRole('button', { name: 'WhatsApp' }).click();
  await dialog.getByLabel('Search').fill('kee');
  await dialog.getByRole('button', { name: 'Google Keep' }).click();
  await dialog.getByLabel('Workspace').selectOption({ label: 'Personal' });
  await dialog.getByLabel('Search').fill('');
  await dialog.getByRole('button', { name: 'WhatsApp' }).click();
  await dialog.getByRole('button', { name: 'Add 3' }).click();
  const value = await until(state, (item) => item.config.services.some((service) => service.name === 'Google Keep'), 'added');
  const added = value.config.services.filter((item) => item.code === 'WA' || item.code === 'KE');
  assert.deepEqual(added.map((item) => item.name).sort(), ['Google Keep', 'WhatsApp', 'WhatsApp Personal']);
  // Nothing is contacted until the user opens them.
  assert.ok(added.every((item) => value.status[item.id]?.opened === false));
  await ui.getByRole('button', { name: 'Add service' }).click();
  await dialog.getByLabel('Workspace').selectOption({ label: 'Work' });
  assert.equal(await dialog.getByRole('button', { name: 'WhatsApp' }).isDisabled(), true, 'one page per account');
  await dialog.getByRole('button', { name: 'Google Keep' }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  const twice = await until(state, (item) => item.config.services.some((service) => service.name === 'Google Keep 2'), 'a second one');
  added.push(twice.config.services.find((item) => item.name === 'Google Keep 2')!);
  await answerDialogs(0);
  for (const item of added) await call('removeService', item.id);
});

test('text typed by the user is never run as code', async () => {
  await ui.getByRole('button', { name: 'Settings' }).click();
  await ui.getByRole('tab', { name: 'Workspaces' }).click();
  await ui.getByLabel('Name of the new workspace').fill('<img src=x onerror=alert(1)>');
  await ui.getByRole('button', { name: 'Add workspace' }).click();
  await ui.locator('#settings-dialog [data-close]').click();
  await ui.getByText('<img src=x onerror=alert(1)>', { exact: true }).waitFor();
  assert.equal(await ui.locator('nav img').count(), 0);
});

// ---- Version 0.2 -----------------------------------------------------------------

test('notifications: shown, filtered, outside the hours, held back', async () => {
  // Only the personal page is needed: with one page `inPage` cannot be mistaken.
  await call('hibernate', 'sw');
  await open('Site personal');
  assert.equal(await inPage(site, 'Notification.permission'), 'granted');
  assert.equal(await notifyFrom('Anna', 'hello'), 'shown');

  const settings = defaultSettings();
  await call('updateSettings', { filter: { enabled: true, otherwise: 'hide', rules: [{ id: 'r', text: 'urgent', action: 'highlight', serviceIds: [], anytime: false }] } });
  assert.equal(await notifyFrom('Anna', 'hello again'), 'filter');
  assert.equal(await notifyFrom('Anna', 'URGENT call me'), 'shown');
  assert.equal((await state()).notifications[0]?.highlight, true);

  await call('updateSettings', { filter: settings.filter, schedules: [{ id: 'never', name: 'Never', days: settings.schedules[0]!.days.map((day) => ({ ...day, on: false })) }] });
  assert.deepEqual(await call('updateService', 'sp', { scheduleId: 'never' }), { ok: true });
  assert.equal(await notifyFrom('Anna', 'late'), 'hours');
  // Deleting the hours frees the service from them.
  await call('updateSettings', { schedules: [] });
  assert.equal((await state()).config.services.find((item) => item.id === 'sp')?.scheduleId, null);
  assert.equal(await notifyFrom('Anna', 'now'), 'shown');
});

test('a notification refused by the system is not called shown', async () => {
  // As on a Mac when the app is not signed or not allowed.
  const answer = (event: 'show' | 'failed') => app.evaluate(({ Notification }, name) => {
    Notification.isSupported = () => true;
    Notification.prototype.show = function show() { setTimeout(() => this.emit(name, {}, 'UNErrorDomain error 1')); };
  }, event);
  await answer('failed');
  await inPage(site, `new Notification('Anna', { body: 'lost' }); 1`);
  const value = await until(state, (item) => item.notificationsRefused, 'refused');
  assert.equal(value.notifications[0]?.reason, 'system');
  assert.equal((await call<{ ok: boolean }>('testNotification')).ok, false);
  await answer('show');
  assert.deepEqual(await call('testNotification'), { ok: true });
  assert.equal((await state()).notificationsRefused, false);
  assert.equal(await notifyFrom('Anna', 'seen'), 'shown');
});

test('background workers obey the same rules, and are written in the list', async () => {
  const ask = `(async () => {
    const registration = await navigator.serviceWorker.register('/worker.js');
    await navigator.serviceWorker.ready;
    return new Promise((done) => {
      navigator.serviceWorker.onmessage = (event) => done(event.data);
      (registration.active ?? registration.waiting ?? registration.installing).postMessage('go');
    });
  })()`;
  const last = async () => { const item = (await state()).notifications[0]; return [item?.title, item?.reason]; };
  await inPage(site, ask);
  await until(last, ([title, reason]) => title === 'from worker' && reason === 'shown', 'shown');
  await call('setPrivacy', true);
  await inPage(site, ask);
  await until(last, ([title, reason]) => title === 'from worker' && reason === 'privacy', 'held back');
  await call('setPrivacy', false);
});

test('Privacy mode covers everything, holds notifications back and mutes', async () => {
  await ui.getByRole('button', { name: 'Privacy mode' }).click();
  await ui.getByRole('heading', { name: 'Privacy mode is on' }).waitFor();
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.filter((view) => view.getVisible()).length);
  assert.equal(await visible(), 0, 'no page is visible');
  assert.equal(await notifyFrom('Anna', 'secret'), 'privacy');
  await ui.getByText('1 notification held back').waitFor();
  const muted = () => app.evaluate(({ webContents }, address) => webContents.getAllWebContents().filter((item) => item.getURL().startsWith(address)).every((item) => item.isAudioMuted()), site);
  assert.equal(await muted(), true);
  await ui.getByRole('button', { name: 'Show', exact: true }).click();
  await until(visible, (count) => count === 1, 'page visible again');
  assert.equal(await muted(), false);
});

test('hibernation: the page goes away, its last view stays, and it comes back where it was', async () => {
  await inPage(site, `location.href = '/deep'`);
  await until(urls, (list) => list.includes(`${site}/deep`), 'inner page');
  await until(state, (value) => value.status.sp?.loading === false, 'loaded');
  await call('hibernate', 'sp');
  await ui.getByRole('heading', { name: 'Site personal is hibernated' }).waitFor();
  assert.ok(!(await urls()).some((url) => url.startsWith(site)), 'the page is closed');
  assert.match(await call<string>('lastView', 'sp'), /^data:image\/jpeg;base64,.{500}/);
  await ui.locator('.last-view:not([hidden])').waitFor();
  await ui.getByRole('button', { name: 'Wake up' }).click();
  // Out of sight, but not hidden for the browser: many sites would not draw.
  await until(() => inPage(`${site}/deep`, '[document.visibilityState, innerWidth > 300]').catch(() => []),
    (value) => JSON.stringify(value) === '["visible",true]', 'drawing while it wakes up');
  // Until the page is complete the last view covers it.
  assert.equal((await state()).status.sp?.waking, true);
  await until(state, (value) => value.status.sp?.waking === false, 'complete');
  assert.ok((await urls()).includes(`${site}/deep`));
  await ui.locator('.last-view:not([hidden])').waitFor({ state: 'detached' });
});

test('the last view covers also the loading screen of the site', async () => {
  await open('Site personal');
  await inPage(site, `location.href = '/splash'`);
  await until(() => inPage(`${site}/splash`, 'document.body.innerText.length').catch(() => 0), (length) => Number(length) > 3000, 'whole page');
  await call('hibernate', 'sp');
  await call('select', 'sp');
  await until(state, (value) => value.status.sp?.waking === true, 'waking');
  await until(state, (value) => value.status.sp?.waking === false, 'complete');
  assert.equal(await inPage(`${site}/splash`, `document.querySelector('progress') === null`), true, 'the loading screen was never seen');
  await inPage(`${site}/splash`, `location.href = '/start'`);
  await until(urls, (list) => list.includes(`${site}/start`), 'back');
});

test('a page that is stuck does not keep the others awake, and can be closed', { timeout: 60_000 }, async () => {
  await call('hibernate', 'sw');
  await open('Site personal');
  await inPage(site, `location.href = '/deep'`);
  await until(urls, (list) => list.includes(`${site}/deep`), 'inner page');
  // Opened now, so that it is asked after the one that is stuck.
  await open('Site work');
  await open('Broken certificate');
  const others = (await urls()).filter((url) => url.startsWith(site)).length;
  await inPage(`${site}/deep`, 'setTimeout(() => { for (;;); }, 50); 1');
  await new Promise((done) => setTimeout(done, 200));
  await call('hibernateOthers');
  let value = await state();
  assert.equal(value.status.sw?.hibernated, true, 'the other one sleeps');
  assert.equal(value.status.sp?.opened, true, 'it may hold unsent text: only the user closes it');
  await call('hibernate', 'sp');
  value = await state();
  assert.equal(value.status.sp?.hibernated, true);
  await until(urls, (list) => list.filter((url) => url.startsWith(site)).length === others - 2, 'closed');
  await open('Site work');
  await open('Site personal');
  await until(state, (next) => next.status.sp?.waking === false && next.status.sw?.waking === false, 'both awake');
});

test('memory in use is shown for each open service', async () => {
  await call('measure');
  const value = await until(state, (item) => Boolean(item.memory?.rows.length), 'memory');
  assert.ok(value.memory!.totalKb > 50_000);
  assert.ok(value.memory!.rows.some((row) => row.serviceIds.includes('sp') && row.kb > 1000));
});

test('a service moves to its own window and back without reloading', async () => {
  await inPage(site, 'window.kept = 1');
  await call('detach', 'sp');
  await ui.getByRole('heading', { name: 'Site personal is in its own window' }).waitFor();
  assert.equal(await inPage(site, 'window.kept'), 1);
  await ui.getByRole('button', { name: 'Bring back here' }).click();
  await until(state, (value) => value.status.sp?.detached === false, 'back');
  assert.equal(await inPage(site, 'window.kept'), 1);
});

test('a sleeping service is checked out of sight, and its unread count is kept', async () => {
  await open('Site work');
  await call('hibernate', 'sp');
  assert.equal((await state()).status.sp?.unread, 4);
  title = '(9) Site';
  const before = (await state()).notifications[0]?.id ?? 0;
  // The user is writing here: nothing of the check may take the cursor away.
  const active = () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? '');
  const writing = (await state()).status.sw!.url;
  await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((item) => item.getURL() === url)!.focus(), writing);
  await inPage(writing, "const box = document.createElement('input'); box.id = 'writing'; document.body.append(box); box.focus(); window.lost = 0; addEventListener('blur', () => { window.lost += 1; });");
  await app.evaluate(({ Menu }) => {
    // The menu of the service is the way to ask for a check at once.
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; this.items.find((item) => item.label === 'Check for news now')!.click(); };
  });
  await call('serviceMenu', 'sp');
  await until(state, (value) => value.status.sp?.checking === true, 'checking');
  assert.equal((await state()).config.activeServiceId, 'sw', 'the service in use does not change');
  await new Promise((done) => setTimeout(done, 8000));
  await until(async () => { await new Promise((done) => setTimeout(done, 900)); return state(); }, (value) => value.status.sp?.checking === false, 'asleep again');
  const value = await state();
  assert.equal(value.status.sp?.unread, 9);
  assert.equal(value.status.sp?.hibernated, true);
  assert.equal(value.notifications.find((item) => item.id > before)?.body, '9 unread');
  assert.deepEqual([await active(), await inPage(writing, "[document.hasFocus(), document.activeElement.id, window.lost]")], [writing, [true, 'writing', 0]], 'the cursor stays where it was');
  title = '(4) Site';
});

test('a service gets ready when the pointer rests on it, and sleeps again without a click', async () => {
  await call('hibernate', 'sp');
  const count = async () => (await urls()).filter((url) => url.startsWith(site)).length;
  const before = await count();
  await tile('Site personal').hover();
  await until(count, (value) => value === before + 1, 'loading in advance');
  // The user sees nothing of it: it is still shown as asleep.
  assert.deepEqual([(await state()).status.sp?.opened, (await state()).status.sp?.hibernated], [false, true]);
  await ui.mouse.move(700, 400);
  await new Promise((done) => setTimeout(done, 16_000));
  assert.equal(await count(), before, 'closed again');
  assert.equal((await state()).status.sp?.unread, 9, 'its count is untouched');
  // With a click it opens at once, without loading a second time.
  await tile('Site personal').hover();
  await until(count, (value) => value === before + 1, 'loading in advance');
  await tile('Site personal').click();
  await until(state, (value) => value.status.sp?.opened === true && !value.status.sp.waking, 'open');
  assert.equal(await count(), before + 1);
  await call('hibernate', 'sp');
});

test('a collapsed workspace shows the total of its unread messages', async () => {
  const fold = ui.getByRole('button', { name: /^Personal, \d+ unread$/ });
  await fold.click();
  await tile('Site personal').waitFor({ state: 'detached' });
  await fold.and(ui.locator('[aria-expanded=false]')).waitFor();
  await fold.click();
  await open('Site personal');
  await call('hibernate', 'sw');
});

test('icons: of the site, initials, or an image of the user', async () => {
  // Pages with unread messages often draw a number on their icon.
  assert.equal((await state()).status.sp?.icon, null);
  title = 'Site';
  await call('reload');
  const value = await until(state, (item) => Boolean(item.status.sp?.icon), 'icon of the site');
  const color = await ui.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const context = new OffscreenCanvas(64, 64).getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [image.width, ...context.getImageData(32, 32, 1, 1).data];
  }, value.status.sp!.icon!);
  assert.deepEqual(color, [64, 255, 0, 0, 255]);
  await tile('Site personal').locator('img').waitFor();
  await call('updateService', 'sp', { icon: 'initials' });
  await tile('Site personal').getByText('SP').waitFor();
  const path = join(folder, 'mine.png');
  writeFileSync(path, readFileSync(join(folder, 'icons', 'sp.site.png')));
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as unknown as typeof dialog.showOpenDialog; }, path);
  assert.deepEqual(await call('chooseIcon', 'sp'), { ok: true });
  assert.match((await state()).status.sp?.icon ?? '', /\/own\?/);
  title = '(4) Site';
  await call('reload');
  await until(state, (item) => item.status.sp?.unread === 4 && !item.status.sp.loading, 'loaded again');
});

test('energy saver: on battery chats sleep, favorites stay, low battery stops all', { timeout: 90_000 }, async () => {
  const battery = (value: boolean) => app.evaluate(({ powerMonitor }, on) => { powerMonitor.isOnBatteryPower = () => on; }, value);
  /** Moves the clock of the app forward, so that nobody has to wait. */
  const skip = (minutes: number) => app.evaluate(({}, ms) => { const now = Date.now; Date.now = () => now() + ms; }, minutes * 60_000);
  const patiently = async (wanted: (value: AppState) => boolean, what: string) => {
    for (let tries = 0; tries < 80 && !wanted(await state()); tries += 1) await new Promise((done) => setTimeout(done, 500));
    assert.ok(wanted(await state()), what);
  };
  await open('Site work');
  await open('Site personal');
  await battery(true);
  await call('reportBattery', false, 0.6);
  assert.deepEqual((await state()).power, { onBattery: true, level: 60, saving: 'saving' });
  await ui.getByRole('button', { name: 'Energy saver is on' }).click();
  await ui.getByText('on battery, 60%, energy saver on').waitFor();
  await ui.getByRole('checkbox', { name: 'Site work' }).check();
  await ui.getByLabel('Then look for new messages every, saving').selectOption({ label: '10 minutes' });
  await ui.getByText('Below 15 minutes, looking for messages can use more energy').waitFor();
  // One table for every case: a column disappears with the choice that makes it.
  const columns = () => ui.locator('.cases thead th').allTextContents();
  assert.deepEqual(await columns(), ['Normally', 'On battery', 'Below 20%']);
  // Every time can be chosen.
  assert.equal(await ui.locator('.cases tbody select').count(), 9);
  await ui.getByLabel('Other services sleep after, low battery').selectOption({ label: '10 minutes' });
  await until(state, (value) => value.config.settings.power.lowSleepOthersAfter === 10, 'chosen');
  await ui.getByLabel('Low battery', { exact: true }).selectOption('0');
  await until(columns, (list) => list.join() === 'Normally,On battery', 'no low battery');
  await ui.getByLabel('Energy saver', { exact: true }).selectOption('never');
  await until(columns, (list) => list.join() === 'Normally', 'no energy saver');
  await ui.getByLabel('Energy saver', { exact: true }).selectOption('auto');
  await ui.getByLabel('Low battery', { exact: true }).selectOption('20');
  await until(columns, (list) => list.length === 3, 'all again');
  await ui.locator('#settings-dialog [data-close]').click();
  assert.equal((await state()).config.settings.power.checkEvery, 10);

  // The favorite is still there after its time. Then the charge gets low.
  await skip(20);
  await new Promise((done) => setTimeout(done, 31_000));
  assert.equal((await state()).status.sw?.opened, true, 'favorite awake');
  await call('reportBattery', false, 0.15);
  assert.equal((await state()).power.saving, 'low');
  await patiently((value) => value.status.sw?.hibernated === true, 'everything sleeps');
  assert.equal((await state()).status.sp?.opened, true, 'the service on the screen stays');
  await battery(false);
  await call('reportBattery', true, 0.16);
  assert.equal((await state()).power.saving, 'normal');
  await ui.locator('#energy').waitFor({ state: 'hidden' });
});

part = 2;

test('the label under the pointer tells when a service sleeps or is checked, and follows the battery', { timeout: 60_000 }, async () => {
  const battery = (value: boolean) => app.evaluate(({ powerMonitor }, on) => { powerMonitor.isOnBatteryPower = () => on; }, value);
  const label = (name: string) => async () => await tile(name).getAttribute('title') ?? '';
  const { config } = await state();
  // Three different times, to see which one is used.
  await call('updateSettings', { sleepChatsAfter: 61, checkEvery: 63, power: { ...config.settings.power, mode: 'auto', sleepChatsAfter: 41, lowLevel: 20, lowSleepChatsAfter: 21 } });
  await call('updateService', 'sw', { awakeOnBattery: false });
  await open('Site work');
  await open('Site personal');
  await call('measure');
  await tile('Site personal').hover();
  await until(label('Site personal'), (text) => /\nIn use/.test(text), 'on the screen');
  await tile('Site work').hover();
  const plugged = await until(label('Site work'), (text) => /sleep in 6[01] minutes/.test(text), 'plugged in');
  assert.match(plugged, /^Site work\n.*\nMemory: \d+ MB/);
  // The pointer does not move: the label changes with the battery.
  await battery(true);
  await call('reportBattery', false, 0.6);
  await until(label('Site work'), (text) => /sleep in 4[01] minutes/.test(text), 'on battery');
  await call('reportBattery', false, 0.1);
  await until(label('Site work'), (text) => /sleep in 2[01] minutes/.test(text), 'low battery');
  await battery(false);
  await call('reportBattery', true, 0.6);
  await call('hibernate', 'sw');
  const asleep = await until(label('Site work'), (text) => /news in 6[23] minutes/.test(text), 'asleep');
  assert.doesNotMatch(asleep, /Memory/);
  await call('updateService', 'sw', { notify: false });
  await until(label('Site work'), (text) => /does not look for news while/.test(text), 'nobody would be told');
  await call('updateService', 'sw', { notify: true, awakeOnBattery: config.services.find((item) => item.id === 'sw')!.awakeOnBattery });
  await call('updateSettings', { sleepChatsAfter: config.settings.sleepChatsAfter, checkEvery: config.settings.checkEvery, power: config.settings.power });
  // A pointer that stays on a sleeping service makes it load: the next tests want it closed.
  await open('Site work');
  await open('Site personal');
  await ui.mouse.move(600, 500);
  await call('hibernate', 'sw');
});

test('music goes on: a service that plays sound is never put to sleep', { timeout: 90_000 }, async () => {
  await open('Site personal');
  await inPage(site, `window.audio = new AudioContext(); window.tone = audio.createOscillator(); tone.connect(audio.destination); tone.start(); audio.resume().then(() => 1)`);
  await until(state, (value) => value.status.sp?.audible === true, 'sound');
  await tile('Site personal').locator('.i-sound').waitFor();
  await open('Broken certificate');
  // Long unused, with the shortest times, and with a memory limit far too low.
  await call('updateService', 'sp', { hibernateAfter: 5, muted: true });
  await call('updateSettings', { memoryLimit: 512 });
  const skip = (minutes: number) => app.evaluate(({}, ms) => { const now = Date.now; Date.now = () => now() + ms; }, minutes * 60_000);
  await skip(60);
  await call('hibernateOthers');
  await new Promise((done) => setTimeout(done, 31_000));
  assert.equal((await state()).status.sp?.opened, true, 'still playing');
  // The silence after a song is not enough either: the wait starts now.
  await inPage(site, 'audio.suspend()');
  await until(state, (value) => value.status.sp?.audible === false, 'silence');
  await skip(4);
  await call('hibernateOthers');
  assert.equal((await state()).status.sp?.hibernated, true, 'asked by the user, and silent');
  await call('updateService', 'sp', { hibernateAfter: null, muted: false });
  await call('updateSettings', { memoryLimit: 1536 });
  await open('Site personal');
});

test('unread count given by the site itself, as Telegram does', async () => {
  await inPage(site, 'navigator.setAppBadge(7)');
  await until(state, (value) => value.status.sp?.unread === 7, 'badge');
  await inPage(site, `navigator.setAppBadge(-5); navigator.setAppBadge('x'); navigator.setAppBadge(1e12)`);
  await until(state, (value) => value.status.sp?.unread === 99_999, 'strange numbers are limited');
  await inPage(site, 'navigator.clearAppBadge()');
  await until(state, (value) => value.status.sp?.unread === 0, 'cleared');
});

test('do not disturb: one click stops notifications and sound of all', async () => {
  const muted = () => app.evaluate(({ webContents }, address) => webContents.getAllWebContents().filter((item) => item.getURL().startsWith(address)).every((item) => item.isAudioMuted()), site);
  await ui.getByRole('button', { name: 'Do not disturb' }).click();
  await until(muted, Boolean, 'muted');
  assert.equal(await notifyFrom('Anna', 'hello'), 'quiet');
  // It ends by itself at its time.
  await call('updateSettings', { quietUntil: await app.evaluate(() => Date.now() + 1500) });
  await until(state, (value) => !value.quiet && value.config.settings.quietUntil === null, 'ended');
  await until(muted, (value) => !value, 'sound again');
  assert.equal(await notifyFrom('Anna', 'hello again'), 'shown');
});

test('workspaces are reordered by dragging their names', async () => {
  const order = async () => (await state()).config.workspaces.map((item) => item.name);
  const [first, second] = await order();
  const title = (name: string) => ui.locator(`nav h2 button[title="${name}"]`);
  await title(second!).dragTo(title(first!));
  await until(order, (value) => value[0] === second, 'moved');
  await call('moveWorkspace', (await state()).config.workspaces[0]!.id, null);
  await until(order, (value) => value.at(-1) === second, 'moved back to the end');
});

test('the bar of the window has room to move it, and the page is under it', async () => {
  assert.equal((await placeOfPage())?.y, 40);
  const drag = (selector: string) => ui.locator(selector).evaluate((item) => getComputedStyle(item).getPropertyValue('app-region'));
  // On the left, as wide as the list of the services.
  const space = (await ui.locator('#drag').boundingBox())!;
  assert.deepEqual([space.x, space.y, space.width, space.height], [0, 0, 236, 40]);
  assert.equal(await drag('header'), 'drag');
  // The rest can still be clicked.
  for (const id of ['#app-menu', '#home', '#address', '#more', '#certificate']) assert.equal(await drag(id), 'no-drag', id);
  // On a Mac the system draws its buttons in the empty space, and has the menu at the top of the screen.
  if (process.platform === 'darwin') return;
  // The buttons of the window, drawn by the system, are not over ours.
  const [free, more] = await ui.evaluate(() => {
    const { windowControlsOverlay } = navigator as unknown as { windowControlsOverlay: { getTitlebarAreaRect(): DOMRect } };
    return [windowControlsOverlay.getTitlebarAreaRect().right, Math.max(...[...document.querySelectorAll('header button')].map((item) => item.getBoundingClientRect().right))];
  });
  assert.ok(more! <= free!, `${more} is beyond ${free}`);
  // The menu of the app has no other place here.
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; (globalThis as unknown as { shown: string[] }).shown = this.items.map((item) => item.label); };
  });
  await ui.getByRole('button', { name: 'Menu', exact: true }).click();
  await until(() => app.evaluate(() => (globalThis as unknown as { shown?: string[] }).shown ?? []), (labels) => labels.includes('Service'), 'menu');
});

test('the address is always there, unless the settings hide it', async () => {
  const address = ui.locator('#address');
  await open('Site work');
  assert.equal(await address.isVisible(), true);
  // It has the color of the bar that it is in.
  assert.equal(await ui.locator('#place').evaluate((item) => getComputedStyle(item).backgroundColor), 'rgba(0, 0, 0, 0)');
  // Measured from the sides of the window: a Mac can change its size by itself.
  const margins = async () => {
    const [page, [width, height]] = [await placeOfPage(), await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize())];
    return page ? [page.x, page.y, width! - page.x - page.width, height! - page.y - page.height] : null;
  };
  await until(margins, (now) => String(now) === '236,40,0,0', 'the page fills its place');
  await ui.locator('#settings').click();
  await ui.getByRole('tab', { name: 'General' }).click();
  await ui.getByRole('checkbox', { name: /^Show the address/ }).uncheck();
  await ui.locator('#settings-dialog [data-close]').click();
  await address.waitFor({ state: 'hidden' });
  await until(margins, (now) => String(now) === '236,40,0,0', 'the page does not move');
  // The name stays, and so does a problem with the connection.
  assert.equal(await ui.locator('#title').isVisible(), true);
  assert.equal(await ui.getByRole('button', { name: /not encrypted/i }).isVisible(), true);
  // The shortcut shows it for a moment, without changing the choice.
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((item) => item.getURL().includes('index.html'))!.send('command', { name: 'address' }));
  await address.waitFor();
  await address.evaluate((item) => item.blur());
  await address.waitFor({ state: 'hidden' });
  assert.equal((await state()).config.settings.addressBar, false);
  await call('updateSettings', { addressBar: true });
  await address.waitFor();
});

test('split view: two services side by side, and a click makes one the active', async () => {
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.filter((view) => view.getVisible())
    .map((view) => view.getBounds()).sort((a, b) => a.x - b.x));
  // A small screen makes the window smaller than asked.
  const full = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize()[0]!);
  await open('Site work');
  await call('openBeside', 'sp');
  const [left, right] = await until(visible, (list) => list.length === 2 && list[0]!.x === 236 && list[1]!.x + list[1]!.width === full, 'two pages');
  assert.ok(left!.x + left!.width < right!.x && Math.abs(left!.width - right!.width) < 3, JSON.stringify([left, right]));
  assert.deepEqual([(await state()).config.split?.left, (await state()).config.activeServiceId], ['sw', 'sp']);
  // A click in the other page.
  await app.evaluate(({ session, webContents }, address) => {
    const contents = webContents.getAllWebContents().find((item) => item.getURL().startsWith(address) && item.session === session.fromPartition('persist:workspace-w'))!;
    for (const type of ['mouseDown', 'mouseUp'] as const) contents.sendInputEvent({ type, x: 50, y: 300, button: 'left', clickCount: 1 });
  }, site);
  await until(state, (value) => value.config.activeServiceId === 'sw', 'active after a click');
  // The line between them.
  const box = (await ui.locator('#divider').boundingBox())!;
  await ui.mouse.move(box.x + 4, 300);
  await ui.mouse.down();
  await ui.mouse.move(box.x + 104, 300, { steps: 4 });
  await ui.mouse.up();
  await until(visible, (list) => list.length === 2 && list[0]!.width > left!.width + 80, 'wider');
  // Both are in use: neither goes to sleep.
  await call('hibernateOthers');
  assert.ok((await state()).status.sw?.opened && (await state()).status.sp?.opened);
  // Another service takes the place of the active one.
  await call('select', 'bad');
  assert.deepEqual([(await state()).config.split?.left, (await state()).config.split?.right], ['bad', 'sp']);
  await call('select', 'sp');
  // From the menu of the service: the side is chosen at once, and the two can be swapped.
  const choose = async (label: string) => {
    await app.evaluate(({ Menu }, wanted) => {
      const popup = Menu.prototype.popup;
      Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; this.items.find((item) => item.label === wanted)!.click(); };
    }, label);
    await call('serviceMenu', 'sp');
  };
  await choose('Open on the left');
  assert.deepEqual([(await state()).config.split?.left, (await state()).config.split?.right], ['sp', 'bad'], 'swapped');
  await choose('Close split view');
  await until(visible, (list) => list.length === 1 && list[0]!.x === 236, 'one page');
  assert.equal((await state()).config.activeServiceId, 'sp');
});

test('Home: what to read, favorites also in pairs, and no page in sight', async () => {
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.filter((view) => view.getVisible()).length);
  const home = ui.getByRole('region', { name: 'Home' });
  await open('Site personal');
  await inPage(site, 'navigator.setAppBadge(3)');
  await until(state, (value) => Object.values(value.status).some((item) => item.unread === 3), 'unread');
  // A pair is kept from the menu of one of the two.
  await open('Site personal');
  await call('openBeside', 'bad');
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; this.items.find((item) => item.label === 'Keep this pair on Home')!.click(); };
  });
  await call('serviceMenu', 'sp');
  await ui.getByRole('button', { name: 'Home', exact: true }).click();
  await home.waitFor();
  await until(visible, (count) => count === 0, 'no page');
  // The bar of the window stays, with nothing about a service in it.
  await ui.locator('#title').waitFor({ state: 'hidden' });
  assert.equal(await ui.locator('header button:visible').count(), process.platform === 'darwin' ? 0 : 1);
  assert.equal((await state()).status.sp?.opened, true, 'the services go on');
  // Never who or what.
  await inPage(site, `new Notification('Anna Secret', { body: 'private words' }); 1`);
  await until(state, (value) => value.notifications[0]?.title === 'Anna Secret', 'notification');
  assert.doesNotMatch(await home.innerText(), /Anna|private/);
  await home.getByRole('button', { name: 'Add a favorite' }).click();
  await ui.locator('#switch-text').fill('site work');
  await ui.keyboard.press('Enter');
  await home.getByRole('button', { name: 'Site work', exact: true }).waitFor();
  await home.getByRole('button', { name: 'Site personal and Broken certificate' }).click();
  await until(state, (value) => value.config.split?.left === 'sp' && value.config.split.right === 'bad', 'pair');
  assert.equal((await state()).config.favorites.length, 2);
  await call('goHome');
  await home.getByRole('button', { name: /unread/ }).first().click();
  await until(state, (value) => value.config.activeServiceId !== null && value.config.split === null, 'opened from the list');
  await call('select', 'sp');
  await home.waitFor({ state: 'hidden' });
});

test('the bell shows what is unread', async () => {
  await call('hibernate', 'sw');
  await open('Site personal');
  await inPage(site, 'navigator.setAppBadge(3)');
  await until(state, (value) => value.status.sp?.unread === 3, 'unread');
  await ui.getByRole('button', { name: 'Unread and notifications' }).click();
  const row = ui.locator('#unread-list .item').filter({ hasText: 'Site personal' });
  await row.getByRole('button', { name: 'Open' }).click();
  await until(state, (value) => value.config.activeServiceId === 'sp', 'opened');
  await inPage(site, 'navigator.clearAppBadge()');
  assert.equal(await ui.locator('dialog[open]').count(), 0);
});

test('outside its hours a workspace is silent and sleeps, then what must stay awake comes back', { timeout: 150_000 }, async () => {
  await call('hibernate', 'sw');
  await open('Site personal');
  const settings = defaultSettings();
  await call('updateSettings', { schedules: [{ id: 'never', name: 'Never', days: settings.schedules[0]!.days.map((day) => ({ ...day, on: false })) }] });
  await call('updateService', 'sp', { awakeOnBattery: true });
  assert.deepEqual(await call('updateWorkspace', 'p', { scheduleId: 'never' }), { ok: true });
  assert.deepEqual((await state()).resting, ['p']);
  assert.equal(await notifyFrom('Anna', 'on holiday'), 'hours');
  await ui.locator('h2 .i-moon').waitFor();
  await open('Broken certificate');
  await app.evaluate(() => { const now = Date.now; Date.now = () => now() + 6 * 60_000; });
  for (let tries = 0; tries < 80 && !(await state()).status.sp?.hibernated; tries += 1) await new Promise((done) => setTimeout(done, 500));
  assert.equal((await state()).status.sp?.hibernated, true);
  // Without those hours the workspace is active again.
  await call('updateSettings', { schedules: settings.schedules });
  assert.deepEqual([(await state()).resting, (await state()).config.workspaces.find((item) => item.id === 'p')?.scheduleId], [[], null]);
  for (let tries = 0; tries < 150 && !(await state()).status.sp?.opened; tries += 1) await new Promise((done) => setTimeout(done, 500));
  assert.equal((await state()).status.sp?.opened, true);
  assert.equal((await state()).config.activeServiceId, 'bad', 'without taking the screen');
  await call('updateService', 'sp', { awakeOnBattery: false });
  await open('Site personal');
});

test('the address can be read and copied, not changed', async () => {
  const field = ui.getByLabel('Address', { exact: true });
  // The interface is told of a change a moment later.
  await until(() => field.inputValue(), (value) => value.startsWith(site), 'address');
  assert.equal(await field.evaluate((input: HTMLInputElement) => input.readOnly), true);
  await ui.getByRole('button', { name: 'Copy address' }).click();
  await until(() => app.evaluate(({ clipboard }) => clipboard.readText()), (text) => text.startsWith(site), 'copied');
});

test('a click is not lost when the bar changes under the finger', async () => {
  const badge = (count: number) => inPage(site, `navigator.setAppBadge(${count})`);
  const press = async (target: Locator, during: () => Promise<unknown>) => {
    // Drawn again in this moment it has no place.
    const box = (await until(() => target.boundingBox(), (value) => value !== null, 'its place'))!;
    await ui.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await ui.mouse.down();
    await during();
    await new Promise((done) => setTimeout(done, 200));
    await ui.mouse.up();
  };
  await open('Site personal');
  await open('Site work');
  await press(tile('Site personal'), () => badge(41));
  await until(state, (value) => value.config.activeServiceId === 'sp', 'opened');
  // What changed meanwhile is drawn after the click.
  await until(() => ui.locator('#groups .unread').allTextContents(), (list) => list.includes('41'), 'the count');
  await badge(4);
  // As it was, for the tests that follow.
  await call('hibernate', 'sw');
});

test('states are icons, visible also in the narrow bar', async () => {
  await call('updateService', 'sw', { muted: true });
  await call('updateSettings', { bar: { position: 'left', size: 68 } });
  await ui.locator('body[data-compact]').waitFor();
  assert.equal(await tile('Site work').locator('.i-mute').isVisible(), true);
  // Asleep with something to read: the count turns gray, in place of the icon.
  assert.equal(await tile('Site work').locator('.unread.asleep').isVisible(), true);
  assert.equal(await tile('Site work').locator('.i-sleep').count(), 0);
  assert.match(await tile('Site work').getAttribute('title') ?? '', /asleep, muted/);
  await call('updateService', 'sw', { muted: false });
  await call('updateSettings', { bar: { position: 'left', size: 236 } });

  // With nothing to read there is the icon, and awake the count has its color.
  const before = title;
  title = 'Site';
  await open('Site work');
  await until(state, (value) => value.status.sw?.unread === 0, 'nothing to read');
  await open('Site personal');
  await call('hibernate', 'sw');
  await tile('Site work').locator('.i-sleep').waitFor();
  assert.equal(await tile('Site personal').locator('.unread:not(.asleep)').count(), 1);
  title = before;
});

test('find in page counts the matches', async () => {
  await inPage(site, `document.body.innerHTML = '<p>needle and needle</p>'; 1`);
  await app.evaluate(({ Menu }) => { Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []).find((item) => item.label === 'Find in page')!.click(); });
  await ui.getByPlaceholder('Find in page').fill('needle');
  await ui.getByText('1 of 2').waitFor();
  await ui.getByRole('button', { name: 'Next' }).click();
  await ui.getByText('2 of 2').waitFor();
  await ui.locator('#find-close').click();
});

test('quick switch opens a service from the keyboard', async () => {
  await ui.getByRole('button', { name: 'Switch to' }).click();
  await ui.getByRole('combobox', { name: 'Service or workspace' }).fill('site pers');
  await ui.keyboard.press('Enter');
  await until(state, (value) => value.config.activeServiceId === 'sp', 'switched');
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(await ui.locator('dialog[open]').count(), 0);
});

test('downloads go to the folder without overwriting', async () => {
  const downloads = join(folder, 'downloads');
  mkdirSync(downloads, { recursive: true });
  writeFileSync(join(downloads, 'report.pdf'), 'mine');
  await app.evaluate(({ app: self }, path) => self.setPath('downloads', path), downloads);
  await inPage(site, `location.href = '/file'`);
  const value = await until(state, (item) => item.downloads[0]?.state === 'done', 'download');
  assert.equal(value.downloads[0]?.name, 'report (1).pdf');
  assert.equal(value.downloads[0]?.canOpen, true);
  assert.equal(readFileSync(join(downloads, 'report.pdf'), 'utf8'), 'mine');
  assert.equal(readFileSync(join(downloads, 'report (1).pdf'), 'utf8'), 'content');
});

test('theme reaches the pages, and dark colors can be forced', async () => {
  const dark = () => inPage(site, `matchMedia('(prefers-color-scheme: dark)').matches`);
  await call('updateSettings', { theme: 'black' });
  await until(dark, (value) => value === true, 'dark page');
  await until(() => ui.evaluate(() => getComputedStyle(document.body).backgroundColor), (value) => value === 'rgb(0, 0, 0)', 'black app');
  await call('updateSettings', { palettes: { light: 'forest', dark: 'forest', black: '#aa3366' } });
  await until(() => ui.evaluate(() => document.documentElement.style.getPropertyValue('--accent')), (value) => value !== '' && value !== '#7fd0ba', 'color of the user');
  await call('updateService', 'sp', { forceDark: true });
  const inverted = () => inPage(site, `getComputedStyle(document.documentElement).filter`);
  await until(inverted, (value) => String(value).includes('invert'), 'forced dark');
  await call('updateSettings', { theme: 'light' });
  await until(inverted, (value) => value === 'none', 'back to light');
  assert.equal(await dark(), false);
});

test('the theme is chosen beside its colors', async () => {
  await ui.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = ui.locator('#settings-dialog');
  await dialog.getByRole('tab', { name: 'Colors' }).click();
  await dialog.getByLabel('Theme', { exact: true }).selectOption({ label: 'Dark' });
  await until(state, (value) => value.config.settings.theme === 'dark', 'dark');
  await dialog.getByLabel('Theme', { exact: true }).selectOption({ label: 'Light' });
  await dialog.getByRole('tab', { name: 'General' }).click();
  assert.equal(await dialog.getByLabel('Theme', { exact: true }).count(), 0);
  await dialog.locator('[data-close]').click();
});

test('the bar moves to the top and to the right, and pages follow', async () => {
  const place = placeOfPage;
  await call('updateSettings', { bar: { position: 'top', size: 236 } });
  await until(place, (bounds) => bounds?.x === 0 && bounds.y === 92, 'top');
  await call('updateSettings', { bar: { position: 'right', size: 80 } });
  await until(place, (bounds) => bounds?.x === 0 && bounds.y === 40, 'right');
  await ui.locator('body[data-bar=right][data-compact]').waitFor();
  // Dragging the edge changes the width.
  const box = (await ui.locator('#edge').boundingBox())!;
  await ui.mouse.move(box.x + 3, 300);
  await ui.mouse.down();
  await ui.mouse.move((box.x - 117), 300, { steps: 4 });
  await ui.mouse.up();
  await until(state, (value) => value.config.settings.bar.size === 197, 'dragged');
  await call('updateSettings', { bar: { position: 'left', size: 236 } });
});

test('a proxy is used by its workspace only, and asks for its password', async () => {
  const seen: string[] = [];
  const proxy = createServer((request, response) => {
    if (!request.headers['proxy-authorization']) {
      response.writeHead(407, { 'proxy-authenticate': 'Basic realm="x"' });
      return void response.end();
    }
    seen.push(`${request.url} ${Buffer.from(request.headers['proxy-authorization'].slice(6), 'base64').toString()}`);
    response.setHeader('content-type', 'text/html');
    response.end('<title>Proxy</title><h1>through the proxy</h1>');
  });
  const address = `127.0.0.1:${await listen(proxy)}`;
  assert.equal((await call<{ ok: boolean }>('updateWorkspace', 'p', { proxy: { mode: 'fixed', address: 'nonsense', bypass: '' } })).ok, false);
  assert.deepEqual(await call('updateService', 'sp', { startUrl: 'http://service.example/', keep: ['service.example/*'], forceDark: false }), { ok: true });
  assert.deepEqual(await call('updateWorkspace', 'p', { proxy: { mode: 'fixed', address, bypass: '' } }), { ok: true });
  await call('home');
  await ui.getByRole('heading', { name: 'The proxy asks for a password' }).waitFor();
  await ui.getByLabel('User name').fill('anna');
  await ui.getByRole('textbox', { name: 'Password' }).fill('secret');
  await ui.getByRole('button', { name: 'Sign in' }).click();
  await until(() => inPage('http://service.example', 'document.body.innerText').catch(() => ''), (text) => text === 'through the proxy', 'page through the proxy');
  assert.ok(seen.some((line) => line === 'http://service.example/ anna:secret'));
  assert.doesNotMatch(readFileSync(configPath, 'utf8'), /secret/);
  // The other workspace goes straight to its site.
  const before = seen.length;
  await open('Site work');
  assert.ok(seen.slice(before).every((line) => line.startsWith('http://service.example/')));
  await call('updateWorkspace', 'p', { proxy: { mode: 'direct', address: '', bypass: '' } });
  await call('updateService', 'sp', { startUrl: `${site}/start`, keep: [`${new URL(site).host}/*`] });
});

test('the screen cannot be recorded without a choice of the user', async () => {
  await answerDialogs(0);
  const old = `navigator.mediaDevices.getUserMedia({ video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: 'screen:0:0' } } }).then(() => 'recorded', (error) => error.name)`;
  // Refused both by the rule and by the answer "Cancel".
  await answerDialogs(1);
  assert.notEqual(await inPage(site, old), 'recorded');
  await answerDialogs(0);
  assert.notEqual(await inPage(site, `navigator.mediaDevices.getDisplayMedia({ video: true }).then(() => 'recorded', (error) => error.name)`), 'recorded');
});

test('backup: saved, refused when wrong, restored', async () => {
  await signIn();
  const path = join(folder, 'backup.json');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as unknown as typeof dialog.showSaveDialog;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as unknown as typeof dialog.showOpenDialog;
  }, path);
  const { config } = await state();
  assert.deepEqual(await call('exportBackup'), { ok: true });
  const saved = readFileSync(path, 'utf8');
  writeFileSync(path, '{}');
  assert.equal((await call<{ ok: boolean }>('importBackup')).ok, false);
  writeFileSync(path, saved);
  await call('updateService', 'sw', { name: 'Changed' });
  await answerDialogs(0);
  await call('updateSettings', { language: 'it' });
  await until(state, (value) => value.language === 'it', 'Italian');
  assert.deepEqual(await call('importBackup'), { ok: true });
  await until(state, (value) => value.language === 'en', 'the language of the backup');
  assert.deepEqual((await state()).config.services, config.services);
  // Sign-ins of the workspaces that stay are not touched.
  await open('Site work');
  assert.equal(await inWork('localStorage.account'), 'work');
});

/** A small news site. It can be switched off, and remembers what was asked. */
part = 3;

const news = { isOn: true, isBusy: false, slow: 0, asked: [] as string[] };
const newsPage: RequestListener = (request, response) => {
  const path = request.url!;
  if (path !== '/favicon.ico') news.asked.push(path);
  if (!news.isOn) return void request.socket.destroy();
  if (news.isBusy && path.startsWith('/article-2')) return void response.writeHead(429).end('Too many requests');
  if (path === '/robots-check') return void response.writeHead(403, { 'content-type': 'text/html' }).end('<title>Just a moment...</title>');
  if (path === '/plain') return void response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Plain</title><body style="background:white">No dark theme');
  // Like many news sites: more arrives, late, each time that the end is near. Three times.
  if (path === '/lazy') {
    return void response.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Lazy</title><p>block 0</p><div style="height:1500px"></div><script>
      let count = 0, isBusy = false;
      addEventListener('scroll', () => {
        if (isBusy || count === 3 || scrollY + innerHeight < document.documentElement.scrollHeight - 200) return;
        isBusy = true;
        setTimeout(() => {
          isBusy = false;
          document.body.insertAdjacentHTML('beforeend', '<p>late block ' + (count += 1) + '</p><div style="height:1500px"></div>');
        }, 900);
      });</script>`);
  }
  if (path === '/twins') {
    return void response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Twins</title><a href="/article-1?place=1">First</a> <a href="/article-1?place=2">Second</a>');
  }
  const article = (n: number): string => `<p><a href="/article-${n}?utm_source=home"><img alt="" width="200" height="60" src="/picture.svg"></a>
    <a href="/article-${n}">A long title of the article number ${n} of today</a></p>`;
  if (path.endsWith('.svg')) {
    response.setHeader('content-type', 'image/svg+xml');
    return void response.end('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><rect width="200" height="60" fill="teal"/></svg>');
  }
  const number = /^\/article-(\d)/.exec(path)?.[1];
  const body = path === '/news' ? `<h1>Front page</h1>${[1, 2, 3].map(article).join('')}<a href="/logout">Sign out</a> <a href="/paper.pdf">Paper</a>
      <a href="https://outside.example/">Outside</a><div style="height:2000px"></div><p>Città bottom</p><div style="position:fixed;bottom:0;width:100%;height:60px;background:red">cookies</div>`
    : `<h1>Article ${number}</h1><p>Text of article ${number}</p><a href="/deep-${number}">Another long title that goes deeper</a> <a href="/news">Front page</a>`;
  setTimeout(() => {
    response.setHeader('content-type', 'text/html');
    response.end(`<title>${path === '/news' ? 'Daily news' : `Article ${number}`}</title><link rel="canonical" href="${path.split('?')[0]}"><style>@media (prefers-color-scheme: dark) { body { background: #111; color: #eee } }</style>${body}`);
  }, news.slow);
};
const link = (name: string | RegExp) => ui.locator('#reader-sheet').getByRole('link', { name });

test('offline: a site is saved from its menu, and read without the site', { timeout: 90_000 }, async () => {
  const base = `http://localhost:${await listen(createServer(newsPage))}`;
  await call('addService', { name: 'News', code: 'NE', workspaceId: 'w', startUrl: `${base}/news`, keep: [`${new URL(base).host}/*`], auth: [] });
  await open('News');
  // The shortest rests between the pages.
  await app.evaluate(() => { Math.random = () => 0; });
  const id = (await state()).config.services.find((item) => item.name === 'News')!.id;
  news.asked = [];
  await app.evaluate(({ webContents }, message) => webContents.getAllWebContents().find((item) => item.getURL().includes('index.html'))!.send('command', message),
    { name: 'offline', serviceId: id, url: `${base}/news`, title: 'Daily news' });
  const form = ui.locator('#offline-form');
  assert.equal(await form.locator('[name=name]').inputValue(), 'Daily news');
  // What is proposed, and the time only for once a day.
  const values = await Promise.all(['depth', 'look', 'every', 'copies', 'maxPages', 'maxMb'].map((name) => form.locator(`[name=${name}]`).inputValue()));
  assert.deepEqual(values, ['2', 'dark', '0', '1', '1000', '5000']);
  assert.equal(await form.locator('[name=time]').isVisible(), false);
  await form.locator('[name=every]').selectOption('24');
  assert.equal(await form.locator('[name=time]').inputValue(), '07:00');
  await form.locator('[name=time]').fill('06:45');
  await form.locator('[name=depth]').selectOption('1');
  await form.locator('[name=copies]').selectOption('3');
  await form.locator('[name=look]').selectOption('both');
  await form.locator('[name=widthKind]').selectOption('own');
  // Narrow enough for the small screens of the machines that run these tests.
  await form.locator('[name=width]').fill('600');
  await ui.getByRole('button', { name: 'Preview' }).click();
  await ui.getByText('The first page has 3 links that can be followed.').waitFor();
  assert.equal(await ui.locator('#offline-previews img').count(), 2);
  await ui.getByRole('button', { name: 'Save and download' }).click();
  await until(state, (value) => value.offline.run !== null, 'the update starts at once');
  // Also from another service it can be followed, in the bar.
  await until(state, (value) => value.offline.run?.isSure === true, 'the total is known');
  const { run } = (await state()).offline;
  assert.deepEqual([run!.total, run!.byHand, run!.share], [4, true, run!.done / 4]);
  assert.equal(await ui.locator('#copies-list progress').count(), 1);
  assert.match(await ui.locator('#copies-list .levels').innerText(), /^First page \| Level 1: \d of 3$/);
  const own = ui.locator('.offline').getByRole('button', { name: 'Daily news' });
  assert.match((await own.getAttribute('title'))!, /^Daily news\nSaving: \d of 4 pages \| \d+ MB/);
  assert.equal(await own.locator('.ring').count(), 1);
  for (let tries = 0; tries < 60 && (await state()).offline.run; tries += 1) await new Promise((done) => setTimeout(done, 500));
  const { offline, config } = await state();
  const rule = config.offline[0]!;
  await own.locator('.ring').waitFor({ state: 'detached' });
  assert.deepEqual([rule.width, rule.look, rule.every, rule.time, offline.problems], [600, 'both', 24, '06:45', {}]);
  await call('saveOfflineRule', { ...rule, every: 0, time: null });
  assert.deepEqual(offline.editions[rule.id]!.map((item) => [item.pages, item.levels, item.complete]), [[4, [1, 3], true]]);
  await ui.getByText('4 pages | First page | Level 1: 3').waitFor();
  assert.ok(offline.bytes > 1000);
  assert.ok(!news.asked.some((path) => /logout|paper|deep/.test(path)), 'sign out, files and far pages are never opened');

  news.isOn = false;
  await ui.locator('#copies-list').getByRole('button', { name: 'Read', exact: true }).click();
  await ui.locator('#reader-title').getByText('Daily news').waitFor();
  // The first strip has been drawn at twice the size.
  await until(() => ui.locator('#reader-sheet img').first().evaluate((item) => (item as HTMLImageElement).naturalWidth), (width) => width === 1200, 'picture');
  assert.equal(await placeOfPage(), undefined, 'the page of the service does not cover it');
  assert.equal(await ui.locator('#reader-sheet img').count(), 2, 'in two strips');
  // Picture and title are one link, and the sign out is not saved.
  assert.equal(await link(/^Article 2$/).count(), 1);
  assert.equal(await link(/^Article 2$/).locator('rect').count(), 2);
  await link(/^Article 2$/).locator('rect').last().click();
  await ui.locator('#reader-title').getByText('Article 2').waitFor();
  assert.match(await ui.locator('#reader-date').innerText(), /^Copy of /);

  await link(/^Not in the copy/).locator('rect').first().click();
  await ui.getByRole('button', { name: 'Save it with the next update' }).click();
  await until(state, (value) => value.config.offline[0]!.extra.some((url) => url.endsWith('/deep-2')), 'asked page');
  await ui.locator('#reader-back').click();
  await ui.locator('#reader-title').getByText('Daily news').waitFor();
  assert.equal(await link(/^✓ Article 2$/).count(), 1, 'already read');

  await ui.locator('#reader-links').click();
  await until(() => ui.locator('#reader-sheet').evaluate((item) => item.classList.contains('all')), (is) => is, 'all the links');
  await ui.locator('#reader-links').click();
  const first = await ui.locator('#reader-sheet img').first().getAttribute('src');
  await ui.locator('#reader-look').click();
  assert.notEqual(await ui.locator('#reader-sheet img').first().getAttribute('src'), first, 'the other theme');
  await ui.locator('#reader-pin').click();

  // The window takes the width that was chosen, and goes back when the reader closes.
  const widthOf = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds().width);
  const before = await widthOf();
  await ui.locator('#reader-fit').click();
  await until(() => ui.locator('#reader-page').evaluate((item) => item.clientWidth), (width) => width === 600, 'saved width');
  await until(() => ui.locator('#reader-fit').isDisabled(), (is) => is, 'nothing more to fit');
  assert.notEqual(await widthOf(), before);
  await until(state, (value) => value.offline.editions[rule.id]![0]!.pinned === 1, 'kept page');
  await ui.locator('#reader-close').click();
  await until(placeOfPage, (place) => place !== undefined, 'the service is back');
  await until(widthOf, (width) => width === before, 'the window as before');

  await call('goHome');
  await ui.locator('#home-copies').click();
  await ui.getByRole('searchbox', { name: 'Search in the copies' }).fill('CITTA');
  await ui.locator('#copies-found').getByRole('button', { name: /Daily news/ }).click();
  await ui.locator('#reader-title').getByText('Daily news').waitFor();
  assert.equal(await ui.locator('#reader-sheet .match').count(), 1);
  assert.ok(await ui.locator('#reader-page').evaluate((item) => item.scrollTop) > 500, 'it opens where the words are');
  await ui.keyboard.press('Escape');
  await ui.locator('#home-page').waitFor();
});

test('offline: a site is looked at in the small browser, then saved, apart from the workspaces', { timeout: 60_000 }, async () => {
  const part = ui.locator('.offline');
  const asked: string[] = [];
  const host = `127.0.0.1:${await listen(createServer((request, response) => {
    if (request.url === '/') asked.push(request.headers.cookie ?? '');
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Gazette</title><h1>Gazette</h1><a href="/more" target="_blank">More</a>
      <script>if (!document.cookie) document.body.append('May we follow you?')</script>`);
  }))}`;
  const page = `http://${host}/`;
  /** The interface is told of a change a moment later. */
  const isCurrent = (target: Locator, wanted: boolean) => until(() => target.getAttribute('aria-current'), (value) => value === String(wanted), 'in use');
  await open('Site work');
  await isCurrent(tile('Site work'), true);
  await part.locator('.more').click();
  const address = ui.locator('#browser-address');
  await address.waitFor();
  assert.equal(await placeOfPage(), undefined, 'the page of the service does not cover it');
  await address.fill('not an address');
  await address.press('Enter');
  await ui.getByText('Write an address, for example').waitFor();
  await address.fill(page);
  await address.press('Enter');
  await until(state, (value) => value.browser?.title === 'Gazette' && !value.browser.loading, 'opened');
  assert.equal(await inPage(page, 'typeof require + typeof process'), 'undefinedundefined');
  // A link for a new window opens in the same place.
  await inPage(page, `document.querySelector('a').click(); 1`);
  await until(state, (value) => value.browser?.url === `${page}more` && value.browser.canGoBack, 'same place');
  await ui.locator('#browser-back').click();
  await until(state, (value) => value.browser?.url === page && !value.browser.loading, 'back');
  // The answer to the site is a cookie, only here.
  await inPage(page, `document.cookie = 'consent=yes; max-age=9999'; 1`);
  const cookies = (partition: string) => app.evaluate(async ({ session }, [name, url]) => (await session.fromPartition(name!).cookies.get({ url: url! })).length, [partition, page]);
  await until(() => cookies('persist:workspace-offline-visitor'), (count) => count === 1, 'kept');
  assert.deepEqual([await cookies('persist:workspace-w'), await cookies('persist:workspace-p')], [0, 0]);

  await ui.locator('#browser-save').click();
  const form = ui.locator('#offline-form');
  assert.deepEqual([await form.locator('[name=url]').inputValue(), await form.locator('[name=name]').inputValue(), await form.locator('[name=serviceId]').inputValue()], [page, 'Gazette', '']);
  assert.ok(Number(/\d+/.exec(await form.locator('[name=widthKind] option').first().innerText())![0]) > 600, 'as wide as it is seen');
  await form.locator('[name=depth]').selectOption('0');
  await ui.getByRole('button', { name: 'Save and download' }).click();
  const rule = await until(state, (value) => value.config.offline.some((item) => item.name === 'Gazette'), 'rule').then((value) => value.config.offline.find((item) => item.name === 'Gazette')!);
  await until(state, (value) => value.offline.run === null && value.offline.editions[rule.id]?.length === 1, 'saved');
  assert.equal(rule.serviceId, '');
  assert.equal(asked.at(-1), 'consent=yes', 'the copy is made with the answer');
  assert.equal((await state()).browser, null, 'closed when it is saved');
  await ui.locator('#copies-dialog [data-close]').click();

  // Its tile opens the reader, without going through Home, and is the one in use.
  await part.getByRole('button', { name: 'Gazette' }).click();
  await ui.locator('#reader-title').getByText('Gazette').waitFor();
  await isCurrent(part.getByRole('button', { name: 'Gazette' }), true);
  // The copy first. The site itself only when asked: without a service, in the small browser.
  await ui.getByRole('button', { name: 'Open online' }).click();
  await until(state, (value) => value.browser?.title === 'Gazette' && !value.browser.loading, 'online');
  await ui.locator('#reader').waitFor({ state: 'hidden' });
  // As new: the page is opened again, and nobody knows the user.
  await answerDialogs(0);
  await ui.locator('#browser-reset').click();
  await until(() => Promise.resolve(asked.at(-1)), (cookie) => cookie === '', 'forgotten');
  assert.equal(await cookies('persist:workspace-offline-visitor'), 0);
  await part.getByRole('button', { name: 'Gazette' }).click();
  await ui.locator('#reader-title').getByText('Gazette').waitFor();
  // The list opens over it, and a service closes it.
  await part.getByRole('button', { name: /^Offline pages/ }).click();
  await ui.locator('#copies-title').waitFor();
  await ui.locator('#copies-dialog [data-close]').click();
  await open('Site personal');
  await ui.locator('#reader').waitFor({ state: 'hidden' });
  await isCurrent(part.getByRole('button', { name: 'Gazette' }), false);

  // Its menu.
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; this.items.find((item) => item.label === 'Change')!.click(); };
  });
  await part.getByRole('button', { name: 'Gazette' }).click({ button: 'right' });
  await ui.locator('#offline-title').getByText('Change what is saved').waitFor();
  assert.equal(await form.locator('[name=serviceId]').isDisabled(), true);
  await ui.locator('#offline-dialog [data-close]').click();
  // A service closes the small browser too.
  await part.locator('.more').click();
  await address.waitFor();
  await open('Site work');
  await address.waitFor({ state: 'hidden' });
  assert.notEqual(await placeOfPage(), undefined);

  await part.getByRole('button', { name: 'Show the offline pages' }).click();
  await part.getByRole('button', { name: 'Gazette' }).waitFor({ state: 'hidden' });
  // In a narrow bar there is no arrow: they are always in sight.
  await call('updateSettings', { bar: { position: 'left', size: 68 } });
  await part.getByRole('button', { name: 'Gazette' }).waitFor();
  await call('updateSettings', { bar: { position: 'left', size: 236 } });
  await part.getByRole('button', { name: 'Show the offline pages' }).click();
  await part.getByRole('button', { name: 'Gazette' }).waitFor();
  await answerDialogs(0);
  await call('removeOfflineRule', rule.id);
  await part.getByRole('button', { name: 'Gazette' }).waitFor({ state: 'detached' });
});

test('offline: the wait between two pages is chosen in the settings, and pages can be read together', { timeout: 120_000 }, async () => {
  await ui.getByRole('button', { name: 'Settings', exact: true }).click();
  await ui.getByRole('tab', { name: 'Offline reading' }).click();
  const wait = ui.getByLabel('Wait between two pages');
  assert.deepEqual([await wait.inputValue(), await wait.locator('option').allInnerTexts()], ['3', ['No wait', '1 to 3 seconds', '2 to 6 seconds', '5 to 15 seconds']]);
  await wait.selectOption('0');
  await until(state, (value) => value.config.settings.offline.rest === 0, 'no wait');
  const together = ui.getByLabel('Pages read at the same time');
  assert.equal(await together.inputValue(), '4');
  // Any number up to 64. A wrong one goes to the nearest that is allowed.
  const write = async (text: string, expected: number) => {
    await together.fill(text);
    await together.press('Tab');
    await until(state, (value) => value.config.settings.offline.parallel === expected, `${text} together`);
    assert.equal(await together.inputValue(), String(expected));
  };
  await write('900', 64);
  await write('0', 1);
  await write('2', 2);
  await write('', 2);
  await ui.getByLabel('Read the pages when the app is not used for').selectOption('1');
  await until(state, (value) => value.config.settings.offline.unused === 1, 'one minute');
  await ui.locator('#settings-dialog [data-close]').click();

  // Each page takes its time: with two together some must overlap.
  let [now, most, asked] = [0, 0, 0];
  const host = `127.0.0.1:${await listen(createServer((request, response) => {
    if (request.url === '/favicon.ico') return void response.writeHead(404).end();
    asked += 1;
    most = Math.max(most, now += 1);
    setTimeout(() => {
      now -= 1;
      const links = request.url === '/' ? [1, 2, 3, 4, 5, 6].map((n) => `<a href="/page${n}">Page ${n}</a>`).join(' ') : '<a href="/">Home</a>';
      response.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Title ${request.url}</title><h1>${request.url}</h1>${links}`);
    }, 600);
  }))}`;
  await call('saveOfflineRule', { id: 'together', serviceId: '', name: 'Together', url: `http://${host}/`, depth: 1, maxPages: 20, width: 800, look: 'light', keep: 3 });
  await call('updateOffline', 'together');
  const saved = await until(state, (value) => value.offline.run === null && value.offline.editions.together?.length === 1, 'saved', 40_000);
  const [edition] = saved.offline.editions.together!;
  assert.deepEqual([edition!.complete, edition!.pages, edition!.levels, asked, most], [true, 7, [1, 6], 7, 2]);
  // The first is the first, and every page has its own pictures.
  const shots = await Promise.all([null, 1, 2, 3, 4, 5, 6].map((n) => call<{ title: string; shots: { light: { strips: Array<{ address: string }> } } }>('offlinePage', 'together', edition!.id, n && `http://${host}/page${n}`)));
  assert.deepEqual(shots.map((shot) => shot.title), ['Title /', ...[1, 2, 3, 4, 5, 6].map((n) => `Title /page${n}`)]);
  assert.equal(new Set(shots.map((shot) => shot.shots.light.strips[0]!.address)).size, 7);

  // A copy made by an older version, with pictures of the other type, still opens.
  const place = join(folder, 'offline', 'together', edition!.id);
  renameSync(join(place, '0.light.0.jpg'), join(place, '0.light.0.webp'));
  const { type, ...older } = JSON.parse(readFileSync(join(place, '0.light.json'), 'utf8'));
  assert.equal(type, 'jpg');
  writeFileSync(join(place, '0.light.json'), JSON.stringify(older));
  const { address } = (await call<{ shots: { light: { strips: Array<{ address: string }> } } }>('offlinePage', 'together', edition!.id, null)).shots.light.strips[0]!;
  assert.match(address, /\.webp$/);
  assert.equal(await ui.evaluate((url) => new Promise((done) => { const image = new Image(); image.onload = () => done(image.naturalWidth); image.onerror = () => done(0); image.src = url; }), address), 1600);

  // The app is used: it waits, and goes on by itself when nobody touches it.
  void call('updateOffline', 'together');
  await until(state, (value) => (value.offline.run?.done ?? 0) >= 1, 'begun', 20_000);
  await new Promise((done) => setTimeout(done, 1100));
  await tile('Site work').click();
  await until(state, (value) => value.offline.run?.waiting === true, 'it waits');
  // Every page is counted in the space, also those saved at the same moment.
  const making = join(folder, 'offline', 'together');
  const onDisk = (): number => readdirSync(making).filter((name) => name.startsWith('.new-'))
    .flatMap((name) => readdirSync(join(making, name)).map((file) => statSync(join(making, name, file)).size)).reduce((sum, size) => sum + size, 0);
  await until(state, ({ offline: { run } }) => run!.bytes > 0 && Math.abs(run!.bytes - onDisk()) < run!.bytes * 0.02, 'space');
  const asleep = asked;
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(asked, asleep, 'nothing is asked meanwhile');
  await app.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 61_000; });
  await until(state, (value) => value.offline.run === null && value.offline.editions.together?.length === 2, 'done by itself', 40_000);
  assert.equal((await state()).offline.editions.together![0]!.complete, true);

  // Stopped while several are being read: all of them stop, and what was saved stays.
  // The answer comes only at the end.
  void call('updateOffline', 'together');
  await until(state, (value) => (value.offline.run?.done ?? 0) >= 2, 'some pages', 20_000);
  await call('stopOffline');
  const stopped = await until(state, (value) => value.offline.run === null && value.offline.editions.together?.length === 3, 'stopped');
  assert.equal(stopped.offline.editions.together![0]!.complete, false);
  const before = asked;
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(asked, before, 'nobody goes on');
  await call('removeOfflineRule', 'together');
  await call('updateSettings', { offline: { ...stopped.config.settings.offline, rest: 3, parallel: 4, unused: 5 } });
});

test('offline: a page that does not open offers its copy', async () => {
  await tile('News').click();
  await call('reload');
  const copy = ui.getByRole('button', { name: /^Read the copy of / });
  await copy.waitFor();
  await copy.click();
  await ui.locator('#reader-title').getByText('Daily news').waitFor();
  // A click on a service leaves the copy.
  await open('Site work');
  await ui.locator('#reader').waitFor({ state: 'hidden' });
});

test('offline: updates start by themselves only while the app is not used, and give way', { timeout: 120_000 }, async () => {
  news.isOn = true;
  const [rule] = (await state()).config.offline;
  assert.deepEqual(await call('saveOfflineRule', { ...rule, look: 'light', every: 2, keep: 1 }), { ok: true });
  // Three hours later: the copy is old, and nobody touched the app.
  await app.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 3 * 3_600_000; });
  assert.deepEqual((await state()).offline.late, [rule!.id]);
  news.slow = 700;
  for (let tries = 0; tries < 80 && !(await state()).offline.run?.done; tries += 1) await new Promise((done) => setTimeout(done, 500));
  await tile('Site personal').click();
  const paused = await until(state, (value) => value.offline.run?.waiting === true, 'it waits');
  assert.ok(paused.offline.run!.done < 5);
  news.slow = 0;
  await call('updateOffline', rule!.id);
  for (let tries = 0; tries < 60 && (await state()).offline.run; tries += 1) await new Promise((done) => setTimeout(done, 500));
  const { offline, config } = await state();
  // The new copy has the page that was asked. Of the old one only the kept page is left.
  assert.deepEqual(offline.editions[rule!.id]!.map((item) => [item.pages, item.pinned, item.complete]), [[5, 0, true], [1, 1, false]]);
  assert.deepEqual([config.offline[0]!.extra, offline.problems, offline.late], [[], {}, []]);
});

test('offline: a site without a dark theme gets one, and a check for robots is left to the user', async () => {
  const [rule] = (await state()).config.offline;
  const preview = (path: string) => call<{ error: string | null; pictures: Array<{ look: string; forced: boolean }> }>('previewOffline', { ...rule, look: 'both', url: new URL(path, rule!.url).href });
  assert.deepEqual((await preview('/plain')).pictures.map((item) => [item.look, item.forced]), [['light', false], ['dark', true]]);
  assert.deepEqual((await preview('/news')).pictures.map((item) => item.forced), [false, false]);
  assert.match((await preview('/robots-check')).error!, /check that you are a person/);

  // "Too many requests" stops at the first answer, and what was read stays.
  // One page at a time, to know which one gets that answer.
  const { offline: chosen } = (await state()).config.settings;
  await call('updateSettings', { offline: { ...chosen, parallel: 1 } });
  news.isBusy = true;
  news.asked = [];
  await call('saveOfflineRule', { ...rule, id: 'busy', every: 2 });
  await call('updateOffline', 'busy');
  news.isBusy = false;
  const { offline } = await state();
  assert.match(offline.problems.busy!, /asks to slow down/);
  assert.deepEqual(offline.editions.busy!.map((item) => [item.pages, item.complete]), [[2, false]]);
  assert.ok(!news.asked.includes('/article-3?utm_source=home') && !news.asked.includes('/article-3'), 'nothing more is asked');
  await call('updateSettings', { offline: chosen });
  await answerDialogs(0);
  await call('removeOfflineRule', 'busy');
});

test('offline: what a page adds while it is read down to the end is saved too', async () => {
  const [rule] = (await state()).config.offline;
  await call('saveOfflineRule', { ...rule, id: 'lazy', look: 'light', depth: 0, url: new URL('/lazy', rule!.url).href });
  await call('updateOffline', 'lazy');
  const found = await call<Array<{ title: string }>>('searchOffline', 'late block 3');
  assert.deepEqual(found.map((item) => item.title), ['Lazy']);
  // Two addresses of one article, as the site itself says: it is saved once.
  await call('saveOfflineRule', { ...rule, id: 'twins', look: 'light', depth: 1, url: new URL('/twins', rule!.url).href });
  await call('updateOffline', 'twins');
  const [edition] = (await state()).offline.editions.twins!;
  assert.deepEqual([edition!.pages, edition!.complete], [2, true]);
  const twins = await call<{ shots: { light: { links: Array<{ page: { title: string } | null }> } } }>('offlinePage', 'twins', edition!.id, null);
  assert.deepEqual(twins.shots.light.links.map((item) => item.page?.title), ['Article 1', 'Article 1']);
  await answerDialogs(0);
  await call('removeOfflineRule', 'lazy');
  await call('removeOfflineRule', 'twins');
});

test('offline: the lock hides the copies, and they can all be deleted', async () => {
  const [rule] = (await state()).config.offline;
  const shown = await call<{ shots: { light: { strips: Array<{ address: string }> } } }>('offlinePage', rule!.id, (await state()).offline.editions[rule!.id]![0]!.id, null);
  const { address } = shown.shots.light.strips[0]!;
  const isServed = () => ui.evaluate((url) => new Promise<boolean>((done) => {
    const image = new Image();
    image.onload = () => done(true);
    image.onerror = () => done(false);
    // A different address each time: the one before could still be in memory.
    image.src = `${url}?${performance.now()}`;
  }), address);
  assert.equal(await isServed(), true);
  await call('setPin', '', '2468');
  await call('lock');
  assert.deepEqual([(await state()).config.offline, (await state()).offline.bytes], [[], 0]);
  await assert.rejects(call('searchOffline', 'news'), /Refused/);
  assert.equal(await isServed(), false);
  await call('unlock', '2468');
  await call('setPin', '2468', null);
  await answerDialogs(0);
  await call('emptyOffline');
  const empty = await until(state, (value) => value.offline.bytes === 0, 'empty');
  assert.deepEqual([empty.config.offline.length, empty.offline.editions[rule!.id]], [1, []]);
  // With the service go its choices and copies.
  await call('removeService', rule!.serviceId);
  await until(state, (value) => value.config.offline.length === 0, 'rule removed');
  assert.ok(!existsSync(join(folder, 'offline', rule!.id)));
  await open('Site work');
});

test('deleting a workspace deletes its sign-ins', async () => {
  await answerDialogs(0);
  assert.deepEqual(await call('addWorkspace', 'Trial', '#123456'), { ok: true });
  const id = (await state()).config.workspaces.at(-1)!.id;
  await call('addService', { name: 'Trial site', code: 'TR', workspaceId: id, startUrl: `${login}/trial`, keep: [`${new URL(login).host}/*`], auth: [] });
  await until(urls, (list) => list.includes(`${login}/trial`), 'trial page');
  await inPage(`${login}/trial`, `document.cookie = 'trial=1; max-age=9999'; 1`);
  assert.deepEqual(await call('removeWorkspace', id), { ok: true });
  assert.ok((await state()).config.services.every((item) => item.workspaceId !== id));
  const left = await app.evaluate(async ({ session }, name) => (await session.fromPartition(name).cookies.get({})).length, `persist:workspace-${id}`);
  assert.equal(left, 0);
});

test('after a restart, services to keep awake open without a click', { timeout: 60_000 }, async () => {
  await open('Site personal');
  await call('updateService', 'sp', { awakeOnBattery: true });
  await open('Site work');
  await app.close();
  await launch();
  for (let tries = 0; tries < 60 && !(await state()).status.sp?.opened; tries += 1) await new Promise((done) => setTimeout(done, 500));
  const value = await state();
  assert.deepEqual([value.status.sp?.opened, value.status.sp?.unread, value.config.activeServiceId], [true, 4, 'sw']);
  await call('updateService', 'sp', { awakeOnBattery: false });
});

test('after a restart, the services used before open once without a click, and tell what arrived', { timeout: 60_000 }, async () => {
  await open('Site work');
  await app.close();
  await launch();
  const asleep = await state();
  assert.deepEqual([asleep.status.sp?.opened, asleep.status.sp?.hibernated], [false, true], 'until its turn it is asleep, and looks so');
  assert.match((await tile('Site personal').getAttribute('title'))!, /asleep/);
  assert.deepEqual(asleep.config.services.filter((item) => !item.used && asleep.status[item.id]!.hibernated), []);
  await until(state, ({ status }) => status.sp?.opened === true, 'it opens by itself', 25_000);
  await until(state, ({ notifications }) => notifications.some((item) => item.serviceId === 'sp' && item.body === '4 unread'), 'its count is told', 25_000);
  // Then it sleeps as the others, and does not open again.
  await call('hibernate', 'sp');
  assert.equal((await state()).status.sp?.hibernated, true);
});

test('after a restart without room in memory, services are only checked', { timeout: 60_000 }, async () => {
  await call('updateSettings', { memoryLimit: 512 });
  await app.close();
  await launch();
  // As if another process of the app took 9 GB.
  await app.evaluate(({ app: own }) => { const real = own.getAppMetrics.bind(own); own.getAppMetrics = () => [...real(), { ...real()[0]!, pid: 999_999_999, memory: { ...real()[0]!.memory, workingSetSize: 9e6, privateBytes: 9e6 } }]; });
  await until(state, ({ status }) => status.sp?.checking === true, 'its turn', 25_000);
  await until(state, ({ status }) => status.sp?.checking === false && status.sp.opened === false && status.sp.unread === 4, 'closed again', 25_000);
  await call('updateSettings', { memoryLimit: 1536 });
});

test('services, workspaces and sign-ins survive a restart', async () => {
  await signIn();
  await call('updateService', 'bad', { name: 'New name' });
  await app.close();
  assert.doesNotMatch(readFileSync(configPath, 'utf8'), /account=work/);
  await launch();
  await tile('New name').waitFor();
  // The pointer already wakes it up. Nothing speaks of a last view: there is none.
  await ui.evaluate(() => {
    const seen: string[] = Object.assign(globalThis, { titles: [] as string[] }).titles;
    new MutationObserver(() => seen.push(...[...document.querySelectorAll('.message h1')].map((item) => item.textContent ?? ''))).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await tile('Site personal').hover();
  await tile('Site personal').click();
  await until(state, ({ status }) => status.sp?.opened === true && !status.sp.waking, 'awake');
  const titles = await ui.evaluate(() => (globalThis as unknown as { titles: string[] }).titles);
  assert.ok(!titles.some((title) => title.includes('last view')), titles.join('|'));
  await open('Site work');
  assert.equal(await inWork('localStorage.account + document.cookie'), 'workaccount=work');
});

test('the app starts on Home when the user wants it', async () => {
  await call('updateSettings', { startWith: 'home' });
  await app.close();
  await launch();
  await ui.getByRole('region', { name: 'Home' }).waitFor();
  assert.equal((await state()).config.activeServiceId, null);
  await call('updateSettings', { startWith: 'last' });
});

test('lock: starts locked, shows and does nothing until the PIN is right', async () => {
  assert.deepEqual(await call('setPin', '', '2468'), { ok: true });
  assert.equal((await call<{ ok: boolean }>('setPin', '1111', null)).ok, false, 'removing needs the PIN');
  await app.close();
  await launch({ locked: true });
  const value = await state();
  assert.equal(value.locked, true);
  assert.deepEqual([value.config.services, value.config.workspaces, value.notifications], [[], [], []]);
  await assert.rejects(call('updateSettings', { muted: true }), /Refused/);
  await assert.rejects(call('select', 'sw'), /Refused/);
  const visible = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.filter((view) => view.getVisible()).length);
  assert.equal(visible, 0);
  await ui.getByLabel('PIN', { exact: true }).fill('1357');
  await ui.getByRole('button', { name: 'Unlock' }).click();
  await ui.getByText('Wrong PIN.').waitFor();
  await ui.getByLabel('PIN', { exact: true }).fill('2468');
  await ui.getByRole('button', { name: 'Unlock' }).click();
  await tile('Site work').waitFor();
});

test('forgot PIN: signs out everywhere and keeps the services', async () => {
  await open('Site work');
  assert.equal(await inWork('localStorage.account'), 'work');
  await call('lock');
  await answerDialogs(0);
  await ui.getByRole('button', { name: 'Forgot PIN' }).click();
  await until(state, (value) => !value.locked && !value.hasPin, 'open again');
  await open('Site work');
  assert.equal(await inWork('String(localStorage.account) + document.cookie'), 'undefined');
});

test('a new user is asked which services to use', async () => {
  const other = await _electron.launch({ executablePath: electronPath as unknown as string, args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'wad-new-'))}`], timeout: 20_000 });
  const first = await other.firstWindow();
  await first.getByRole('heading', { name: 'Welcome to WebAppDesk' }).waitFor();
  await first.getByRole('button', { name: 'Choose your services' }).click();
  await first.locator('#pick-dialog').getByRole('button', { name: 'Telegram' }).waitFor();
  // The buttons at the bottom fit in one row.
  const tops = await first.locator('.tool:not([hidden])').evaluateAll((list) => list.map((item) => item.getBoundingClientRect().top));
  assert.equal(new Set(tops).size, 1);
  await other.close();
});

test('the language changes at once, in the interface and in the menus, and names stay', async () => {
  await ui.locator('#settings').click();
  await ui.getByRole('combobox', { name: 'Language' }).selectOption('it');
  await ui.getByRole('heading', { name: 'Impostazioni' }).waitFor();
  assert.equal(await ui.getByRole('combobox', { name: 'Lingua' }).inputValue(), 'it');
  assert.ok(await ui.getByRole('tab', { name: 'Memoria e batteria' }).isVisible());
  assert.equal(await ui.locator('html').getAttribute('lang'), 'it');
  assert.equal(await ui.locator('#reload').getAttribute('title'), 'Ricarica');
  assert.ok(await ui.locator('nav').getByText('Site work', { exact: true }).count() > 0, 'a name of the user is not translated');
  const labels = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map((item) => item.label));
  assert.ok((await labels()).includes('Servizio'));
  await ui.locator('#settings-dialog [data-close]').click();

  // A form must work in every language, not only be shown in it.
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((item) => item.getURL().includes('index.html'))!.send('command', { name: 'edit', serviceId: 'sw' }));
  await ui.locator('#service-form [name=name]').fill('Sito');
  await ui.getByRole('button', { name: 'Salva', exact: true }).click();
  await until(state, (value) => value.config.services.some((item) => item.id === 'sw' && item.name === 'Sito'), 'saved in Italian');
  await call('updateService', 'sw', { name: 'Site work' });
  await ui.locator('#settings').click();

  await ui.getByRole('combobox', { name: 'Lingua' }).selectOption('en');
  await ui.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  assert.equal(await ui.locator('#reload').getAttribute('title'), 'Reload');
  assert.ok((await labels()).includes('Service'));
  await ui.locator('#settings-dialog [data-close]').click();
});

part = 'every';

test('nothing went wrong behind the scenes', async () => {
  const path = join(folder, 'errors.log');
  assert.equal(existsSync(path) ? readFileSync(path, 'utf8') : '', '');
});
