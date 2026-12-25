/** Reads and writes the configuration file. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { defaultConfig, parseConfig } from './config.js';
import type { Config } from './model.js';

/**
 * Loads the configuration, or creates the first one.
 *
 * A damaged file is set aside with a new name instead of being overwritten.
 */
export function loadConfig(path: string, newId: () => string, now: () => number = Date.now): Config {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    // Only a missing file means "first run". Any other problem must be seen.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return defaultConfig(newId);
  }
  try {
    const config = parseConfig(JSON.parse(text));
    if (config) return config;
  } catch {
    // Not JSON: handled below, like any other damaged file.
  }
  renameSync(path, `${path}.damaged-${now()}`);
  return defaultConfig(newId);
}

/** Saves through a temporary file, so a crash never leaves half a file. */
export function saveConfig(path: string, config: Config): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, path);
}
