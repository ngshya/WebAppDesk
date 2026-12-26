/** Sizes shared by the interface and by the window that places the pages. */
import type { BarSettings } from './model.js';

export const TOOLBAR_HEIGHT = 44;
/** Height of the bar when it is on top. */
export const TOP_BAR_HEIGHT = 52;
/** Narrow enough to show only the initials. */
export const BAR_MIN = 68;
export const BAR_MAX = 420;
export const DEFAULT_WINDOW = { width: 1280, height: 820 } as const;
export const MIN_WINDOW = { width: 760, height: 480 } as const;

export interface Bounds { x: number; y: number; width: number; height: number }

/** `fixed` takes space from the page; the other two never do. */
export type ToolbarPlace = 'fixed' | 'hidden' | 'shown';

/**
 * Place of the page inside the window.
 *
 * When the toolbar appears the page only moves down, with its lower edge out of
 * the window: a site laid out again at each movement would flicker.
 */
export function pageBounds(width: number, height: number, bar: BarSettings, toolbar: ToolbarPlace): Bounds {
  const tabs = bar.position === 'top' ? TOP_BAR_HEIGHT : 0;
  const top = tabs + (toolbar === 'hidden' ? 0 : TOOLBAR_HEIGHT);
  const side = bar.position === 'top' ? 0 : bar.size;
  return {
    x: bar.position === 'left' ? side : 0, y: top,
    width: Math.max(0, width - side), height: Math.max(0, height - (toolbar === 'fixed' ? top : tabs)),
  };
}

/** Size of the bar while its edge is dragged to a point of the window. */
export function barFrom(position: 'left' | 'right', pointerX: number, windowWidth: number): number {
  const size = Math.round(position === 'left' ? pointerX : windowWidth - pointerX);
  return Math.min(BAR_MAX, Math.max(BAR_MIN, size));
}
