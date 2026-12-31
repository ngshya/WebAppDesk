import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesText } from '../src/core/filter.js';
import type { Rule, Schedule, Settings } from '../src/core/model.js';
import { allowsUnread, decideNotification, isQuiet, type NotificationFacts, unreadOf } from '../src/core/notifications.js';
import { defaultSettings } from '../src/core/settings.js';

const settings = (change: (value: Settings) => void = () => undefined): Settings => {
  const value = defaultSettings();
  change(value);
  return value;
};

/** Monday 4 January 2027 at the given local time, plus some days. */
const at = (time: string, plus = 0): Date => {
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  return new Date(2027, 0, 4 + plus, hours, minutes);
};

const week = (from: string, to: string, on = [0, 1, 2, 3, 4]): Schedule => ({
  id: 'office', name: 'Office', days: Array.from({ length: 7 }, (_, day) => ({ on: on.includes(day), from, to })),
});

const rule = (text: string, change: Partial<Rule> = {}): Rule => ({ id: text, text, action: 'pass', serviceIds: [], anytime: false, ...change });

const facts = (change: Partial<NotificationFacts> = {}): NotificationFacts => ({
  title: 'Anna', body: 'ciao', service: { id: 's', notify: true, scheduleId: null, muted: false },
  settings: settings(), privacy: false, locked: false, now: at('12:00'), ...change,
});

test('do not disturb stops everything, until a time or until it is turned off', () => {
  const settings = (quietUntil: number | null): Settings => ({
    ...defaultSettings(), quietUntil,
    filter: { enabled: true, otherwise: 'hide', rules: [{ id: 'r', text: 'urgent', action: 'highlight', serviceIds: [], anytime: true }] },
  });
  assert.equal(isQuiet(settings(null), 5), false);
  assert.equal(isQuiet(settings(0), 5), true, 'until turned off');
  assert.equal(isQuiet(settings(10), 5), true);
  assert.equal(isQuiet(settings(10), 10), false, 'the time has come');
  const facts = (quietUntil: number | null): NotificationFacts => ({
    title: 'Anna', body: 'urgent', service: { id: 's', notify: true, scheduleId: null, muted: false },
    settings: settings(quietUntil), privacy: false, locked: false, now: new Date(5),
  });
  // Also what a rule calls urgent: "all" means all.
  assert.equal(decideNotification(facts(0)).reason, 'quiet');
  assert.equal(decideNotification(facts(null)).show, true);
  assert.equal(decideNotification({ ...facts(0), privacy: true }).reason, 'privacy');
});

test('unread count: the number given by the site wins over its title', () => {
  assert.equal(unreadOf(null, '(3) WhatsApp'), 3);
  assert.equal(unreadOf(7, 'Telegram Web'), 7);
  assert.equal(unreadOf(0, '(3) Something'), 0, 'the site says that nothing is unread');
  assert.equal(unreadOf(null, '2 notifications'), 2, 'title of Telegram');
  assert.equal(unreadOf(null, '1 new message'), 1);
  assert.equal(unreadOf(null, '12 unread messages - Mail'), 12);
  assert.equal(unreadOf(null, '7 wonders of the world'), 0);
  assert.equal(unreadOf(null, '2026 notifications policy'), 0);
});

test('words: whole words, no accents or capitals, * for anything between', () => {
  assert.equal(matchesText('È URGENTE: chiama', 'urgente'), true);
  assert.equal(matchesText('perché no', 'PERCHE'), true);
  assert.equal(matchesText('insurgente', 'urgente'), false);
  assert.equal(matchesText('ticket INC12345 aperto', 'inc*'), true);
  assert.equal(matchesText('deploy di ieri: è fallito', 'deploy*fallito'), true);
  assert.equal(matchesText('fallito il deploy', 'deploy*fallito'), false);
  assert.equal(matchesText('anything', ' * '), false, 'a rule must contain some text');
  // A hostile message must not block the app.
  const started = Date.now();
  matchesText('a'.repeat(100_000), 'a*a*a*a*a*a*a*b');
  assert.ok(Date.now() - started < 500);
});

