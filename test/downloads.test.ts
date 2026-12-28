import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSafeToOpen, safeName, uniqueName } from '../src/core/downloads.js';

test('downloads: clean names, no overwriting, programs are never opened', () => {
  assert.equal(safeName('../../a/b\\c:d.pdf'), 'c_d.pdf');
  assert.equal(safeName('...'), 'download');
  assert.equal(safeName('fattura\u202Efdp.exe'), 'fattura_fdp.exe', 'a direction mark can hide the real type');
  const taken = new Set(['a.pdf', 'a (1).pdf']);
  assert.equal(uniqueName('a.pdf', (name) => taken.has(name)), 'a (2).pdf');
  assert.equal(isSafeToOpen('Report.PDF'), true);
  for (const name of ['a.exe', 'a.app', 'a.command', 'a.html', 'a.docm', 'a', 'a.pdf.sh']) assert.equal(isSafeToOpen(name), false, name);
});
