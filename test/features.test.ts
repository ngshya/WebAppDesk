/** Rules of version 0.2: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup, readBackup } from '../src/core/backup.js';
import { parseConfig, removeWorkspace, updateService, updateWorkspace } from '../src/core/config.js';
import { sampleConfig } from './sample.js';
import { isSafeToOpen, safeName, uniqueName } from '../src/core/downloads.js';
import { matchesText } from '../src/core/filter.js';
import { idleAction, type IdleFacts } from '../src/core/idle.js';
import { barFrom, pageBounds } from '../src/core/layout.js';
import { attributeMemory, parsePss, parseTop } from '../src/core/memory.js';
import type { Rule, Schedule, Settings } from '../src/core/model.js';
import { decideNotification, type NotificationFacts } from '../src/core/notifications.js';
import { createPin, tryPin, waitFor } from '../src/core/pin.js';
import { toProxyConfig } from '../src/core/proxy.js';
import { isOpen } from '../src/core/schedule.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

const ids = () => { let next = 0; return () => `id-${++next}`; };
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

// ---- Settings ----------------------------------------------------------------

test('an old file without the new fields keeps its services and gets the defaults', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(ids())));
  delete old.settings;
  for (const item of old.services) for (const key of ['muted', 'notify', 'scheduleId', 'hibernateAfter', 'homeAfter', 'forceDark', 'checkEvery', 'messages', 'icon', 'used']) delete item[key];
  for (const item of old.workspaces) { delete item.proxy; delete item.collapsed; }
  assert.deepEqual(parseConfig(old), sampleConfig(ids()));
});

test('wrong settings become defaults one by one', () => {
  const read = parseSettings({ theme: 'pink', muted: true, bar: { position: 'top', size: 9999 }, lock: 3, spellcheck: { enabled: true, languages: ['it', '../x'] } });
  assert.equal(read.theme, 'system');
  assert.equal(read.muted, true);
  assert.deepEqual(read.bar, { position: 'top', size: defaultSettings().bar.size });
  assert.deepEqual(read.spellcheck, { enabled: true, languages: ['it'] });
  assert.deepEqual(parseSettings(null), defaultSettings());
});

test('a service is edited field by field, never its id or workspace', () => {
  const start = sampleConfig(ids());
  const slack = start.services.find((item) => item.name === 'Slack')!;
  const { config, result } = updateService(start, slack.id, { name: 'Slack ISP', homeAfter: 10, id: 'x', workspaceId: 'y' });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(config.services.find((item) => item.id === slack.id), { ...slack, name: 'Slack ISP', homeAfter: 10 });
  assert.equal(updateService(start, slack.id, { startUrl: 'file:///x' }).result.ok, false);
  assert.equal(updateService(start, slack.id, { startUrl: 'https://web.whatsapp.com/' }).result.ok, false, 'twin in the workspace');
});

test('a workspace is renamed, and removed with its services, but never the last one', () => {
  const start = sampleConfig(ids());
  const [work, personal] = start.workspaces.map((item) => item.id) as [string, string];
  assert.equal(updateWorkspace(start, work, { name: 'ISP' }).config.workspaces[0]?.name, 'ISP');
  assert.equal(updateWorkspace(start, work, { name: 'personal' }).result.ok, false);
  const one = removeWorkspace(start, work);
  assert.ok(one.config.services.every((item) => item.workspaceId === personal));
  assert.equal(removeWorkspace(one.config, personal).result.ok, false);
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

const rule = (text: string, change: Partial<Rule> = {}): Rule => ({ id: text, text, action: 'pass', serviceIds: [], anytime: false, ...change });
const facts = (change: Partial<NotificationFacts> = {}): NotificationFacts => ({
  title: 'Anna', body: 'ciao', service: { id: 's', notify: true, scheduleId: null, muted: false },
  settings: settings(), privacy: false, locked: false, now: at('12:00'), ...change,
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
  assert.deepEqual(decide({ body: 'urgente', now: at('22:00') }), { show: true, silent: false, highlight: true, hideText: false, reason: 'shown' });
});

test('filter: silence instead of hide, unread text passes, other services untouched', () => {
  const quiet = settings((value) => { value.filter = { enabled: true, otherwise: 'silent', rules: [rule('x', { serviceIds: ['s'] })] }; });
  assert.equal(decideNotification(facts({ settings: quiet })).silent, true);
  assert.equal(decideNotification(facts({ settings: quiet, title: '', body: ' ' })).silent, false);
  assert.equal(decideNotification(facts({ settings: quiet, service: { id: 'other', notify: true, scheduleId: null, muted: false } })).silent, false);
});

test('locked hides the text, muted removes the sound', () => {
  assert.equal(decideNotification(facts({ locked: true })).hideText, true);
  assert.equal(decideNotification(facts({ service: { id: 's', notify: true, scheduleId: null, muted: true } })).silent, true);
  assert.equal(decideNotification(facts({ settings: settings((value) => { value.muted = true; }) })).silent, true);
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

test('memory: shared processes are counted once and listed together', () => {
  const report = attributeMemory(
    [{ pid: 1, kb: 1000, cpu: 1 }, { pid: 2, kb: 5000, cpu: 2 }, { pid: 3, kb: 3000, cpu: 4 }],
    [{ id: 'a', pids: [2] }, { id: 'b', pids: [2] }, { id: 'c', pids: [3, 99] }],
  );
  assert.equal(report.totalKb, 9000);
  assert.equal(report.appKb, 1000);
  assert.deepEqual(report.rows, [{ serviceIds: ['a', 'b'], kb: 5000, cpu: 2 }, { serviceIds: ['c'], kb: 3000, cpu: 4 }]);
  assert.deepEqual([report.cpu, report.appCpu], [7, 1]);
});

test('real memory is read from the system tools', () => {
  const top = 'Processes: 512 total\nPID    MEM\n1234   215M+\n77     1.5G\n8      900K-\n9 N/A\n';
  assert.deepEqual([...parseTop(top)], [[1234, 220160], [77, 1572864], [8, 900]]);
  assert.equal(parsePss('Rss:  9 kB\nPss:      1234 kB\n'), 1234);
  assert.equal(parsePss(''), null);
});

// ---- Lock --------------------------------------------------------------------

test('PIN: stored as a slow hash, wrong tries cost time', () => {
  let lock = createPin('2468');
  assert.ok(!JSON.stringify(lock).includes('2468'));
  assert.notEqual(createPin('2468').hash, lock.hash, 'every PIN has its own salt');
  for (let index = 0; index < 5; index += 1) lock = tryPin(lock, '0000', 1000).lock;
  assert.equal(lock.failures, 5);
  assert.ok(waitFor(lock, 1000) >= 30_000);
  assert.equal(tryPin(lock, '2468', 1000).ok, false, 'even the right PIN must wait');
  const later = tryPin(lock, '2468', 1000 + waitFor(lock, 1000));
  assert.equal(later.ok, true);
  assert.equal(later.lock.failures, 0);
  // Moving the clock back must not make the wait endless.
  assert.ok(waitFor(lock, -1e12) <= 3_600_000);
});

// ---- Window, proxy, downloads, backup ------------------------------------------

test('the page takes the space left by the bar, on every side', () => {
  const bar = (position: 'left' | 'right' | 'top') => ({ position, size: 200 });
  assert.deepEqual(pageBounds(1000, 700, bar('left'), 'fixed'), { x: 200, y: 44, width: 800, height: 656 });
  assert.deepEqual(pageBounds(1000, 700, bar('right'), 'fixed'), { x: 0, y: 44, width: 800, height: 656 });
  assert.deepEqual(pageBounds(1000, 700, bar('top'), 'fixed'), { x: 0, y: 96, width: 1000, height: 604 });
  assert.equal(pageBounds(100, 20, bar('left'), 'fixed').width, 0);
  assert.equal(barFrom('left', 30, 1000), 68);
  assert.equal(barFrom('right', 760, 1000), 240);
  assert.equal(barFrom('left', 900, 1000), 420);
});

test('proxy: checked addresses only, local sites stay direct', () => {
  assert.deepEqual(toProxyConfig({ mode: 'system', address: '', bypass: '' }), { mode: 'system' });
  assert.deepEqual(toProxyConfig({ mode: 'fixed', address: 'proxy.test:8080', bypass: '*.isp.test' }),
    { mode: 'fixed_servers', proxyRules: 'http://proxy.test:8080', proxyBypassRules: '<local>;*.isp.test' });
  assert.equal(toProxyConfig({ mode: 'fixed', address: 'socks5://127.0.0.1:1080', bypass: '' })?.proxyRules, 'socks5://127.0.0.1:1080');
  assert.deepEqual(toProxyConfig({ mode: 'pac', address: 'https://a.test/p.pac', bypass: '' }), { mode: 'pac_script', pacScript: 'https://a.test/p.pac' });
  // A password must not end up in the settings file. A typing mistake must not mean "no proxy".
  for (const address of ['', 'proxy', 'http://user:secret@proxy.test:80', 'direct://', 'a.test:80;b.test:80', 'ftp://a.test:21']) {
    assert.equal(toProxyConfig({ mode: 'fixed', address, bypass: '' }), null, address);
  }
  assert.equal(toProxyConfig({ mode: 'pac', address: 'file:///etc/x', bypass: '' }), null);
});

test('downloads: clean names, no overwriting, programs are never opened', () => {
  assert.equal(safeName('../../a/b\\c:d.pdf'), 'c_d.pdf');
  assert.equal(safeName('...'), 'download');
  assert.equal(safeName('fattura\u202Efdp.exe'), 'fattura_fdp.exe', 'a direction mark can hide the real type');
  const taken = new Set(['a.pdf', 'a (1).pdf']);
  assert.equal(uniqueName('a.pdf', (name) => taken.has(name)), 'a (2).pdf');
  assert.equal(isSafeToOpen('Report.PDF'), true);
  for (const name of ['a.exe', 'a.app', 'a.command', 'a.html', 'a.docm', 'a', 'a.pdf.sh']) assert.equal(isSafeToOpen(name), false, name);
});

test('a backup comes back equal, anything else is refused', () => {
  const config = sampleConfig(ids());
  assert.deepEqual(readBackup(createBackup(config)), config);
  for (const bad of ['', '{}', JSON.stringify(config), createBackup(config).replace('"version": 1', '"version": 9')]) assert.equal(readBackup(bad), null);
});
