import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideNavigation, matchesPattern, suggestPattern, unreadFromTitle } from '../src/core/links.js';

const claude = { keep: ['claude.ai/*'], auth: ['accounts.google.com/*'] };
const home = 'https://claude.ai/new';

test('same site, different page stays', () => {
  assert.equal(decideNavigation('https://claude.ai/chat/8f2c?x=1#a', home, claude), 'stay');
});

test('another site opens the browser', () => {
  assert.equal(decideNavigation('https://it.wikipedia.org/wiki/Langhe', home, claude), 'external');
});

test('sign-in pages stay', () => {
  assert.equal(decideNavigation('https://accounts.google.com/signin', home, claude), 'stay');
});

test('an unknown company sign-in reached from a sign-in page stays', () => {
  assert.equal(decideNavigation('https://sso.company.test/a', 'https://accounts.google.com/x', claude), 'stay');
});

test('mail and phone links go to the computer, dangerous ones nowhere', () => {
  assert.equal(decideNavigation('mailto:a@b.test', home, claude), 'external');
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'smb://x/y', 'not a url']) {
    assert.equal(decideNavigation(bad, home, claude), 'block', bad);
  }
});

test('look-alike addresses do not match', () => {
  for (const fake of [
    'https://claude.ai.evil.test/',
    'https://evil.test/claude.ai/',
    'https://evil.test/?u=https://claude.ai/',
    'https://claude.ai@evil.test/',
  ]) assert.equal(matchesPattern(fake, 'claude.ai/*'), false, fake);
});

test('subdomain wildcard needs the dot', () => {
  assert.equal(matchesPattern('https://team.slack.com/x', '*.slack.com/*'), true);
  assert.equal(matchesPattern('https://fakeslack.com/x', '*.slack.com/*'), false);
  assert.equal(matchesPattern('https://slack.com/x', '*.slack.com/*'), false);
});

test('path wildcards, ports and patterns without a path', () => {
  assert.equal(matchesPattern('https://a.test/app/1/view', 'a.test/app/*/view'), true);
  assert.equal(matchesPattern('https://a.test/other', 'a.test/app/*'), false);
  assert.equal(matchesPattern('http://localhost:8080/x', 'localhost:8080'), true);
  assert.equal(matchesPattern('http://localhost:9090/x', 'localhost:8080'), false);
});

test('suggested pattern', () => {
  assert.equal(suggestPattern('https://forum.example.com/home'), 'forum.example.com/*');
  assert.equal(suggestPattern('file:///x'), null);
});

test('unread count from the title', () => {
  assert.equal(unreadFromTitle('(3) WhatsApp'), 3);
  assert.equal(unreadFromTitle('(99+) Chat'), 99);
  assert.equal(unreadFromTitle('Report (2026)'), 0);
});
