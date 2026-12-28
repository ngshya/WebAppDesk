/** Which certificates are checked, and when: at the visits, not too often, and when the user asks. */
import { t } from '../core/i18n.js';
import type { CertificateInfo, Result } from '../core/model.js';
import type { ProxyConfig } from '../core/proxy.js';
import { checkCertificate } from './certificate-check.js';
import type { Logins } from './logins.js';
import type { ServiceView } from './service-view.js';

/** A site is not checked again by itself before this time. */
const CHECK_EVERY_MS = 30 * 60_000;

interface Host {
  readonly userAgent: string;
  readonly logins: Logins;
  pageOf: (serviceId: string) => ServiceView | undefined;
  proxy: (workspaceId: string) => ProxyConfig;
  record: (workspaceId: string, info: CertificateInfo) => void;
  onChange: () => void;
}

export class CertificateWatch {
  readonly #checkedAt = new Map<string, number>();

  constructor(private readonly host: Host) {}

  /** A page has been opened. */
  async visit(serviceId: string): Promise<void> {
    const url = this.host.pageOf(serviceId)?.status.url;
    if (!url || !URL.canParse(url)) return;
    const last = this.#checkedAt.get(new URL(url).hostname) ?? -Infinity;
    if (Date.now() - last >= CHECK_EVERY_MS) await this.check(serviceId);
  }

  async check(serviceId: string): Promise<Result> {
    const service = this.host.pageOf(serviceId)?.service;
    const url = this.host.pageOf(serviceId)?.status.url;
    if (!service || !url?.startsWith('https:')) return { ok: false, error: t('This page has no certificate.') };
    const { hostname } = new URL(url);
    this.#checkedAt.set(hostname, Date.now());
    const info = await checkCertificate({
      address: url, userAgent: this.host.userAgent, proxy: this.host.proxy(service.workspaceId),
      findLogin: (host, port) => this.host.logins.forProxy(host, port),
    });
    if (!info) {
      // Not a result: the next visit tries again.
      this.#checkedAt.delete(hostname);
      return { ok: false, error: t('The site did not answer. The details above are from the last check.') };
    }
    this.host.record(service.workspaceId, info);
    this.host.onChange();
    return { ok: true };
  }
}
