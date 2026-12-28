import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certificateForPage, CertificateLog, CheckSlots, CheckTimes, describeCertificate, verdictFor, type VerifyRequest } from '../src/core/certificates.js';
import type { CertificateInfo } from '../src/core/model.js';

const request = (changes: Partial<VerifyRequest> = {}): VerifyRequest => ({
  hostname: 'claude.ai', isIssuedByKnownRoot: true, errorCode: 0,
  certificate: {
    subjectName: 'claude.ai', issuerName: 'WE1', issuer: { organizations: ['Google Trust Services'] },
    validStart: 1, validExpiry: 2, fingerprint: 'sha256/abc',
    issuerCert: { subjectName: 'WE1', issuerName: 'GTS Root R4', validStart: 1, validExpiry: 2, fingerprint: 'x' },
  },
  ...changes,
});

test('public, local and invalid certificates', () => {
  assert.equal(verdictFor(request()), 'public');
  assert.equal(verdictFor(request({ isIssuedByKnownRoot: false })), 'local');
  assert.equal(verdictFor(request({ errorCode: -202, isIssuedByKnownRoot: true })), 'invalid');
});

test('details include the organization, the whole chain and milliseconds', () => {
  const info = describeCertificate(request());
  assert.equal(info.issuer, 'Google Trust Services');
  assert.deepEqual(info.chain, ['claude.ai', 'WE1', 'GTS Root R4']);
  assert.equal(info.validTo, 2000);
});

test('a looping chain ends', () => {
  const looping = request().certificate;
  looping.issuerCert = looping;
  assert.ok(describeCertificate(request({ certificate: looping })).chain.length <= 11);
});

test('page lookup covers http, unseen hosts and exact host names', () => {
  const seen = new CertificateLog();
  seen.record(describeCertificate(request()));
  assert.equal(certificateForPage('https://claude.ai/new', seen)?.verdict, 'public');
  assert.equal(certificateForPage('https://www.claude.ai/', seen)?.verdict, 'unknown');
  assert.equal(certificateForPage('http://claude.ai/', seen)?.verdict, 'none');
  assert.equal(certificateForPage('about:blank', seen), null);
});

test('a site is checked again after half an hour, for each workspace on its own', () => {
  const times = new CheckTimes();
  const minute = 60_000;
  times.note('work', 'claude.ai', 0);
  times.note('home', 'claude.ai', 20 * minute);
  assert.deepEqual([29, 30].map((after) => times.isDue('work', 'claude.ai', after * minute)), [false, true]);
  assert.equal(times.isDue('home', 'claude.ai', 30 * minute), false, 'it may go out through another proxy');
  assert.equal(times.isDue('work', 'chatgpt.com', minute), true);
});

test('a session is used again for another site, and for the same one only after it has forgotten it', () => {
  const slots = new CheckSlots();
  const minute = 60_000;
  const check = (host: string, after: number): number => {
    const slot = slots.take(host, after * minute);
    slots.free(slot);
    return slot;
  };
  assert.deepEqual([check('a', 0), check('b', 1), check('a', 2)], [0, 0, 1], 'the first one still remembers a');
  assert.deepEqual([check('a', 30), check('a', 31), check('a', 62)], [2, 0, 0]);
  // Two at the same time may have different proxies.
  assert.deepEqual([slots.take('c', 200 * minute), slots.take('d', 200 * minute)], [0, 1]);
});

test('what was checked is forgotten for a site, for a workspace, or for all', () => {
  const left = (...what: string[]): string[] => {
    const times = new CheckTimes();
    const all = [['work', 'a'], ['work', 'b'], ['home', 'a']] as const;
    for (const [workspace, host] of all) times.note(workspace, host, 0);
    times.forget(...what);
    return all.filter(([workspace, host]) => !times.isDue(workspace, host, 1)).map((item) => item.join(' '));
  };
  assert.deepEqual(left('work', 'a'), ['work b', 'home a']);
  assert.deepEqual(left('work'), ['home a']);
  assert.deepEqual(left(), []);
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
