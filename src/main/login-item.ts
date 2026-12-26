/** Starts the app when the user logs in. The system keeps this choice, not the app. */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { app } from 'electron';
import { t } from '../core/i18n.js';
import { autostartEntry } from '../core/login-item.js';
import type { Result } from '../core/model.js';

const linuxFile = (): string => join(app.getPath('appData'), 'autostart', 'webappdesk.desktop');

/** @returns Null when the app is not installed: the system would start Electron alone. */
export function readOpenAtLogin(): boolean | null {
  if (!app.isPackaged) return null;
  return process.platform === 'linux' ? existsSync(linuxFile()) : app.getLoginItemSettings().openAtLogin;
}

export function setOpenAtLogin(on: boolean): Result {
  if (!app.isPackaged) return { ok: false, error: t('Install the app first.') };
  try {
    if (process.platform === 'linux') {
      const file = linuxFile();
      mkdirSync(dirname(file), { recursive: true });
      if (on) writeFileSync(file, autostartEntry(process.execPath));
      else rmSync(file, { force: true });
    } else {
      app.setLoginItemSettings({ openAtLogin: on });
    }
  } catch (error) {
    return { ok: false, error: `${t('This could not be changed.')} ${String(error)}` };
  }
  // Asked again: the system can refuse without an error.
  if (readOpenAtLogin() === on) return { ok: true };
  return { ok: false, error: process.platform === 'darwin' ? t('macOS did not accept it. Add WebAppDesk in System Settings, General, Login Items.') : t('The system did not accept it.') };
}