test('notification order: privacy, service, filter, hours', () => {
  const strict = settings((value) => {
    value.filter = { enabled: true, otherwise: 'hide', rules: [rule('urgente', { action: 'highlight', anytime: true }), rule('budget')] };
    value.schedules = [week('08:30', '18:30')];
  });
  const timed = { id: 's', notify: true, scheduleId: 'office', muted: false };
  const decide = (change: Partial<NotificationFacts>) => decideNotification(facts({ settings: strict, service: timed, ...change }));
  assert.equal(decide({ body: 'urgente', privacy: true }).reason, 'privacy');
  assert.equal(decide({ body: 'urgente', service: { ...timed, notify: false } }).reason, 'service');
  assert.equal(decide({ body: 'ciao' }).reason, 'filter');
  assert.equal(decide({ body: 'budget' }).show, true);
  assert.equal(decide({ body: 'budget', now: at('22:00') }).reason, 'hours');
  assert.deepEqual(decide({ body: 'urgente', now: at('22:00') }), { show: true, silent: false, highlight: true, hideText: false, hideBody: false, reason: 'shown' });
});

test('filter: silence instead of hide, unread text passes, other services untouched', () => {
  const quiet = settings((value) => { value.filter = { enabled: true, otherwise: 'silent', rules: [rule('x', { serviceIds: ['s'] })] }; });
  assert.equal(decideNotification(facts({ settings: quiet })).silent, true);
  assert.equal(decideNotification(facts({ settings: quiet, title: '', body: ' ' })).silent, false);
  assert.equal(decideNotification(facts({ settings: quiet, service: { id: 'other', notify: true, scheduleId: null, muted: false } })).silent, false);
});

test('only who writes: the text is hidden, and still decides what is shown', () => {
  const quiet = settings((value) => {
    value.hideMessages = true;
    value.filter = { enabled: true, otherwise: 'hide', rules: [rule('urgent', { action: 'highlight' })] };
  });
  const urgent = decideNotification(facts({ body: 'urgent', settings: quiet }));
  assert.deepEqual([urgent.show, urgent.highlight, urgent.hideBody, urgent.hideText], [true, true, true, false]);
  assert.equal(decideNotification(facts({ settings: quiet })).reason, 'filter');
  assert.equal(decideNotification(facts()).hideBody, false, 'not by default');
});

test('locked hides the text, muted removes the sound', () => {
  assert.equal(decideNotification(facts({ locked: true })).hideText, true);
  assert.equal(decideNotification(facts({ service: { id: 's', notify: true, scheduleId: null, muted: true } })).silent, true);
  assert.equal(decideNotification(facts({ settings: settings((value) => { value.muted = true; }) })).silent, true);
});

test('a notification that the app cannot read is shown only when there was nothing to check or to hide', () => {
  assert.equal(allowsUnread(facts()), true);
  const service = facts().service;
  const refused: Record<string, Partial<NotificationFacts>> = {
    'privacy hides its text': { privacy: true },
    locked: { locked: true },
    'only who writes': { settings: settings((value) => { value.hideMessages = true; }) },
    'do not disturb': { settings: settings((value) => { value.quietUntil = 0; }) },
    'a filter would have to read it': { settings: settings((value) => { value.filter.enabled = true; }) },
    'off for the service': { service: { ...service, notify: false } },
    'the service is silent': { service: { ...service, muted: true } },
    'the app is silent': { settings: settings((value) => { value.muted = true; }) },
    'outside the hours': {
      service: { ...service, scheduleId: 'office' }, now: at('20:00'),
      settings: settings((value) => { value.schedules = [week('09:00', '18:00')]; }),
    },
  };
  for (const [why, change] of Object.entries(refused)) assert.equal(allowsUnread(facts(change)), false, why);
});
