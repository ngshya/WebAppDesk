import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup, readBackup } from '../src/core/backup.js';
import { updateWorkspace } from '../src/core/config.js';
import { newIds, sampleConfig } from './sample.js';

test('a backup comes back equal, anything else is refused', () => {
  const config = sampleConfig(newIds());
  assert.deepEqual(readBackup(createBackup(config)), config);
  for (const bad of ['', '{}', JSON.stringify(config), createBackup(config).replace('"version": 1', '"version": 9')]) assert.equal(readBackup(bad), null);
});

test('a file never gives a site the microphone or the camera', () => {
  const start = sampleConfig(newIds());
  const { config } = updateWorkspace(start, start.workspaces[0]!.id, { media: [{ site: 'https://app.slack.com', kind: 'audio' }] });
  assert.equal(config.workspaces[0]!.media.length, 1);
  assert.deepEqual(readBackup(createBackup(config)), start);
  assert.deepEqual(readBackup(JSON.stringify({ kind: 'webappdesk-backup', config })), start);
});
