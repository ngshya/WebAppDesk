import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup, readBackup } from '../src/core/backup.js';
import { newIds, sampleConfig } from './sample.js';

test('a backup comes back equal, anything else is refused', () => {
  const config = sampleConfig(newIds());
  assert.deepEqual(readBackup(createBackup(config)), config);
  for (const bad of ['', '{}', JSON.stringify(config), createBackup(config).replace('"version": 1', '"version": 9')]) assert.equal(readBackup(bad), null);
});
