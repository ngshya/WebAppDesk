/** Turns Chromium's error codes into sentences. */

/** Chromium's code for a load stopped on purpose, e.g. by a second click. */
const ABORTED = -3;

/** @returns A sentence for the user, or null when it is not an error. */
export function describeLoadError(code: number, name: string): string | null {
  if (code === ABORTED) return null;
  // Codes from -200 to -299 are all about certificates.
  if (code <= -200 && code > -300) {
    return `The page was not opened because its certificate is not valid (${name}). Someone could be reading the traffic.`;
  }
  if (code === -106) return 'There is no internet connection.';
  if (code === -105 || code === -137) return 'The site address was not found. Check the connection or the address.';
  if (code === -7 || code === -118) return 'The site took too long to answer.';
  if (code === -130 || code === -111) return 'The proxy of this computer could not be reached.';
  return `The page could not be opened (${name || code}).`;
}
