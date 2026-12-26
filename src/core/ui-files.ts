/** Maps the addresses of the interface to files, without letting any other out. */
import { join } from 'node:path';

/** Private scheme of the interface: `file://` would open the whole disk to it. */
export const UI_SCHEME = 'webappdesk';
export const UI_ORIGIN = `${UI_SCHEME}://ui`;
export const UI_PAGE = `${UI_ORIGIN}/renderer/index.html`;

/** One folder and one plain file name: `..`, `%` and `\` cannot pass. */
const ALLOWED_PATH = /^\/(renderer|core)\/([a-z0-9-]+\.(?:html|css|js))$/;

/** @returns The file to serve, or null when the address is not allowed. */
export function resolveUiFile(root: string, address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== `${UI_SCHEME}:` || url.host !== 'ui') return null;
  const match = ALLOWED_PATH.exec(url.pathname);
  return match ? join(root, match[1]!, match[2]!) : null;
}
