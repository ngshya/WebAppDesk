import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG } from '../src/core/catalog.js';
import { parseConfig } from '../src/core/config.js';
import { matchesAny } from '../src/core/links.js';
import { newIds, sampleConfig } from './sample.js';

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
  const old = JSON.parse(JSON.stringify(sampleConfig(newIds())));
  const teams = old.services.find((item: { name: string }) => item.name === 'Teams');
  teams.startUrl = 'https://teams.microsoft.com/v2/';
  teams.keep = ['teams.microsoft.com/*', 'mine.test/*'];
  const moved = parseConfig(old)!.services.find((item) => item.name === 'Teams')!;
  assert.equal(new URL(moved.startUrl).host, 'teams.cloud.microsoft');
  assert.ok(moved.keep.includes('teams.cloud.microsoft/*') && moved.keep.includes('mine.test/*'));
  teams.startUrl = 'https://teams.microsoft.com/v2/?tenantId=1';
  assert.equal(parseConfig(old)!.services.find((item) => item.name === 'Teams')!.startUrl, teams.startUrl);
});

test('every catalog entry keeps its own start page', () => {
  for (const item of CATALOG) assert.ok(matchesAny(item.startUrl, item.keep), item.name);
});
