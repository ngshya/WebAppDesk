/** Which certificates are checked, and when: at the visits, not too often, and when the user asks. */
import { CheckTimes } from '../core/certificates.js';
import { t } from '../core/i18n.js';
import type { CertificateInfo, Result } from '../core/model.js';
import type { ProxyConfig } from '../core/proxy.js';
import { checkCertificate } from './certificate-check.js';
import type { Logins } from './logins.js';
import type { ServiceView } from './service-view.js';

interface Host {
  readonly userAgent: string;
  readonly logins: Logins;
  pageOf: (serviceId: string) => ServiceView | undefined;
  proxy: (workspaceId: string) => ProxyConfig;
  record: (workspaceId: string, info: CertificateInfo) => void;
  onChange: () => void;
}

export class CertificateWatch {
  readonly #times = new CheckTimes();
  /** Grows when what is being read may already be old. */
  #round = 0;

  constructor(private readonly host: Host) {}

  /** A page has been opened. */
  async visit(serviceId: string): Promise<void> {
    const page = this.host.pageOf(serviceId);
    if (!page || !URL.canParse(page.status.url)) return;
    if (this.#times.isDue(page.service.workspaceId, new URL(page.status.url).hostname, Date.now())) await this.check(serviceId);
  }

  /** The way to the sites has changed: for one workspace, or for all. The next visit checks again. */
  forget(workspaceId?: string): void {
    this.#round += 1;
    this.#times.forget(workspaceId);
  }

  async check(serviceId: string): Promise<Result> {
    const service = this.host.pageOf(serviceId)?.service;
    const url = this.host.pageOf(serviceId)?.status.url;
    if (!service || !url?.startsWith('https:')) return { ok: false, error: t('This page has no certificate.') };
    const { hostname } = new URL(url);
    const round = this.#round;
    this.#times.note(service.workspaceId, hostname, Date.now());
    const info = await checkCertificate({
      address: url, userAgent: this.host.userAgent, proxy: this.host.proxy(service.workspaceId),
      findLogin: (host, port) => this.host.logins.forProxy(host, port),
    });
    // It went out the old way. The page may also be another one by now.
    if (round !== this.#round) return this.check(serviceId);
    if (!info) {
      // Not a result: the next visit tries again.
      this.#times.forget(service.workspaceId, hostname);
      return { ok: false, error: t('The site did not answer. The details above are from the last check.') };
    }
    this.host.record(service.workspaceId, info);
    this.host.onChange();
    return { ok: true };
  }
}
