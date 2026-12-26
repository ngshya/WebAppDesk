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
