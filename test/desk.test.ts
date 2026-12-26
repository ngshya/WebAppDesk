/** Rules of version 0.5: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultConfig, moveWorkspace, parseConfig } from '../src/core/config.js';
import { pageBounds, TOOLBAR_HEIGHT } from '../src/core/layout.js';
import { automaticLimit, chooseToSleep, type OpenPage } from '../src/core/memory.js';
import type { Settings } from '../src/core/model.js';
import { decideNotification, isQuiet, unreadOf, type NotificationFacts } from '../src/core/notifications.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

const ids = () => { let next = 0; return () => `id-${++next}`; };

test('workspaces are put in any order', () => {
  const start = defaultConfig(ids());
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

test('the toolbar slides over without changing the size of the page', () => {
  const bar = { position: 'left', size: 200 } as const;
  const hidden = pageBounds(1000, 700, bar, 'hidden');
  assert.deepEqual(hidden, { x: 200, y: 0, width: 800, height: 700 });
  // Same size, lower place: the site does not have to lay itself out again.
  assert.deepEqual(pageBounds(1000, 700, bar, 'shown'), { ...hidden, y: TOOLBAR_HEIGHT });
  assert.deepEqual(pageBounds(1000, 700, bar, 'fixed'), { ...hidden, y: TOOLBAR_HEIGHT, height: 700 - TOOLBAR_HEIGHT });
  assert.equal(pageBounds(1000, 700, { position: 'top', size: 200 }, 'hidden').y, 52);
});

test('memory limit: quiet services first, then the least used, never the protected', () => {
  const page = (id: string, lastUse: number, change: Partial<OpenPage> = {}): OpenPage => ({ id, kb: 100, lastUse, quiet: false, isProtected: false, ...change });
  const pages = [page('old-chat', 1), page('new-chat', 5), page('video', 9, { quiet: true }), page('favorite', 0, { isProtected: true })];
  assert.deepEqual(chooseToSleep(pages, 500, 600), []);
  assert.deepEqual(chooseToSleep(pages, 650, 600), ['video']);
  assert.deepEqual(chooseToSleep(pages, 790, 600), ['video', 'old-chat']);
  assert.deepEqual(chooseToSleep(pages, 5000, 600), ['video', 'old-chat', 'new-chat']);
  assert.deepEqual(chooseToSleep(pages, 5000, 0), [], 'no limit');
  assert.equal(automaticLimit(8 * 1024), 1536);
  assert.equal(automaticLimit(16 * 1024), 2730);
  assert.equal(automaticLimit(64 * 1024), 4096);
});

test('the new choices are saved, and older files get the defaults', () => {
  const old = JSON.parse(JSON.stringify(defaultConfig(ids())));
  for (const key of ['quietUntil', 'toolbar', 'memoryLimit']) delete old.settings[key];
  assert.deepEqual(parseConfig(old), defaultConfig(ids()));
  const read = parseSettings({ quietUntil: 0, toolbar: 'fixed', memoryLimit: 3072 });
  assert.deepEqual([read.quietUntil, read.toolbar, read.memoryLimit], [0, 'fixed', 3072]);
  const wrong = parseSettings({ quietUntil: 'x', toolbar: 'x', memoryLimit: 1 });
  assert.deepEqual([wrong.quietUntil, wrong.toolbar, wrong.memoryLimit], [null, 'auto', -1]);
});
