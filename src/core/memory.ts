/** Shares the memory of the processes among the services. */
import type { MemoryReport } from './model.js';

/**
 * @param processes Every process of the app with its memory.
 * @param pages Processes used by each service, frames included.
 */
export function attributeMemory(
  processes: ReadonlyArray<{ pid: number; kb: number; cpu: number }>,
  pages: ReadonlyArray<{ id: string; pids: readonly number[] }>,
): Omit<MemoryReport, 'gpu'> {
  const memory = new Map(processes.map((item) => [item.pid, item]));
  const sum = (items: ReadonlyArray<{ kb: number; cpu: number }>): { kb: number; cpu: number } =>
    items.reduce((total, item) => ({ kb: total.kb + item.kb, cpu: total.cpu + item.cpu }), { kb: 0, cpu: 0 });
  const total = sum(processes);

  // Pages with a process in common become one group, also through a third page.
  const groups: Array<{ ids: string[]; pids: Set<number> }> = [];
  for (const page of pages) {
    const own = page.pids.filter((pid) => memory.has(pid));
    const linked = groups.filter((group) => own.some((pid) => group.pids.has(pid)));
    const merged = { ids: [...linked.flatMap((group) => group.ids), page.id], pids: new Set([...linked.flatMap((group) => [...group.pids]), ...own]) };
    for (const group of linked) groups.splice(groups.indexOf(group), 1);
    groups.push(merged);
  }

  const rows = groups
    .map((group) => ({ serviceIds: group.ids, ...sum([...group.pids].flatMap((pid) => memory.get(pid) ?? [])) }))
    .sort((a, b) => b.kb - a.kb);
  const services = sum(rows);
  return { totalKb: total.kb, cpu: total.cpu, appKb: total.kb - services.kb, appCpu: Math.max(0, total.cpu - services.cpu), rows };
}

/**
 * Reads the memory of each process from the answer of `top` on macOS, the same
 * number shown by Activity Monitor. Electron's own number counts the memory
 * shared by the processes again for each of them.
 */
export function parseTop(text: string): Map<number, number> {
  const units: Record<string, number> = { B: 1 / 1024, K: 1, M: 1024, G: 1024 * 1024 };
  // A line is, for example, `1234  215M+`: the sign tells how it is changing.
  return new Map([...text.matchAll(/^\s*(\d+)\s+([\d.]+)([BKMG])[+-]?\s*$/gm)].map((match) =>
    [Number(match[1]), Math.round(Number(match[2]) * units[match[3]!]!)]));
}

/** Reads the memory of a process from `/proc/<pid>/smaps_rollup` on Linux. */
export function parsePss(text: string): number | null {
  const match = /^Pss:\s+(\d+) kB/m.exec(text);
  return match ? Number(match[1]) : null;
}

export interface OpenPage {
  id: string;
  lastUse: number;
  /** Last key pressed in it, or 0. */
  lastTyped: number;
  /** It receives no messages: sleeping costs nothing to the user. */
  quiet: boolean;
  /** On the screen, in a call, or chosen by the user to stay awake. */
  isProtected: boolean;
}

interface MemoryFacts { totalKb: number; limitKb: number; now: number; graceMinutes: number }

/**
 * Chooses the next service that must sleep, or null.
 *
 * The limit is soft: passing it for a while is better than closing a chat in
 * the hands of the user. Only one is chosen each time, and never one used a
 * short time ago. After writing in a chat the wait doubles, because an answer
 * is expected. Far above the limit the waits are halved.
 */
export function chooseToSleep(pages: readonly OpenPage[], { totalKb, limitKb, now, graceMinutes }: MemoryFacts): string | null {
  if (limitKb === 0 || totalKb <= limitKb) return null;
  const grace = graceMinutes * 60_000 * (totalKb > limitKb * 1.5 ? 0.5 : 1);
  return pages
    .filter((page) => !page.isProtected && now - page.lastUse >= grace && now - page.lastTyped >= grace * 2)
    .sort((a, b) => Number(b.quiet) - Number(a.quiet) || a.lastUse - b.lastUse)[0]?.id ?? null;
}
