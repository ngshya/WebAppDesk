/** Words used to explain a certificate. */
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
        chip: info.issuer, tone: '', title: 'No sign of interception',
        text: `The certificate was issued by ${info.issuer}, an authority that browsers trust by default. This does not exclude programs that read data directly on this computer.`,
      };
    case 'local':
      return {
        chip: `Intercepted? ${info.issuer}`, tone: 'warn', title: 'The traffic may be intercepted',
        text: `The certificate was issued by ${info.issuer}. This authority is trusted only because it was added to this computer. Company proxies and antivirus programs do this to read traffic. Internal company sites can also look like this.`,
      };
    case 'invalid':
      return {
        chip: 'Certificate not valid', tone: 'bad', title: 'The certificate is not valid',
        text: 'The page was not opened. The site may have a wrong setting, or someone may be trying to read the traffic.',
      };
    case 'none':
      return {
        chip: 'Not encrypted', tone: 'bad', title: 'This page is not encrypted',
        text: 'It uses http, so there is no certificate. Anyone on the network can read and change the traffic.',
      };
    default:
      return { chip: 'Certificate not checked', tone: '', title: 'Not checked yet', text: 'Choose "Check now" to read the certificate of this site.' };
  }
}
