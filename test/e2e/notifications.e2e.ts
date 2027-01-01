/** Notifications, unread counts and what silences them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSettings } from '../../src/core/settings.js';
import { app, call, inPage, notifyFrom, open, pause, site, state, tile, ui, until } from './support.js';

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
  await open('Site work');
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
  await open('Site work');
  const ask = `(async () => {
    const registration = await navigator.serviceWorker.register('/worker.js');
    await navigator.serviceWorker.ready;
    return new Promise((done) => {
      navigator.serviceWorker.onmessage = (event) => done(event.data);
      (registration.active ?? registration.waiting ?? registration.installing).postMessage('go');
    });
  })()`;
  const last = async () => { const item = (await state()).notifications[0]; return [item?.title, item?.reason]; };
  // One takes the place of another with the same tag, and a closed one is no longer there.
  assert.equal(await Promise.race([inPage(site, ask), pause(5_000)]), ' | chat2,other3 | chat2 | ', 'the worker is not left waiting');
  await until(last, ([title, reason]) => title === 'from worker' && reason === 'shown', 'shown');
  const fromPage = `(async () => {
    const own = await navigator.serviceWorker.ready;
    await own.showNotification('from page', { tag: 'x', data: 5 });
    const list = await own.getNotifications();
    list[0].close();
    return [list.length, list[0].title, list[0].tag, list[0].data, (await own.getNotifications()).length].join();
  })()`;
  assert.equal(await Promise.race([inPage(site, fromPage), pause(5_000)]), '1,from page,x,5,0');
  await call('setPrivacy', true);
  await inPage(site, ask);
  await until(last, ([title, reason]) => title === 'from worker' && reason === 'privacy', 'held back');
});

test('Privacy mode covers everything, holds notifications back and mutes', async () => {
  await open('Site work');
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

test('a collapsed workspace shows the total of its unread messages', async () => {
  await open('Site personal');
  const fold = ui.getByRole('button', { name: /^Personal, \d+ unread$/ });
  await fold.click();
  await tile('Site personal').waitFor({ state: 'detached' });
  await fold.and(ui.locator('[aria-expanded=false]')).waitFor();
});

test('unread count given by the site itself, as Telegram does', async () => {
  await open('Site personal');
  await inPage(site, 'navigator.setAppBadge(7)');
  await until(state, (value) => value.status.sp?.unread === 7, 'badge');
  await inPage(site, `navigator.setAppBadge(-5); navigator.setAppBadge('x'); navigator.setAppBadge(1e12)`);
  await until(state, (value) => value.status.sp?.unread === 99_999, 'strange numbers are limited');
  await inPage(site, 'navigator.clearAppBadge()');
  await until(state, (value) => value.status.sp?.unread === 0, 'cleared');
});

test('do not disturb: one click stops notifications and sound of all', async () => {
  await open('Site work');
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

test('the icon in the system bar tells when something is unread, but not in Privacy mode', async () => {
  // No test can see that bar: what the icon is asked to show is written down.
  await app.evaluate(({ Tray }) => {
    const seen = globalThis as unknown as { tray: { text: string; image: string } };
    seen.tray = { text: '', image: '' };
    Tray.prototype.setToolTip = (text) => { seen.tray.text = text; };
    Tray.prototype.setImage = (image) => { seen.tray.image = (image as Electron.NativeImage).toDataURL(); };
  });
  const tray = () => app.evaluate(() => (globalThis as unknown as { tray: { text: string; image: string } }).tray);
  const shows = (text: string, image?: string) => until(tray, (now) => now.text === text && now.image.length > 100 && (!image || now.image === image), text);
  await call('hibernate', 'sw');
  await open('Site personal');
  await inPage(site, 'navigator.setAppBadge(3)');
  await until(tray, ({ text }) => text === 'WebAppDesk, 3 unread', 'three');
  await inPage(site, 'navigator.clearAppBadge()');
  const { image: plain } = await shows('WebAppDesk');
  await inPage(site, 'navigator.setAppBadge(5)');
  const { image: dotted } = await shows('WebAppDesk, 5 unread');
  assert.notEqual(dotted, plain);
  await call('setPrivacy', true);
  await shows('WebAppDesk, Privacy mode is on', plain);
  await call('setPrivacy', false);
  await shows('WebAppDesk, 5 unread', dotted);
});

test('the icon in the system bar can be hidden, and the app keeps running', async () => {
  await app.evaluate(({ dialog, Tray }) => {
    const seen = { menu: null as Electron.Menu | null, gone: 0, answer: 1, asked: 0 };
    Object.assign(globalThis, { seen });
    const { setContextMenu, destroy } = Tray.prototype;
    Tray.prototype.setContextMenu = function set(menu) { seen.menu = menu; setContextMenu.call(this, menu); };
    Tray.prototype.destroy = function gone() { seen.gone += 1; seen.menu = null; destroy.call(this); };
    dialog.showMessageBox = async () => { seen.asked += 1; return { response: seen.answer, checkboxChecked: false }; };
  });
  type Seen = { menu: Electron.Menu | null; gone: number; answer: number; asked: number };
  const seen = () => app.evaluate(() => { const { menu, gone, asked } = (globalThis as unknown as { seen: Seen }).seen; return { hasMenu: menu !== null, gone, asked }; });
  const hide = (answer: number) => app.evaluate((_electron, response) => {
    const now = (globalThis as unknown as { seen: Seen }).seen;
    now.answer = response;
    now.menu!.items.find((item) => item.label === 'Hide this icon')!.click();
  }, answer);
  const isShown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible());
  await call('updateSettings', { muted: true });
  await hide(1);
  await until(seen, ({ asked }) => asked === 1, 'asked');
  assert.equal((await state()).config.settings.trayIcon, true, 'after a no it stays');
  await hide(0);
  await until(seen, ({ gone }) => gone === 1, 'gone');
  assert.equal((await state()).config.settings.trayIcon, false);

  // Closed, the window is only out of sight, and the pages go on.
  await open('Site work');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await until(isShown, (value) => !value, 'closed');
  assert.equal(await notifyFrom('Anna', 'hello'), 'shown');
  // As when the app is opened a second time.
  await app.evaluate(({ app: own }) => own.emit('second-instance', {}, []));
  await until(isShown, (value) => value, 'open again');
  await call('updateSettings', { trayIcon: true });
  await until(seen, ({ hasMenu }) => hasMenu, 'the icon is back');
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

test('a site is never told that its notifications are blocked, whatever holds them back', async () => {
  await open('Site work');
  const asked = `(async () => {
    const own = await navigator.serviceWorker.register('/worker.js').then(() => navigator.serviceWorker.ready);
    const worker = new Promise((done) => { navigator.serviceWorker.onmessage = (event) => done(event.data); });
    own.active.postMessage('allowed');
    const { state } = await navigator.permissions.query({ name: 'notifications' });
    return [Notification.permission, state, await own.pushManager.permissionState({ userVisibleOnly: true }), await worker].join();
  })()`;
  const allowed = 'granted,granted,granted,granted,granted';
  assert.equal(await inPage(site, asked), allowed);
  // It would turn them off in its own settings, and they would stay off afterwards.
  await call('updateSettings', { quietUntil: 0 });
  assert.equal(await inPage(site, asked), allowed);
  assert.equal(await notifyFrom('Anna', 'hello'), 'quiet', 'still held back by the app');
  // The other permissions keep the answer of the browser.
  assert.equal(await inPage(site, `navigator.permissions.query({ name: 'geolocation' }).then((item) => item.state)`), 'denied');
});

test('a click on a notification of a background worker reaches the page', async () => {
  await open('Site work');
  await app.evaluate(({ Notification }) => {
    Notification.isSupported = () => true;
    Notification.prototype.show = function show() { setTimeout(() => { this.emit('show', {}); this.emit('click', {}); }, 200); };
  });
  const clicked = `(async () => {
    const own = await navigator.serviceWorker.register('/worker.js').then(() => navigator.serviceWorker.ready);
    return new Promise((done) => {
      navigator.serviceWorker.onmessage = (event) => { if (String(event.data).startsWith('open')) done(event.data); };
      own.active.postMessage('go');
    });
  })()`;
  assert.match(String(await Promise.race([inPage(site, clicked), pause(5_000)])), /^open [123]$/);
});

test('only who writes: the system gets the title and the service, the list keeps the text', async () => {
  await open('Site work');
  await app.evaluate(({ Notification }) => {
    Notification.isSupported = () => true;
    const given: string[] = [];
    Object.assign(globalThis, { given });
    Notification.prototype.show = function show() { given.push(`${this.title}: ${this.body}`); setTimeout(() => this.emit('show', {})); };
  });
  const given = () => app.evaluate(() => (globalThis as unknown as { given: string[] }).given);
  await notifyFrom('Anna', 'first');
  await call('updateSettings', { hideMessages: true });
  assert.equal(await notifyFrom('Anna', 'secret'), 'shown');
  assert.deepEqual(await given(), ['Anna: first', 'Anna: New notification from Site work']);
  assert.equal((await state()).notifications[0]?.body, 'secret');
});
