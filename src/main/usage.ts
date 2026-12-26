/** Real memory and processor use of the processes of the app. */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { app } from 'electron';
import { parsePss, parseTop } from '../core/memory.js';

/** Memory by process as the system sees it, or an empty map when unknown. */
async function realMemory(pids: readonly number[]): Promise<Map<number, number>> {
  if (process.platform === 'darwin') {
    // The only tool of macOS that gives this number without special rights.
    return new Promise((done) => {
      execFile('/usr/bin/top', ['-l', '1', '-stats', 'pid,mem'], { timeout: 5000 }, (error, text) => done(error ? new Map() : parseTop(text)));
    });
  }
  if (process.platform !== 'linux') return new Map();
  const values = await Promise.all(pids.map(async (pid): Promise<[number, number] | null> => {
    const kb = parsePss(await readFile(`/proc/${pid}/smaps_rollup`, 'utf8').catch(() => ''));
    return kb === null ? null : [pid, kb];
  }));
  return new Map(values.filter((item) => item !== null));
}

export async function measureProcesses(): Promise<Array<{ pid: number; kb: number; cpu: number }>> {
  const metrics = app.getAppMetrics();
  const real = await realMemory(metrics.map((item) => item.pid));
  return metrics.map((item) => ({
    pid: item.pid,
    // On Windows the private bytes are the honest number.
    kb: real.get(item.pid) ?? item.memory.privateBytes ?? item.memory.workingSetSize,
    cpu: item.cpu.percentCPUUsage,
  }));
}

/** Whether pages are drawn by the graphics card. */
export const usesGpu = (): boolean => app.getGPUFeatureStatus().gpu_compositing === 'enabled';
