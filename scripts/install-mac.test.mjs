/** Where the app goes on a Mac, also for a user without administrator rights. */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applicationsFolder, NAME } from './install-mac.mjs';

test('the app goes in the folder of everyone, or in the home of who cannot write there', (context) => {
  const root = mkdtempSync(join(tmpdir(), 'wad-mac-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const [shared, own] = [join(root, 'Applications'), join(root, 'home', 'Applications')];
  const choose = (canWrite) => applicationsFolder({ shared, own, canWrite: () => canWrite });

  assert.equal(choose(true), own, 'there is no folder of everyone');
  mkdirSync(shared);
  assert.equal(choose(true), shared);
  assert.equal(choose(false), own, 'no administrator rights');
  assert.equal(existsSync(own), false, 'only chosen, not made yet');

  // An update must replace the present copy, not leave a second one beside it.
  mkdirSync(join(own, `${NAME}.app`), { recursive: true });
  assert.equal(choose(true), own);
  mkdirSync(join(shared, `${NAME}.app`));
  assert.equal(choose(true), shared);
  assert.equal(choose(false), own);
});

test('the right to write is read from the disk', { skip: process.platform === 'win32' || process.getuid() === 0 }, (context) => {
  const root = mkdtempSync(join(tmpdir(), 'wad-mac-'));
  const [shared, own] = [join(root, 'Applications'), join(root, 'own')];
  context.after(() => { chmodSync(shared, 0o755); rmSync(root, { recursive: true, force: true }); });
  mkdirSync(shared);
  assert.equal(applicationsFolder({ shared, own }), shared);
  chmodSync(shared, 0o555);
  assert.equal(applicationsFolder({ shared, own }), own);
});
