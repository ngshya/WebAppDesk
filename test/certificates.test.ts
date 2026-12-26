import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certificateForPage, CertificateLog, describeCertificate, verdictFor, type VerifyRequest } from '../src/core/certificates.js';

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
