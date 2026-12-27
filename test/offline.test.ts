/** Offline reading: which links, when, and which copies stay. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultConfig, parseConfig, removeService, removeWorkspace } from '../src/core/config.js';
import { withWidth } from '../src/core/layout.js';
import { editionsToDelete, excerpt, isDue, isHumanCheck, isPageToSave, isSameSite, isTooMuch, mayGoOn, mayUpdate, OfflineQueue, ownAddress, pageKey, progressOf, readOfflineRule, readOfflineSettings, restMs, typedAddress, type OfflineRule } from '../src/core/offline.js';
import { sampleConfig } from './sample.js';

const START = 'https://www.news.example/economy';
const fresh = readOfflineRule({ id: 'r', serviceId: 's', name: 'Economy', url: START })!;
const rule = (change: Partial<OfflineRule> = {}): OfflineRule => ({ ...fresh, depth: 1, maxPages: 100, ...change });

test('a rule has sensible values, and wrong ones take the default', () => {
  assert.deepEqual(fresh, { id: 'r', serviceId: 's', name: 'Economy', url: START, depth: 2, maxPages: 1000, maxMb: 5000, width: 1200, look: 'dark', keep: 1, every: 0, time: null, extra: [] });
  assert.deepEqual([{ time: '07:30' }, { time: '24:00' }, { time: '7:30' }, { time: '' }].map((change) => readOfflineRule({ ...fresh, ...change })!.time), ['07:30', null, null, null]);
  assert.deepEqual([5000, 5001].map((maxPages) => readOfflineRule({ ...fresh, maxPages })!.maxPages), [5000, 1000]);
  assert.equal(readOfflineRule({ ...rule(), url: 'file:///etc/passwd' }), null);
  assert.equal(readOfflineRule({ ...rule(), id: '../x' }), null);
  const odd = readOfflineRule({ ...rule(), depth: 9, keep: 5, every: 1, width: 10, look: 'x', extra: ['javascript:1', 'https://a.b/c'] })!;
  assert.deepEqual([odd.depth, odd.keep, odd.every, odd.width, odd.look, odd.extra], [2, 1, 0, 1200, 'dark', ['https://a.b/c']]);
  assert.deepEqual(readOfflineSettings({ limitMb: 1 }), { limitMb: 10_000, onBattery: false, showLinks: false, folded: false, rest: 3, parallel: 4, unused: 5 });
  assert.deepEqual([{ parallel: 64 }, { parallel: 65 }, { parallel: 0 }, { parallel: 1.5 }].map((value) => readOfflineSettings(value).parallel), [64, 4, 4, 4]);
  assert.deepEqual([{ rest: 0 }, { rest: 15 }, { rest: 4 }, { rest: '0' }].map((value) => readOfflineSettings(value).rest), [0, 15, 3, 3]);
});

test('older files have no rules, and rules go away with their service', () => {
  let count = 0;
  const config = sampleConfig(() => `id-${count += 1}`);
  const { offline: _, ...old } = JSON.parse(JSON.stringify(config));
  delete old.settings.offline;
  assert.deepEqual(parseConfig(old), config);
  const [first] = config.services;
  const own = rule({ serviceId: first!.id });
  // Without a service it is read as a visitor, and stays when services go away.
  const visitor = rule({ id: 'visitor', serviceId: '' });
  const full = parseConfig({ ...old, offline: [own, own, rule({ id: 'lost', serviceId: 'nobody' }), visitor] })!;
  assert.deepEqual(full.offline, [own, visitor]);
  assert.deepEqual(removeService(full, first!.id).offline, [visitor]);
  assert.deepEqual(removeWorkspace(full, first!.workspaceId).config.offline, [visitor]);
  assert.deepEqual(defaultConfig(() => 'x').offline, []);
});

test('an address is read as in a browser', () => {
  assert.equal(typedAddress(' news.example '), 'https://news.example/');
  assert.equal(typedAddress('http://news.example/a?b=1'), 'http://news.example/a?b=1');
  assert.equal(typedAddress('localhost:8080/a'), 'https://localhost:8080/a');
  for (const wrong of ['', 'news', 'two words', 'file:///etc/passwd', 'javascript:alert(1)', 'ftp://news.example']) assert.equal(typedAddress(wrong), null, wrong);
});

test('the same page has one key, whatever brought the reader there', () => {
  assert.equal(pageKey('https://www.news.example/a/?utm_source=x&id=3#top'), pageKey('http://news.example/a?id=3'));
  assert.notEqual(pageKey('https://news.example/a?id=3'), pageKey('https://news.example/a?id=4'));
  assert.equal(pageKey('mailto:a@b.c'), null);
});

test('what the site calls the address of a page is believed only when it makes sense', () => {
  const page = 'https://www.news.example/a/?place=3';
  assert.equal(ownAddress(page, 'https://www.news.example/a'), 'https://www.news.example/a/');
  assert.equal(ownAddress(page, 'https://www.news.example/'), page, 'the home for every page');
  assert.equal(ownAddress(page, 'https://other.example/a'), page);
  assert.equal(ownAddress(page, null), page);
  assert.equal(ownAddress('https://news.example/a?page=2', 'https://news.example/a'), 'https://news.example/a?page=2');
  assert.equal(ownAddress('https://news.example/a?id=2&x=1', 'https://news.example/a?id=2'), 'https://news.example/a?id=2');
  assert.equal(pageKey('https://news.example/a?homepagePosition=3.1&referrerPost=5'), pageKey('https://news.example/a'));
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
  queue.drop(third);
  assert.equal(queue.next()!.url, 'https://news.example/sport');
  assert.equal(queue.next()!.url, 'https://news.example/z');
  assert.equal(queue.next(), null);
});

test('several pages at the same time: the first one alone, and the end only when all are read', () => {
  const link = (path: string) => ({ url: `https://news.example/${path}`, text: path });
  const queue = new OfflineQueue(rule({ depth: 2, maxPages: 5, extra: ['https://news.example/asked'] }));
  const first = queue.next()!;
  assert.deepEqual([queue.next(), queue.isReading], [null, true], 'its links decide what comes next');
  queue.add([link('a')], first);
  assert.equal(queue.isReading, false);
  const [asked, a] = [queue.next()!, queue.next()!];
  assert.deepEqual([asked.url, a.url], ['https://news.example/asked', 'https://news.example/a']);
  // Nothing to do now, but the pages being read can still add some.
  assert.deepEqual([queue.next(), queue.isReading, queue.isSure], [null, true, false]);
  assert.deepEqual(queue.levels.map((level) => [level.done, level.total, level.isSure]), [[1, 1, true], [0, 2, true], [0, 0, false]], 'a page is done when it is saved');
  queue.add([link('b'), link('c')], a);
  const b = queue.next()!;
  queue.giveBack(b);
  assert.equal(queue.next()!.url, b.url);
  queue.drop(asked);
  assert.equal(queue.next()!.url, 'https://news.example/c');
  assert.deepEqual([queue.isReading, queue.isSure], [true, true]);
});

test('updates by themselves happen only when nobody uses the app', () => {
  const settings = readOfflineSettings({});
  const facts = { now: 5 * 60_000, lastInput: 0, isPlaying: false, onBattery: false, isLow: false };
  assert.ok(mayUpdate(facts, settings));
  assert.ok(!mayUpdate({ ...facts, lastInput: 1 }, settings));
  assert.ok(!mayUpdate({ ...facts, isPlaying: true }, settings));
  assert.ok(!mayUpdate({ ...facts, onBattery: true }, settings));
  assert.ok(mayUpdate({ ...facts, onBattery: true }, { ...settings, onBattery: true }));
  assert.ok(!mayUpdate({ ...facts, onBattery: true, isLow: true }, { ...settings, onBattery: true }));
  const hour = 3_600_000;
  assert.ok(isDue(rule({ every: 2 }), 0, 0, 2 * hour));
  assert.ok(!isDue(rule({ every: 2 }), 0, 0, hour));
  assert.ok(!isDue(rule({ every: 2 }), 0, 5 * hour + 1, 5 * hour), 'it has just been tried');
  assert.ok(!isDue(rule({ every: 0 }), 0, 0, 99 * hour));
});

test('every day at a certain time: once, and later when the app was closed or in use', () => {
  const at = (day: number, hours: number, minutes = 0): number => new Date(2026, 11, day, hours, minutes).getTime();
  const daily = rule({ every: 24, time: '07:30' });
  assert.ok(!isDue(daily, at(27, 7, 40), 0, at(28, 7, 29)));
  assert.ok(isDue(daily, at(27, 7, 40), 0, at(28, 7, 30)), 'less than a whole day later');
  assert.ok(isDue(daily, at(27, 7, 40), 0, at(28, 15)), 'nobody could do it before');
  assert.ok(!isDue(daily, at(28, 15), 0, at(28, 23)), 'done for today');
  assert.ok(isDue(daily, at(28, 6), 0, at(28, 8)), 'a copy made before the time does not count');
  assert.ok(isDue(rule({ every: 24, time: '23:00' }), at(27, 22), 0, at(28, 1)), 'after midnight it is still that of yesterday');
  assert.ok(isDue(rule({ every: 2, time: '23:00' }), at(28, 10), 0, at(28, 12)), 'the time is only for once a day');
  assert.ok(!isDue(rule({ every: 24 }), at(27, 12), 0, at(28, 11)), 'older files have no time');
});

test('an update started by hand begins at once, stops while the app is used and goes on by itself', () => {
  const asked = 100_000;
  const settings = readOfflineSettings({ unused: 2 });
  const later = (ms: number, input: number): boolean => mayGoOn(asked + ms, asked + input, asked, settings);
  assert.ok(later(0, -50), 'the click that starts it');
  assert.ok(later(900, 300), 'the key or the button that goes up');
  assert.ok(!later(5_000, 5_000));
  assert.ok(!later(124_000, 5_000));
  assert.ok(later(125_000, 5_000), 'after the minutes that the user has chosen');
  assert.deepEqual([{ unused: 30 }, { unused: 0 }, {}].map((value) => readOfflineSettings(value).unused), [30, 5, 5]);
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
  assert.ok(isHumanCheck(403, 'x') && isHumanCheck(200, 'Just a moment...'));
  assert.ok(!isHumanCheck(200, 'A moment of peace') && !isHumanCheck(404, 'Not found'));
});

test('a site that asks to slow down is not one that asks who is reading', () => {
  assert.ok(isTooMuch(429) && !isTooMuch(403) && !isHumanCheck(429, ''));
  assert.deepEqual([restMs(0, 6), restMs(0.5, 6), restMs(1, 6)], [2000, 4000, 6000]);
  assert.deepEqual([restMs(0, 15), restMs(1, 15), restMs(0.5, 0)], [5000, 15000, 0], 'the user chooses');
  assert.deepEqual([restMs(1, 6, 3500), restMs(0, 6, 3500)], [2500, 0], 'the site already rests while the pictures are taken');
});

test('progress: the bar never goes back while links are still being found', () => {
  const deep = rule({ depth: 2, maxPages: 10 });
  const queue = new OfflineQueue(deep);
  const shares: number[] = [];
  const read = (paths: string[]): void => {
    const page = queue.next()!;
    queue.add(paths.map((path) => ({ url: `https://news.example/${path}`, text: path })), page);
    shares.push(progressOf(shares.length + 1, queue, 10, 60_000).share);
  };
  read(['a', 'b']);
  assert.deepEqual(progressOf(1, queue, 10, 60_000), { done: 1, total: 3, isSure: false, share: 0.1, minutesLeft: null, levels: [
    { done: 1, total: 1, isSure: true }, { done: 0, total: 2, isSure: true }, { done: 0, total: 0, isSure: false }] });
  read(['c', 'd']);
  read([]);
  // Only pages of the last level are left: now the total is known.
  assert.deepEqual(progressOf(3, queue, 10, 180_000), { done: 3, total: 5, isSure: true, share: 0.6, minutesLeft: 2, levels: [
    { done: 1, total: 1, isSure: true }, { done: 2, total: 2, isSure: true }, { done: 0, total: 2, isSure: true }] });
  read([]);
  read([]);
  assert.deepEqual(shares, [...shares].sort((a, b) => a - b));
  assert.equal(shares.at(-1), 1);
  assert.equal(progressOf(0, new OfflineQueue(deep), 10, 0).share, 0);
});

test('the pages of each level add up to the total, also when there is no room for all', () => {
  const queue = new OfflineQueue(rule({ depth: 2, maxPages: 3 }));
  queue.add(['a', 'b', 'c', 'd'].map((path) => ({ url: `https://news.example/${path}`, text: path })), queue.next()!);
  assert.deepEqual(queue.levels.map((level) => [level.total, level.isSure]), [[1, true], [2, true], [0, true]]);
  const asked = new OfflineQueue(rule({ depth: 0, extra: ['https://news.example/asked'] }));
  assert.deepEqual(asked.levels.map((level) => level.total), [1, 1]);
});

test('a window takes the width of a page and stays on its screen', () => {
  const screen = { x: 100, y: 0, width: 1000, height: 700 };
  assert.deepEqual(withWidth({ x: 700, y: 20, width: 300, height: 500 }, 600, screen), { x: 500, y: 20, width: 600, height: 500 });
  assert.deepEqual(withWidth({ x: 150, y: 20, width: 300, height: 500 }, 3000, screen), { x: 100, y: 20, width: 1000, height: 500 });
});

test('a search ignores capitals and accents and shows the words around', () => {
  assert.equal(excerpt('La città è bella', 'CITTA'), 'La città è bella');
  assert.equal(excerpt('nothing', 'x y'), null);
  assert.equal(excerpt('nothing', '  '), null);
  assert.match(excerpt(`${'a '.repeat(100)}needle${' b'.repeat(100)}`, 'needle')!, /^….*needle.*…$/);
});
