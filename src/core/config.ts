/** Creation, checks and changes of the saved configuration. */
import { allowsOnePage, catalogEntryFor } from './catalog.js';
import { t } from './i18n.js';
import type { Config, NewService, ProxySettings, Result, Service, Workspace } from './model.js';
import { readFavorites } from './favorites.js';
import { isSiteOf } from './links.js';
import { readOfflineRules } from './offline.js';
import { readMedia } from './permissions.js';
import { toProxyConfig } from './proxy.js';
import { isId, isRecord, isText, readBoolean, readChoice, readMinutes } from './read.js';
import { defaultSettings, parseSettings } from './settings.js';
import { readSplit, withoutMissing } from './split.js';

type Id = () => string;
type Outcome = { config: Config; result: Result };

const COLOR = /^#[0-9a-f]{6}$/i;
const isPatternList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 50 && value.every((item) => isText(item, 300));

/** Values of a new service that the user can change later. */
const SERVICE_DEFAULTS = { notify: true, scheduleId: null, muted: false, homeAfter: 0, forceDark: false, icon: 'site', awakeOnBattery: false, used: false } as const;

/**
 * Sleep of a service at the beginning. It is without messages only when the app
 * knows it: losing a message costs more than some memory.
 */
function sleepDefaults(startUrl: string): Pick<Service, 'messages' | 'hibernateAfter' | 'checkEvery'> {
  const messages = catalogEntryFor(startUrl)?.messages !== false;
  return { messages, hibernateAfter: null, checkEvery: messages ? null : 0 };
}

/** Until version 0.8.3 "never" was what told a chat from the others. */
function readSleep(item: Record<string, unknown>, startUrl: string): Pick<Service, 'messages' | 'hibernateAfter'> {
  const own = typeof item.hibernateAfter === 'number' ? readMinutes(item.hibernateAfter, 0) : null;
  if (typeof item.messages === 'boolean') return { messages: item.messages, hibernateAfter: own };
  if (own === 0) return { messages: true, hibernateAfter: null };
  return { messages: own !== null && sleepDefaults(startUrl).messages, hibernateAfter: own };
}
const SYSTEM_PROXY: ProxySettings = { mode: 'system', address: '', bypass: '' };

function webHost(address: string): string | null {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.host : null;
  } catch {
    return null;
  }
}

/** First-run setup: two workspaces, and the user chooses the services. */
export function defaultConfig(newId: Id): Config {
  const workspace = (name: string, color: string): Workspace =>
    ({ id: newId(), name, color, proxy: { ...SYSTEM_PROXY }, collapsed: false, scheduleId: null, media: [] });
  return {
    version: 1, workspaces: [workspace('Work', '#F4B942'), workspace('Personal', '#7FD0BA')], services: [],
    activeServiceId: null, split: null, favorites: [], offline: [], window: null, settings: defaultSettings(),
  };
}

/** Reads a workspace. A wrong proxy refuses it: it must never mean "no proxy". */
function readWorkspace(item: unknown): Workspace | null {
  if (!isRecord(item) || !isId(item.id) || !isText(item.name, 60)) return null;
  if (typeof item.color !== 'string' || !COLOR.test(item.color)) return null;
  const proxy = isRecord(item.proxy) ? {
    mode: readChoice(item.proxy.mode, ['system', 'direct', 'fixed', 'pac'], 'system'),
    address: String(item.proxy.address ?? ''), bypass: String(item.proxy.bypass ?? ''),
  } : { ...SYSTEM_PROXY };
  return toProxyConfig(proxy) ? { id: item.id, name: item.name, color: item.color, proxy, collapsed: readBoolean(item.collapsed, false), scheduleId: isId(item.scheduleId) ? item.scheduleId : null, media: readMedia(item.media) } : null;
}

/** Reads a service. What came with later versions has a default. */
function readService(item: unknown): Service | null {
  if (!isRecord(item) || !isId(item.id) || !isId(item.workspaceId) || !isText(item.name, 60) || !isText(item.code, 3)) return null;
  if (typeof item.startUrl !== 'string' || !webHost(item.startUrl)) return null;
  if (!isPatternList(item.keep) || !isPatternList(item.auth)) return null;
  const { startUrl, keep } = withNewAddress(item.startUrl, item.keep);
  return {
    id: item.id, name: item.name, code: item.code, workspaceId: item.workspaceId,
    startUrl, keep, auth: item.auth,
    notify: readBoolean(item.notify, true),
    scheduleId: isId(item.scheduleId) ? item.scheduleId : null,
    muted: readBoolean(item.muted, false),
    ...readSleep(item, startUrl),
    // Null is a value here: "as chosen for all services".
    checkEvery: typeof item.checkEvery === 'number' ? readMinutes(item.checkEvery, 0) : item.checkEvery === null ? null : sleepDefaults(startUrl).checkEvery,
    homeAfter: readMinutes(item.homeAfter, 0),
    forceDark: readBoolean(item.forceDark, false),
    icon: readChoice(item.icon, ['site', 'initials', 'own'], 'site'),
    awakeOnBattery: readBoolean(item.awakeOnBattery, false),
    used: readBoolean(item.used, false),
  };
}

