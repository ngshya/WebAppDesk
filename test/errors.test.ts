import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crashDelay, describeLoadError, RETRIES, retryDelay } from '../src/core/errors.js';

test('a page is tried again only when the network was the problem, less and less often, and four times', () => {
  const times = [0, 1, 2, 3].map((tries) => retryDelay(-106, tries));
  assert.equal(RETRIES, 4);
  for (const tries of [4, 5, 100]) assert.equal(retryDelay(-106, tries), null, 'then it is left to the user');
  assert.deepEqual([...times].sort((a, b) => a! - b!), times);
  assert.ok(times[0]! <= 5000 && times.at(-1)! <= 5 * 60_000);
  for (const code of [-105, -7, -21, -102, -118, -130]) assert.ok(retryDelay(code, 0), String(code));
  // A wrong certificate or a refused address do not repair themselves.
  for (const code of [-201, -202, -20, -300, -301, -310]) assert.equal(retryDelay(code, 0), null, String(code));
});

test('a page that keeps crashing is left alone, one that crashed long ago is not', () => {
  const minute = 60_000;
  assert.ok(crashDelay([100 * minute], 100 * minute));
  assert.ok(crashDelay([10 * minute, 20 * minute, 30 * minute, 100 * minute], 100 * minute));
  assert.equal(crashDelay([97, 98, 99, 100].map((time) => time * minute), 100 * minute), null);
});

test('load errors are explained, and cancelled loads are not errors', () => {
  assert.equal(describeLoadError(-3, 'ERR_ABORTED'), null);
  assert.match(describeLoadError(-106, 'ERR_INTERNET_DISCONNECTED') ?? '', /connection/i);
  assert.match(describeLoadError(-202, 'ERR_CERT_AUTHORITY_INVALID') ?? '', /certificate/i);
  assert.match(describeLoadError(-999, 'ERR_ODD') ?? '', /ERR_ODD/);
});
