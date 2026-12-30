/** Energy saver: written before the code it checks. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig, updateService } from '../src/core/config.js';
import { newIds, sampleConfig } from './sample.js';
import type { Service } from '../src/core/model.js';
import { readPower, savingFor, sleepTimes, type PowerState } from '../src/core/power.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

test('power: two sources, and a missing level is not mistaken for a full battery', () => {
  assert.deepEqual(readPower('darwin', true, { charging: false, level: 0.43 }), { onBattery: true, level: 43 });
  assert.deepEqual(readPower('darwin', false, { charging: true, level: 0.8 }), { onBattery: false, level: 80 });
  // "Charging, 100%" is what the browser says when it knows nothing.
  assert.deepEqual(readPower('win32', true, { charging: true, level: 1 }), { onBattery: true, level: null });
  assert.deepEqual(readPower('linux', true, null), { onBattery: true, level: null });
  // Linux gives no warning, so either source is enough there.
  assert.deepEqual(readPower('linux', false, { charging: false, level: 0.5 }), { onBattery: true, level: 50 });
  // A Mac plugged in that stops at 80% is not charging, but not on battery.
  assert.deepEqual(readPower('darwin', false, { charging: false, level: 0.8 }), { onBattery: false, level: 80 });
  for (const level of [Number.NaN, -1, 2]) assert.equal(readPower('darwin', true, { charging: false, level }).level, null);
});

test('saving starts on battery, and the low level has a margin', () => {
  const { power } = defaultSettings();
  const at = (level: number | null, onBattery = true): PowerState => ({ onBattery, level });
  assert.equal(savingFor(power, at(80, false), 'normal'), 'normal');
  assert.equal(savingFor(power, at(80), 'normal'), 'saving');
  assert.equal(savingFor(power, at(20), 'saving'), 'low');
  assert.equal(savingFor(power, at(24), 'low'), 'low', 'no swinging around the limit');
  assert.equal(savingFor(power, at(24), 'saving'), 'saving');
  assert.equal(savingFor(power, at(26), 'low'), 'saving');
  assert.equal(savingFor(power, at(5, false), 'low'), 'normal', 'plugged in');
  assert.equal(savingFor(power, at(null), 'saving'), 'saving', 'unknown level');
  assert.equal(savingFor({ ...power, lowLevel: 0 }, at(1), 'saving'), 'saving');
  assert.equal(savingFor({ ...power, mode: 'never' }, at(1), 'low'), 'normal');
  assert.equal(savingFor({ ...power, mode: 'always' }, at(90, false), 'normal'), 'saving');
  assert.equal(savingFor({ ...power, mode: 'always' }, at(10, false), 'low'), 'saving', 'plugged in is never low');
});

test('sleep times: each case of the table can be chosen', () => {
  const config = sampleConfig(newIds());
  const service = (name: string, change: Partial<Service> = {}): Service => ({ ...config.services.find((item) => item.name === name)!, ...change });
  const settings = {
    ...config.settings, sleepChatsAfter: 61, hibernateAfter: 62, checkEvery: 63,
    power: { ...config.settings.power, sleepChatsAfter: 41, sleepOthersAfter: 42, checkEvery: 43, lowSleepChatsAfter: 21, lowSleepOthersAfter: 22, lowCheckEvery: 23 },
  };
  const times = (item: Service, saving: 'normal' | 'saving' | 'low', change = {}) => sleepTimes(item, { ...settings, power: { ...settings.power, ...change } }, saving);
  const [slack, claude] = [service('Slack'), service('Claude')];
  for (const [saving, chats, others, news] of [['normal', 61, 62, 63], ['saving', 41, 42, 43], ['low', 21, 22, 23]] as const) {
    assert.deepEqual(times(slack, saving), { hibernateAfter: chats, checkEvery: news });
    assert.deepEqual(times(claude, saving), { hibernateAfter: others, checkEvery: 0 }, 'it has no messages to look for');
  }
  // Never is a choice too, in every case.
  assert.equal(times(claude, 'low', { lowSleepOthersAfter: 0 }).hibernateAfter, 0);
  assert.equal(times(slack, 'saving', { checkEvery: 0 }).checkEvery, 0);
  // Times of a single service: the shorter wait and the rarer check win while saving.
  assert.equal(times({ ...claude, hibernateAfter: 30 }, 'normal').hibernateAfter, 30);
  assert.equal(times({ ...claude, hibernateAfter: 30 }, 'saving').hibernateAfter, 30);
  assert.equal(times({ ...claude, hibernateAfter: 90 }, 'saving').hibernateAfter, 42);
  assert.equal(times({ ...claude, hibernateAfter: 90 }, 'saving', { sleepOthersAfter: 0 }).hibernateAfter, 90);
  assert.equal(times({ ...slack, hibernateAfter: 0 }, 'normal').hibernateAfter, 0);
  assert.equal(times({ ...slack, checkEvery: 120 }, 'saving').checkEvery, 120);
  // Always awake means always, whatever the charge and its own time.
  const awake = { ...slack, awakeOnBattery: true };
  assert.deepEqual([times(awake, 'normal'), times(awake, 'saving'), times(awake, 'low')].map((item) => item.hibernateAfter), [0, 0, 0]);
  assert.equal(times({ ...awake, hibernateAfter: 30 }, 'low').hibernateAfter, 0);
});

test('until now some times were fixed: older files keep working as before', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(newIds())));
  for (const key of ['sleepChatsAfter', 'restAfter']) delete old.settings[key];
  for (const key of ['sleepOthersAfter', 'lowSleepChatsAfter', 'lowSleepOthersAfter']) delete old.settings.power[key];
  for (const item of old.services) {
    // Version 0.8.3 wrote "never" for chats, and nothing for the others.
    item.hibernateAfter = item.messages ? 0 : null;
    delete item.messages;
  }
  const claude = old.services.find((item: { name: string }) => item.name === 'Claude');
  claude.hibernateAfter = 0; // Kept open by choice: then it followed the chats.
  const config = parseConfig(old)!;
  const read = (name: string) => { const { messages, hibernateAfter } = config.services.find((item) => item.name === name)!; return [messages, hibernateAfter]; };
  assert.deepEqual([read('Slack'), read('Gemini'), read('Claude')], [[true, null], [false, null], [true, null]]);
  assert.deepEqual(config.settings, defaultSettings());
});

test('the choices are saved, and older files get the defaults', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(newIds())));
  delete old.settings.power;
  for (const item of old.services) delete item.awakeOnBattery;
  assert.deepEqual(parseConfig(old), sampleConfig(newIds()));
  const read = parseSettings({ power: { mode: 'always', sleepChatsAfter: 10, checkEvery: 5, lowLevel: 99, lowCheckEvery: 240 } }).power;
  assert.deepEqual(read, { mode: 'always', sleepChatsAfter: 10, sleepOthersAfter: 5, checkEvery: 5, lowLevel: 20, lowSleepChatsAfter: 5, lowSleepOthersAfter: 5, lowCheckEvery: 240 });
  const start = sampleConfig(newIds());
  assert.equal(updateService(start, start.services[0]!.id, { awakeOnBattery: true }).config.services[0]!.awakeOnBattery, true);
});
