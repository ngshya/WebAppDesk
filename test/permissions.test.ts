import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMedia, decidePermission, hasMedia, readMedia } from '../src/core/permissions.js';

const slack = { keep: ['*.slack.com/*'], auth: ['accounts.google.com/*'] };

test('permissions are denied unless listed, and only for the service itself', () => {
  assert.equal(decidePermission('notifications', 'https://app.slack.com', slack.keep), 'allow');
  assert.equal(decidePermission('media', 'https://app.slack.com', slack.keep), 'ask');
  // Not every way to record the screen is followed by a choice of the user.
  assert.equal(decidePermission('display-capture', 'https://app.slack.com', slack.keep), 'ask');
  for (const name of ['geolocation', 'midiSysex', 'openExternal', 'clipboard-read', 'usb', 'made-up']) {
    assert.equal(decidePermission(name, 'https://app.slack.com', slack.keep), 'deny', name);
  }
  // An advert or a widget embedded in the page is another site.
  assert.equal(decidePermission('media', 'https://ads.test', slack.keep), 'deny');
  // The request carries only the site, even when the pattern has a path.
  assert.equal(decidePermission('notifications', 'https://a.test/', ['a.test/app/*']), 'allow');
  assert.equal(decidePermission('notifications', '', slack.keep), 'deny');
});

test('a site is allowed only for what the user has said yes to', () => {
  const site = 'https://claude.ai';
  const media = addMedia([], site, ['audio']);
  assert.equal(hasMedia(media, site, ['audio']), true);
  assert.equal(hasMedia(media, site, ['audio', 'video']), false, 'the camera was not in the question');
  for (const other of ['http://claude.ai', 'https://claude.ai:8443', 'https://evil.claude.ai']) assert.equal(hasMedia(media, other, ['audio']), false, other);
  // Nothing asked is the old way to record the screen: never allowed.
  assert.equal(hasMedia(media, site, []), false);
  assert.deepEqual(addMedia(media, site, ['audio', 'video']), [{ site, kind: 'audio' }, { site, kind: 'video' }]);
});

test('saved permissions that are not clear are dropped', () => {
  const good = { site: 'https://claude.ai', kind: 'audio' };
  assert.deepEqual(readMedia([good, { ...good, kind: 'screen' }, { ...good, site: 'https://claude.ai/x' }, { ...good, site: 'file:///' }, { ...good, site: '*' }, null]), [good]);
  // Files of version 0.17.0 and older have none.
  assert.deepEqual(readMedia(undefined), []);
});
