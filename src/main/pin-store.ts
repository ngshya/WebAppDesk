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
    this.#write(lock);
    return ok ? { ok } : { ok, error: t('Wrong PIN.') };
  }

  /** Sets, changes or removes the PIN. The current one is always needed. */
  set(current: string, next: string | null): Result {
    const known = this.check(current);
    if (!known.ok) return known;
    if (next === null) this.remove();
    else if (isValidPin(next)) this.#write(createPin(next));
    else return { ok: false, error: t('The PIN must have 4 to 12 digits.') };
    return { ok: true };
  }

  remove(): void {
    this.#lock = null;
    rmSync(this.path, { force: true });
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
    this.#lock = lock;
    writeFileSync(`${this.path}.tmp`, JSON.stringify(lock), { mode: 0o600 });
    renameSync(`${this.path}.tmp`, this.path);
  }
}
