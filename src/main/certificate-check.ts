/** Asks a site for its certificate over a connection made for this purpose. */
import { net, session, type Session } from 'electron';
import { CheckSlots, describeCertificate } from '../core/certificates.js';
import type { CertificateInfo } from '../core/model.js';
import type { ProxyConfig } from '../core/proxy.js';
import { allowedProxy, forgetSession, isNetworkCut, watchSession } from './network-switch.js';

const TIMEOUT_MS = 10_000;
/** Lets Chromium decide. This app never makes a refused certificate acceptable. */
export const USE_CHROMIUM_RESULT = -3;
const slots = new CheckSlots();

/** User name and password for a proxy, if the user has already given them. */
export type FindLogin = (host: string, port: number) => { user: string; password: string } | undefined;

interface Options { address: string; userAgent: string; proxy: ProxyConfig; findLogin: FindLogin }

/**
 * Checks the certificate of a site now.
 *
 * Chromium remembers its answers for the whole session, so asking again there
 * could show an old result after changing network. An in-memory session that has
 * not seen this site lately has nothing to remember, and no cookies. It uses the
 * same proxy as the workspace, because the proxy may be the one that reads the
 * traffic.
 *
 * @returns The details, or null when no answer arrived.
 */
export async function checkCertificate({ address, userAgent, proxy, findLogin }: Options): Promise<CertificateInfo | null> {
  if (isNetworkCut()) return null;
  const { hostname, origin } = new URL(address);
  // Not the time of the day, which can be moved.
  const slot = slots.take(hostname, performance.now());
  try {
    // Without the "persist:" prefix the session lives only in memory.
    return await readCertificate(session.fromPartition(`certificate-check-${slot}`), { hostname, origin }, { userAgent, proxy, findLogin });
  } finally {
    slots.free(slot);
  }
}

async function readCertificate(own: Session, { hostname, origin }: { hostname: string; origin: string }, { userAgent, proxy, findLogin }: Omit<Options, 'address'>): Promise<CertificateInfo | null> {
  watchSession(own);
  own.setUserAgent(userAgent);
  await own.setProxy(allowedProxy(proxy));

  let info: CertificateInfo | null = null;
  own.setCertificateVerifyProc((request, callback) => {
    if (request.hostname === hostname) info = describeCertificate(request);
    callback(USE_CHROMIUM_RESULT);
  });

  await knock(own, origin, findLogin);
  // Only now: closing earlier would abort a request that is still ending.
  await own.closeAllConnections();
  // Another check may use another proxy, or none.
  await own.clearAuthCache();
  forgetSession(own);
  return info;
}

/**
 * Makes one request and waits for its end, whatever the outcome.
 *
 * `session.fetch` is not used here: when a connection closes after the headers
 * of a HEAD answer, its error reaches nobody and stops the app with a dialog.
 */
function knock(own: Session, origin: string, findLogin: FindLogin): Promise<void> {
  return new Promise((done) => {
    // HEAD asks for no content. The path is left out: it may be personal.
    const request = net.request({ method: 'HEAD', url: origin, session: own, credentials: 'omit', cache: 'no-store', redirect: 'manual' });
    const timer = setTimeout(() => request.abort(), TIMEOUT_MS);
    const finish = (): void => {
      clearTimeout(timer);
      done();
    };
    request.on('response', (response) => {
      response.on('error', finish);
      response.on('end', finish);
      // Without a reader the answer would never reach its end.
      response.on('data', () => undefined);
    });
    request.on('login', (info, answer) => {
      const known = info.isProxy ? findLogin(info.host, info.port) : undefined;
      if (known) answer(known.user, known.password);
      else answer();
    });
    // A redirect not followed, a refused certificate and no network end here.
    // The certificate, if any, has already been read.
    request.on('error', finish);
    request.on('abort', finish);
    request.end();
  });
}
