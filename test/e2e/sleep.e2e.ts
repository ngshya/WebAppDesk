/** Hibernation, memory, battery and hours. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSettings } from '../../src/core/settings.js';
import { answerDialogs, app, call, clock, inPage, login, notifyFrom, open, pause, power, setTitle, site, state, tile, ui, until, urls } from './support.js';

test('hibernation: the page goes away, its last view stays, and it comes back where it was', async () => {
  await open('Site personal');
  await inPage(site, `location.href = '/deep'`);
  await until(urls, (list) => list.includes(`${site}/deep`), 'inner page');
  await until(state, (value) => value.status.sp?.loading === false, 'loaded');
  // Loaded is not yet drawn: until then there is nothing to take a picture of.
  await inPage(`${site}/deep`, 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(1))))');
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
  await pause(200);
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
  await open('Site personal');
  await call('measure');
  const value = await until(state, (item) => Boolean(item.memory?.rows.length), 'memory');
  assert.ok(value.memory!.totalKb > 50_000);
  assert.ok(value.memory!.rows.some((row) => row.serviceIds.includes('sp') && row.kb > 1000));
});

test('a sleeping service is checked out of sight, and its unread count is kept', async () => {
  await open('Site personal');
  await until(state, ({ status }) => status.sp?.unread === 4, 'unread');
  await open('Site work');
  await call('hibernate', 'sp');
  assert.equal((await state()).status.sp?.unread, 4);
  setTitle('(9) Site');
  const before = (await state()).notifications[0]?.id ?? 0;
  // The user is writing here: nothing of the check may take the cursor away.
  const active = () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? '');
  const writing = (await state()).status.sw!.url;
  await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((item) => item.getURL() === url)!.focus(), writing);
  await inPage(writing, "const box = document.createElement('input'); box.id = 'writing'; document.body.append(box); box.focus(); window.lost = 0; addEventListener('blur', () => { window.lost += 1; });");
  // On a Mac without a person the app is not in front, and the system names no page: what counts is that nothing changes.
  const focused = await active();
  if (process.platform !== 'darwin') assert.equal(focused, writing);
  await app.evaluate(({ Menu }) => {
    // The menu of the service is the way to ask for a check at once.
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; this.items.find((item) => item.label === 'Check for news now')!.click(); };
  });
  // The news have their time to arrive: here a tenth of it.
  await clock.hurry({ 250: 25 });
  await call('serviceMenu', 'sp');
  await until(state, (value) => value.status.sp?.checking === true, 'checking');
  assert.equal((await state()).config.activeServiceId, 'sw', 'the service in use does not change');
  await until(state, (value) => value.status.sp?.checking === false, 'asleep again');
  const value = await state();
  assert.equal(value.status.sp?.unread, 9);
  assert.equal(value.status.sp?.hibernated, true);
  assert.equal(value.notifications.find((item) => item.id > before)?.body, '9 unread');
  assert.deepEqual([await active(), await inPage(writing, "[document.hasFocus(), document.activeElement.id, window.lost]")], [focused, [true, 'writing', 0]], 'the cursor stays where it was');
});

test('a service gets ready when the pointer rests on it, and sleeps again without a click', async () => {
  await open('Site personal');
  await until(state, ({ status }) => status.sp?.unread === 4, 'unread');
  await open('Site work');
  await call('hibernate', 'sp');
  const count = async () => (await urls()).filter((url) => url.startsWith(site)).length;
  const before = await count();
  // Without a click it waits 15 seconds: here less.
  await clock.hurry({ 15_000: 1_500 });
  await tile('Site personal').hover();
  await until(count, (value) => value === before + 1, 'loading in advance');
  // The user sees nothing of it: it is still shown as asleep.
  assert.deepEqual([(await state()).status.sp?.opened, (await state()).status.sp?.hibernated], [false, true]);
  await ui.mouse.move(700, 400);
  await until(count, (value) => value === before, 'closed again');
  assert.equal((await state()).status.sp?.unread, 4, 'its count is untouched');
  // With a click it opens at once, without loading a second time.
  await tile('Site personal').hover();
  await until(count, (value) => value === before + 1, 'loading in advance');
  await tile('Site personal').click();
  await until(state, (value) => value.status.sp?.opened === true && !value.status.sp.waking, 'open');
  assert.equal(await count(), before + 1);
});

test('energy saver: with low battery the others sleep, what is always awake stays', { timeout: 90_000 }, async () => {
  await open('Site work');
  await open('Site personal');
  await power(true, 0.6);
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
  await clock.skip(20);
  await clock.ring(30);
  await pause(1_000);
  assert.equal((await state()).status.sw?.opened, true, 'favorite awake');
  await power(true, 0.15);
  assert.equal((await state()).power.saving, 'low');
  await clock.skip(20);
  await clock.ring(30);
  await pause(1_000);
  assert.equal((await state()).status.sw?.opened, true, 'always awake, also with low battery');
  // Closed by the app for another reason, it opens again without waiting for the charger.
  await answerDialogs(0);
  await call('setNetworkOff', true);
  await until(state, (value) => value.status.sw?.opened === false, 'closed with the network');
  await call('setNetworkOff', false);
  await until(state, (value) => value.status.sw?.opened === true, 'open again');
  // In its form the time to sleep cannot be chosen, because it would not count.
  await app.evaluate(({ BrowserWindow }) => { for (const window of BrowserWindow.getAllWindows()) window.webContents.send('command', { name: 'edit', serviceId: 'sw' }); });
  const time = ui.locator('#service-form [name=hibernateAfter]');
  const awake = ui.locator('#service-form [name=awakeOnBattery]');
  await awake.waitFor();
  assert.equal(await time.isDisabled(), true);
  // Without that choice it sleeps as the others.
  await awake.uncheck();
  assert.equal(await time.isDisabled(), false);
  await ui.locator('#service-save').click();
  await until(state, (value) => value.config.services.find((item) => item.id === 'sw')?.awakeOnBattery === false, 'saved');
  await clock.skip(20);
  await clock.ring(30);
  await until(state, (value) => value.status.sw?.hibernated === true, 'the others sleep');
  assert.equal((await state()).status.sp?.opened, true, 'the service on the screen stays');
  await power(false, 0.16);
  assert.equal((await state()).power.saving, 'normal');
  await ui.locator('#energy').waitFor({ state: 'hidden' });
});

test('the label under the pointer tells when a service sleeps or is checked, and follows the battery', { timeout: 60_000 }, async () => {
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
  await power(true, 0.6);
  await until(label('Site work'), (text) => /sleep in 4[01] minutes/.test(text), 'on battery');
  await power(true, 0.1);
  await until(label('Site work'), (text) => /sleep in 2[01] minutes/.test(text), 'low battery');
  await power(false, 0.6);
  await call('hibernate', 'sw');
  const asleep = await until(label('Site work'), (text) => /news in 6[23] minutes/.test(text), 'asleep');
  assert.doesNotMatch(asleep, /Memory/);
  await call('updateService', 'sw', { notify: false });
  await until(label('Site work'), (text) => /does not look for news while/.test(text), 'nobody would be told');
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
  await clock.skip(60);
  await call('hibernateOthers');
  // By time, and for the memory.
  await clock.ring(30);
  await clock.ring(90);
  await pause(2_000);
  assert.equal((await state()).status.sp?.opened, true, 'still playing');
  // The silence after a song is not enough either: the wait starts now.
  await inPage(site, 'audio.suspend()');
  await until(state, (value) => value.status.sp?.audible === false, 'silence');
  await clock.skip(4);
  await call('hibernateOthers');
  assert.equal((await state()).status.sp?.hibernated, true, 'asked by the user, and silent');
});

test('a service with a window open does not sleep, and starts to wait when the window closes', { timeout: 60_000 }, async () => {
  await open('Site personal');
  await call('updateService', 'sp', { hibernateAfter: 5, homeAfter: 5 });
  await inPage(site, `window.open('${login}/compose', 'x', 'width=400,height=400'); 1`);
  const written = () => inPage(`${login}/compose`, `document.querySelector('textarea')?.value`).catch(() => null);
  await until(() => inPage(`${login}/compose`, 'document.readyState').catch(() => null), (value) => value === 'complete', 'window');
  await inPage(`${login}/compose`, `document.body.innerHTML = '<textarea>half a message</textarea>'; 1`);
  await open('Broken certificate');
  await call('updateSettings', { memoryLimit: 512, graceAfter: 5 });
  // By time, for the memory, and with "Hibernate all the others".
  await clock.skip(30);
  await clock.ring(30);
  await clock.ring(90);
  await call('hibernateOthers');
  await pause(2_000);
  assert.equal((await state()).status.sp?.opened, true, 'its window is in use');
  assert.equal(await written(), 'half a message', 'the window is still there, with its text');
  assert.equal((await call<{ kind: string }>('forecast', 'sp')).kind, 'busy');
  // The wait starts when the window closes, not when the page was left.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().endsWith('/compose'))!.close());
  await until(urls, (list) => !list.some((url) => url.endsWith('/compose')), 'closed');
  await call('updateSettings', { memoryLimit: 0 });
  await clock.ring(30);
  await pause(1_000);
  assert.equal((await state()).status.sp?.opened, true, 'just closed');
  await clock.skip(6);
  await clock.ring(30);
  await until(state, (value) => value.status.sp?.hibernated === true, 'asleep');
});

test('"Hibernate all the others" leaves a service that is in a window of its own', async () => {
  await open('Site personal');
  await call('detach', 'sp');
  await open('Site work');
  await open('Broken certificate');
  await call('hibernateOthers');
  const { status } = await state();
  assert.deepEqual([status.sw?.hibernated, status.sp?.opened, status.sp?.detached], [true, true, true]);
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
  await clock.skip(6);
  await clock.ring(30);
  await until(state, (value) => value.status.sp?.hibernated === true, 'asleep');
  // Without those hours the workspace is active again.
  await call('updateSettings', { schedules: settings.schedules });
  assert.deepEqual([(await state()).resting, (await state()).config.workspaces.find((item) => item.id === 'p')?.scheduleId], [[], null]);
  await clock.ring(60);
  await until(state, (value) => value.status.sp?.opened === true, 'open again');
  assert.equal((await state()).config.activeServiceId, 'bad', 'without taking the screen');
});

test('a service opened while the app was about to close it stays open', { timeout: 60_000 }, async () => {
  await call('updateSettings', { sleepChatsAfter: 5, memoryLimit: 512, graceAfter: 5 });
  const others = { sp: 'Site personal', sw: 'Site work' };
  /** Opens the first, leaves it for the second, and comes back while the app waits for its answer. */
  const comeBack = async (id: keyof typeof others, begin: () => Promise<unknown>): Promise<void> => {
    await open(others[id]);
    const address = `${site}/busy-${id}-${performance.now()}`;
    await inPage(site, `location.href = ${JSON.stringify(address)}`).catch(() => undefined);
    await until(urls, (list) => list.includes(address), 'a page of its own');
    await until(state, (value) => value.status[id]?.loading === false, 'loaded');
    await call('hibernateOthers');
    await open('Broken certificate');
    await inPage(address, 'setTimeout(() => { const end = performance.now() + 2500; while (performance.now() < end); }, 50); 1');
    await clock.skip(20);
    await pause(200);
    const begun = begin();
    await pause(300);
    await call('select', id);
    await begun;
    await pause(4_000);
    assert.equal((await state()).status[id]?.opened, true, `${id} is in front of the user`);
    assert.ok((await urls()).includes(address));
  };
  await comeBack('sp', () => clock.ring(30));
  await comeBack('sp', () => call('hibernateOthers'));
  await comeBack('sp', () => clock.ring(90));
});
