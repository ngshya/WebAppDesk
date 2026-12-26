/** Shares the memory of the processes among the services. */
import type { MemoryReport } from './model.js';

/**
 * @param processes Every process of the app with its memory.
 * @param pages Processes used by each service, frames included.
 */
export function attributeMemory(
  processes: ReadonlyArray<{ pid: number; kb: number }>,
  pages: ReadonlyArray<{ id: string; pids: readonly number[] }>,
): MemoryReport {
  const memory = new Map(processes.map((item) => [item.pid, item.kb]));
  const totalKb = processes.reduce((sum, item) => sum + item.kb, 0);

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
    .map((group) => ({ serviceIds: group.ids, kb: [...group.pids].reduce((sum, pid) => sum + (memory.get(pid) ?? 0), 0) }))
    .sort((a, b) => b.kb - a.kb);
  return { totalKb, appKb: totalKb - rows.reduce((sum, row) => sum + row.kb, 0), rows };
}
