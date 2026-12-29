/** Pages, links, sign-ins, certificates, proxies and downloads. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ServiceStatus } from '../../src/core/model.js';
import { addSite, answerDialogs, app, call, clock, configPath, folder, inPage, listen, login, open, opened, page, pause, servers, signIn, site, state, tile, ui, until, urls } from './support.js';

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
  await open('Site work');
  const value = await state();
  assert.equal(value.status.bad?.opened, false);
  await until(state, (item) => item.status.sw?.unread === 4, 'unread');
});

test('pages of services cannot reach Node, the app or its bridge', async () => {
  await open('Site work');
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
  await until(opened, (list) => list.some((address) => address === 'https://outside.example/x'), 'outer link');
  await inPage(`${site}/inside`, `window.open('file:///etc/passwd'); window.open('smb://host/x'); 1`);
  await pause(300);
  assert.deepEqual(await opened(), ['https://outside.example/x']);
  assert.ok((await urls()).includes(`${site}/inside`), 'the page did not move');
});

test('"Back to start" returns to the preset address', async () => {
  await open('Site personal');
  await inPage(site, `location.href = '/inside'`);
  await until(urls, (list) => list.includes(`${site}/inside`), 'inner link');
  await ui.getByRole('button', { name: 'Back to start' }).click();
  await until(urls, (list) => !list.includes(`${site}/inside`), 'start page');
});

test('a sign-in opens in its own window and can answer the page', async () => {
  await open('Site work');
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
  await open('Site work');
  assert.equal(await inPage(site, 'Notification.permission'), 'granted');
  const position = `new Promise((done) => navigator.geolocation.getCurrentPosition(() => done('yes'), (e) => done(e.code)))`;
  assert.equal(await inPage(site, position), 1);
});

test('a passkey request ends at once instead of waiting forever', async () => {
  await open('Site work');
  const code = `Promise.race([
    navigator.credentials.get({ publicKey: { challenge: new Uint8Array(8), timeout: 60000 } }).then(() => 'answered', (e) => e.name),
    new Promise((done) => setTimeout(() => done('waiting'), 3000)),
  ]).then((result) => [typeof PublicKeyCredential, result])`;
  assert.deepEqual(await inPage(site, code), ['undefined', 'NotAllowedError']);
});

test('certificate: plain http is reported as not encrypted', async () => {
  await open('Site work');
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

test('certificate: checked again after half an hour or on another network, not at each visit', async () => {
  const checkedAt = async () => (await state()).status.bad?.certificate?.checkedAt ?? 0;
  await open('Broken certificate');
  // The page itself is the first to see it, then the check: when nothing is left to wait for, the time stays.
  let last = 0;
  await until(checkedAt, (time) => { const isSame = time > 0 && time === last; last = time; return isSame; }, 'checked', 10_000, 1_000);
  await open('Site work');
  await tile('Broken certificate').click();
  await pause(1_000);
  assert.equal(await checkedAt(), last, 'too early');

  await open('Site work');
  await clock.skip(31);
  await tile('Broken certificate').click();
  last = await until(checkedAt, (time) => time > last, 'half an hour later');

  // What is on the screen is checked without a click, a few seconds after the computer wakes up.
  await clock.hurry({ 3_000: 50 });
  await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
  await until(checkedAt, (time) => time > last, 'after waking up');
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
  await pause(2500);
  assert.match((await state()).status.sp?.error ?? '', /too often/);
  await ui.getByRole('button', { name: 'Try again' }).click();
  await until(state, (item) => item.status.sp?.error === null && !item.status.sp.loading, 'recovery by hand');
});

/** A site that does not answer until it is turned on. @returns Its status in the app, and the switch. */
async function lateSite(): Promise<{ status: () => Promise<ServiceStatus | undefined>; turnOn: () => Promise<void> }> {
  const first = createServer(page);
  const port = await listen(first);
  await new Promise((done) => first.close(done));
  const id = await addSite('Later', `http://localhost:${port}/`);
  return {
    status: async () => (await state()).status[id],
    turnOn: () => {
      const second = createServer(page);
      servers.push(second);
      return new Promise<void>((done) => second.listen(port, '127.0.0.1', done));
    },
  };
}
const isOpen = (value?: ServiceStatus): boolean => value?.error === null && value.unread === 4;

test('a page that found no network is opened when the network is back', { timeout: 60_000 }, async () => {
  const { status, turnOn } = await lateSite();
  await until(status, (value) => /by itself/.test(value?.error ?? ''), 'error');
  await turnOn();
  await until(status, isOpen, 'opened by itself');
});

