import { matchesAny } from './links.js';

/**
 * Removes the names of the app and of Electron from the browser identification.
 *
 * Sites such as WhatsApp refuse browsers they do not know. What is left is true:
 * the engine really is this version of Chromium. No other browser is imitated.
 */
export function cleanUserAgent(userAgent: string): string {
  return userAgent.replace(/\s(?:webappdesk|Electron)\/\S+/gi, '');
}

/** Google pages that check the browser before a sign-in. */
export const GOOGLE_SIGN_IN = ['https://accounts.google.com/*', 'https://accounts.youtube.com/*'];

/**
 * Tells whether a page is a Google sign-in.
 *
 * Google refuses a browser that says "Chrome" without the other marks of
 * Chrome. It accepts one that says openly that it is Electron.
 */
export function isGoogleSignIn(address: string): boolean {
  return address.startsWith('https://') && matchesAny(address, GOOGLE_SIGN_IN);
}

/** Tells whether a service keeps the full identity, without the cleaning above. */
export function usesOwnIdentity(startUrl: string): boolean {
  return matchesAny(startUrl, ['*.google.com/*', 'www.youtube.com/*']);
}
