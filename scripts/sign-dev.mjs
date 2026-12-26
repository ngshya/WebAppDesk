/**
 * macOS shows notifications only of signed apps. The Electron used by
 * `npm start` comes without a real signature: it gets a local one, once.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import electronPath from 'electron';

if (process.platform === 'darwin') {
  // .../Electron.app/Contents/MacOS/Electron
  const app = resolve(dirname(String(electronPath)), '..', '..');
  const { stderr } = spawnSync('codesign', ['-dv', app], { encoding: 'utf8' });
  // "linker-signed" is what the compiler leaves: macOS does not accept it here.
  if (!/Signature=adhoc/.test(stderr) || /linker-signed/.test(stderr)) {
    try {
      execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
    } catch {
      console.warn('Electron could not be signed: macOS will not show notifications.');
    }
  }
}
