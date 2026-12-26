/** Favorites of the Home page: one service, or two side by side. */
import type { Config, Favorite } from './model.js';
import { isRecord, readList } from './read.js';

export const MAX_FAVORITES = 24;

const same = (a: Favorite, b: Favorite): boolean => a.left === b.left && a.right === b.right;

export const hasFavorite = ({ favorites }: Config, wanted: Favorite): boolean => favorites.some((item) => same(item, wanted));

/** Keeps the favorites whose services still exist, each of them once. */
export function readFavorites(value: unknown, serviceIds: readonly string[]): Favorite[] {
  const exists = (id: unknown): id is string => typeof id === 'string' && serviceIds.includes(id);
  const all = readList(value, (item): Favorite | null => {
    if (!isRecord(item) || !exists(item.left) || item.left === item.right) return null;
    if (item.right === null) return { left: item.left, right: null };
    return exists(item.right) ? { left: item.left, right: item.right } : null;
  }, 500);
  return all.filter((item, index) => all.findIndex((other) => same(other, item)) === index).slice(0, MAX_FAVORITES);
}

/** Adds a favorite at the end, or removes it when it is already there. */
export function toggleFavorite(config: Config, wanted: Favorite): Config {
  const rest = config.favorites.filter((item) => !same(item, wanted));
  if (rest.length < config.favorites.length) return { ...config, favorites: rest };
  return { ...config, favorites: [...rest, wanted].slice(0, MAX_FAVORITES) };
}

export const removeFavorite = (config: Config, index: number): Config => ({ ...config, favorites: config.favorites.filter((_, place) => place !== index) });

/** Moves a favorite one place. Returns the same object when it cannot. */
export function moveFavorite(config: Config, index: number, by: -1 | 1): Config {
  const item = config.favorites[index];
  if (!item || !config.favorites[index + by]) return config;
  return { ...config, favorites: config.favorites.toSpliced(index, 1).toSpliced(index + by, 0, item) };
}
