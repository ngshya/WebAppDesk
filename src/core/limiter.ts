/** Limits how often something may happen, for example opening browser tabs. */
export class RateLimiter {
  #times: number[] = [];

  /**
   * @param max Actions allowed in each period.
   * @param periodMs Length of the period in milliseconds.
   * @param now Clock, replaceable in tests.
   */
  constructor(
    private readonly max: number,
    private readonly periodMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns true, and counts the action, when it is allowed now. */
  take(): boolean {
    const current = this.now();
    this.#times = this.#times.filter((time) => current - time < this.periodMs);
    if (this.#times.length >= this.max) return false;
    this.#times.push(current);
    return true;
  }
}
