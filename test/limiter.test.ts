import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RateLimiter } from '../src/core/limiter.js';

test('the limiter stops a burst and recovers', () => {
  let now = 0;
  const limiter = new RateLimiter(2, 1000, () => now);
  assert.deepEqual([limiter.take(), limiter.take(), limiter.take()], [true, true, false]);
  now = 1001;
  assert.equal(limiter.take(), true);
});
