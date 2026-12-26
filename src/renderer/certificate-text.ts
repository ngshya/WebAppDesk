/** Words used to explain a certificate. */
import { t } from '../core/i18n.js';
import type { CertificateInfo } from '../core/model.js';

interface Explanation {
  /** Short text of the button in the toolbar. */
  chip: string;
  title: string;
  text: string;
  tone: '' | 'warn' | 'bad';
}

export function explain(info: CertificateInfo | null): Explanation {
  switch (info?.verdict) {
    case 'public':
      return {
        chip: info.issuer, tone: '', title: t('No sign of interception'),
        text: t('The certificate was issued by {issuer}, an authority that browsers trust by default. This does not exclude programs that read data directly on this computer.', { issuer: info.issuer }),
      };
    case 'local':
      return {
        chip: t('Intercepted? {issuer}', { issuer: info.issuer }), tone: 'warn', title: t('The traffic may be intercepted'),
        text: t('The certificate was issued by {issuer}. This authority is trusted only because it was added to this computer. Company proxies and antivirus programs do this to read traffic. Internal company sites can also look like this.', { issuer: info.issuer }),
      };
    case 'invalid':
      return {
        chip: t('Certificate not valid'), tone: 'bad', title: t('The certificate is not valid'),
        text: t('The page was not opened. The site may have a wrong setting, or someone may be trying to read the traffic.'),
      };
    case 'none':
      return {
        chip: t('Not encrypted'), tone: 'bad', title: t('This page is not encrypted'),
        text: t('It uses http, so there is no certificate. Anyone on the network can read and change the traffic.'),
      };
    default:
      return { chip: t('Certificate not checked'), tone: '', title: t('Not checked yet'), text: t('Choose "Check now" to read the certificate of this site.') };
  }
}
