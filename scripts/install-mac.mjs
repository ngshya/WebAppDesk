/** Puts the app in Applications on macOS. Used after a build and by the updates. */
import { execFileSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const NAME = 'WebAppDesk';
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

/** Closes the installed app, which would go on with files that no longer exist. */
function quitMac() {
  const isRunning = () => {
    try {
      execFileSync('pgrep', ['-x', NAME], { stdio: 'ignore' });
      return true;
    } catch {
      return false; // pgrep fails when it finds nothing.
    }
  };
  // Asked only when it runs: macOS does not know the app before the first time.
  if (!isRunning()) return;
  run('osascript', ['-e', `tell application "${NAME}" to quit`]);
  for (let tries = 0; tries < 20 && isRunning(); tries += 1) run('sleep', ['0.5']);
  if (isRunning()) throw new Error(`${NAME} is still open. Quit it with Cmd+Q and try again.`);
}

/** @returns The place of the installed app. */
export function installMac(app) {
  const target = existsSync('/Applications') ? '/Applications' : join(homedir(), 'Applications');
  const final = join(target, `${NAME}.app`);
  const fresh = join(target, `.${NAME}.new.app`);
  const old = join(target, `.${NAME}.old.app`);
  quitMac();
  for (const path of [fresh, old]) rmSync(path, { recursive: true, force: true });
  // Copied aside first: if something fails, the present version is untouched.
  run('ditto', [app, fresh]);
  if (existsSync(final)) renameSync(final, old);
  renameSync(fresh, final);
  rmSync(old, { recursive: true, force: true });
  return final;
}
