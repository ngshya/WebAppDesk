/** Security rules: written before the code they check. */
import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { CertificateLog } from '../src/core/certificates.js';
import { describeLoadError } from '../src/core/errors.js';
import { RateLimiter } from '../src/core/limiter.js';
import { within } from '../src/core/wait.js';
import { decidePopup } from '../src/core/links.js';
import type { CertificateInfo } from '../src/core/model.js';
import { decidePermission } from '../src/core/permissions.js';
import { resolveUiFile } from '../src/core/ui-files.js';
import { withoutPasskeys } from '../src/core/passkeys.js';
import { cleanUserAgent, isGoogleSignIn, usesOwnIdentity } from '../src/core/user-agent.js';

const slack = { keep: ['*.slack.com/*'], auth: ['accounts.google.com/*'] };
const page = 'https://app.slack.com/client';

test('pop-ups: sign-ins get a window, own pages stay, others go to the browser', () => {
  assert.equal(decidePopup('https://accounts.google.com/o', page, slack, 'foreground-tab'), 'window');
  assert.equal(decidePopup('https://app.slack.com/huddle', page, slack, 'new-window'), 'window');
  assert.equal(decidePopup('https://app.slack.com/archives', page, slack, 'foreground-tab'), 'here');
  assert.equal(decidePopup('https://example.com/', page, slack, 'new-window'), 'external');
  assert.equal(decidePopup('file:///etc/passwd', page, slack, 'new-window'), 'block');
  // Many sign-ins open an empty window first and fill it afterwards.
  assert.equal(decidePopup('about:blank', page, slack, 'new-window'), 'window');
  assert.equal(decidePopup('', page, slack, 'new-window'), 'window');
});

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

test('interface files: only the allowed folders and types can be read', () => {
  const root = join(sep, 'app', 'dist', 'src');
  assert.equal(resolveUiFile(root, 'webappdesk://ui/renderer/index.html'), join(root, 'renderer', 'index.html'));
  assert.equal(resolveUiFile(root, 'webappdesk://ui/core/layout.js'), join(root, 'core', 'layout.js'));
  for (const bad of [
    'webappdesk://ui/main/main.js', 'webappdesk://ui/renderer/../main/main.js',
    'webappdesk://ui/renderer/%2e%2e/main/main.js', 'webappdesk://ui/renderer/..%2fmain%2fmain.js',
    'webappdesk://ui/renderer/..%5cmain%5cmain.js', 'webappdesk://other/renderer/index.html',
    'webappdesk://ui/renderer/preload.cjs', 'webappdesk://ui/renderer/%zz', 'not a url',
  ]) assert.equal(resolveUiFile(root, bad), null, bad);
});

test('the user agent names no app, only the real browser engine', () => {
  const raw = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) webappdesk/0.1.0 Chrome/150.0.0.0 Electron/45.8.2 Safari/537.36';
  assert.equal(cleanUserAgent(raw), 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36');
});

test('a page that never answers does not stop who asks', async () => {
  assert.equal(await within(1000, Promise.resolve('text'), 'late'), 'text');
  assert.equal(await within(10, new Promise(() => undefined), 'late'), 'late');
  await assert.rejects(within(1000, Promise.reject(new Error('closed')), 'late'), /closed/);
});

test('the limiter stops a burst and recovers', () => {
  let now = 0;
  const limiter = new RateLimiter(2, 1000, () => now);
  assert.deepEqual([limiter.take(), limiter.take(), limiter.take()], [true, true, false]);
  now = 1001;
  assert.equal(limiter.take(), true);
});

test('the certificate log lists other intercepted sites and stays small', () => {
  const info = (host: string, verdict: CertificateInfo['verdict']): CertificateInfo => ({
    host, verdict, subject: host, issuer: 'x', chain: [], validFrom: 0, validTo: 0, fingerprint: '', checkedAt: 0,
  });
  const log = new CertificateLog(3);
  log.record(info('a.test', 'local'));
  log.record(info('b.test', 'public'));
  log.record(info('c.test', 'local'));
  assert.deepEqual(log.otherLocalHosts('a.test'), ['c.test']);
  log.record(info('d.test', 'public'));
  assert.equal(log.get('a.test'), undefined, 'the oldest entry leaves first');
  // The newest answer wins, for example after changing network.
  log.record(info('c.test', 'public'));
  assert.deepEqual(log.otherLocalHosts(''), []);
});

test('load errors are explained, and cancelled loads are not errors', () => {
  assert.equal(describeLoadError(-3, 'ERR_ABORTED'), null);
  assert.match(describeLoadError(-106, 'ERR_INTERNET_DISCONNECTED') ?? '', /connection/i);
  assert.match(describeLoadError(-202, 'ERR_CERT_AUTHORITY_INVALID') ?? '', /certificate/i);
  assert.match(describeLoadError(-999, 'ERR_ODD') ?? '', /ERR_ODD/);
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

test('passkeys are refused at once, and the other rules of the site are kept', () => {
  const own = 'publickey-credentials-get=(), publickey-credentials-create=()';
  assert.deepEqual(withoutPasskeys({ Server: ['x'] }), { Server: ['x'], 'Permissions-Policy': [own] });
  // Ours comes last, because the last value wins. Header names ignore case.
  assert.deepEqual(withoutPasskeys({ 'permissions-policy': ['camera=(self), publickey-credentials-get=*'] }),
    { 'Permissions-Policy': [`camera=(self), publickey-credentials-get=*, ${own}`] });
  assert.deepEqual(withoutPasskeys(undefined), { 'Permissions-Policy': [own] });
});
