import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decidePermission } from '../src/core/permissions.js';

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
