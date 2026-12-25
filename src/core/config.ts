/** Creation, checks and changes of the saved configuration. */
import { CATALOG } from './catalog.js';
import type { Config, NewService, Result, Service, Workspace } from './model.js';

type Id = () => string;
type Outcome = { config: Config; result: Result };

const COLOR = /^#[0-9a-f]{6}$/i;
/** Ids become part of the name of a session folder: keep them harmless. */
const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isPatternList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 50 && value.every((item) => isText(item, 300));

function webHost(address: string): string | null {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.host : null;
  } catch {
    return null;
  }
}

/** First-run setup: two workspaces, with WhatsApp in both. */
export function defaultConfig(newId: Id): Config {
  const work: Workspace = { id: newId(), name: 'Work', color: '#F4B942' };
  const personal: Workspace = { id: newId(), name: 'Personal', color: '#7FD0BA' };
  const make = (catalogName: string, workspace: Workspace, name = catalogName): Service => {
    const entry = CATALOG.find((item) => item.name === catalogName);
    if (!entry) throw new Error(`Unknown catalog entry: ${catalogName}`);
    return {
      id: newId(), name, code: entry.code, workspaceId: workspace.id,
      startUrl: entry.startUrl, keep: [...entry.keep], auth: [...entry.auth],
    };
  };
  return {
    version: 1,
    workspaces: [work, personal],
    services: [
      make('WhatsApp', work, 'WhatsApp work'), make('Slack', work), make('Teams', work),
      make('WhatsApp', personal, 'WhatsApp personal'), make('Telegram', personal),
      make('Claude', personal), make('Gemini', personal),
    ],
    activeServiceId: null,
    window: null,
  };
}

/** Checks data read from disk. Returns null when it cannot be trusted. */
export function parseConfig(data: unknown): Config | null {
  if (!isRecord(data) || data.version !== 1) return null;
  if (!Array.isArray(data.workspaces) || !Array.isArray(data.services)) return null;

  const ids = new Set<string>();
  const freshId = (value: unknown): value is string => {
    if (typeof value !== 'string' || !SAFE_ID.test(value) || ids.has(value)) return false;
    ids.add(value);
    return true;
  };

  const workspaces: Workspace[] = [];
  for (const item of data.workspaces as unknown[]) {
    if (!isRecord(item) || !freshId(item.id) || !isText(item.name, 60)) return null;
    if (typeof item.color !== 'string' || !COLOR.test(item.color)) return null;
    workspaces.push({ id: item.id, name: item.name, color: item.color });
  }

  const services: Service[] = [];
  for (const item of data.services as unknown[]) {
    if (!isRecord(item) || !freshId(item.id) || !isText(item.name, 60) || !isText(item.code, 3)) return null;
    if (typeof item.startUrl !== 'string' || !webHost(item.startUrl)) return null;
    if (!isPatternList(item.keep) || !isPatternList(item.auth)) return null;
    const { workspaceId } = item;
    if (!workspaces.some((workspace) => workspace.id === workspaceId)) return null;
    services.push({
      id: item.id, name: item.name, code: item.code, workspaceId: workspaceId as string,
      startUrl: item.startUrl, keep: item.keep, auth: item.auth,
    });
  }

  const active = services.find((service) => service.id === data.activeServiceId);
  return {
    version: 1, workspaces, services,
    activeServiceId: active?.id ?? null,
    window: parseWindow(data.window),
  };
}

/** A wrong size is not worth losing the services for: it becomes the default. */
function parseWindow(value: unknown): Config['window'] {
  if (!isRecord(value)) return null;
  const { width, height } = value;
  const sane = (size: unknown): size is number => Number.isInteger(size) && (size as number) >= 400 && (size as number) <= 10_000;
  return sane(width) && sane(height) ? { width, height } : null;
}

/** Checks the shape of a request coming from the interface. */
export function parseNewService(value: unknown): NewService | null {
  if (!isRecord(value)) return null;
  const { name, code, workspaceId, startUrl, keep, auth } = value;
  const isList = (list: unknown): list is string[] => Array.isArray(list) && list.every((item) => typeof item === 'string');
  if (typeof name !== 'string' || typeof code !== 'string' || typeof workspaceId !== 'string') return null;
  if (typeof startUrl !== 'string' || !isList(keep) || !isList(auth)) return null;
  // Rebuilt field by field, so nothing unexpected reaches the saved file.
  return { name, code, workspaceId, startUrl, keep: [...keep], auth: [...auth] };
}

const fail = (config: Config, error: string): Outcome => ({ config, result: { ok: false, error } });

/** Adds a service and makes it the open one. The input is never modified. */
export function addService(config: Config, input: NewService, newId: Id): Outcome {
  const name = input.name.trim();
  if (!isText(name, 60)) return fail(config, 'Enter a name of up to 60 characters.');
  if (!isText(input.code.trim(), 3)) return fail(config, 'Enter 1 to 3 initials.');
  const host = webHost(input.startUrl.trim());
  if (!host) return fail(config, 'Enter an address that starts with https://');
  const workspace = config.workspaces.find((item) => item.id === input.workspaceId);
  if (!workspace) return fail(config, 'Choose a workspace.');
  if (!isPatternList(input.keep) || input.keep.length === 0 || !isPatternList(input.auth)) {
    return fail(config, 'Enter at least one pattern for the links to keep here.');
  }

  // Two copies in one workspace share cookies, so they would be the same account.
  const twin = config.services.find(
    (item) => item.workspaceId === workspace.id && webHost(item.startUrl) === host,
  );
  if (twin) {
    return fail(config, `${twin.name} already uses this site in ${workspace.name}. For a second account, choose another workspace.`);
  }

  const service: Service = {
    id: newId(), name, code: input.code.trim().toUpperCase(), workspaceId: workspace.id,
    startUrl: input.startUrl.trim(), keep: [...input.keep], auth: [...input.auth],
  };
  return {
    config: { ...config, services: [...config.services, service], activeServiceId: service.id },
    result: { ok: true },
  };
}

/**
 * Moves a service before another one of the same workspace.
 *
 * @param beforeId The service that will follow it, or null for the last place.
 * @returns The same object when the move is not allowed.
 */
export function moveService(config: Config, serviceId: string, beforeId: string | null): Config {
  const moved = config.services.find((item) => item.id === serviceId);
  if (!moved || serviceId === beforeId) return config;
  const rest = config.services.filter((item) => item.id !== serviceId);
  if (beforeId === null) return { ...config, services: [...rest, moved] };
  const index = rest.findIndex((item) => item.id === beforeId);
  if (rest[index]?.workspaceId !== moved.workspaceId) return config;
  return { ...config, services: rest.toSpliced(index, 0, moved) };
}

/** Removes a service. Its sign-in stays in the workspace, shared with the others. */
export function removeService(config: Config, serviceId: string): Config {
  return {
    ...config,
    services: config.services.filter((item) => item.id !== serviceId),
    activeServiceId: config.activeServiceId === serviceId ? null : config.activeServiceId,
  };
}

/** Adds a workspace with a free name and color. */
export function addWorkspace(config: Config, name: string, color: string, newId: Id): Outcome {
  const clean = name.trim();
  if (!isText(clean, 60)) return fail(config, 'Enter a name of up to 60 characters.');
  if (!COLOR.test(color)) return fail(config, 'Choose a color.');
  if (config.workspaces.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
    return fail(config, `A workspace named ${clean} already exists.`);
  }
  return {
    config: { ...config, workspaces: [...config.workspaces, { id: newId(), name: clean, color }] },
    result: { ok: true },
  };
}
