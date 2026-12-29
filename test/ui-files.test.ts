import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { resolveUiFile } from '../src/core/ui-files.js';

test('interface files: only the allowed folders and types can be read', () => {
  const root = join(sep, 'app', 'dist', 'src');
  assert.equal(resolveUiFile(root, 'webappdesk://ui/renderer/index.html'), join(root, 'renderer', 'index.html'));
  assert.equal(resolveUiFile(root, 'webappdesk://ui/core/layout.js'), join(root, 'core', 'layout.js'));
  for (const bad of [
    'webappdesk://ui/main/main.js', 'webappdesk://ui/renderer/../main/main.js',
    'webappdesk://ui/renderer/%2e%2e/main/main.js', 'webappdesk://ui/renderer/..%2fmain%2fmain.js',
    'webappdesk://ui/renderer/..%5cmain%5cmain.js', 'webappdesk://other/renderer/index.html',
    'webappdesk://ui/renderer/preload.cjs', 'webappdesk://ui/renderer/%zz', 'not a url',
  ]) assert.equal(resolveUiFile(root, bad), null, bad);
});
