/**
 * Tests on the real application, with small local sites instead of real
 * services: no account is needed and nothing is sent to anyone.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import electronPath from 'electron';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import type { Config, DeskApi, Service } from '../../src/core/model.js';

const folder = mkdtempSync(join(tmpdir(), 'wad-e2e-'));
const configPath = join(folder, 'config.json');
const servers: Server[] = [];
let app: ElectronApplication;
let ui: Page;
let site = '';
let login = '';
let secure = '';

const page: RequestListener = (request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>(4) Site</title><h1>${request.url}</h1>`);
};

const listen = async (server: Server): Promise<number> => {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};

/** Waits for a condition, because pages load in their own time. */
async function until<T>(read: () => Promise<T>, wanted: (value: T) => boolean, what: string): Promise<T> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const value = await read();
    if (wanted(value)) return value;
    if (Date.now() > deadline) throw new Error(`${what}: last value ${JSON.stringify(value)}`);
    await new Promise((done) => setTimeout(done, 60));
  }
}

const state = () => ui.evaluate(() => (window as unknown as { desk: DeskApi }).desk.getState());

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
const tile = (name: string) => ui.getByRole('button', { name: new RegExp(`^${name}(, \\d+ unread)?$`) });

async function open(name: string): Promise<void> {
  await tile(name).click();
  await until(state, (value) => {
    const service = value.config.services.find((item) => item.name === name)!;
    const status = value.status[service.id];
    return value.config.activeServiceId === service.id && status?.opened === true && !status.loading;
  }, `opening ${name}`);
}

async function launch(): Promise<void> {
  app = await _electron.launch({
    executablePath: electronPath as unknown as string,
    args: ['.', `--user-data-dir=${folder}`],
    timeout: 20_000,
  });
  ui = await app.firstWindow();
  await tile('Site work').waitFor();
  // Links to the outside are recorded instead of opening a real browser.
  await app.evaluate(({ shell }) => {
    const list: string[] = [];
    (globalThis as unknown as { opened: string[] }).opened = list;
    shell.openExternal = async (url: string) => { list.push(url); };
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
  });
  const config: Config = {
    version: 1, activeServiceId: null, window: null,
    workspaces: [{ id: 'w', name: 'Work', color: '#F4B942' }, { id: 'p', name: 'Personal', color: '#7FD0BA' }],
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
  await open('Site work');
  await inPage(site, `document.cookie = 'account=work; max-age=9999'; localStorage.account = 'work'`);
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

test('a crashed page is reported and reload repairs it', async () => {
  await open('Site personal');
  await app.evaluate(({ webContents }, address) => {
    for (const item of webContents.getAllWebContents()) if (item.getURL().startsWith(address)) item.forcefullyCrashRenderer();
  }, site);
  await until(state, (item) => /stopped/i.test(item.status.sp?.error ?? ''), 'crash message');
  await ui.getByRole('button', { name: 'Try again' }).click();
  await until(state, (item) => item.status.sp?.error === null && !item.status.sp.loading, 'recovery');
});

test('a custom service is added from the dialog, a twin is refused', async () => {
  const fill = async (name: string, workspace: string) => {
    await ui.getByRole('button', { name: 'Add service' }).click();
    await ui.getByRole('dialog').getByLabel('Name').fill(name);
    await ui.getByLabel('Start address').fill(`${login}/home`);
    await ui.getByRole('dialog').getByLabel('Workspace').selectOption({ label: workspace });
    assert.equal(await ui.getByLabel('Links that stay here').inputValue(), `${new URL(login).host}/*`);
    await ui.getByRole('button', { name: 'Add', exact: true }).click();
  };
  await fill('Forum', 'Work');
  await tile('Forum').waitFor();
  await fill('Forum two', 'Work');
  await ui.getByRole('alert').getByText(/already uses this site/).waitFor();
  await ui.getByRole('button', { name: 'Cancel' }).click();
});

test('text typed by the user is never run as code', async () => {
  await ui.getByRole('button', { name: 'Add workspace' }).click();
  await ui.getByRole('dialog').getByLabel('Name').fill('<img src=x onerror=alert(1)>');
  await ui.getByRole('button', { name: 'Add', exact: true }).click();
  await ui.getByText('<img src=x onerror=alert(1)>', { exact: true }).waitFor();
  assert.equal(await ui.locator('nav img').count(), 0);
});

test('services, workspaces and sign-ins survive a restart', async () => {
  await app.close();
  assert.doesNotMatch(readFileSync(configPath, 'utf8'), /account=work/);
  await launch();
  await tile('Forum').waitFor();
  await open('Site work');
  assert.equal(await inPage(site, 'localStorage.account + document.cookie'), 'workaccount=work');
});
