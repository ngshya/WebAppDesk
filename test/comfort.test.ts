/** Rules of version 0.3: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG } from '../src/core/catalog.js';
import { parseConfig, updateService, updateWorkspace } from '../src/core/config.js';
import { sampleConfig } from './sample.js';
import { iconCandidates } from '../src/core/icons.js';
import { checkForecast, shouldCheck, sleepForecast, type CheckFacts, type IdleFacts } from '../src/core/idle.js';
import { sleepTimes } from '../src/core/power.js';
import { contrast, makePalette, middle, over, PALETTES } from '../src/core/palettes.js';
import { matchesAny } from '../src/core/links.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';
import { resolveUiFile } from '../src/core/ui-files.js';

const ids = () => { let next = 0; return () => `id-${++next}`; };

test('the requested services are in the catalog', () => {
  const names = CATALOG.map((item) => item.name);
  for (const name of ['WeChat', 'Google Maps', 'iCloud Notes', 'Google Keep', 'Google Messages', 'Infomaniak Mail', 'Infomaniak kDrive', 'YouTube', 'Kindle', 'MLOL', 'Antigravity']) {
    assert.ok(names.includes(name), name);
  }
  // It cannot play music here: offering it would only disappoint.
  assert.ok(!names.includes('Spotify'));
  assert.equal(new Set(names).size, names.length);
});

test('Copilot: one for everybody and one for work, and moving between its addresses stays inside', () => {
  const [all, work] = ['Copilot', 'Copilot for work'].map((name) => CATALOG.find((item) => item.name === name)!);
  assert.notEqual(new URL(all!.startUrl).host, new URL(work!.startUrl).host);
  for (const item of [all!, work!]) {
    for (const url of ['https://copilot.com/chats/1', 'https://copilot.microsoft.com/', 'https://copilot.cloud.microsoft/x', 'https://m365.cloud.microsoft/chat']) assert.ok(matchesAny(url, item.keep), url);
    assert.ok(matchesAny('https://login.microsoftonline.com/common/oauth2/v2.0/authorize', item.auth));
    assert.ok(!matchesAny('https://evil.test/?copilot.com/', item.keep));
  }
});

test('Teams moves to its new address, unless the user had chosen another one', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(ids())));
  const teams = old.services.find((item: { name: string }) => item.name === 'Teams');
  teams.startUrl = 'https://teams.microsoft.com/v2/';
  teams.keep = ['teams.microsoft.com/*', 'mine.test/*'];
  const moved = parseConfig(old)!.services.find((item) => item.name === 'Teams')!;
  assert.equal(new URL(moved.startUrl).host, 'teams.cloud.microsoft');
  assert.ok(moved.keep.includes('teams.cloud.microsoft/*') && moved.keep.includes('mine.test/*'));
  teams.startUrl = 'https://teams.microsoft.com/v2/?tenantId=1';
  assert.equal(parseConfig(old)!.services.find((item) => item.name === 'Teams')!.startUrl, teams.startUrl);
});

test('workspaces remember whether they are collapsed', () => {
  const start = sampleConfig(ids());
  const id = start.workspaces[0]!.id;
  assert.equal(start.workspaces[0]!.collapsed, false);
  const { config } = updateWorkspace(start, id, { collapsed: true });
  assert.equal(parseConfig(JSON.parse(JSON.stringify(config)))!.workspaces[0]!.collapsed, true);
});

test('services that do not send messages sleep by themselves, chats never', () => {
  const config = sampleConfig(ids());
  const after = (name: string) => sleepTimes(config.services.find((item) => item.name === name)!, config.settings, 'normal').hibernateAfter;
  assert.equal(after('Slack'), 0);
  assert.equal(after('Claude'), 15);
  assert.ok(config.settings.hibernateAfter > 0);
});

test('a file of version 0.2 gets the new economy without putting unknown services to sleep', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(ids())));
  old.settings.hibernateAfter = 0;
  delete old.settings.checkEvery;
  for (const item of old.services) { item.hibernateAfter = null; delete item.messages; }
  old.services.push({ ...old.services[0], id: 'own', name: 'My chat', startUrl: 'https://chat.mine.test/', keep: ['chat.mine.test/*'] });
  const config = parseConfig(old)!;
  assert.equal(config.settings.hibernateAfter, defaultSettings().hibernateAfter);
  const after = (name: string) => sleepTimes(config.services.find((item) => item.name === name)!, config.settings, 'normal').hibernateAfter;
  assert.deepEqual([after('Slack'), after('My chat'), after('Claude')], [0, 0, 15]);
  // Only once: later choices of the user stay.
  const chosen = { ...config, settings: { ...config.settings, hibernateAfter: 0 } };
  assert.equal(parseConfig(JSON.parse(JSON.stringify(chosen)))!.settings.hibernateAfter, 0);
});

test('a sleeping service is checked when it is time, not outside its hours', () => {
  const minute = 60_000;
  const base: CheckFacts = { now: 100 * minute, lastCheck: 80 * minute, every: 15, notify: true, open: true };
  assert.equal(shouldCheck(base), true);
  assert.equal(shouldCheck({ ...base, lastCheck: 90 * minute }), false);
  assert.equal(shouldCheck({ ...base, every: 0 }), false);
  assert.equal(shouldCheck({ ...base, open: false }), false, 'outside the hours nobody would be told');
  assert.equal(shouldCheck({ ...base, notify: false }), false);
});

test('every palette can be read in every theme, also with a color of the user', () => {
  const hues = Array.from({ length: 36 }, (_, index) => `#${[0, 8, 4].map((offset) => {
    // A full circle of bright colors, as from a color picker.
    const k = (offset + index / 3) % 12;
    return Math.round(255 * (0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  }).join('')}`);
  for (const theme of ['light', 'dark', 'black'] as const) {
    for (const choice of [...Object.keys(PALETTES), ...hues, '#ffffff', '#000000', '#808080']) {
      const colors = makePalette(theme, choice);
      const check = (text: string, back: string, where: string): void => {
        const value = contrast(text, back);
        assert.ok(value >= 4.5, `${theme} ${choice} ${where}: ${value.toFixed(2)}`);
      };
      for (const [text, back] of [['ink', 'bg'], ['ink', 'card'], ['muted', 'card'], ['muted', 'bg'], ['on-accent', 'accent'], ['on-pop', 'pop']] as const) {
        check(colors[text], colors[back], `${text} on ${back}`);
      }
      // The bar is a gradient: its ends and its middle, also under the overlays.
      for (const back of [colors.nav, colors['nav-end'], middle(colors.nav, colors['nav-end'])]) {
        check(colors['nav-ink'], over(colors['nav-on'], back), 'selected service');
        check(colors['nav-muted'], back, 'quiet text in the bar');
        check(colors['nav-muted'], over(colors['nav-hover'], back), 'quiet text under the pointer');
      }
    }
  }
  assert.ok(Object.keys(PALETTES).length >= 12);
  assert.equal(makePalette('black', 'ocean').bg, '#000000');
});

test('colors are saved per theme, and wrong ones ignored', () => {
  const read = parseSettings({ palettes: { light: 'ocean', dark: '#AA3366', black: 'url(x)' } });
  assert.deepEqual(read.palettes, { light: 'ocean', dark: '#aa3366', black: defaultSettings().palettes.black });
});

test('icons: the best picture of the site first, only from the web', () => {
  assert.deepEqual(iconCandidates('https://a.test/x', ['https://a.test/16.ico', 'https://a.test/i.svg', 'https://cdn.test/a-192x192.png', 'data:image/png;base64,AA', 'file:///x.png']),
    ['https://cdn.test/a-192x192.png', 'https://a.test/i.svg', 'https://a.test/16.ico', 'https://a.test/favicon.ico']);
  assert.deepEqual(iconCandidates('about:blank', []), []);
});

test('a service keeps its choice of icon', () => {
  const start = sampleConfig(ids());
  assert.equal(start.services[0]!.icon, 'site');
  assert.equal(updateService(start, start.services[0]!.id, { icon: 'initials' }).config.services[0]!.icon, 'initials');
  assert.equal(updateService(start, start.services[0]!.id, { icon: '../x' }).config.services[0]!.icon, 'site');
});

test('icons are not a way to other files', () => {
  assert.equal(resolveUiFile('/app', 'webappdesk://ui/icon/../main/main.js'), null);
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
