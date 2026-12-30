/**
 * A question written on Home, which goes to two services side by side.
 *
 * It is the question of the user, asked with a click and once: nothing here
 * repeats it, reads the answers, or hides from the sites that the app wrote it.
 */
import type { Config, Service } from './model.js';

/** Where each known site begins a new chat, in the order in which they are proposed. */
const NEW_CHAT: ReadonlyArray<[host: string, address: string]> = [
  ['claude.ai', 'https://claude.ai/new'],
  ['chatgpt.com', 'https://chatgpt.com/'],
  ['gemini.google.com', 'https://gemini.google.com/app'],
  ['www.perplexity.ai', 'https://www.perplexity.ai/'],
];
const MAX_LENGTH = 4_000;

const hostOf = (service: Service): string => (URL.canParse(service.startUrl) ? new URL(service.startUrl).hostname : '');

/** A site not known here begins from its start page. */
export const newChatOf = (service: Service): string => NEW_CHAT.find(([host]) => host === hostOf(service))?.[1] ?? service.startUrl;

/** In a chat with people, a question written by mistake would reach somebody. */
export const canBeAsked = (service: Service): boolean => !service.messages;

/** @returns The question in one line, or null when there is nothing to ask. */
export function readQuestion(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return value.replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, MAX_LENGTH) || null;
}

/** The services that get the question, from left to right: two, one or none. Those not chosen are found among the known sites. */
export function askTargets(config: Pick<Config, 'services' | 'settings'>): Service[] {
  const usable = config.services.filter(canBeAsked);
  const { left, right } = config.settings.ask;
  const chosen = [left, right].map((id) => usable.find((item) => item.id === id));
  const free = NEW_CHAT.flatMap(([host]) => usable.find((item) => hostOf(item) === host) ?? []).filter((item) => !chosen.includes(item));
  const targets = chosen.flatMap((item) => item ?? free.shift() ?? []);
  return targets.filter((item, index) => targets.indexOf(item) === index);
}

/**
 * Writes a text as a constant inside code that runs in a page.
 *
 * JSON alone is right for our use. Without the signs that can end a script or a
 * line, the text stays only a text wherever that code is put one day.
 */
export const asCode = (text: string): string =>
  JSON.stringify(text).replace(/[<>/\u2028\u2029]/g, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`);
