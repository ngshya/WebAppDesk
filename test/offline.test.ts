/** Offline reading: which links, when, and which copies stay. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultConfig, parseConfig, removeService, removeWorkspace } from '../src/core/config.js';
import { editionsToDelete, excerpt, isDue, isHumanCheck, isPageToSave, isSameSite, mayUpdate, OfflineQueue, pageKey, readOfflineRule, readOfflineSettings, UNUSED_MS, type OfflineRule } from '../src/core/offline.js';
import { sampleConfig } from './sample.js';

const START = 'https://www.news.example/economy';
const rule = (change: Partial<OfflineRule> = {}): OfflineRule => ({ ...readOfflineRule({ id: 'r', serviceId: 's', name: 'Economy', url: START })!, ...change });

test('a rule has sensible values, and wrong ones take the default', () => {
  assert.deepEqual(rule(), { id: 'r', serviceId: 's', name: 'Economy', url: START, depth: 1, maxPages: 100, maxMb: 500, width: 1200, look: 'light', keep: 3, every: 0, extra: [] });
  assert.equal(readOfflineRule({ ...rule(), url: 'file:///etc/passwd' }), null);
  assert.equal(readOfflineRule({ ...rule(), id: '../x' }), null);
  const odd = readOfflineRule({ ...rule(), depth: 9, keep: 5, every: 1, width: 10, look: 'x', extra: ['javascript:1', 'https://a.b/c'] })!;
  assert.deepEqual([odd.depth, odd.keep, odd.every, odd.width, odd.look, odd.extra], [1, 3, 0, 1200, 'light', ['https://a.b/c']]);
  assert.deepEqual(readOfflineSettings({ limitMb: 1 }), { limitMb: 2048, onBattery: false, showLinks: false });
});

test('older files have no rules, and rules go away with their service', () => {
  let count = 0;
  const config = sampleConfig(() => `id-${count += 1}`);
  const { offline: _, ...old } = JSON.parse(JSON.stringify(config));
  delete old.settings.offline;
  assert.deepEqual(parseConfig(old), config);
  const [first] = config.services;
  const own = rule({ serviceId: first!.id });
  const full = parseConfig({ ...old, offline: [own, own, rule({ id: 'lost', serviceId: 'nobody' })] })!;
  assert.deepEqual(full.offline, [own]);
  assert.deepEqual(removeService(full, first!.id).offline, []);
  assert.deepEqual(removeWorkspace(full, first!.workspaceId).config.offline, []);
  assert.deepEqual(defaultConfig(() => 'x').offline, []);
});

test('the same page has one key, whatever brought the reader there', () => {
  assert.equal(pageKey('https://www.news.example/a/?utm_source=x&id=3#top'), pageKey('http://news.example/a?id=3'));
  assert.notEqual(pageKey('https://news.example/a?id=3'), pageKey('https://news.example/a?id=4'));
  assert.equal(pageKey('mailto:a@b.c'), null);
});

test('the same domain, with its subdomains and nothing else', () => {
  assert.ok(isSameSite('https://sport.news.example/x', START));
  assert.ok(!isSameSite('https://news.example.evil.com/x', START));
  assert.ok(!isSameSite('https://fakenews.example/x', START));
  assert.ok(isSameSite('https://www.bbc.co.uk/a', 'https://news.bbc.co.uk'));
  assert.ok(!isSameSite('https://other.co.uk', 'https://news.bbc.co.uk'));
  assert.ok(!isSameSite('http://127.0.0.1:81', 'http://127.0.0.1:80'));
});

test('links that sign out, buy, or are files are never followed', () => {
  const good = ['/economy/article-one.html', '/2026/12/27/banks-sign-a-deal', '/a?id=5', '/loginov-wins'];
  const bad = ['/logout', '/account/sign-out', '/login-spid', '/login.php', '/a?action=logout', '/it/esci', '/carrello', '/report.pdf', '/feed.xml'];
  for (const path of good) assert.ok(isPageToSave(`https://news.example${path}`, START), path);
  for (const path of bad) assert.ok(!isPageToSave(`https://news.example${path}`, START), path);
  assert.ok(!isPageToSave('https://ads.example/x', START));
});

test('pages are taken by levels, articles before menus, each one once', () => {
  const queue = new OfflineQueue(rule({ depth: 1, maxPages: 4, extra: ['https://news.example/asked'] }));
  const first = queue.next()!;
  assert.equal(first.url, START);
  queue.add([
    { url: 'https://news.example/sport', text: 'Sport' }, { url: 'https://news.example/long', text: '' },
    { url: 'https://news.example/long#photo', text: 'A title long enough to be an article' }, { url: START, text: 'Economy' },
    { url: 'https://other.example/x', text: 'Somewhere else, with a long text' }, { url: 'https://news.example/z', text: 'Zoo' },
  ], first);
  assert.equal(queue.total, 4);
  const second = queue.next()!;
  assert.equal(second.url, 'https://news.example/asked');
  // Interrupted, it is the next one again.
  queue.giveBack(second);
  assert.equal(queue.next()!.url, 'https://news.example/asked');
  const third = queue.next()!;
  assert.equal(third.url, 'https://news.example/long');
  queue.add([{ url: 'https://news.example/deeper', text: 'Too far from the first page to be saved' }], third);
  // One that cannot be saved leaves its place to another.
  queue.drop();
  assert.equal(queue.next()!.url, 'https://news.example/sport');
  assert.equal(queue.next()!.url, 'https://news.example/z');
  assert.equal(queue.next(), null);
});

test('updates by themselves happen only when nobody uses the app', () => {
  const settings = readOfflineSettings({});
  const facts = { now: UNUSED_MS, lastInput: 0, isPlaying: false, onBattery: false, isLow: false };
  assert.ok(mayUpdate(facts, settings));
  assert.ok(!mayUpdate({ ...facts, lastInput: 1 }, settings));
  assert.ok(!mayUpdate({ ...facts, isPlaying: true }, settings));
  assert.ok(!mayUpdate({ ...facts, onBattery: true }, settings));
  assert.ok(mayUpdate({ ...facts, onBattery: true }, { ...settings, onBattery: true }));
  assert.ok(!mayUpdate({ ...facts, onBattery: true, isLow: true }, { ...settings, onBattery: true }));
  const hour = 3_600_000;
  assert.ok(isDue(rule({ every: 2 }), 0, 0, 2 * hour));
  assert.ok(!isDue(rule({ every: 2 }), 0, 0, hour));
  assert.ok(!isDue(rule({ every: 2 }), 0, 5 * hour - 1, 5 * hour), 'it has just been tried');
  assert.ok(!isDue(rule({ every: 0 }), 0, 0, 99 * hour));
});

test('old editions go away, never the last whole one', () => {
  const edition = (ruleId: string, at: number, complete = true): Parameters<typeof editionsToDelete>[0][number] => ({ ruleId, id: `${ruleId}${at}`, at, bytes: 10, complete });
  const ids = (list: ReturnType<typeof editionsToDelete>): string[] => list.map((item) => item.id).sort();
  const all = [edition('a', 1), edition('a', 2), edition('a', 3), edition('b', 1)];
  assert.deepEqual(ids(editionsToDelete(all, () => 2, 1000)), ['a1']);
  assert.deepEqual(ids(editionsToDelete(all, () => 9, 25)), ['a1', 'a2']);
  assert.deepEqual(ids(editionsToDelete(all, () => 9, 0)), ['a1', 'a2'], 'over the limit, but it is all there is');
  assert.deepEqual(ids(editionsToDelete([edition('a', 1), edition('a', 2, false)], () => 1, 1000)), [], 'the new one was interrupted');
});

test('a check that asks whether you are human stops the update', () => {
  assert.ok(isHumanCheck(403, 'x') && isHumanCheck(429, '') && isHumanCheck(200, 'Just a moment...'));
  assert.ok(!isHumanCheck(200, 'A moment of peace') && !isHumanCheck(404, 'Not found'));
});

test('a search ignores capitals and accents and shows the words around', () => {
  assert.equal(excerpt('La città è bella', 'CITTA'), 'La città è bella');
  assert.equal(excerpt('nothing', 'x y'), null);
  assert.equal(excerpt('nothing', '  '), null);
  assert.match(excerpt(`${'a '.repeat(100)}needle${' b'.repeat(100)}`, 'needle')!, /^….*needle.*…$/);
});
