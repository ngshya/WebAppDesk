/**
 * Split view: two services side by side.
 *
 * The active service is always one of the two: it is the one that menus, search
 * and toolbar act on.
 */
import { readFavorites } from './favorites.js';
import type { Bounds } from './layout.js';
import type { Config, SplitView } from './model.js';
import { isRecord } from './read.js';

/** Space between the two pages, where the line to drag is. */
export const SPLIT_GAP = 8;
/** Strip above the pages: it shows which one is in use. */
export const PANE_MARK = 3;
export const RATIO_MIN = 0.2;
export const RATIO_MAX = 0.8;

export const isOnScreen = ({ activeServiceId, split }: Config, id: string): boolean =>
  id === activeServiceId || (split !== null && (id === split.left || id === split.right));

/** Reads a saved split view. One that does not agree with the rest is dropped. */
export function readSplit(value: unknown, activeServiceId: string | null, serviceIds: readonly string[]): SplitView | null {
  if (!isRecord(value)) return null;
  const { left, right, ratio } = value;
  if (typeof left !== 'string' || typeof right !== 'string' || left === right) return null;
  if (!serviceIds.includes(left) || !serviceIds.includes(right) || (activeServiceId !== left && activeServiceId !== right)) return null;
  return { left, right, ratio: isRatio(ratio) ? ratio : 0.5 };
}

const isRatio = (value: unknown): value is number => typeof value === 'number' && value >= RATIO_MIN && value <= RATIO_MAX;

/** Makes a service the active one. In split view it takes the place of the one in use. */
export function show(config: Config, id: string): Config {
  const { split, activeServiceId } = config;
  if (!split || id === split.left || id === split.right) return { ...config, activeServiceId: id };
  return { ...config, activeServiceId: id, split: split.left === activeServiceId ? { ...split, left: id } : { ...split, right: id } };
}

export type Side = 'left' | 'right';

/**
 * Puts a service on one side, and makes it the active one.
 *
 * @param side Without it, the side not in use: the active service stays.
 */
export function openBeside(config: Config, id: string, side?: Side): Config {
  const { split, activeServiceId } = config;
  if (!activeServiceId) return { ...config, activeServiceId: id };
  // A service cannot be beside itself.
  if (id === activeServiceId && (!split || !side)) return config;
  const place = side ?? (split && split.right === activeServiceId ? 'left' : 'right');
  const other = place === 'left' ? 'right' : 'left';
  const base = split ?? { left: activeServiceId, right: activeServiceId, ratio: 0.5 };
  // Already on the other side: the two change places.
  const beside = base[other] === id ? base[place] : base[other];
  return { ...config, activeServiceId: id, split: { ...base, [place]: id, [other]: beside } };
}

/** Goes back to one page: the one in use. */
export const closeSplit = (config: Config): Config => (config.split ? { ...config, split: null } : config);

/** Brings active service, split view and favorites in step after some services have gone. */
export function withoutMissing(before: Config): Config {
  const config = { ...before, favorites: readFavorites(before.favorites, before.services.map((item) => item.id)), offline: before.offline.filter((rule) => rule.serviceId === '' || before.services.some((item) => item.id === rule.serviceId)) };
  const exists = (id: string | null | undefined): boolean => config.services.some((item) => item.id === id);
  if (!config.split) return exists(config.activeServiceId) ? config : { ...config, activeServiceId: null };
  const left = [config.split.left, config.split.right].filter(exists);
  if (left.length === 2) return config;
  // The page that stays takes the whole window.
  return { ...config, split: null, activeServiceId: left[0] ?? null };
}

/** Places of the two pages inside the area of one. */
export function paneBounds({ x, y, width, height }: Bounds, ratio: number): [Bounds, Bounds] {
  const free = Math.max(0, width - SPLIT_GAP);
  const first = Math.round(free * ratio);
  const rest = { y: y + PANE_MARK, height: Math.max(0, height - PANE_MARK) };
  return [{ x, width: first, ...rest }, { x: x + first + SPLIT_GAP, width: free - first, ...rest }];
}
