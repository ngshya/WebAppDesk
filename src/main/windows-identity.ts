/** Tells Windows which app this is. Other systems read it from the package. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, shell } from 'electron';

/** The same as in `scripts/package.mjs`. Start at login is stored under this name too. */
const APP_ID = 'it.shuyi.webappdesk';
/** Any value is good, but it must never change: Windows finds the app with it after a click on a notification. */
const TOAST_ID = '{6F0B6C1E-6A53-4C0B-9E0D-2B7C1D5A8F34}';

/**
 * Windows shows the notifications of an app only when its shortcut in the Start
 * menu carries the same identity. The installer makes the shortcut, and the app
 * completes it: the tool that makes the installer cannot, without additions.
 */
export function introduceToWindows(): void {
  if (process.platform !== 'win32') return;
  app.setAppUserModelId(APP_ID);
  app.setToastActivatorCLSID(TOAST_ID);
  const shortcut = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'WebAppDesk.lnk');
  if (!app.isPackaged || !existsSync(shortcut)) return;
  try {
    const present = shell.readShortcutLink(shortcut);
    // A shortcut to another copy of the app is not ours to change.
    if (present.target.toLowerCase() !== process.execPath.toLowerCase()) return;
    if (present.appUserModelId === APP_ID && present.toastActivatorClsid?.toUpperCase() === TOAST_ID) return;
    if (!shell.writeShortcutLink(shortcut, 'update', { target: process.execPath, appUserModelId: APP_ID, toastActivatorClsid: TOAST_ID })) throw new Error('refused');
  } catch (error) {
    // Without it only the notifications suffer: the app must start anyway.
    console.error(`The shortcut could not be completed. ${String(error)}`);
  }
}
