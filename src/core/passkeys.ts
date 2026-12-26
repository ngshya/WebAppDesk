/**
 * Passkeys and security keys cannot work in this app: macOS gives them only to
 * signed apps that the site itself has listed. A page would wait forever for a
 * window that never opens, so the request is refused at once and the site can
 * offer another way to sign in.
 */

const NAME = 'Permissions-Policy';
const RULE = 'publickey-credentials-get=(), publickey-credentials-create=()';

/** Blink feature to switch off, so that sites know it before asking. */
export const PASSKEY_FEATURE = 'WebAuth';

type Headers = Record<string, string[]>;

/** Adds the refusal to the headers of a page, after the rules of the site. */
export function withoutPasskeys(headers: Headers | undefined): Headers {
  const result: Headers = {};
  const rules: string[] = [];
  for (const [name, values] of Object.entries(headers ?? {})) {
    if (name.toLowerCase() === NAME.toLowerCase()) rules.push(...values);
    else result[name] = values;
  }
  // For the same rule given twice, browsers use the last one.
  result[NAME] = [[...rules, RULE].join(', ')];
  return result;
}
