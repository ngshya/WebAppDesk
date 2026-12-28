/** Pages saved to be read offline. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { type Locator } from 'playwright-core';
import { readOfflineRule, type OfflinePreview, type OfflineRule } from '../../src/core/offline.js';
import { answerDialogs, app, asText, call, folder, inPage, listen, open, placeOfPage, state, tile, ui, until } from './support.js';

/** A small news site. It can be switched off, and remembers what was asked. */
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
  const number = [1, 2, 3].find((n) => path.startsWith(`/article-${n}`)) ?? 0;
  const body = path === '/news' ? `<h1>Front page</h1>${[1, 2, 3].map(article).join('')}<a href="/logout">Sign out</a> <a href="/paper.pdf">Paper</a>
      <a href="https://outside.example/">Outside</a><div style="height:2000px"></div><p>Città bottom</p><div style="position:fixed;bottom:0;width:100%;height:60px;background:red">cookies</div>`
    : `<h1>Article ${number}</h1><p>Text of article ${number}</p><a href="/deep-${number}">Another long title that goes deeper</a> <a href="/news">Front page</a>`;
  setTimeout(() => {
    response.setHeader('content-type', 'text/html');
    response.end(`<title>${path === '/news' ? 'Daily news' : `Article ${number}`}</title><link rel="canonical" href="${asText(path.split('?')[0]!)}"><style>@media (prefers-color-scheme: dark) { body { background: #111; color: #eee } }</style>${body}`);
  }, news.slow);
};

/** Adds the news as a service with something to save, and saves it once if asked. */
async function addNews(change: Partial<OfflineRule> = {}, isSaved = true): Promise<OfflineRule> {
  Object.assign(news, { isOn: true, isBusy: false, slow: 0, asked: [] });
  const base = `http://localhost:${await listen(createServer(newsPage))}`;
  // The shortest rests between the pages.
  await app.evaluate(() => { Math.random = () => 0; });
  await call('addService', { name: 'News', code: 'NE', workspaceId: 'w', startUrl: `${base}/news`, keep: [`${new URL(base).host}/*`], auth: [] });
  await open('News');
  const serviceId = (await state()).config.services.find((item) => item.name === 'News')!.id;
  const rule = { ...readOfflineRule({ id: 'news', serviceId, name: 'Daily news', url: `${base}/news`, width: 900, look: 'light', depth: 1, keep: 2 })!, ...change };
  assert.deepEqual(await call('saveOfflineRule', rule), { ok: true });
  if (isSaved) await call('updateOffline', rule.id);
  return rule;
}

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
});

test('offline: a page that does not open offers its copy', async () => {
  await addNews();
  news.isOn = false;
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
  const rule = await addNews();
  // One page is kept for ever, and one further away is asked for the next time.
  const { origin } = new URL(rule.url);
  const [first] = (await state()).offline.editions[rule.id]!;
  await call('pinOffline', rule.id, first!.id, `${origin}/article-1`, true);
  await call('askOffline', rule.id, `${origin}/deep-1`);
  assert.deepEqual(await call('saveOfflineRule', { ...(await state()).config.offline[0]!, every: 2, keep: 1 }), { ok: true });
  // Three hours later: the copy is old, and nobody touched the app.
  await app.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 3 * 3_600_000; });
  assert.deepEqual((await state()).offline.late, [rule.id]);
  news.slow = 700;
  for (let tries = 0; tries < 80 && !(await state()).offline.run?.done; tries += 1) await new Promise((done) => setTimeout(done, 500));
  await tile('Site personal').click();
  const paused = await until(state, (value) => value.offline.run?.waiting === true, 'it waits');
  assert.ok(paused.offline.run!.done < 5);
  news.slow = 0;
  await call('updateOffline', rule.id);
  for (let tries = 0; tries < 60 && (await state()).offline.run; tries += 1) await new Promise((done) => setTimeout(done, 500));
  const { offline, config } = await state();
  // The new copy has the page that was asked. Of the old one only the kept page is left.
  assert.deepEqual(offline.editions[rule.id]!.map((item) => [item.pages, item.pinned, item.complete]), [[5, 0, true], [1, 1, false]]);
  assert.deepEqual([config.offline[0]!.extra, offline.problems, offline.late], [[], {}, []]);
});

test('offline: a site without a dark theme gets one, and a check for robots is left to the user', async () => {
  const rule = await addNews({}, false);
  const preview = (path: string) => call<{ error: string | null; pictures: Array<{ look: string; forced: boolean }> }>('previewOffline', { ...rule, look: 'both', url: new URL(path, rule.url).href });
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
  const rule = await addNews({}, false);
  await call('saveOfflineRule', { ...rule, id: 'lazy', look: 'light', depth: 0, url: new URL('/lazy', rule.url).href });
  await call('updateOffline', 'lazy');
  const found = await call<Array<{ title: string }>>('searchOffline', 'late block 3');
  assert.deepEqual(found.map((item) => item.title), ['Lazy']);
  // Two addresses of one article, as the site itself says: it is saved once.
  await call('saveOfflineRule', { ...rule, id: 'twins', look: 'light', depth: 1, url: new URL('/twins', rule.url).href });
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
  const rule = await addNews();
  const shown = await call<{ shots: { light: { strips: Array<{ address: string }> } } }>('offlinePage', rule.id, (await state()).offline.editions[rule.id]![0]!.id, null);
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
  assert.deepEqual([empty.config.offline.length, empty.offline.editions[rule.id]], [1, []]);
  // With the service go its choices and copies.
  await call('removeService', rule.serviceId);
  await until(state, (value) => value.config.offline.length === 0, 'rule removed');
  assert.ok(!existsSync(join(folder, 'offline', rule.id)));
  await open('Site work');
});

test('offline: the copies are read while the network is off', { timeout: 60_000 }, async () => {
  const rule = await addNews();
  await call('setNetworkOff', true);
  news.asked.length = 0;
  await ui.getByRole('button', { name: /^Read the copy of/ }).click();
  await link(/^Article 1$/).locator('rect').last().click();
  await until(() => ui.locator('#reader-title').textContent(), (text) => text === 'Article 1', 'another page of the copy');
  assert.equal(await ui.getByRole('button', { name: 'Open online' }).isDisabled(), true);
  // Not made, and the copy stays.
  await call('updateOffline', rule.id);
  assert.ok('error' in await call<OfflinePreview>('previewOffline', rule));
  assert.equal((await state()).offline.editions[rule.id]!.length, 1);
  assert.deepEqual(news.asked, []);
});

test('offline: a question from the bar leaves the reader', { timeout: 60_000 }, async () => {
  await addNews();
  await call('updateService', 'sp', { messages: false });
  await call('updateSettings', { ask: { left: 'sp', right: 'sp', send: false } });
  // The reader is opened over the same service that gets the question: nothing else would close it.
  await open('Site personal');
  await ui.locator('.group.offline').getByRole('button', { name: /^Daily news/ }).first().click();
  await ui.locator('#reader').waitFor();
  await ui.getByRole('button', { name: 'Ask', exact: true }).click();
  await ui.getByPlaceholder(/^Ask Site personal/).fill('Hello');
  await ui.keyboard.press('Enter');
  await ui.locator('#reader').waitFor({ state: 'hidden' });
});
