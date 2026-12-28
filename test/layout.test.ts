import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barFrom, pageBounds } from '../src/core/layout.js';

// ---- Window, proxy, downloads, backup ------------------------------------------

test('the page takes the space left by the bar, on every side', () => {
  const bar = (position: 'left' | 'right' | 'top') => ({ position, size: 200 });
  assert.deepEqual(pageBounds(1000, 700, bar('left')), { x: 200, y: 40, width: 800, height: 660 });
  assert.deepEqual(pageBounds(1000, 700, bar('right')), { x: 0, y: 40, width: 800, height: 660 });
  assert.deepEqual(pageBounds(1000, 700, bar('top')), { x: 0, y: 92, width: 1000, height: 608 });
  assert.equal(pageBounds(100, 20, bar('left')).width, 0);
  assert.equal(barFrom('left', 30, 1000), 68);
  assert.equal(barFrom('right', 760, 1000), 240);
  assert.equal(barFrom('left', 900, 1000), 420);
});
