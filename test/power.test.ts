/** Energy saver: written before the code it checks. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig, updateService } from '../src/core/config.js';
import { sampleConfig } from './sample.js';
import type { Service } from '../src/core/model.js';
import { readPower, savingFor, sleepTimes, type PowerState } from '../src/core/power.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

const ids = () => { let next = 0; return () => `id-${++next}`; };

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

test('sleep times for chats, quiet services and favorites', () => {
  const config = sampleConfig(ids());
  const { settings } = config;
  const service = (name: string, change: Partial<Service> = {}): Service => ({ ...config.services.find((item) => item.name === name)!, ...change });
  const times = (item: Service, saving: 'normal' | 'saving' | 'low', change = {}) => sleepTimes(item, { ...settings, power: { ...settings.power, ...change } }, saving);
  const [slack, claude] = [service('Slack'), service('Claude')];
  assert.deepEqual(times(slack, 'normal'), { hibernateAfter: 0, checkEvery: 30 });
  assert.deepEqual(times(claude, 'normal'), { hibernateAfter: 15, checkEvery: 0 });
  assert.deepEqual(times(slack, 'saving', { checkEvery: 45 }), { hibernateAfter: 15, checkEvery: 45 });
  assert.deepEqual(times(claude, 'saving'), { hibernateAfter: 5, checkEvery: 0 });
  assert.equal(times(slack, 'saving', { sleepChatsAfter: 0 }).hibernateAfter, 0);
  assert.equal(times({ ...slack, awakeOnBattery: true }, 'saving').hibernateAfter, 0);
  assert.equal(times({ ...claude, hibernateAfter: 2 }, 'saving').hibernateAfter, 2, 'a shorter choice stays');
  // Low: everything sleeps, favorites included.
  assert.deepEqual(times({ ...slack, awakeOnBattery: true }, 'low'), { hibernateAfter: 5, checkEvery: 60 });
  assert.equal(times(slack, 'low', { lowCheckEvery: 0 }).checkEvery, 0);
  // A service checked rarely by choice is not checked more often on battery.
  assert.equal(times({ ...slack, checkEvery: 120 }, 'saving').checkEvery, 120);
});

test('the choices are saved, and older files get the defaults', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(ids())));
  delete old.settings.power;
  for (const item of old.services) delete item.awakeOnBattery;
  assert.deepEqual(parseConfig(old), sampleConfig(ids()));
  const read = parseSettings({ power: { mode: 'always', sleepChatsAfter: 10, checkEvery: 5, lowLevel: 99, lowCheckEvery: 240 } }).power;
  assert.deepEqual(read, { mode: 'always', sleepChatsAfter: 10, checkEvery: 5, lowLevel: 20, lowCheckEvery: 240 });
  const start = sampleConfig(ids());
  assert.equal(updateService(start, start.services[0]!.id, { awakeOnBattery: true }).config.services[0]!.awakeOnBattery, true);
});
