import assert from 'node:assert/strict';
import { test } from 'node:test';
import { within } from '../src/core/wait.js';

test('a page that never answers does not stop who asks', async () => {
  assert.equal(await within(1000, Promise.resolve('text'), 'late'), 'text');
  assert.equal(await within(10, new Promise(() => undefined), 'late'), 'late');
  await assert.rejects(within(1000, Promise.reject(new Error('closed')), 'late'), /closed/);
});
