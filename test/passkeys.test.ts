import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withoutPasskeys } from '../src/core/passkeys.js';

test('passkeys are refused at once, and the other rules of the site are kept', () => {
  const own = 'publickey-credentials-get=(), publickey-credentials-create=()';
  assert.deepEqual(withoutPasskeys({ Server: ['x'] }), { Server: ['x'], 'Permissions-Policy': [own] });
  // Ours comes last, because the last value wins. Header names ignore case.
  assert.deepEqual(withoutPasskeys({ 'permissions-policy': ['camera=(self), publickey-credentials-get=*'] }),
    { 'Permissions-Policy': [`camera=(self), publickey-credentials-get=*, ${own}`] });
  assert.deepEqual(withoutPasskeys(undefined), { 'Permissions-Policy': [own] });
});
