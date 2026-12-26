/** What to do with a service that is not being used. */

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
