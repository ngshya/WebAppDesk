import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

test('the app starts on Home, unless the user prefers the last service', () => {
  assert.equal(defaultSettings().startWith, 'home');
  assert.equal(parseSettings({ startWith: 'last' }).startWith, 'last');
  assert.equal(parseSettings({ startWith: 'x' }).startWith, 'home');
});

test('hours and rules for words: the good ones stay, a wrong one goes alone', () => {
  const day = { on: true, from: '09:00', to: '18:00' };
  const office = { id: 'office', name: 'Office', days: Array.from({ length: 7 }, () => day) };
  const { schedules } = parseSettings({ schedules: [
    office, null, { ...office, id: 'six', days: office.days.slice(1) }, { ...office, id: 'late', days: [...office.days.slice(1), { ...day, to: '25:00' }] },
  ] });
  assert.deepEqual(schedules, [office]);

  const urgent = { id: 'r', text: 'urgent', action: 'highlight', serviceIds: ['s'], anytime: true };
  const { filter } = parseSettings({ filter: { enabled: true, otherwise: 'hide', rules: [
    urgent, 'x', { ...urgent, id: 'long', text: 'x'.repeat(201) }, { id: 'older', text: 'boss', action: 'explode', serviceIds: [7, 's'] },
  ] } });
  assert.deepEqual(filter.rules, [urgent, { id: 'older', text: 'boss', action: 'pass', serviceIds: ['s'], anytime: false }]);
});
