import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPin, tryPin, waitFor } from '../src/core/pin.js';
import { PinStore } from '../src/main/pin-store.js';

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

test('PIN: with a disk that cannot be written the right one opens, a wrong one does not, and none is set', () => {
  const folder = mkdtempSync(join(tmpdir(), 'wad-pin-'));
  const path = join(folder, 'pin.json');
  const store = new PinStore(path);
  assert.deepEqual(store.set('', '2468'), { ok: true });
  const saved = readFileSync(path, 'utf8');
  store.check('2468');
  assert.equal(readFileSync(path, 'utf8'), saved);
  // A folder in the place of the temporary file: every write fails, also for who can do everything.
  mkdirSync(`${path}.tmp`);
  assert.equal(store.check('0000').ok, false);
  assert.equal(store.check('2468').ok, true);
  for (let tries = 0; tries < 5; tries += 1) store.check('0000');
  assert.equal(store.check('2468').ok, false, 'the wait counts also when it cannot be saved');
  const other = new PinStore(join(folder, 'other.json'));
  mkdirSync(join(folder, 'other.json.tmp'));
  assert.equal(other.set('', '1357').ok, false);
  assert.equal(other.exists, false, 'after a restart it would not be there');
  rmSync(folder, { recursive: true });
});
