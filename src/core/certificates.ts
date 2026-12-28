/** Certificate checks. Pure functions, no Electron here. */
import type { CertificateInfo, CertificateVerdict } from './model.js';

/** The part of Electron's certificate object used here. */
export interface RawCertificate {
  subjectName: string;
  issuerName: string;
  issuer?: { organizations?: string[]; commonName?: string };
  issuerCert?: RawCertificate;
  validStart: number;
  validExpiry: number;
  fingerprint: string;
}

/** What Chromium reports for each host it connects to. */
export interface VerifyRequest {
  hostname: string;
  certificate: RawCertificate;
  /** The chain Chromium actually trusted; it can differ from the one received. */
  validatedCertificate?: RawCertificate;
  isIssuedByKnownRoot: boolean;
  errorCode: number;
}

/** Guards against malformed chains that would loop forever. */
const MAX_CHAIN = 10;

/**
 * Gives the verdict for one connection.
 *
 * `local` means the certificate is trusted only because someone added its
 * authority to this computer: a company proxy, an antivirus or a debugging tool.
 */
export function verdictFor(request: VerifyRequest): CertificateVerdict {
  if (request.errorCode !== 0) return 'invalid';
  return request.isIssuedByKnownRoot ? 'public' : 'local';
}

/** Turns Chromium's report into the details shown to the user. */
export function describeCertificate(request: VerifyRequest, now: number = Date.now()): CertificateInfo {
  const leaf = request.validatedCertificate ?? request.certificate;
  const chain: string[] = [];
  let step: RawCertificate | undefined = leaf;
  let last = leaf;
  while (step && chain.length < MAX_CHAIN) {
    chain.push(step.subjectName);
    last = step;
    step = step.issuerCert;
  }
  // Some chains stop before the root: its name is still known as the issuer.
  if (last.issuerName && last.issuerName !== last.subjectName) chain.push(last.issuerName);

  return {
    verdict: verdictFor(request),
    host: request.hostname,
    subject: leaf.subjectName,
    issuer: leaf.issuer?.organizations?.[0] || leaf.issuer?.commonName || leaf.issuerName,
    chain,
    // Electron gives seconds, JavaScript dates want milliseconds.
    validFrom: leaf.validStart * 1000,
    validTo: leaf.validExpiry * 1000,
    fingerprint: leaf.fingerprint,
    checkedAt: now,
  };
}

/**
 * Certificates seen by one workspace, newest answer per host.
 *
 * It also sees the sites that a page contacts in the background, because
 * interception is often applied to some addresses and not to others.
 */
export class CertificateLog {
  readonly #seen = new Map<string, CertificateInfo>();

  constructor(private readonly limit = 500) {}

  record(info: CertificateInfo): void {
    // Deleting first moves the host to the end: the Map keeps insertion order,
    // so the first key is always the one not updated for the longest time.
    this.#seen.delete(info.host);
    this.#seen.set(info.host, info);
    if (this.#seen.size > this.limit) {
      const oldest = this.#seen.keys().next().value;
      if (oldest !== undefined) this.#seen.delete(oldest);
    }
  }

  get(host: string): CertificateInfo | undefined {
    return this.#seen.get(host);
  }

  /** Hosts with a certificate from a local authority, except the given one. */
  otherLocalHosts(host: string): string[] {
    return [...this.#seen.values()]
      .filter((info) => info.verdict === 'local' && info.host !== host)
      .map((info) => info.host)
      .sort();
  }
}

/** A site is not checked again by itself before this time. */
const CHECK_EVERY_MS = 30 * 60_000;

/**
 * When each site was checked, for each workspace: two of them can go out through
 * different proxies, and one of the two may read the traffic.
 */
export class CheckTimes {
  readonly #times = new Map<string, Map<string, number>>();

  isDue(workspaceId: string, host: string, now: number): boolean {
    return now - (this.#times.get(workspaceId)?.get(host) ?? -Infinity) >= CHECK_EVERY_MS;
  }

  note(workspaceId: string, host: string, now: number): void {
    const own = this.#times.get(workspaceId) ?? new Map<string, number>();
    this.#times.set(workspaceId, own.set(host, now));
  }

  /** What was found is no longer sure: of a site, of a workspace with another proxy, or of all after a change of network. */
  forget(workspaceId?: string, host?: string): void {
    if (workspaceId === undefined) this.#times.clear();
    else if (host === undefined) this.#times.delete(workspaceId);
    else this.#times.get(workspaceId)?.delete(host);
  }
}

/**
 * Picks the certificate details for the page that is open.
 *
 * @param address Address of the page.
 * @param seen Certificates seen in this workspace, by host name.
 */
export function certificateForPage(
  address: string,
  seen: Pick<CertificateLog, 'get'>,
): CertificateInfo | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const empty = { host: url.hostname, subject: '', issuer: '', chain: [], validFrom: 0, validTo: 0, fingerprint: '', checkedAt: 0 };
  if (url.protocol === 'http:') return { ...empty, verdict: 'none' };
  if (url.protocol !== 'https:') return null;
  // A page served from the cache makes no connection, so nothing was checked.
  return seen.get(url.hostname) ?? { ...empty, verdict: 'unknown' };
}
