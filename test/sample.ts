/** A configuration with some services, for the tests: a new user starts with none. */
import { CATALOG } from '../src/core/catalog.js';
import { addServices, defaultConfig } from '../src/core/config.js';
import type { Config, NewService } from '../src/core/model.js';

export function catalogService(entryName: string, workspaceId: string, name = entryName): NewService {
  const { code, startUrl, keep, auth } = CATALOG.find((item) => item.name === entryName)!;
  return { name, code, workspaceId, startUrl, keep: [...keep], auth: [...auth] };
}

export function sampleConfig(newId: () => string): Config {
  const empty = defaultConfig(newId);
  const [work, personal] = empty.workspaces.map((item) => item.id) as [string, string];
  const { config, result } = addServices(empty, [
    catalogService('WhatsApp', work, 'WhatsApp work'), catalogService('Slack', work), catalogService('Teams', work),
    catalogService('WhatsApp', personal, 'WhatsApp personal'), catalogService('Telegram', personal),
    catalogService('Claude', personal), catalogService('Gemini', personal),
  ], newId);
  if (!result.ok) throw new Error(result.error);
  return config;
}

/** Gives id-1, id-2 and so on, where the app gives random ones. */
export function newIds(): () => string {
  let next = 0;
  return () => `id-${++next}`;
}
