/** Rules of version 0.5: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveWorkspace, parseConfig } from '../src/core/config.js';
import { sampleConfig } from './sample.js';
import { isComplete } from '../src/core/idle.js';
import { chooseToSleep, type OpenPage } from '../src/core/memory.js';
import type { Settings } from '../src/core/model.js';
import { decideNotification, isQuiet, unreadOf, type NotificationFacts } from '../src/core/notifications.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

const ids = () => { let next = 0; return () => `id-${++next}`; };

test('workspaces are put in any order', () => {
  const start = sampleConfig(ids());
  const third = { ...start.workspaces[0]!, id: 'club', name: 'Club' };
  const config = { ...start, workspaces: [...start.workspaces, third] };
  const [work, personal] = config.workspaces.map((item) => item.id) as [string, string];
  const order = (value: typeof config) => value.workspaces.map((item) => item.name);
  assert.deepEqual(order(moveWorkspace(config, 'club', work)), ['Club', 'Work', 'Personal']);
  assert.deepEqual(order(moveWorkspace(config, work, null)), ['Personal', 'Club', 'Work']);
  assert.deepEqual(order(moveWorkspace(config, work, 'club')), ['Personal', 'Work', 'Club']);
  for (const [id, before] of [['missing', null], [personal, personal], [personal, 'missing']] as const) {
    assert.equal(moveWorkspace(config, id, before), config);
  }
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

test('memory limit: one at a time, quiet services first, never what was just used', () => {
  const minute = 60_000;
  const now = 1000 * minute;
  const page = (id: string, unusedFor: number, change: Partial<OpenPage> = {}): OpenPage =>
    ({ id, lastUse: now - unusedFor * minute, lastTyped: 0, quiet: false, isProtected: false, ...change });
  const choose = (pages: OpenPage[], totalKb: number, limitKb = 1000) => chooseToSleep(pages, { totalKb, limitKb, now, graceMinutes: 10 });
  const pages = [page('old-chat', 60), page('new-chat', 30), page('video', 20, { quiet: true }), page('favorite', 500, { isProtected: true })];
  assert.equal(choose(pages, 1000), null, 'within the limit');
  assert.equal(choose(pages, 1200), 'video');
  assert.equal(choose(pages.filter((item) => item.id !== 'video'), 1200), 'old-chat');
  assert.equal(choose([pages[3]!], 5000), null, 'the protected one never');
  assert.equal(choose(pages, 5000, 0), null, 'no limit');
  // The user went to look at another chat and will come back.
  assert.equal(choose([page('just-left', 9)], 1200), null);
  // After writing, an answer is expected: twice the time.
  const written = page('written', 15, { lastTyped: now - 15 * minute });
  assert.equal(choose([written], 1200), null);
  assert.equal(choose([{ ...written, lastUse: now - 21 * minute, lastTyped: now - 21 * minute }], 1200), 'written');
  // Far above the limit the wait is halved, not cancelled.
  assert.equal(choose([page('a', 6)], 1600), 'a');
  assert.equal(choose([page('a', 4)], 9000), null);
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

test('the new choices are saved, and older files get the defaults', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(ids())));
  for (const key of ['quietUntil', 'networkOff', 'addressBar', 'memoryLimit', 'graceAfter']) delete old.settings[key];
  assert.deepEqual(parseConfig(old), sampleConfig(ids()));
  const read = parseSettings({ quietUntil: 0, addressBar: false, memoryLimit: 3072 });
  assert.deepEqual([read.quietUntil, read.addressBar, read.memoryLimit], [0, false, 3072]);
  const wrong = parseSettings({ quietUntil: 'x', addressBar: 'x', memoryLimit: 1 });
  assert.deepEqual([wrong.quietUntil, wrong.addressBar, wrong.memoryLimit], [null, true, 1536]);
  assert.deepEqual([parseSettings({ networkOff: true }).networkOff, parseSettings({ networkOff: 1 }).networkOff], [true, false]);
  // Up to 0.9.2 it was hidden until a button was pressed: now everybody sees it.
  assert.deepEqual([parseSettings({ showAddress: false }).addressBar, parseSettings({ toolbar: 'auto' }).addressBar], [true, true]);
  // "Automatic" of version 0.5.0 becomes the new default.
  assert.equal(parseSettings({ memoryLimit: -1 }).memoryLimit, 1536);
  assert.equal(parseSettings({ graceAfter: 30 }).graceAfter, 30);
  assert.equal(parseSettings({ graceAfter: 0 }).graceAfter, 10, 'some respect is always due');
});
