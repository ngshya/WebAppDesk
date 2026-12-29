/** Backup of the choices of the user: no sign-ins, messages, PIN or passwords. */
import { parseConfig } from './config.js';
import type { Config } from './model.js';

const KIND = 'webappdesk-backup';

/** Microphone and camera are allowed on this computer, by its user: never by a file. */
const withoutMedia = (config: Config): Config => ({ ...config, workspaces: config.workspaces.map((item) => ({ ...item, media: [] })) });

export function createBackup(config: Config): string {
  // The size of this window means nothing on another computer.
  return `${JSON.stringify({ kind: KIND, config: { ...withoutMedia(config), window: null, activeServiceId: null } }, null, 2)}\n`;
}

/** @returns The configuration, or null when the file is not a valid backup. */
export function readBackup(text: string): Config | null {
  try {
    const data: unknown = JSON.parse(text);
    if (typeof data !== 'object' || data === null || !('kind' in data) || data.kind !== KIND || !('config' in data)) return null;
    const config = parseConfig(data.config);
    return config && withoutMedia(config);
  } catch {
    return null;
  }
}
