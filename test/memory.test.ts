import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attributeMemory, chooseToSleep, type OpenPage, parsePss, parseTop } from '../src/core/memory.js';

test('memory limit: one at a time, quiet services first, never what was just used', () => {
  const minute = 60_000;
  const now = 1000 * minute;
  const page = (id: string, unusedFor: number, change: Partial<OpenPage> = {}): OpenPage =>
    ({ id, lastUse: now - unusedFor * minute, lastTyped: 0, quiet: false, isProtected: false, ...change });
  const choose = (pages: OpenPage[], totalKb: number, limitKb = 1000) => chooseToSleep(pages, { totalKb, limitKb, now, graceMinutes: 10 });
  const pages = [page('old-chat', 60), page('new-chat', 30), page('video', 20, { quiet: true }), page('favorite', 500, { isProtected: true })];
  assert.equal(choose(pages, 1000), null, 'within the limit');
  assert.equal(choose(pages, 1200), 'video');
  assert.equal(choose(pages.filter((item) => item.id !== 'video'), 1200), 'old-chat');
  assert.equal(choose([pages[3]!], 5000), null, 'the protected one never');
  assert.equal(choose(pages, 5000, 0), null, 'no limit');
  // The user went to look at another chat and will come back.
  assert.equal(choose([page('just-left', 9)], 1200), null);
  // After writing, an answer is expected: twice the time.
  const written = page('written', 15, { lastTyped: now - 15 * minute });
  assert.equal(choose([written], 1200), null);
  assert.equal(choose([{ ...written, lastUse: now - 21 * minute, lastTyped: now - 21 * minute }], 1200), 'written');
  // Far above the limit the wait is halved, not cancelled.
  assert.equal(choose([page('a', 6)], 1600), 'a');
  assert.equal(choose([page('a', 4)], 9000), null);
});

test('memory: shared processes are counted once and listed together', () => {
  const report = attributeMemory(
    [{ pid: 1, kb: 1000, cpu: 1 }, { pid: 2, kb: 5000, cpu: 2 }, { pid: 3, kb: 3000, cpu: 4 }],
    [{ id: 'a', pids: [2] }, { id: 'b', pids: [2] }, { id: 'c', pids: [3, 99] }],
  );
  assert.equal(report.totalKb, 9000);
  assert.equal(report.appKb, 1000);
  assert.deepEqual(report.rows, [{ serviceIds: ['a', 'b'], kb: 5000, cpu: 2 }, { serviceIds: ['c'], kb: 3000, cpu: 4 }]);
  assert.deepEqual([report.cpu, report.appCpu], [7, 1]);
});

test('real memory is read from the system tools', () => {
  const top = 'Processes: 512 total\nPID    MEM\n1234   215M+\n77     1.5G\n8      900K-\n9 N/A\n';
  assert.deepEqual([...parseTop(top)], [[1234, 220160], [77, 1572864], [8, 900]]);
  assert.equal(parsePss('Rss:  9 kB\nPss:      1234 kB\n'), 1234);
  assert.equal(parsePss(''), null);
});
