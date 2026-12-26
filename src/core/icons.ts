/** Chooses which picture of a site to use as the icon of its service. */

/** Enough to find a good one without asking the site for too much. */
const MAX_CANDIDATES = 6;

/**
 * Orders the icons declared by a page, best first.
 *
 * Large pictures come first because small ones look blurred on modern screens.
 * Only web addresses are accepted.
 */
export function iconCandidates(page: string, declared: readonly string[]): string[] {
  if (!URL.canParse(page) || !/^https?:$/.test(new URL(page).protocol)) return [];
  const score = (address: string): number => {
    const { pathname } = new URL(address);
    if (pathname.endsWith('.svg')) return 100;
    // Many names carry the size, as in `icon-192x192.png`.
    const size = Number(/(\d{2,3})(?:x\d{2,3}|dp|px)?[^/\d]*$/.exec(pathname)?.[1] ?? 0);
    return size >= 32 && size <= 512 ? 100 + size : pathname.endsWith('.png') ? 50 : 10;
  };
  const web = declared.filter((address) => URL.canParse(address) && /^https?:$/.test(new URL(address).protocol));
  const sorted = [...new Set(web)].map((address) => ({ address, value: score(address) })).sort((a, b) => b.value - a.value);
  // The classic place, for sites that declare nothing.
  return [...new Set([...sorted.map((item) => item.address).slice(0, MAX_CANDIDATES), new URL('/favicon.ico', page).href])];
}
