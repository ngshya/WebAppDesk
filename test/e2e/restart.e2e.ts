/** What stays after a restart, lock, backup and first start. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import electronPath from 'electron';
import { _electron } from 'playwright-core';
import { answerDialogs, app, call, clock, configPath, folder, inWork, launch, open, pause, signIn, state, tile, ui, until } from './support.js';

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

test('after a restart, services to keep awake open without a click', { timeout: 60_000 }, async () => {
  await open('Site personal');
  await call('updateService', 'sp', { awakeOnBattery: true });
  await open('Site work');
  await app.close();
  await launch();
  const value = await until(state, ({ status }) => status.sp?.opened === true, 'open by itself', 30_000);
  assert.deepEqual([value.status.sp?.opened, value.status.sp?.unread, value.config.activeServiceId], [true, 4, 'sw']);
});

test('after a restart, the services used before open once without a click, and tell what arrived', { timeout: 60_000 }, async () => {
  await open('Site personal');
  await open('Site work');
  await app.close();
  await launch();
  // Its news have 15 seconds to arrive: here less.
  await clock.hurry({ 15_000: 1_500 });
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
  await open('Site personal');
  await until(state, ({ status }) => status.sp?.unread === 4, 'unread');
  await open('Site work');
  await call('updateSettings', { memoryLimit: 512 });
  await app.close();
  await launch();
  await clock.hurry({ 250: 25 });
  // As if another process of the app took 9 GB.
  await app.evaluate(({ app: own }) => { const real = own.getAppMetrics.bind(own); own.getAppMetrics = () => [...real(), { ...real()[0]!, pid: 999_999_999, memory: { ...real()[0]!.memory, workingSetSize: 9e6, privateBytes: 9e6 } }]; });
  await until(state, ({ status }) => status.sp?.checking === true, 'its turn', 25_000);
  await until(state, ({ status }) => status.sp?.checking === false && status.sp.opened === false && status.sp.unread === 4, 'closed again', 25_000);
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
  await signIn();
  // The name of a file tells something too.
  await app.evaluate(({ app: own }, path) => own.setPath('downloads', path), folder);
  await inWork(`location.href = '/file'; 1`);
  await until(state, (value) => value.downloads[0]?.state === 'done', 'downloaded');
  assert.deepEqual(await call('setPin', '', '2468'), { ok: true });
  await call('lock');
  await answerDialogs(0);
  await ui.getByRole('button', { name: 'Forgot PIN' }).click();
  await until(state, (value) => !value.locked && !value.hasPin, 'open again');
  assert.deepEqual((await state()).downloads, []);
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

test('the network stays off after a restart, also with a service to keep awake', { timeout: 60_000 }, async () => {
  await open('Site work');
  await call('updateService', 'sw', { awakeOnBattery: true });
  await call('setNetworkOff', true);
  await app.close();
  await launch();
  await ui.locator('#network-off').waitFor();
  await tile('Site work').click();
  await tile('Site personal').click();
  await pause(4_000);
  const { status } = await state();
  assert.deepEqual([status.sw?.opened, status.sp?.opened], [false, false]);
  await answerDialogs(0);
  await call('setNetworkOff', false);
  await until(state, (value) => value.status.sp?.opened === true, 'open again');
});

test('the microphone allowed once is not asked again, also after a restart, until it is taken back', { timeout: 60_000 }, async () => {
  const start = async (): Promise<void> => {
    await app.close();
    await launch({ flags: ['--use-fake-device-for-media-stream'] });
    // Counts the questions. "Allow" is the first button, "Do not allow" the second.
    await app.evaluate(({ dialog, systemPreferences }) => {
      const counter = globalThis as unknown as { asked: number; answer: number };
      Object.assign(counter, { asked: 0, answer: 0 });
      dialog.showMessageBox = (async () => { counter.asked += 1; return { response: counter.answer, checkboxChecked: false }; }) as unknown as typeof dialog.showMessageBox;
      // Nobody can answer macOS in a test.
      systemPreferences.askForMediaAccess = async () => true;
    });
    await open('Site work');
  };
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: number }).asked);
  const answer = (value: number) => app.evaluate((_electron, wanted) => { (globalThis as unknown as { answer: number }).answer = wanted; }, value);
  const use = (what: string): Promise<unknown> => inWork(`navigator.mediaDevices.getUserMedia({ ${what}: true }).then((stream) => { stream.getTracks().forEach((track) => track.stop()); return 'used'; }, (error) => error.name)`);

  await start();
  await answer(1);
  assert.deepEqual([await use('audio'), await use('audio'), await asked()], ['NotAllowedError', 'NotAllowedError', 1], 'a no is asked once until the app is closed');

  await start();
  assert.deepEqual([await use('audio'), await asked()], ['used', 1], 'and again after');
  assert.deepEqual((await state()).config.workspaces.map((item) => item.media.map(({ kind }) => kind)), [['audio'], []], 'only in this workspace');

  await start();
  assert.deepEqual([await use('audio'), await asked()], ['used', 0]);
  await answer(1);
  assert.deepEqual([await use('video'), await asked()], ['NotAllowedError', 1], 'the camera is another question');
  assert.equal(await use('audio'), 'used', 'a no to the camera does not touch the microphone');

  await ui.getByRole('button', { name: 'Settings' }).click();
  await ui.getByRole('tab', { name: 'Privacy' }).click();
  await ui.getByText(/localhost:\d+ in Work: microphone/).waitFor();
  if (process.env.WAD_SHOT) { await ui.getByRole('button', { name: 'Ask again' }).scrollIntoViewIfNeeded(); await ui.screenshot({ path: process.env.WAD_SHOT }); }
  await ui.getByRole('button', { name: 'Ask again' }).click();
  await ui.getByText('No site can use them without asking.').waitFor();
  await ui.keyboard.press('Escape');
  assert.deepEqual([await use('audio'), await asked()], ['NotAllowedError', 2]);
});
