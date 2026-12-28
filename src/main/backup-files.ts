/** Asks where to save a backup, and which one to use. */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { dialog, type BrowserWindow } from 'electron';
import { createBackup, readBackup } from '../core/backup.js';
import { t } from '../core/i18n.js';
import type { Config, Result } from '../core/model.js';

export async function saveBackup(window: BrowserWindow, config: Config): Promise<Result> {
  const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: 'webappdesk-backup.json', filters: [{ name: t('Backup'), extensions: ['json'] }] });
  if (canceled || !filePath) return { ok: true };
  try {
    await writeFile(filePath, createBackup(config), { mode: 0o600 });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `${t('The backup was not saved.')} ${String(error)}` };
  }
}

/** @returns The settings that the user accepted, or how it ended without them. */
export async function chooseBackup(window: BrowserWindow): Promise<Result | { config: Config }> {
  const { canceled, filePaths: [path] } = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: t('Backup'), extensions: ['json'] }] });
  if (canceled || !path) return { ok: true };
  // A real backup is a few kilobytes.
  const text = await stat(path).then((info) => (info.size < 5_000_000 ? readFile(path, 'utf8') : ''), () => '');
  const config = readBackup(text);
  if (!config) return { ok: false, error: t('This file is not a valid WebAppDesk backup. Nothing was changed.') };
  const { response } = await dialog.showMessageBox(window, {
    type: 'question', message: t('Replace the current settings?'),
    detail: t('The backup has {workspaces} workspaces and {services} services. Workspaces that are not in it are deleted, with their sign-ins.', { workspaces: config.workspaces.length, services: config.services.length }),
    buttons: [t('Replace'), t('Cancel')], defaultId: 1, cancelId: 1,
  });
  return response === 0 ? { config } : { ok: true };
}