/** Sites that moved. Only the address set by the app is changed, not one of the user. */
function withNewAddress(startUrl: string, keep: string[]): { startUrl: string; keep: string[] } {
  if (startUrl !== 'https://teams.microsoft.com/v2/') return { startUrl, keep };
  return { startUrl: 'https://teams.cloud.microsoft/', keep: [...new Set(['teams.cloud.microsoft/*', ...keep])] };
}

/**
 * Brings the sleep of a file of version 0.2 or older to the new defaults.
 *
 * There, "never" was the general default and every service followed it. It is
 * changed only if the user had not chosen something else.
 */
function withSleep(settings: unknown, services: Service[]): { settings: unknown; services: Service[] } {
  if (isRecord(settings) && ('checkEvery' in settings || settings.hibernateAfter !== 0)) return { settings, services };
  return {
    settings: isRecord(settings) ? { ...settings, hibernateAfter: undefined } : settings,
    services: services.map((service) => (service.hibernateAfter === null && !service.messages ? { ...service, ...sleepDefaults(service.startUrl) } : service)),
  };
}

/** Checks data read from disk. Returns null when it cannot be trusted. */
export function parseConfig(data: unknown): Config | null {
  if (!isRecord(data) || data.version !== 1) return null;
  if (!Array.isArray(data.workspaces) || !Array.isArray(data.services)) return null;

  const workspaces = data.workspaces.map(readWorkspace);
  const services = data.services.map(readService);
  if (!workspaces.every((item) => item !== null) || !services.every((item) => item !== null)) return null;
  const all = [...workspaces, ...services].map((item) => item.id);
  if (new Set(all).size !== all.length) return null;
  if (!services.every((service) => workspaces.some((item) => item.id === service.workspaceId))) return null;

  const slept = withSleep(data.settings, services);
  const activeServiceId = services.find((service) => service.id === data.activeServiceId)?.id ?? null;
  return {
    version: 1, workspaces, services: slept.services, activeServiceId,
    split: readSplit(data.split, activeServiceId, services.map((service) => service.id)),
    favorites: readFavorites(data.favorites, services.map((service) => service.id)),
    offline: readOfflineRules(data.offline, services.map((service) => service.id)),
    window: parseWindow(data.window),
    settings: parseSettings(slept.settings),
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

/**
 * Two copies in one workspace share the sign-in: two pages of one account.
 * That is welcome, except where the site itself allows only one.
 */
const hasTwin = (config: Config, workspaceId: string, startUrl: string, exceptId = ''): boolean => allowsOnePage(startUrl)
  && config.services.some((item) => item.id !== exceptId && item.workspaceId === workspaceId && allowsOnePage(item.startUrl));
const twinMessage = (): string => t('WhatsApp allows only one page per account. For a second account, choose another workspace.');

/** Adds a service and makes it the open one. The input is never modified. */
export function addService(config: Config, input: NewService, newId: Id): Outcome {
  const name = input.name.trim();
  if (!isText(name, 60)) return fail(config, t('Enter a name of up to 60 characters.'));
  if (!isText(input.code.trim(), 3)) return fail(config, t('Enter 1 to 3 initials.'));
  if (!webHost(input.startUrl.trim())) return fail(config, t('Enter an address that starts with https://'));
  const workspace = config.workspaces.find((item) => item.id === input.workspaceId);
  if (!workspace) return fail(config, t('Choose a workspace.'));
  if (!isPatternList(input.keep) || input.keep.length === 0 || !isPatternList(input.auth)) {
    return fail(config, t('Enter at least one pattern for the links to keep here.'));
  }

  if (hasTwin(config, workspace.id, input.startUrl.trim())) return fail(config, twinMessage());

  const service: Service = {
    id: newId(), name, code: input.code.trim().toUpperCase(), workspaceId: workspace.id,
    startUrl: input.startUrl.trim(), keep: [...input.keep], auth: [...input.auth], ...SERVICE_DEFAULTS, ...sleepDefaults(input.startUrl.trim()),
  };
  return {
    config: { ...config, services: [...config.services, service], activeServiceId: service.id },
    result: { ok: true },
  };
}

/** Adds several services without opening them. If one is wrong none is added. */
export function addServices(config: Config, inputs: readonly NewService[], newId: Id): Outcome {
  let next = config;
  for (const input of inputs) {
    const { config: added, result } = addService(next, input, newId);
    if (!result.ok) return { config, result };
    next = added;
  }
  return { config: { ...next, activeServiceId: config.activeServiceId }, result: { ok: true } };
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

/** Moves a workspace before another one, or last. Returns the same object when it cannot. */
export function moveWorkspace(config: Config, workspaceId: string, beforeId: string | null): Config {
  const moved = config.workspaces.find((item) => item.id === workspaceId);
  if (!moved || workspaceId === beforeId) return config;
  const rest = config.workspaces.filter((item) => item !== moved);
  if (beforeId === null) return { ...config, workspaces: [...rest, moved] };
  const index = rest.findIndex((item) => item.id === beforeId);
  return index === -1 ? config : { ...config, workspaces: rest.toSpliced(index, 0, moved) };
}

/** Removes a service. Its sign-in stays in the workspace, shared with the others. */
export function removeService(config: Config, serviceId: string): Config {
  const services = config.services.filter((item) => item.id !== serviceId);
  // Added again one day, the site asks again.
  const workspaces = config.workspaces.map((workspace) => ({
    ...workspace, media: workspace.media.filter(({ site }) => services.some((item) => item.workspaceId === workspace.id && isSiteOf(site, item.keep))),
  }));
  return withoutMissing({ ...config, services, workspaces });
}

/** Adds a workspace with a free name and color. */
export function addWorkspace(config: Config, name: string, color: string, newId: Id): Outcome {
  const clean = name.trim();
  if (!isText(clean, 60)) return fail(config, t('Enter a name of up to 60 characters.'));
  if (!COLOR.test(color)) return fail(config, t('Choose a color.'));
  if (config.workspaces.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
    return fail(config, t('A workspace named {name} already exists.', { name: clean }));
  }
  return {
    config: { ...config, workspaces: [...config.workspaces, { id: newId(), name: clean, color, proxy: { ...SYSTEM_PROXY }, collapsed: false, scheduleId: null, media: [] }] },
    result: { ok: true },
  };
}

/** Changes a service. Its id and its workspace cannot change: the sign-in would be lost. */
export function updateService(config: Config, serviceId: string, change: unknown): Outcome {
  const old = config.services.find((item) => item.id === serviceId);
  if (!old || !isRecord(change)) return fail(config, t('The service could not be read.'));
  const merged: Record<string, unknown> = { ...old, ...change, id: old.id, workspaceId: old.workspaceId };
  if (typeof merged.name === 'string') merged.name = merged.name.trim();
  if (typeof merged.code === 'string') merged.code = merged.code.trim().toUpperCase();
  const next = readService(merged);
  if (!next || next.keep.length === 0) return fail(config, t('Check the name, the initials, the address and the patterns.'));
  if (hasTwin(config, old.workspaceId, next.startUrl, old.id)) return fail(config, twinMessage());
  return { config: { ...config, services: config.services.map((item) => (item === old ? next : item)) }, result: { ok: true } };
}

/** Changes a workspace: name, color, proxy, hours, or whether it is folded. */
export function updateWorkspace(config: Config, workspaceId: string, change: unknown): Outcome {
  const old = config.workspaces.find((item) => item.id === workspaceId);
  if (!old || !isRecord(change)) return fail(config, t('The workspace could not be read.'));
  const merged: Record<string, unknown> = { ...old, ...change, id: old.id };
  if (typeof merged.name === 'string') merged.name = merged.name.trim();
  const next = readWorkspace(merged);
  if (!next) return fail(config, t('Check the name, the color and the proxy address. Example: proxy.example.com:8080, without a password.'));
  if (config.workspaces.some((item) => item !== old && item.name.toLowerCase() === next.name.toLowerCase())) {
    return fail(config, t('A workspace named {name} already exists.', { name: next.name }));
  }
  return { config: { ...config, workspaces: config.workspaces.map((item) => (item === old ? next : item)) }, result: { ok: true } };
}

/** Removes a workspace with its services. One must always be left. */
export function removeWorkspace(config: Config, workspaceId: string): Outcome {
  if (config.workspaces.length < 2) return fail(config, t('At least one workspace is needed.'));
  const services = config.services.filter((item) => item.workspaceId !== workspaceId);
  return {
    config: withoutMissing({ ...config, services, workspaces: config.workspaces.filter((item) => item.id !== workspaceId) }),
    result: { ok: true },
  };
}
