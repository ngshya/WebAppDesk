import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPin, tryPin, waitFor } from '../src/core/pin.js';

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
