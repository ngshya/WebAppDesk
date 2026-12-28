/**
 * Loaded in the app before its own code, only by the tests: it knows the timers
 * of the main process, so that a test rings the one it needs and does not wait
 * for it. What a timer does, and how often, stays that of the app.
 */
interface Clock {
  /** Does now what the app does each time that this period passes. */
  ring: (period: number) => number;
  /** Waits of these lengths, begun from now on, are as short as told. */
  hurry: Record<number, number>;
  /** The waits begun, among those that are made shorter. */
  begun: number[];
}

const realInterval = globalThis.setInterval;
const realClear = globalThis.clearInterval;
const realTimeout = globalThis.setTimeout;
const intervals = new Map<unknown, { period: number; work: () => void }>();

const clock: Clock = {
  hurry: {}, begun: [],
  ring(period) {
    const found = [...intervals.values()].filter((item) => item.period === period);
    for (const { work } of found) work();
    return found.length;
  },
};

globalThis.setInterval = ((work: (...args: unknown[]) => void, period: number, ...args: unknown[]) => {
  const timer = realInterval(work, period, ...args);
  intervals.set(timer, { period, work: () => work(...args) });
  return timer;
}) as typeof setInterval;
globalThis.clearInterval = ((timer: NodeJS.Timeout) => { intervals.delete(timer); realClear(timer); }) as typeof clearInterval;
globalThis.setTimeout = Object.assign((work: (...args: unknown[]) => void, wait: number, ...args: unknown[]) => {
  const short = clock.hurry[wait];
  if (short !== undefined) clock.begun.push(wait);
  return realTimeout(work, short ?? wait, ...args);
}, realTimeout) as typeof setTimeout;

Object.assign(globalThis, { clock });
