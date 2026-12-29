/** Turns Chromium's error codes into sentences. */
import { t } from './i18n.js';

/** Chromium's code for a load stopped on purpose, e.g. by a second click. */
const ABORTED = -3;

/** @returns A sentence for the user, or null when it is not an error. */
export function describeLoadError(code: number, name: string): string | null {
  if (code === ABORTED) return null;
  // Codes from -200 to -299 are all about certificates.
  if (code <= -200 && code > -300) {
    return t('The page was not opened because its certificate is not valid ({name}). Someone could be reading the traffic.', { name });
  }
  if (code === -106) return t('There is no internet connection.');
  if (code === -105 || code === -137) return t('The site address was not found. Check the connection or the address.');
  if (code === -7 || code === -118) return t('The site took too long to answer.');
  if (code === -130 || code === -111) return t('The proxy of this computer could not be reached.');
  return t('The page could not be opened ({name}).', { name: name || code });
}

/** Problems of the network, which can end by themselves. */
const NETWORK = new Set([-7, -15, -21, -100, -101, -102, -103, -104, -105, -106, -109, -111, -118, -130, -137, -324]);
/** The first is soon, for a network that only stumbled. */
const RETRIES_MS = [5_000, 60_000, 3 * 60_000, 5 * 60_000];
/** After so many the page is left alone, until the user or the network comes back. */
export const RETRIES = RETRIES_MS.length;

/**
 * @param tries How many times it was already tried again.
 * @returns How long to wait before trying again, or null when it would be useless or was done enough.
 */
export function retryDelay(code: number, tries: number): number | null {
  return NETWORK.has(code) ? RETRIES_MS[tries] ?? null : null;
}

const CRASH_WINDOW_MS = 10 * 60_000;
const MAX_CRASHES = 3;

/**
 * Tells when to load again a page that has crashed.
 *
 * @param crashes Times of its crashes, the last one included.
 * @returns The wait, or null when it crashes too often: trying again and again
 *   would only use the processor.
 */
export function crashDelay(crashes: readonly number[], now: number): number | null {
  return crashes.filter((time) => now - time <= CRASH_WINDOW_MS).length > MAX_CRASHES ? null : 1_500;
}
