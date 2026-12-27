/** Sizes shared by the interface and by the window that places the pages. */
import type { BarSettings } from './model.js';

/** The bar of the window, which holds the toolbar too. */
export const TITLE_BAR_HEIGHT = 40;
/** Height of the bar when it is on top. */
export const TOP_BAR_HEIGHT = 52;
/** The bar over the page of the small browser. */
export const BROWSER_BAR_HEIGHT = 48;
/** Narrow enough to show only the initials. */
export const BAR_MIN = 68;
export const BAR_MAX = 420;
export const DEFAULT_WINDOW = { width: 1280, height: 820 } as const;
export const MIN_WINDOW = { width: 760, height: 480 } as const;

export interface Bounds { x: number; y: number; width: number; height: number }

/** Gives a window another width. It stays on its screen, and no wider than it. */
export function withWidth(window: Bounds, width: number, screen: Bounds): Bounds {
  const next = Math.min(Math.round(width), screen.width);
  return { ...window, width: next, x: Math.max(screen.x, Math.min(window.x, screen.x + screen.width - next)) };
}

/** Place of the page inside the window, under the bar of the window. */
export function pageBounds(width: number, height: number, bar: BarSettings): Bounds {
  const top = TITLE_BAR_HEIGHT + (bar.position === 'top' ? TOP_BAR_HEIGHT : 0);
  const side = bar.position === 'top' ? 0 : bar.size;
  return { x: bar.position === 'left' ? side : 0, y: top, width: Math.max(0, width - side), height: Math.max(0, height - top) };
}

/** Size of the bar while its edge is dragged to a point of the window. */
export function barFrom(position: 'left' | 'right', pointerX: number, windowWidth: number): number {
  const size = Math.round(position === 'left' ? pointerX : windowWidth - pointerX);
  return Math.min(BAR_MAX, Math.max(BAR_MIN, size));
}
