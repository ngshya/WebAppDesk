import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { freeName } from '../src/core/catalog.js';
import { addService, addServices, addWorkspace, moveService, moveWorkspace, parseConfig, parseNewService, removeService, removeWorkspace, updateService, updateWorkspace } from '../src/core/config.js';
import type { NewService } from '../src/core/model.js';
import { sleepTimes } from '../src/core/power.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';
import { loadConfig, saveConfig } from '../src/core/store.js';
import { catalogService, newIds, sampleConfig } from './sample.js';

const forum = (workspaceId: string): NewService => ({
  name: 'Forum', code: 'fc', workspaceId, startUrl: 'https://forum.example.com/home', keep: ['forum.example.com/*'], auth: [],
});

test('workspaces remember whether they are collapsed', () => {
  const start = sampleConfig(newIds());
  const id = start.workspaces[0]!.id;
  assert.equal(start.workspaces[0]!.collapsed, false);
  const { config } = updateWorkspace(start, id, { collapsed: true });
  assert.equal(parseConfig(JSON.parse(JSON.stringify(config)))!.workspaces[0]!.collapsed, true);
});

test('services that do not send messages sleep by themselves, chats never', () => {
  const config = sampleConfig(newIds());
  const after = (name: string) => sleepTimes(config.services.find((item) => item.name === name)!, config.settings, 'normal').hibernateAfter;
  assert.equal(after('Slack'), 0);
  assert.equal(after('Claude'), 15);
  assert.ok(config.settings.hibernateAfter > 0);
});

test('a file of version 0.2 gets the new economy without putting unknown services to sleep', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(newIds())));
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

test('a service keeps its choice of icon', () => {
  const start = sampleConfig(newIds());
  assert.equal(start.services[0]!.icon, 'site');
  assert.equal(updateService(start, start.services[0]!.id, { icon: 'initials' }).config.services[0]!.icon, 'initials');
  assert.equal(updateService(start, start.services[0]!.id, { icon: '../x' }).config.services[0]!.icon, 'site');
});

test('the default setup is valid and has WhatsApp in two workspaces', () => {
  const config = sampleConfig(newIds());
  assert.deepEqual(parseConfig(structuredClone(config)), config);
  const whatsapp = config.services.filter((item) => item.code === 'WA');
  assert.equal(new Set(whatsapp.map((item) => item.workspaceId)).size, 2);
});

test('a site can be there several times, also in one workspace', () => {
  const start = sampleConfig(newIds());
  const [work, personal] = start.workspaces.map((item) => item.id) as [string, string];
  const first = addService(start, forum(work), () => 'new-1');
  assert.deepEqual(first.result, { ok: true });
  assert.equal(first.config.services.at(-1)?.code, 'FC');
  const second = addService(first.config, { ...forum(work), startUrl: 'https://forum.example.com/topic/2' }, () => 'new-2');
  assert.deepEqual(second.result, { ok: true });
  assert.equal(addService(second.config, forum(personal), () => 'new-3').result.ok, true);
  assert.equal(updateService(second.config, 'new-2', { startUrl: 'https://forum.example.com/home' }).result.ok, true);
  assert.deepEqual(parseConfig(structuredClone(second.config)), second.config, 'read back from disk');
});

test('WhatsApp, which stops the first page when a second one opens, is there once per workspace', () => {
  const start = sampleConfig(newIds());
  const [work, personal] = start.workspaces.map((item) => item.id) as [string, string];
  const again = addService(start, catalogService('WhatsApp', work, 'Again'), () => 'new');
  assert.equal(again.result.ok, false);
  assert.equal(again.config, start);
  const other = addService(start, forum(personal), () => 'new').config;
  assert.equal(updateService(other, 'new', { startUrl: 'https://web.whatsapp.com/' }).result.ok, false);
  const own = start.services.find((item) => item.name === 'WhatsApp work')!;
  assert.equal(updateService(start, own.id, { name: 'Renamed' }).result.ok, true, 'it is not its own twin');
});

