/** Keeps the PIN in a file of its own, out of settings and backups. */
import { randomInt } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { t } from '../core/i18n.js';
import type { Result } from '../core/model.js';
import { createPin, isValidPin, tryPin, waitFor, type PinLock } from '../core/pin.js';

export class PinStore {
  #lock: PinLock | null;

  constructor(private readonly path: string) {
    this.#lock = this.#read();
  }

  get exists(): boolean {
    return this.#lock !== null;
  }

  check(pin: string): Result {
    if (!this.#lock) return { ok: true };
    const wait = waitFor(this.#lock, Date.now());
    if (wait > 0) return { ok: false, error: t('Too many wrong tries. Wait {count} seconds.', { count: Math.ceil(wait / 1000) }) };
    const { ok, lock } = tryPin(this.#lock, pin, Date.now());
    // A right PIN after no mistake changes nothing.
    if (lock.failures !== this.#lock.failures) {
      this.#lock = lock;
      // With a full disk the count lives until the app is closed. The right PIN must open anyway.
      try { this.#write(lock); } catch (error) { console.error(`The tries of the PIN could not be saved. ${String(error)}`); }
    }
    return ok ? { ok } : { ok, error: t('Wrong PIN.') };
  }

  /** Sets, changes or removes the PIN. The current one is always needed. */
  set(current: string, next: string | null): Result {
    const known = this.check(current);
    if (!known.ok) return known;
    if (next !== null && !isValidPin(next)) return { ok: false, error: t('The PIN must have 4 to 12 digits.') };
    try {
      if (next === null) this.remove();
      else {
        const lock = createPin(next);
        // First on the disk: one that lives only in memory would be gone after a restart.
        this.#write(lock);
        this.#lock = lock;
      }
    } catch (error) {
      return { ok: false, error: `${t('This could not be changed.')} ${String(error)}` };
    }
    return { ok: true };
  }

  remove(): void {
    rmSync(this.path, { force: true });
    this.#lock = null;
  }

  #read(): PinLock | null {
    let text: string;
    try {
      text = readFileSync(this.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return this.#closed();
    }
    try {
      const { salt, hash, failures, lastFailure } = JSON.parse(text) as PinLock;
      const valid = /^[0-9a-f]{32}$/.test(salt) && /^[0-9a-f]{64}$/.test(hash) && Number.isInteger(failures) && Number.isFinite(lastFailure);
      return valid ? { salt, hash, failures, lastFailure } : this.#closed();
    } catch {
      return this.#closed();
    }
  }

  /** A damaged file must not open the app: only "Forgot PIN" is left. */
  #closed(): PinLock {
    return createPin(String(randomInt(1e11, 1e12)));
  }

  #write(lock: PinLock): void {
    writeFileSync(`${this.path}.tmp`, JSON.stringify(lock), { mode: 0o600 });
    renameSync(`${this.path}.tmp`, this.path);
  }
}
