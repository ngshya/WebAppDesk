import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iconCandidates } from '../src/core/icons.js';
import { resolveUiFile } from '../src/core/ui-files.js';

test('icons: the best picture of the site first, only from the web', () => {
  assert.deepEqual(iconCandidates('https://a.test/x', ['https://a.test/16.ico', 'https://a.test/i.svg', 'https://cdn.test/a-192x192.png', 'data:image/png;base64,AA', 'file:///x.png']),
    ['https://cdn.test/a-192x192.png', 'https://a.test/i.svg', 'https://a.test/16.ico', 'https://a.test/favicon.ico']);
  assert.deepEqual(iconCandidates('about:blank', []), []);
});

test('icons are not a way to other files', () => {
  assert.equal(resolveUiFile('/app', 'webappdesk://ui/icon/../main/main.js'), null);
});
