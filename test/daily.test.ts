/** Rules of version 0.7: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addServices, moveService, parseConfig, removeService, removeWorkspace, updateWorkspace } from '../src/core/config.js';
import { crashDelay, RETRIES, retryDelay } from '../src/core/errors.js';
import { autostartEntry } from '../src/core/login-item.js';
import { decideNotification } from '../src/core/notifications.js';
import { isInsideHours } from '../src/core/schedule.js';
import { defaultSettings } from '../src/core/settings.js';
import { closeSplit, isOnScreen, openBeside, paneBounds, show } from '../src/core/split.js';
import { catalogService, sampleConfig } from './sample.js';

const ids = () => { let next = 0; return () => `id-${++next}`; };
const named = (config: ReturnType<typeof sampleConfig>, name: string): string => config.services.find((item) => item.name === name)!.id;

test('a page is tried again only when the network was the problem, less and less often, and four times', () => {
  const times = [0, 1, 2, 3].map((tries) => retryDelay(-106, tries));
  assert.equal(RETRIES, 4);
  for (const tries of [4, 5, 100]) assert.equal(retryDelay(-106, tries), null, 'then it is left to the user');
  assert.deepEqual([...times].sort((a, b) => a! - b!), times);
  assert.ok(times[0]! <= 5000 && times.at(-1)! <= 5 * 60_000);
  for (const code of [-105, -7, -21, -102, -118, -130]) assert.ok(retryDelay(code, 0), String(code));
  // A wrong certificate or a refused address do not repair themselves.
  for (const code of [-201, -202, -20, -300, -301, -310]) assert.equal(retryDelay(code, 0), null, String(code));
});

test('a page that keeps crashing is left alone, one that crashed long ago is not', () => {
  const minute = 60_000;
  assert.ok(crashDelay([100 * minute], 100 * minute));
  assert.ok(crashDelay([10 * minute, 20 * minute, 30 * minute, 100 * minute], 100 * minute));
  assert.equal(crashDelay([97, 98, 99, 100].map((time) => time * minute), 100 * minute), null);
});

test('split view: a new service takes the place of the one in use', () => {
  const start = sampleConfig(ids());
  const [claude, telegram, slack] = ['Claude', 'Telegram', 'Slack'].map((name) => named(start, name)) as [string, string, string];
  assert.equal(openBeside(start, claude).split, null, 'nothing is open yet: it simply opens');
  const both = openBeside(show(start, telegram), claude);
  assert.deepEqual([both.split?.left, both.split?.right, both.activeServiceId], [telegram, claude, claude]);
  assert.ok(isOnScreen(both, telegram) && isOnScreen(both, claude) && !isOnScreen(both, slack));
  // Choosing one that is already seen only moves the focus.
  assert.deepEqual([show(both, telegram).activeServiceId, show(both, telegram).split], [telegram, both.split]);
  const replaced = show(both, slack);
  assert.deepEqual([replaced.split?.left, replaced.split?.right, replaced.activeServiceId], [telegram, slack, slack]);
  // Asked beside: the one in use stays and the other goes.
  assert.deepEqual([openBeside(both, slack).split?.left, openBeside(both, slack).split?.right], [slack, claude]);
  assert.equal(openBeside(both, claude), both, 'a service beside itself makes no sense');
  assert.deepEqual([closeSplit(both).split, closeSplit(both).activeServiceId], [null, claude]);
});

test('split view: the user chooses the side, and can swap the two', () => {
  const start = sampleConfig(ids());
  const [claude, telegram, slack] = ['Claude', 'Telegram', 'Slack'].map((name) => named(start, name)) as [string, string, string];
  const sides = (config: typeof start) => [config.split?.left, config.split?.right, config.activeServiceId];
  const one = show(start, telegram);
  assert.deepEqual(sides(openBeside(one, claude, 'left')), [claude, telegram, claude]);
  const both = openBeside(one, claude, 'right');
  assert.deepEqual(sides(both), [telegram, claude, claude]);
  // The chosen side is replaced, whichever page is in use.
  assert.deepEqual(sides(openBeside(both, slack, 'right')), [telegram, slack, slack]);
  assert.deepEqual(sides(openBeside(both, slack, 'left')), [slack, claude, slack]);
  assert.deepEqual(sides(openBeside(both, claude, 'left')), [claude, telegram, claude], 'swapped');
  assert.deepEqual(sides(openBeside(both, telegram, 'left')), [telegram, claude, telegram], 'already there');
  assert.equal(openBeside(one, telegram, 'left'), one, 'alone, it has no side');
});

test('split view: removed or wrong services close it, and it is saved', () => {
  const start = sampleConfig(ids());
  const both = openBeside(show(start, named(start, 'Telegram')), named(start, 'Claude'));
  assert.deepEqual(parseConfig(JSON.parse(JSON.stringify(both)))?.split, both.split);
  const after = removeService(both, named(start, 'Claude'));
  assert.deepEqual([after.split, after.activeServiceId], [null, named(start, 'Telegram')], 'the other one stays');
  assert.equal(removeWorkspace(both, start.workspaces[1]!.id).config.split, null);
  assert.deepEqual(moveService(both, named(start, 'Claude'), null).split, both.split);
  for (const split of [{ left: 'x', right: both.split!.right, ratio: 0.5 }, { ...both.split, right: both.split!.left }, 7]) {
    assert.equal(parseConfig(JSON.parse(JSON.stringify({ ...both, split })))?.split, null);
  }
  assert.equal(parseConfig(JSON.parse(JSON.stringify({ ...both, split: { ...both.split, ratio: 9 } })))?.split?.ratio, 0.5);
});

test('split view: the two pages fill the area without covering each other', () => {
  const area = { x: 236, y: 44, width: 1000, height: 700 };
  const [left, right] = paneBounds(area, 0.6);
  assert.equal(left.x, area.x);
  assert.equal(right.x + right.width, area.x + area.width);
  assert.ok(right.x > left.x + left.width, 'room for the line to drag');
  assert.ok(Math.abs(left.width - 600) < 10);
  for (const pane of [left, right]) assert.equal(pane.y + pane.height, area.y + area.height);
  for (const pane of paneBounds({ ...area, width: 3 }, 0.6)) assert.ok(pane.width >= 0);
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
  const start = sampleConfig(ids());
  const { config } = updateWorkspace(start, start.workspaces[0]!.id, { scheduleId: office });
  assert.equal(parseConfig(JSON.parse(JSON.stringify(config)))!.workspaces[0]!.scheduleId, office);
});

test('several services are added together, or none', () => {
  const start = sampleConfig(ids());
  const [work] = start.workspaces;
  const good = addServices(start, [catalogService('Gmail', work!.id), catalogService('Notion', work!.id)], ids());
  assert.equal(good.result.ok, true);
  assert.equal(good.config.services.length, start.services.length + 2);
  assert.equal(good.config.activeServiceId, start.activeServiceId, 'none is opened');
  const bad = addServices(start, [catalogService('Gmail', work!.id), catalogService('WhatsApp', work!.id)], ids());
  assert.equal(bad.result.ok, false);
  assert.equal(bad.config, start);
});

test('start at login on Linux: a path with spaces or signs stays one program', () => {
  assert.match(autostartEntry('/opt/Web App/web"$a%b'), /^Exec="\/opt\/Web App\/web\\\\"\\\\\$a%%b"$/m);
  // A backslash becomes two for the command, and each of them two for the file.
  assert.match(autostartEntry('/opt/a\\b`c'), /^Exec="\/opt\/a\\\\\\\\b\\\\`c"$/m);
  assert.throws(() => autostartEntry('/opt/a\nExec=evil'));
});
