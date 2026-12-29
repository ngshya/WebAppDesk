import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autostartEntry } from '../src/core/login-item.js';

test('start at login on Linux: a path with spaces or signs stays one program', () => {
  assert.match(autostartEntry('/opt/Web App/web"$a%b'), /^Exec="\/opt\/Web App\/web\\\\"\\\\\$a%%b"$/m);
  // A backslash becomes two for the command, and each of them two for the file.
  assert.match(autostartEntry('/opt/a\\b`c'), /^Exec="\/opt\/a\\\\\\\\b\\\\`c"$/m);
  assert.throws(() => autostartEntry('/opt/a\nExec=evil'));
});
