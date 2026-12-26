/** Which browser permissions a service may have. Pure functions. */
import { isSiteOf } from './links.js';

export type PermissionDecision = 'allow' | 'ask' | 'deny';

/** Harmless, or followed by a choice of the user, as for sharing the screen. */
const ALLOWED: ReadonlySet<string> = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen', 'display-capture']);
/** Microphone and camera: the user is asked once per run. */
const ASKED: ReadonlySet<string> = new Set(['media']);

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