test('a second copy gets a name of its own', () => {
  assert.equal(freeName('Claude', 'Work', new Set(), false), 'Claude');
  assert.equal(freeName('Claude', 'Work', new Set(['Claude']), false), 'Claude Work');
  assert.equal(freeName('Claude', 'Work', new Set(['Claude']), true), 'Claude 2');
  assert.equal(freeName('Claude', 'Work', new Set(['Claude', 'Claude Work', 'Claude 2']), false), 'Claude 3');
  assert.ok(freeName('Claude', 'W'.repeat(60), new Set(['Claude']), false).length <= 60);
});

test('bad input is refused and changes nothing', () => {
  const start = sampleConfig(newIds());
  const good = forum(start.workspaces[0]!.id);
  for (const bad of [
    { ...good, name: ' ' }, { ...good, startUrl: 'javascript:alert(1)' },
    { ...good, workspaceId: 'missing' }, { ...good, keep: [] },
  ]) {
    const { config, result } = addService(start, bad, () => 'new');
    assert.equal(result.ok, false);
    assert.equal(config, start);
  }
});

test('workspaces are free, but names are unique', () => {
  const start = sampleConfig(newIds());
  const added = addWorkspace(start, ' Club ', '#8FB8E8', () => 'club');
  assert.equal(added.config.workspaces.at(-1)?.name, 'Club');
  assert.equal(addWorkspace(added.config, 'club', '#8FB8E8', () => 'x').result.ok, false);
});

test('removing the open service leaves none selected', () => {
  const start = sampleConfig(newIds());
  const id = start.services[0]!.id;
  const next = removeService({ ...start, activeServiceId: id }, id);
  assert.equal(next.activeServiceId, null);
  assert.equal(next.services.length, start.services.length - 1);
});

test('services are reordered inside their workspace only', () => {
  const start = sampleConfig(newIds());
  const [work, personal] = start.workspaces.map((item) => item.id) as [string, string];
  const order = (config: typeof start, workspace: string) =>
    config.services.filter((item) => item.workspaceId === workspace).map((item) => item.name);
  const id = (name: string) => start.services.find((item) => item.name === name)!.id;
  assert.deepEqual(order(moveService(start, id('Teams'), id('WhatsApp work')), work), ['Teams', 'WhatsApp work', 'Slack']);
  assert.deepEqual(order(moveService(start, id('WhatsApp work'), null), work), ['Slack', 'Teams', 'WhatsApp work']);
  assert.deepEqual(order(moveService(start, id('WhatsApp work'), null), personal), order(start, personal));
  // Another workspace has other sign-ins: a slip of the mouse must not sign the user out.
  assert.equal(moveService(start, id('Teams'), id('Claude')), start);
  assert.equal(moveService(start, 'missing', null), start);
});

test('messages from the interface are checked before use', () => {
  const good = forum('w');
  assert.deepEqual(parseNewService({ ...good, extra: 1 }), good);
  for (const bad of [null, 'x', { ...good, name: 3 }, { ...good, keep: 'a' }, { ...good, auth: [1] }]) {
    assert.equal(parseNewService(bad), null);
  }
});

test('an absurd window size is ignored without losing the rest', () => {
  const data = { ...sampleConfig(newIds()), window: { width: -5, height: 1e9 } };
  assert.equal(parseConfig(data)?.window, null);
  assert.deepEqual(parseConfig({ ...data, window: { width: 1200, height: 800 } })?.window, { width: 1200, height: 800 });
});

test('unsafe or inconsistent data is rejected', () => {
  const base = () => structuredClone(sampleConfig(newIds())) as any;
  const cases: Array<(data: any) => void> = [
    (data) => { data.version = 2; },
    (data) => { data.workspaces[0].id = '../../etc'; },
    (data) => { data.services[0].workspaceId = 'missing'; },
    (data) => { data.services[1].id = data.services[0].id; },
    (data) => { data.services[0].startUrl = 'file:///etc/passwd'; },
  ];
  for (const change of cases) { const data = base(); change(data); assert.equal(parseConfig(data), null); }
});

