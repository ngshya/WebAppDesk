import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type CheckFacts, checkForecast, idleAction, type IdleFacts, isComplete, shouldCheck, sleepForecast } from '../src/core/idle.js';

test('a sleeping service is checked when it is time, not outside its hours', () => {
  const minute = 60_000;
  const base: CheckFacts = { now: 100 * minute, lastCheck: 80 * minute, every: 15, notify: true, open: true };
  assert.equal(shouldCheck(base), true);
  assert.equal(shouldCheck({ ...base, lastCheck: 90 * minute }), false);
  assert.equal(shouldCheck({ ...base, every: 0 }), false);
  assert.equal(shouldCheck({ ...base, open: false }), false, 'outside the hours nobody would be told');
  assert.equal(shouldCheck({ ...base, notify: false }), false);
});

test('forecast: when an open service goes to sleep, or why it does not', () => {
  const minute = 60_000;
  const facts: IdleFacts = { now: 100 * minute, lastUse: 90 * minute, active: false, busy: false, hibernateAfter: 30, homeAfter: 0, atStart: true };
  const of = (change: Partial<IdleFacts>) => sleepForecast({ ...facts, ...change });
  assert.deepEqual(of({}), { kind: 'sleep', minutes: 20 });
  assert.deepEqual(of({ now: 100.5 * minute }), { kind: 'sleep', minutes: 20 }, 'rounded up');
  assert.deepEqual(of({ hibernateAfter: 5 }), { kind: 'sleep', minutes: 1 }, 'late: at the next look');
  assert.deepEqual(of({ active: true, busy: true }), { kind: 'used' });
  assert.deepEqual(of({ busy: true }), { kind: 'busy' });
  assert.deepEqual(of({ hibernateAfter: 0, busy: true }), { kind: 'awake' });
  // Going back to the start page counts as a use: the wait begins again there.
  assert.deepEqual(of({ homeAfter: 15, atStart: false }), { kind: 'sleep', minutes: 35 });
  assert.deepEqual(of({ homeAfter: 15 }), { kind: 'sleep', minutes: 20 });
  assert.deepEqual(of({ homeAfter: 60, atStart: false }), { kind: 'sleep', minutes: 20 });
});

test('forecast: when a sleeping service is checked, one at a time', () => {
  const minute = 60_000;
  const facts: CheckFacts = { now: 100 * minute, lastCheck: 90 * minute, every: 30, notify: true, open: true };
  const of = (change: Partial<CheckFacts>, ahead = 0) => checkForecast({ ...facts, ...change }, ahead);
  assert.deepEqual(of({}), { kind: 'check', minutes: 20 });
  assert.deepEqual(of({ lastCheck: 0 }), { kind: 'check', minutes: 1 }, 'late');
  assert.deepEqual(of({ lastCheck: 0 }, 3), { kind: 'check', minutes: 4 }, 'others come first');
  assert.deepEqual(of({ every: 0 }), { kind: 'unchecked' });
  assert.deepEqual(of({ notify: false }), { kind: 'unchecked' });
  assert.deepEqual(of({ open: false }), { kind: 'closed' });
});

test('a page that wakes up is complete when it has most of its text again', () => {
  // Known from before: no need to wait until the last detail.
  assert.equal(isComplete([850, 850], 1000, true), true);
  assert.equal(isComplete([850], 1000, true), false, 'seen only once');
  assert.equal(isComplete([300, 300, 300], 1000, true), false, 'still loading');
  // Shorter than before for good, for example after reading everything.
  assert.equal(isComplete([300, 300, 300, 300], 1000, false), true);
  assert.equal(isComplete([0, 0, 0, 0], 0, false), false, 'an empty page is not complete');
  assert.equal(isComplete([100, 200, 300, 400], 0, false), false, 'still growing');
});

test('the loading screen of a site is not taken for its page', () => {
  const looks = (length: number, count: number): number[] => Array<number>(count).fill(length);
  // WhatsApp says little and always the same while it loads, and the browser says that it is done.
  assert.equal(isComplete(looks(60, 10), 3000, false), false, 'nearly all the text is missing');
  assert.equal(isComplete(looks(60, 60), 3000, false, true), false, 'it shows a progress bar');
  assert.equal(isComplete([...looks(60, 10), 2900, 2900], 3000, false, true), true, 'the page is back');
  // Signed out at the same address, for example: it must be seen in the end.
  assert.equal(isComplete(looks(60, 20), 3000, false), true);
  // With enough text, a progress bar is only a part of the page.
  assert.equal(isComplete(looks(1500, 4), 3000, false, true), true);
  assert.equal(isComplete(looks(60, 4), 0, false, true), true, 'nothing to compare with');
});

// ---- Resources ---------------------------------------------------------------

test('idle services: hibernate or go back, never during a call, sound or writing', () => {
  const minute = 60_000;
  const base: IdleFacts = { now: 100 * minute, lastUse: 0, active: false, busy: false, hibernateAfter: 30, homeAfter: 10, atStart: false };
  assert.equal(idleAction(base), 'hibernate');
  assert.equal(idleAction({ ...base, lastUse: 80 * minute }), 'home');
  assert.equal(idleAction({ ...base, lastUse: 80 * minute, atStart: true }), null);
  assert.equal(idleAction({ ...base, active: true }), 'home', 'the open service is not hibernated');
  assert.equal(idleAction({ ...base, busy: true }), null);
  assert.equal(idleAction({ ...base, hibernateAfter: 0, homeAfter: 0 }), null);
});