test('a page that is never found is tried again four times, then by hand or on another network', { timeout: 60_000 }, async () => {
  // After the first one, the waits between the tries last minutes: here a moment.
  const waits = [60_000, 180_000, 300_000];
  await clock.hurry(Object.fromEntries(waits.map((ms) => [ms, 100])));
  const { status, turnOn } = await lateSite();
  await until(status, (value) => /already tried again 4 times/.test(value?.error ?? ''), 'given up', 20_000);
  assert.deepEqual(await clock.begun(), waits);

  // By hand it is one more try, not four.
  await ui.getByRole('button', { name: 'Try again' }).click();
  await until(status, (value) => value?.loading === false && /already tried again 4 times/.test(value.error ?? ''), 'still nothing');
  assert.deepEqual(await clock.begun(), waits);

  await turnOn();
  await clock.ring(5);
  await pause(1_000);
  assert.match((await status())?.error ?? '', /by hand/, 'left alone');
  // As when a VPN connects.
  await app.evaluate(() => {
    const os = process.getBuiltinModule('node:os');
    const now = os.networkInterfaces();
    os.networkInterfaces = () => ({ ...now, vpn: [{ address: '10.8.0.2', family: 'IPv4', internal: false, netmask: '255.255.255.0', mac: '', cidr: null }] });
  });
  await clock.ring(5);
  await until(status, isOpen, 'opened on the other network');
});

test('find in page counts the matches', async () => {
  await open('Site work');
  await inPage(site, `document.body.innerHTML = '<p>needle and needle</p>'; 1`);
  await app.evaluate(({ Menu }) => { Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []).find((item) => item.label === 'Find in page')!.click(); });
  await ui.getByPlaceholder('Find in page').fill('needle');
  await ui.getByText('1 of 2').waitFor();
  await ui.getByRole('button', { name: 'Next' }).click();
  await ui.getByText('2 of 2').waitFor();
});

