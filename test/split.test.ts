import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveService, parseConfig, removeService, removeWorkspace } from '../src/core/config.js';
import { closeSplit, isOnScreen, openBeside, paneBounds, show } from '../src/core/split.js';
import { newIds, sampleConfig } from './sample.js';

const named = (config: ReturnType<typeof sampleConfig>, name: string): string => config.services.find((item) => item.name === name)!.id;

test('split view: a new service takes the place of the one in use', () => {
  const start = sampleConfig(newIds());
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
  const start = sampleConfig(newIds());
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
  const start = sampleConfig(newIds());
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
