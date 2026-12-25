/**
 * Removes the names of the app and of Electron from the browser identification.
 *
 * Sites such as WhatsApp refuse browsers they do not know. What is left is true:
 * the engine really is this version of Chromium. No other browser is imitated.
 */
export function cleanUserAgent(userAgent: string): string {
  return userAgent.replace(/\s(?:webappdesk|Electron)\/\S+/gi, '');
}
