/** Small checks for data that comes from a file or from the interface. */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

/** Ids become part of file names: only harmless characters. */
export const isId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value);

export const readBoolean = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

export function readChoice<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  return choices.includes(value as T) ? (value as T) : fallback;
}

/** Whole number inside a range, otherwise the fallback. */
export const readNumber = (value: unknown, min: number, max: number, fallback: number): number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : fallback;

/** Minutes, up to one day. */
export const readMinutes = (value: unknown, fallback: number): number => readNumber(value, 0, 1440, fallback);

/** Keeps the items that can be read and drops the others. */
export function readList<T>(value: unknown, read: (item: unknown) => T | null, max: number): T[] {
  return Array.isArray(value) ? value.slice(0, max).map(read).filter((item): item is T => item !== null) : [];
}