test('the file survives a round trip and a damaged one is kept aside', () => {
  const folder = mkdtempSync(join(tmpdir(), 'wad-'));
  const path = join(folder, 'config.json');
  const config = loadConfig(path, newIds());
  saveConfig(path, config);
  assert.deepEqual(loadConfig(path, newIds()), config);
  writeFileSync(path, '{broken');
  assert.equal(loadConfig(path, newIds(), () => 42).version, 1);
  assert.ok(readdirSync(folder).includes('config.json.damaged-42'));
});

test('several services are added together, or none', () => {
  const start = sampleConfig(newIds());
  const [work] = start.workspaces;
  const good = addServices(start, [catalogService('Gmail', work!.id), catalogService('Notion', work!.id)], newIds());
  assert.equal(good.result.ok, true);
  assert.equal(good.config.services.length, start.services.length + 2);
  assert.equal(good.config.activeServiceId, start.activeServiceId, 'none is opened');
  const bad = addServices(start, [catalogService('Gmail', work!.id), catalogService('WhatsApp', work!.id)], newIds());
  assert.equal(bad.result.ok, false);
  assert.equal(bad.config, start);
});

test('workspaces are put in any order', () => {
  const start = sampleConfig(newIds());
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

test('the new choices are saved, and older files get the defaults', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(newIds())));
  for (const key of ['quietUntil', 'networkOff', 'addressBar', 'memoryLimit', 'graceAfter']) delete old.settings[key];
  assert.deepEqual(parseConfig(old), sampleConfig(newIds()));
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

// ---- Settings ----------------------------------------------------------------

test('an old file without the new fields keeps its services and gets the defaults', () => {
  const old = JSON.parse(JSON.stringify(sampleConfig(newIds())));
  delete old.settings;
  for (const item of old.services) for (const key of ['muted', 'notify', 'scheduleId', 'hibernateAfter', 'homeAfter', 'forceDark', 'checkEvery', 'messages', 'icon', 'used']) delete item[key];
  for (const item of old.workspaces) { delete item.proxy; delete item.collapsed; }
  assert.deepEqual(parseConfig(old), sampleConfig(newIds()));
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
  const start = sampleConfig(newIds());
  const slack = start.services.find((item) => item.name === 'Slack')!;
  const { config, result } = updateService(start, slack.id, { name: 'Slack two', homeAfter: 10, id: 'x', workspaceId: 'y' });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(config.services.find((item) => item.id === slack.id), { ...slack, name: 'Slack two', homeAfter: 10 });
  assert.equal(updateService(start, slack.id, { startUrl: 'file:///x' }).result.ok, false);
  assert.equal(updateService(start, slack.id, { startUrl: 'https://web.whatsapp.com/' }).result.ok, false, 'twin in the workspace');
});

test('a workspace is renamed, and removed with its services, but never the last one', () => {
  const start = sampleConfig(newIds());
  const [work, personal] = start.workspaces.map((item) => item.id) as [string, string];
  assert.equal(updateWorkspace(start, work, { name: ' Office ' }).config.workspaces[0]?.name, 'Office');
  assert.equal(updateWorkspace(start, work, { name: 'personal' }).result.ok, false);
  const one = removeWorkspace(start, work);
  assert.ok(one.config.services.every((item) => item.workspaceId === personal));
  assert.equal(removeWorkspace(one.config, personal).result.ok, false);
});

test('a removed service takes its microphone with it, unless another one uses the same site', () => {
  const start = sampleConfig(newIds());
  const slack = start.services.find((item) => item.name === 'Slack')!;
  const media = [{ site: 'https://app.slack.com', kind: 'audio' }, { site: 'https://web.whatsapp.com', kind: 'video' }];
  const { config } = updateWorkspace(start, slack.workspaceId, { media });
  assert.deepEqual(parseConfig(JSON.parse(JSON.stringify(config))), config);
  assert.deepEqual(removeService(config, slack.id).workspaces[0]!.media, [media[1]]);
  const old = JSON.parse(JSON.stringify(start));
  for (const item of old.workspaces) delete item.media;
  assert.deepEqual(parseConfig(old), start, 'a file without the field');
});
