import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CATALOG } from '../src/core/catalog.js';
import { addService, addWorkspace, moveService, parseConfig, parseNewService, removeService } from '../src/core/config.js';
import { sampleConfig } from './sample.js';
import { matchesAny } from '../src/core/links.js';
import type { NewService } from '../src/core/model.js';
import { loadConfig, saveConfig } from '../src/core/store.js';

const ids = () => { let next = 0; return () => `id-${++next}`; };
const forum = (workspaceId: string): NewService => ({
  name: 'Forum', code: 'fc', workspaceId, startUrl: 'https://forum.example.com/home', keep: ['forum.example.com/*'], auth: [],
});

test('every catalog entry keeps its own start page', () => {
  for (const item of CATALOG) assert.ok(matchesAny(item.startUrl, item.keep), item.name);
});

test('the default setup is valid and has WhatsApp in two workspaces', () => {
  const config = sampleConfig(ids());
  assert.deepEqual(parseConfig(structuredClone(config)), config);
  const whatsapp = config.services.filter((item) => item.code === 'WA');
  assert.equal(new Set(whatsapp.map((item) => item.workspaceId)).size, 2);
});

test('adding a service works once per workspace, then asks for another one', () => {
  const start = sampleConfig(ids());
  const [work, personal] = start.workspaces.map((item) => item.id) as [string, string];
  const first = addService(start, forum(work), () => 'new-1');
  assert.deepEqual(first.result, { ok: true });
  assert.equal(first.config.services.at(-1)?.code, 'FC');
  assert.equal(addService(first.config, forum(work), () => 'new-2').result.ok, false);
  assert.equal(addService(first.config, forum(personal), () => 'new-2').result.ok, true);
});

test('bad input is refused and changes nothing', () => {
  const start = sampleConfig(ids());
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
  const start = sampleConfig(ids());
  const added = addWorkspace(start, ' Club ', '#8FB8E8', () => 'club');
  assert.equal(added.config.workspaces.at(-1)?.name, 'Club');
  assert.equal(addWorkspace(added.config, 'club', '#8FB8E8', () => 'x').result.ok, false);
});

test('removing the open service leaves none selected', () => {
  const start = sampleConfig(ids());
  const id = start.services[0]!.id;
  const next = removeService({ ...start, activeServiceId: id }, id);
  assert.equal(next.activeServiceId, null);
  assert.equal(next.services.length, start.services.length - 1);
});

test('services are reordered inside their workspace only', () => {
  const start = sampleConfig(ids());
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
  const data = { ...sampleConfig(ids()), window: { width: -5, height: 1e9 } };
  assert.equal(parseConfig(data)?.window, null);
  assert.deepEqual(parseConfig({ ...data, window: { width: 1200, height: 800 } })?.window, { width: 1200, height: 800 });
});

test('unsafe or inconsistent data is rejected', () => {
  const base = () => structuredClone(sampleConfig(ids())) as any;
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
  const config = loadConfig(path, ids());
  saveConfig(path, config);
  assert.deepEqual(loadConfig(path, ids()), config);
  writeFileSync(path, '{broken');
  assert.equal(loadConfig(path, ids(), () => 42).version, 1);
  assert.ok(readdirSync(folder).includes('config.json.damaged-42'));
});
