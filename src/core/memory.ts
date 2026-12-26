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
  kb: number;
  lastUse: number;
  /** It receives no messages: sleeping costs nothing to the user. */
  quiet: boolean;
  /** In use, in a call, or chosen by the user to stay awake. */
  isProtected: boolean;
}

/**
 * Chooses which services must sleep to go back below the limit.
 *
 * @param totalKb Memory in use now.
 * @param limitKb Limit, or 0 for none.
 * @returns Ids in the order in which they should sleep.
 */
export function chooseToSleep(pages: readonly OpenPage[], totalKb: number, limitKb: number): string[] {
  if (limitKb === 0) return [];
  const free = pages.filter((page) => !page.isProtected)
    .sort((a, b) => Number(b.quiet) - Number(a.quiet) || a.lastUse - b.lastUse);
  const chosen: string[] = [];
  let left = totalKb;
  for (const page of free) {
    if (left <= limitKb) break;
    chosen.push(page.id);
    left -= page.kb;
  }
  return chosen;
}

/** Limit chosen by the app, in MB: a sixth of the computer, from 1.5 to 4 GB. */
export const automaticLimit = (computerMb: number): number => Math.round(Math.min(4096, Math.max(1536, Math.floor(computerMb / 6))));
