/** What to do with a service that is not being used. */
import type { Forecast } from './model.js';

export interface IdleFacts {
  now: number;
  /** Last time the user opened it or typed in it. */
  lastUse: number;
  /** It is the one on the screen. */
  active: boolean;
  /** A call, some sound or unsent text: it must be left alone. */
  busy: boolean;
  /** Minutes; 0 is never. */
  hibernateAfter: number;
  homeAfter: number;
  atStart: boolean;
}

export function idleAction(facts: IdleFacts): 'hibernate' | 'home' | null {
  if (facts.busy) return null;
  const minutes = (facts.now - facts.lastUse) / 60_000;
  if (!facts.active && facts.hibernateAfter > 0 && minutes >= facts.hibernateAfter) return 'hibernate';
  if (!facts.atStart && facts.homeAfter > 0 && minutes >= facts.homeAfter) return 'home';
  return null;
}

export interface CheckFacts {
  now: number;
  /** When it went to sleep, or when it was last checked. */
  lastCheck: number;
  /** Minutes; 0 is never. */
  every: number;
  notify: boolean;
  /** Inside the hours in which it may notify. */
  open: boolean;
}

/** Tells whether to wake a sleeping service for a moment, to look for news. */
export function shouldCheck({ now, lastCheck, every, notify, open }: CheckFacts): boolean {
  // When nobody would be told, waking it would only cost energy.
  return every > 0 && notify && open && now - lastCheck >= every * 60_000;
}

/** Minutes from now, never less than one: the app looks only from time to time. */
const minutesTo = (minutes: number): number => Math.max(1, Math.ceil(minutes));

/** Tells when an open service goes to sleep, with the same facts that decide it. */
export function sleepForecast(facts: IdleFacts): Forecast {
  if (facts.active) return { kind: 'used' };
  if (facts.hibernateAfter === 0) return { kind: 'awake' };
  if (facts.busy) return { kind: 'busy' };
  const unused = (facts.now - facts.lastUse) / 60_000;
  // Going back to the start page counts as a use: the wait begins again.
  const goesHome = !facts.atStart && facts.homeAfter > 0 && facts.homeAfter < facts.hibernateAfter;
  return { kind: 'sleep', minutes: minutesTo((goesHome ? facts.homeAfter : 0) + facts.hibernateAfter - unused) };
}

/**
 * Tells when a sleeping service is woken up to look for news.
 *
 * @param ahead Services that are checked before this one: one each minute.
 */
export function checkForecast({ now, lastCheck, every, notify, open }: CheckFacts, ahead: number): Forecast {
  if (every === 0 || !notify) return { kind: 'unchecked' };
  if (!open) return { kind: 'closed' };
  return { kind: 'check', minutes: Math.max(ahead + 1, minutesTo(every - (now - lastCheck) / 60_000)) };
}

/**
 * Tells whether a page that wakes up can be shown.
 *
 * @param lengths Length of its text at each look, the latest last.
 * @param before Length of its text before sleeping, or 0 when unknown.
 * @param isLoading The browser says that it is still loading.
 * @param hasProgress The page shows a progress bar.
 */
export function isComplete(lengths: readonly number[], before: number, isLoading: boolean, hasProgress = false): boolean {
  const last = lengths.at(-1) ?? 0;
  if (last === 0) return false;
  // Nearly as full as before, twice in a row: what is missing are details.
  if (before > 0 && lengths.length >= 2 && lengths.slice(-2).every((length) => length >= before * 0.8)) return true;
  // With nearly all its text missing it may be the loading screen of the site, which does not change for seconds.
  const isAlmostEmpty = last < before / 4;
  if (isAlmostEmpty && hasProgress) return false;
  // Otherwise it must have stopped both loading and growing.
  const looks = isAlmostEmpty ? 20 : 4;
  return !isLoading && lengths.length >= looks && lengths.slice(-looks).every((length) => length === last);
}
