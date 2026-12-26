/**
 * Opens a packaged app with an empty data folder, then asks it to quit.
 *
 *   npm run smoke -- <program>
 *
 * The app tests use the code before it is packed, and cannot look inside a
 * package: its fuses refuse every tool. This finds a package that does not start.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const OPEN_MS = 10_000;
const QUIT_MS = 20_000;

if (!process.argv[2]) throw new Error('Use: npm run smoke -- <program>');
const program = resolve(process.argv[2]);
const folder = mkdtempSync(join(tmpdir(), 'webappdesk-smoke-'));
const args = [`--user-data-dir=${folder}`];

const child = spawn(program, args, { stdio: 'inherit' });
let ended = null;
const end = new Promise((done) => {
  child.on('exit', (code, signal) => { ended = `code ${code}, signal ${signal}`; done(code); });
  child.on('error', (error) => { ended = String(error); done(-1); });
});

try {
  await Promise.race([end, wait(OPEN_MS)]);
  if (ended) throw new Error(`The app ended by itself: ${ended}`);
  const errors = join(folder, 'errors.log');
  if (existsSync(errors)) throw new Error(`The app wrote errors:\n${readFileSync(errors, 'utf8')}`);
  spawnSync(program, [...args, '--quit'], { stdio: 'inherit', timeout: QUIT_MS });
  // This wait alone must not keep the script running once the app has ended.
  const code = await Promise.race([end, wait(QUIT_MS, 'late', { ref: false })]);
  if (code !== 0) throw new Error(code === 'late' ? 'The app did not quit when asked.' : `The app did not quit well: ${ended}`);
  console.log('The app opens and quits.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (!ended) child.kill();
  // On Windows the last files can stay busy for a moment.
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
