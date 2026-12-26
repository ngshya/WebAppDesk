/** Waits that always end. */

/**
 * Gives the answer of a promise, or another value when it takes too long.
 *
 * A page can be busy for ever: without a limit, who asks it something would
 * never go on.
 */
export function within<T, U>(ms: number, answer: Promise<T>, late: U): Promise<T | U> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<U>((done) => { timer = setTimeout(() => done(late), ms); });
  return Promise.race([answer, limit]).finally(() => clearTimeout(timer));
}
