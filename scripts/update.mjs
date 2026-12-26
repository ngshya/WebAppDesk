/**
 * Installs the last release from GitHub.
 *
 *   npm run update             only if it is newer than the installed one
 *   npm run update -- --force  in any case
 *
 * It needs the GitHub command line, `gh`, already signed in: the repository can
 * be private. Nothing else has to be installed, not even the project itself.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applicationsFolder, installMac, NAME } from './install-mac.mjs';
import { compareVersions, updateFile } from './release-rules.mjs';

const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
/** Named, so that it works also from a copy of the project without git. */
const REPOSITORY = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).repository.replace('github:', '');
const read = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

function installedVersion() {
  try {
    if (isWindows) {
      // Written by the installer. A line is, for example, `DisplayVersion    REG_SZ    1.2.3`.
      return /REG_SZ\s+(\S+)/.exec(read('reg', ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${NAME}`, '/v', 'DisplayVersion']))?.[1] ?? null;
    }
    return isMac ? read('defaults', ['read', join(applicationsFolder(), `${NAME}.app/Contents/Info`), 'CFBundleShortVersionString'])
      : read('dpkg-query', ['-W', '-f=${Version}', 'webappdesk']);
  } catch {
    return null; // Never installed.
  }
}

/** Compares the file with the sum written in the release: a broken download must not be installed. */
function checkSum(folder, file) {
  const line = readFileSync(join(folder, 'SHA256SUMS'), 'utf8').split('\n').find((item) => item.endsWith(`  ${file}`));
  const sum = createHash('sha256').update(readFileSync(join(folder, file))).digest('hex');
  if (!line || line.split(' ')[0] !== sum) throw new Error(`${file} is damaged. Nothing was installed.`);
}

function update() {
  if (!updateFile('0.0.0', process.platform, process.arch)) throw new Error('There is no installer for this system yet.');
  let tag;
  try {
    tag = JSON.parse(read('gh', ['release', 'view', '--repo', REPOSITORY, '--json', 'tagName'])).tagName;
  } catch (error) {
    throw new Error(error.code === 'ENOENT' ? 'Install the GitHub command line first: https://cli.github.com' : `GitHub did not answer. Try \`gh auth login\`.\n${error.stderr ?? ''}`);
  }
  const version = tag.replace(/^v/, '');
  const present = installedVersion();
  if (present && compareVersions(version, present) <= 0 && !process.argv.includes('--force')) {
    console.log(`Version ${present} is installed, and ${version} is the last release: nothing to do.`);
    return;
  }

  const file = updateFile(version, process.platform, process.arch);
  const folder = mkdtempSync(join(tmpdir(), 'webappdesk-'));
  try {
    console.log(`Downloading ${file}`);
    run('gh', ['release', 'download', tag, '--repo', REPOSITORY, '--dir', folder, '--pattern', file, '--pattern', 'SHA256SUMS']);
    checkSum(folder, file);
    if (isMac) {
      run('ditto', ['-x', '-k', join(folder, file), folder]);
      const app = join(folder, `${NAME}.app`);
      run('codesign', ['--verify', '--deep', '--strict', app]);
      console.log(`Installed in ${installMac(app)}`);
    } else if (isWindows) {
      // It closes the app by itself, and asks nothing.
      run(join(folder, file), ['/S']);
    } else {
      // The system asks for the password: the app never sees it.
      run('sudo', ['apt-get', 'install', '--yes', join(folder, file)]);
    }
    console.log(`Version ${version} is installed.`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

try {
  update();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
