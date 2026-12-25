/** Asks a site for its certificate over a connection made for this purpose. */
import { session } from 'electron';
import { describeCertificate } from '../core/certificates.js';
import type { CertificateInfo } from '../core/model.js';

const TIMEOUT_MS = 10_000;
/** Lets Chromium decide. This app never makes a refused certificate acceptable. */
export const USE_CHROMIUM_RESULT = -3;
let counter = 0;

/**
 * Checks the certificate of a site now.
 *
 * Chromium remembers its answers for the whole session, so asking again there
 * could show an old result after changing network. A new in-memory session has
 * nothing to remember, no cookies, and still uses the proxy of the computer.
 *
 * @returns The details, or null when no answer arrived.
 */
export async function checkCertificate(address: string, userAgent: string): Promise<CertificateInfo | null> {
  const { hostname, origin } = new URL(address);
  // Without the "persist:" prefix the session lives only in memory.
  const temporary = session.fromPartition(`certificate-check-${++counter}`);
  temporary.setUserAgent(userAgent);

  let info: CertificateInfo | null = null;
  temporary.setCertificateVerifyProc((request, callback) => {
    if (request.hostname === hostname) info = describeCertificate(request);
    callback(USE_CHROMIUM_RESULT);
  });

  try {
    // HEAD asks for no content. The path is left out: it may be personal.
    await temporary.fetch(origin, {
      method: 'HEAD', cache: 'no-store', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // A refused certificate also ends here, after `info` has been filled in.
  } finally {
    await temporary.closeAllConnections();
  }
  return info;
}
