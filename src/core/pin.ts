/** PIN of the lock. The PIN itself is never stored. */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export interface PinLock {
  salt: string;
  hash: string;
  /** Wrong tries in a row. Saved, so that a restart does not reset them. */
  failures: number;
  /** Time of the last wrong try. */
  lastFailure: number;
}

const FREE_TRIES = 5;
const FIRST_WAIT = 30_000;
const LONGEST_WAIT = 3_600_000;

/** Slow on purpose: a PIN is short, so each guess must cost time. */
const derive = (pin: string, salt: string): Buffer =>
  scryptSync(pin, Buffer.from(salt, 'hex'), 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

export const isValidPin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4,12}$/.test(pin);

export function createPin(pin: string): PinLock {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: derive(pin, salt).toString('hex'), failures: 0, lastFailure: 0 };
}

/** Milliseconds to wait before the next try. It doubles at each new mistake. */
export function waitFor(lock: PinLock, now: number): number {
  if (lock.failures < FREE_TRIES) return 0;
  const wait = Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** (lock.failures - FREE_TRIES));
  // The clock of the computer may have been moved back.
  return Math.min(wait, Math.max(0, lock.lastFailure + wait - now));
}

export function tryPin(lock: PinLock, pin: string, now: number): { ok: boolean; lock: PinLock } {
  if (waitFor(lock, now) > 0) return { ok: false, lock };
  const ok = timingSafeEqual(derive(pin, lock.salt), Buffer.from(lock.hash, 'hex'));
  return { ok, lock: ok ? { ...lock, failures: 0, lastFailure: 0 } : { ...lock, failures: lock.failures + 1, lastFailure: now } };
}
