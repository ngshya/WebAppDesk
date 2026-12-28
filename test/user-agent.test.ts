import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanUserAgent, isGoogleSignIn, usesOwnIdentity } from '../src/core/user-agent.js';

test('the user agent names no app, only the real browser engine', () => {
  const raw = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) webappdesk/0.1.0 Chrome/150.0.0.0 Electron/45.8.2 Safari/537.36';
  assert.equal(cleanUserAgent(raw), 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36');
});

test('Google sign-in pages get the real identity of the app, look-alikes do not', () => {
  assert.equal(isGoogleSignIn('https://accounts.google.com/v3/signin'), true);
  assert.equal(isGoogleSignIn('https://accounts.youtube.com/x'), true);
  for (const other of ['https://accounts.google.com.evil.test/', 'http://accounts.google.com/', 'https://claude.ai/', 'x']) {
    assert.equal(isGoogleSignIn(other), false, other);
  }
  // Google services use one identity from the first page to the sign-in.
  assert.equal(usesOwnIdentity('https://gemini.google.com/app'), true);
  assert.equal(usesOwnIdentity('https://web.whatsapp.com/'), false);
  assert.equal(usesOwnIdentity('https://notgoogle.com/'), false);
});