test('downloads go to the folder without overwriting', async () => {
  await open('Site work');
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

test('a proxy is used by its workspace only, and asks for its password', async () => {
  await open('Site personal');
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
});

test('the screen cannot be recorded without a choice of the user', async () => {
  await open('Site work');
  // A real screen: with a wrong one the old way fails by itself, and the test would prove nothing.
  const screen = await app.evaluate(async ({ desktopCapturer }) => (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }))[0]?.id ?? 'screen:0:0');
  const record = (how: string): Promise<unknown> => inPage(site, `navigator.mediaDevices.${how}.then((stream) => { stream.getTracks().forEach((track) => track.stop()); return 'recorded'; }, (error) => error.name)`);
  const modern = 'getDisplayMedia({ video: true })';
  // The old way of Chromium has no list where the user chooses.
  const old = [`{ chromeMediaSource: 'desktop', chromeMediaSourceId: '${screen}' }`, `{ chromeMediaSource: 'desktop' }`].map((from) => `getUserMedia({ video: { mandatory: ${from} } })`);

  await answerDialogs(1); // "Do not allow"
  for (const how of [modern, ...old]) assert.equal(await record(how), 'NotAllowedError', how);
  await answerDialogs(0); // "Allow", then "Cancel" in the list
  assert.notEqual(await record(modern), 'recorded');
  // The system of macOS shows a list of its own, which a test cannot answer.
  if (process.platform === 'darwin') return;
  await app.evaluate(({ dialog }) => {
    const answers = [0, 1]; // "Allow", then the first of the list
    dialog.showMessageBox = (async () => ({ response: answers.shift() ?? 1, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
  });
  assert.equal(await record(modern), 'recorded');
  assert.equal(await record(modern), 'NotAllowedError', 'each time it is asked again');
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

/** A site that keeps connections open, in its page and in a worker that goes on without it. */
function busySite(): { open: Set<string>; asked: string[]; server: Server } {
  const open = new Set<string>();
  const asked: string[] = [];
  const stream = `(address) => fetch(address).then(async (answer) => { const reader = answer.body.getReader(); while (!(await reader.read()).done); })`;
  const server = createServer((request, response) => {
    const path = request.url!;
    asked.push(path);
    if (path.startsWith('/stream')) {
      open.add(path);
      const timer = setInterval(() => response.write('x'), 100);
      response.on('close', () => { clearInterval(timer); open.delete(path); });
      // Without `nosniff` the browser waits for more text before it believes the type.
      const headers = path === '/stream-file' ? { 'content-disposition': 'attachment; filename="endless.bin"', 'x-content-type-options': 'nosniff' } : {};
      return void response.writeHead(200, { 'content-type': 'text/plain', ...headers }).write('x');
    }
    if (path === '/busy-worker.js') {
      response.setHeader('content-type', 'text/javascript');
      return void response.end(`onmessage = (event) => { new WebSocket('ws://' + location.host + '/socket-worker'); event.waitUntil((${stream})('/stream-worker')); setInterval(() => fetch('/again-worker'), 200); };`);
    }
    response.setHeader('content-type', 'text/html');
    response.end(`<title>Busy</title><script>
      new WebSocket('ws://' + location.host + '/socket-page');
      (${stream})('/stream-page');
      navigator.serviceWorker.register('/busy-worker.js').then(() => navigator.serviceWorker.ready).then((it) => it.active.postMessage(1));
    </script>`);
  });
  server.on('upgrade', (request, socket) => {
    const path = request.url!;
    asked.push(path);
    const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 OK\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    open.add(path);
    socket.on('close', () => open.delete(path)).on('end', () => socket.end()).on('error', () => undefined).resume();
  });
  return { open, asked, server };
}

test('network off: every connection ends, also those of the workers, and none is made until it is turned on', { timeout: 60_000 }, async () => {
  const busy = busySite();
  const base = `http://localhost:${await listen(busy.server)}`;
  await addSite('Busy', `${base}/`);
  await open('Busy');
  await until(async () => [...busy.open].sort(), (list) => list.length === 4, 'four connections');
  await inPage(base, `location.href = '/stream-file'`);
  await until(state, (value) => value.downloads[0]?.name === 'endless.bin' && value.downloads[0].state === 'running', 'a download');
  const id = (await state()).config.services.find((item) => item.name === 'Busy')!.id;

  await call('detach', id);
  const windows = (): Promise<number> => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
  const before = await windows();

  await ui.getByRole('button', { name: 'Cut the network' }).click();
  await until(async () => [...busy.open], (list) => list.length === 0, 'no connection');
  await until(state, (value) => value.config.settings.networkOff && Object.values(value.status).every((item) => !item.opened), 'no page');
  assert.equal((await state()).downloads[0]!.state, 'cancelled');
  assert.equal(await windows(), before - 1, 'its own window is closed too');
  busy.asked.length = 0;
  // Everything that opens a page or asks something to a site.
  await call('select', id);
  await call('prepare', id);
  await call('detach', id);
  await call('reload');
  await call('browse', `${base}/browser`);
  await call('updateSettings', { networkOff: false });
  await app.evaluate(async ({ net, session }, address) => {
    for (const own of [session.defaultSession, session.fromPartition('persist:workspace-w')]) net.request({ url: address, session: own }).on('error', () => undefined).end();
    await session.fromPartition('persist:workspace-w').fetch(address).catch(() => undefined);
  }, `${base}/app`);
  await pause(1_500);
  assert.deepEqual([busy.asked, [...busy.open]], [[], []]);
  assert.equal((await state()).config.settings.networkOff, true, 'the settings do not turn it on');
  await ui.getByRole('heading', { name: 'The network is off' }).waitFor();

  await answerDialogs(1); // "Cancel"
  await ui.locator('#network-off').click();
  assert.equal((await state()).config.settings.networkOff, true);
  await answerDialogs(0); // "Turn on"
  await ui.locator('#network-off').click();
  await until(async () => [...busy.open].filter((path) => path.endsWith('page')), (list) => list.length === 2, 'connected again');
  assert.equal(await ui.locator('#network-off').isVisible(), false);
});

test('a site that asks for a password gets it, and a question of a closed page goes away', async () => {
  const address = `http://localhost:${await listen(createServer((request, response) => {
    if (request.headers.authorization) return void response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Inside</title>');
    response.writeHead(401, { 'www-authenticate': 'Basic realm="x"', 'content-type': 'text/html' }).end('<title>Refused</title>');
  }))}/`;
  const id = await addSite('Closed site', address);
  await call('select', id);
  const dialog = ui.locator('#login-dialog[open]');
  await dialog.waitFor();
  // Closed by the app, by its menu or by another service: nobody waits for the answer.
  await call('hibernate', id);
  await until(() => dialog.count(), (count) => count === 0, 'the question goes away');
  assert.equal((await state()).login, null);
  await call('select', id);
  await dialog.waitFor();
  await dialog.locator('[name=user]').fill('someone');
  await dialog.locator('[name=password]').fill('secret');
  await ui.keyboard.press('Enter');
  await until(() => inPage(address, 'document.title').catch(() => ''), (title) => title === 'Inside', 'inside');
  await until(() => dialog.count(), (count) => count === 0, 'answered');
});
