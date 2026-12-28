import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig, updateWorkspace } from '../src/core/config.js';
import type { Schedule } from '../src/core/model.js';
import { decideNotification } from '../src/core/notifications.js';
import { isInsideHours, isOpen, openUntil } from '../src/core/schedule.js';
import { defaultSettings } from '../src/core/settings.js';
import { newIds, sampleConfig } from './sample.js';

/** Monday 4 January 2027 at the given local time, plus some days. */
const at = (time: string, plus = 0): Date => {
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  return new Date(2027, 0, 4 + plus, hours, minutes);
};

const week = (from: string, to: string, on = [0, 1, 2, 3, 4]): Schedule => ({
  id: 'office', name: 'Office', days: Array.from({ length: 7 }, (_, day) => ({ on: on.includes(day), from, to })),
});

test('hours of a workspace count together with those of its services', () => {
  const settings = defaultSettings();
  const office = settings.schedules[0]!.id;
  const monday = new Date(2026, 11, 28, 10, 0);
  const sunday = new Date(2026, 11, 27, 10, 0);
  assert.equal(isInsideHours([null, null], settings.schedules, sunday), true);
  assert.equal(isInsideHours([null, office], settings.schedules, monday), true);
  assert.equal(isInsideHours([null, office], settings.schedules, sunday), false);
  assert.equal(isInsideHours(['deleted'], settings.schedules, sunday), true);
  const facts = { title: 'Anna', body: 'x', service: { id: 's', notify: true, scheduleId: null, muted: false }, settings, privacy: false, locked: false };
  assert.equal(decideNotification({ ...facts, workspace: { scheduleId: office }, now: sunday }).reason, 'hours');
  assert.equal(decideNotification({ ...facts, workspace: { scheduleId: office }, now: monday }).reason, 'shown');
  const start = sampleConfig(newIds());
  const { config } = updateWorkspace(start, start.workspaces[0]!.id, { scheduleId: office });
  assert.equal(parseConfig(JSON.parse(JSON.stringify(config)))!.workspaces[0]!.scheduleId, office);
});

// ---- Notifications -----------------------------------------------------------

test('hours: weekdays, nights that pass midnight, and all day', () => {
  const office = week('08:30', '18:30');
  assert.equal(isOpen(office, at('08:30')), true);
  assert.equal(isOpen(office, at('18:30')), false);
  assert.equal(isOpen(office, at('12:00', 5)), false, 'Saturday');
  // Friday 22:00 to 02:00 also covers the first hours of Saturday.
  const night = week('22:00', '02:00', [4]);
  assert.equal(isOpen(night, at('01:59', 5)), true);
  assert.equal(isOpen(night, at('01:59', 4)), false);
  assert.equal(isOpen(week('00:00', '00:00', [0]), at('15:00')), true, 'same time means all day');
});

test('the end of the hours in progress, also past midnight', () => {
  const day = (on: boolean, from: string, to: string) => ({ on, from, to });
  const week = (first: ReturnType<typeof day>) => ({ id: 'h', name: 'H', days: [first, ...Array.from({ length: 6 }, () => day(false, '09:00', '10:00'))] });
  const monday = (hour: number) => new Date(2026, 11, 28, hour, 0);
  assert.equal(openUntil(week(day(true, '08:30', '18:30')), monday(10)), '18:30');
  assert.equal(openUntil(week(day(true, '08:30', '18:30')), monday(20)), null);
  assert.equal(openUntil(week(day(true, '09:00', '09:00')), monday(20)), null, 'all day has no end to show');
  assert.equal(openUntil(week(day(true, '22:00', '06:00')), monday(23)), '06:00');
  assert.equal(openUntil(week(day(true, '22:00', '06:00')), new Date(2026, 11, 29, 3, 0)), '06:00');
});
