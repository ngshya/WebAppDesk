/** Rules that decide where a link opens. Pure functions, no Electron here. */

/** Where a link goes: this window, the default app of the computer, nowhere. */
export type LinkDecision = 'stay' | 'external' | 'block';

export interface LinkRules {
  keep: readonly string[];
  auth: readonly string[];
}

/** Non-web links that may be handed to the computer. Everything else is blocked. */
const EXTERNAL_PROTOCOLS: ReadonlySet<string> = new Set(['mailto:', 'tel:']);

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isWeb(url: URL): boolean {
  return url.protocol === 'https:' || url.protocol === 'http:';
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Splits a pattern into host and path. A pattern without a path means all pages. */
function splitPattern(pattern: string): { hostPattern: string; pathPattern: string } {
  // The scheme is optional, because users often paste whole addresses.
  const bare = pattern.trim().replace(/^https?:\/\//i, '');
  const slash = bare.indexOf('/');
  return {
    hostPattern: (slash === -1 ? bare : bare.slice(0, slash)).toLowerCase(),
    pathPattern: slash === -1 ? '/*' : bare.slice(slash),
  };
}

/**
 * Compares a host with a host pattern.
 *
 * Only a leading `*.` is a wildcard, and its dot stays mandatory: `*.slack.com`
 * does not match `fakeslack.com`.
 */
function hostMatches(host: string, hostPattern: string): boolean {
  if (!hostPattern) return false;
  return hostPattern.startsWith('*.')
    ? host.endsWith(hostPattern.slice(1)) && host.length > hostPattern.length - 1
    : host === hostPattern;
}

/** Tells whether an address belongs to one of the sites, whatever its path. */
export function isSiteOf(address: string, patterns: readonly string[]): boolean {
  const url = parseUrl(address);
  return url !== null && isWeb(url)
    && patterns.some((pattern) => hostMatches(url.host, splitPattern(pattern).hostPattern));
}

/**
 * Tells whether a web address matches a pattern such as `*.slack.com/*`.
 *
 * Host and path are compared separately: a wildcard in the path can never
 * match another site, so `evil.com/?x=claude.ai/` does not match `claude.ai/*`.
 */
export function matchesPattern(address: string, pattern: string): boolean {
  const url = parseUrl(address);
  if (!url || !isWeb(url)) return false;

  const { hostPattern, pathPattern } = splitPattern(pattern);

  if (!hostMatches(url.host, hostPattern)) return false;

  const path = url.pathname + url.search + url.hash;
  const expression = pathPattern.split('*').map(escapeRegExp).join('.*');
  return new RegExp(`^${expression}$`, 's').test(path);
}

/** Tells whether at least one pattern matches. */
export function matchesAny(address: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => matchesPattern(address, pattern));
}

/**
 * Decides where a link opens.
 *
 * @param target Address of the link.
 * @param current Page that is open now.
 * @param rules Patterns of the service.
 */
export function decideNavigation(target: string, current: string, rules: LinkRules): LinkDecision {
  const url = parseUrl(target);
  if (!url) return 'block';
  if (!isWeb(url)) return EXTERNAL_PROTOCOLS.has(url.protocol) ? 'external' : 'block';

  if (matchesAny(target, rules.keep) || matchesAny(target, rules.auth)) return 'stay';

  // During a sign-in the page has already left the service. Company sign-ins
  // hop across sites we cannot list in advance, so they must not be cut off.
  const currentUrl = parseUrl(current);
  const signingIn =
    currentUrl !== null && isWeb(currentUrl) && !matchesAny(current, rules.keep);
  return signingIn ? 'stay' : 'external';
}

/** Where a link that asks for a new window goes. */
export type PopupDecision = 'window' | 'here' | 'external' | 'block';

/**
 * Decides what to do when a page asks for a new window.
 *
 * @param disposition Chromium's hint: `new-window` for a real pop-up,
 *   `foreground-tab` or `background-tab` for an ordinary "new tab" link.
 */
export function decidePopup(target: string, current: string, rules: LinkRules, disposition: string): PopupDecision {
  // Sign-ins often open an empty window and send it to the right page later.
  // Its later navigations go through decideNavigation like any other.
  if (target === '' || target === 'about:blank') return 'window';
  const decision = decideNavigation(target, current, rules);
  if (decision !== 'stay') return decision;
  // A sign-in reports back to the page that opened it, so it needs a window.
  const ownPage = matchesAny(target, rules.keep);
  return ownPage && disposition !== 'new-window' ? 'here' : 'window';
}

/** Suggests the pattern for a start address: every page of the same site. */
export function suggestPattern(startUrl: string): string | null {
  const url = parseUrl(startUrl);
  return url && isWeb(url) ? `${url.host}/*` : null;
}

/** Reads the unread count from titles such as `(3) Chat` or `2 notifications`. */
export function unreadFromTitle(title: string): number {
  const match = /^\s*\((\d{1,5})\+?\)/.exec(title) ?? /^\s*(\d{1,3})\s+(?:new\s+|unread\s+)*(?:notifications?|messages?)\b(?!\s+\w)/i.exec(title);
  return match ? Number(match[1]) : 0;
}
