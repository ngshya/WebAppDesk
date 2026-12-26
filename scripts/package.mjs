/**
 * Builds the app as a normal program, with nothing to run from a terminal later.
 *
 *   node scripts/package.mjs            the app for this computer, in release/
 *   node scripts/package.mjs --install  macOS: also puts it in Applications
 *   node scripts/package.mjs --dmg      macOS: also makes a disk image
 *   node scripts/package.mjs --deb      Linux: also makes a .deb package
 *
 * Only tools already in the system are used: codesign, ditto and hdiutil on
 * macOS, dpkg-deb on Linux.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flipFuses, FuseV1Options, FuseVersion } from '@electron/fuses';
import { packager } from '@electron/packager';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'release');
const { version, description } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const NAME = 'WebAppDesk';
const BUNDLE_ID = 'it.shuyi.webappdesk';

const option = (name, fallback) => process.argv.find((item) => item.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const has = (name) => process.argv.includes(`--${name}`);
const platform = option('platform', process.platform);
const arch = option('arch', process.arch);
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options });

/** What goes in the app: compiled code and pictures. Never tests, sources or notes. */
function isIgnored(path) {
  if (path === '' || path === '/package.json') return false;
  return !['/dist', '/dist/src', '/assets'].includes(path) && !/^\/(dist\/src|assets)\//.test(path);
}

async function buildApp() {
  const [folder] = await packager({
    dir: ROOT, out: OUT, overwrite: true, platform, arch, name: NAME, appVersion: version,
    // One closed file: the app refuses to start from anything else (see fuses).
    asar: true, prune: false, ignore: isIgnored,
    icon: join(ROOT, 'assets', 'icon'),
    appBundleId: BUNDLE_ID,
    appCategoryType: 'public.app-category.productivity',
    // macOS closes an app that uses these without saying why.
    extendInfo: {
      NSMicrophoneUsageDescription: 'Services that you open can use the microphone for calls, after you allow it.',
      NSCameraUsageDescription: 'Services that you open can use the camera for calls, after you allow it.',
    },
    executableName: platform === 'linux' ? 'webappdesk' : NAME,
  });
  const program = platform === 'darwin' ? join(folder, `${NAME}.app`) : join(folder, platform === 'win32' ? `${NAME}.exe` : 'webappdesk');

  // The builder makes the folder readable only by the user who runs it.
  chmodSync(folder, 0o755);
  // Switches off what lets another program use the app as a way in.
  await flipFuses(program, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    // Not available on Linux.
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: platform !== 'linux',
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  });
  return { folder, program };
}

// ---- macOS -------------------------------------------------------------------

/** Signs without an Apple account. Enough for the Mac that builds it, not for others. */
function signMac(app) {
  run('codesign', ['--force', '--deep', '--sign', '-', app]);
  run('codesign', ['--verify', '--deep', '--strict', app]);
}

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

function installMac(app) {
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

function makeDmg(folder) {
  const stage = join(OUT, 'dmg');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  run('ditto', [join(folder, `${NAME}.app`), join(stage, `${NAME}.app`)]);
  // The usual window: drag the app on the folder.
  symlinkSync('/Applications', join(stage, 'Applications'));
  const file = join(OUT, `${NAME}-${version}-${arch}.dmg`);
  run('hdiutil', ['create', '-volname', NAME, '-srcfolder', stage, '-ov', '-format', 'UDZO', file]);
  rmSync(stage, { recursive: true, force: true });
  return file;
}

// ---- Linux -------------------------------------------------------------------

function makeDeb(folder) {
  const debArch = { x64: 'amd64', arm64: 'arm64' }[arch];
  if (!debArch) throw new Error(`No package for ${arch}`);
  const stage = join(OUT, 'deb');
  rmSync(stage, { recursive: true, force: true });
  const place = (path) => { const full = join(stage, path); mkdirSync(dirname(full), { recursive: true }); return full; };
  cpSync(folder, place(`opt/${NAME}`), { recursive: true, verbatimSymlinks: true });
  // Without this, the sandbox does not start where the system limits user namespaces.
  chmodSync(join(stage, 'opt', NAME, 'chrome-sandbox'), 0o4755);
  mkdirSync(join(stage, 'usr/bin'), { recursive: true });
  symlinkSync(`/opt/${NAME}/webappdesk`, join(stage, 'usr/bin/webappdesk'));
  cpSync(join(ROOT, 'assets/icon.png'), place('usr/share/icons/hicolor/512x512/apps/webappdesk.png'));
  writeFileSync(place('usr/share/applications/webappdesk.desktop'), `[Desktop Entry]
Type=Application
Name=${NAME}
Comment=${description}
Exec=/opt/${NAME}/webappdesk
Icon=webappdesk
Terminal=false
Categories=Network;InstantMessaging;Office;
StartupWMClass=${NAME}
`);
  writeFileSync(place('DEBIAN/control'), `Package: webappdesk
Version: ${version}
Architecture: ${debArch}
Maintainer: Shuyi Yang
Section: net
Priority: optional
Depends: libgtk-3-0t64 | libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0t64 | libatspi2.0-0, libasound2t64 | libasound2, libgbm1
Description: ${description}
`);
  const file = join(OUT, `webappdesk_${version}_${debArch}.deb`);
  run('dpkg-deb', ['--build', '--root-owner-group', '-Zxz', stage, file]);
  rmSync(stage, { recursive: true, force: true });
  return file;
}

const { folder, program } = await buildApp();
const results = [program];
if (platform === 'darwin' && process.platform === 'darwin') {
  signMac(program);
  if (has('dmg')) results.push(makeDmg(folder));
  if (has('install')) results.push(installMac(program));
} else if (platform === 'darwin') {
  console.warn('Not signed: an app for macOS must be signed on a Mac before it can be opened.');
}
if (platform === 'linux' && has('deb')) results.push(makeDeb(folder));
console.log(`\nDone:\n${results.join('\n')}`);
