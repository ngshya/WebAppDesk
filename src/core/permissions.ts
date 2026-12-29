/** Which browser permissions a service may have. Pure functions. */
import { isSiteOf } from './links.js';
import type { MediaGrant } from './model.js';
import { isRecord, readList } from './read.js';

export type PermissionDecision = 'allow' | 'ask' | 'deny';

/** Harmless. */
const ALLOWED: ReadonlySet<string> = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);
/**
 * Microphone and camera: a yes is kept, a no until the app is closed. The screen: each time,
 * because an old way to record it gives no list where the user chooses.
 */
const ASKED: ReadonlySet<string> = new Set(['media', 'display-capture']);

/**
 * Decides on a permission request.
 *
 * Electron grants everything by default, so this list is closed: a permission
 * added by a future version is denied until somebody adds it here.
 *
 * @param origin Site that asks. It can be a frame inside the page.
 * @param keep Patterns of the service.
 */
export function decidePermission(permission: string, origin: string, keep: readonly string[]): PermissionDecision {
  if (!isSiteOf(origin, keep)) return 'deny';
  if (ALLOWED.has(permission)) return 'allow';
  return ASKED.has(permission) ? 'ask' : 'deny';
}

/** Reads the saved permissions. One that is not clear is dropped: the site asks again. */
export const readMedia = (value: unknown): MediaGrant[] => readList(value, (item) => {
  if (!isRecord(item) || typeof item.site !== 'string' || (item.kind !== 'audio' && item.kind !== 'video')) return null;
  // Written in any other way it would never match, or show one site and mean another.
  return /^https?:/.test(item.site) && URL.canParse(item.site) && new URL(item.site).origin === item.site ? { site: item.site, kind: item.kind } : null;
}, 200);

/** Whether the user has already allowed all that the site asks for. */
export const hasMedia = (media: readonly MediaGrant[], site: string, kinds: ReadonlyArray<MediaGrant['kind']>): boolean =>
  kinds.length > 0 && kinds.every((kind) => media.some((item) => item.site === site && item.kind === kind));

export const addMedia = (media: readonly MediaGrant[], site: string, kinds: ReadonlyArray<MediaGrant['kind']>): MediaGrant[] =>
  [...media, ...kinds.filter((kind) => !hasMedia(media, site, [kind])).map((kind) => ({ site, kind }))];
