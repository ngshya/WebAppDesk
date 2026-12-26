/**
 * Languages of the interface, for the app and for its page.
 *
 * The English text is the key: the code stays readable, and what is missing in
 * a language appears in English. Each language is one file, `lang-xx.ts`, read
 * only when it is chosen.
 */

/** Name of each language in the language itself: who looks for it may not read the present one. */
export const LANGUAGES = {
  en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', zh: '简体中文',
} as const;
export type Language = keyof typeof LANGUAGES;
export type Dictionary = Readonly<Record<string, string>>;

export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(LANGUAGES, value);

let present: Language = 'en';
let words: Dictionary = {};

export const language = (): Language => present;
/** For dates and lists. English keeps the day before the month. */
export const locale = (): string => ({ en: 'en-GB', zh: 'zh-CN' } as Partial<Record<Language, string>>)[present] ?? present;

/** @returns The language to use: the one chosen, or the first of the computer that the app knows. */
export function resolveLanguage(choice: Language | 'system', computer: readonly string[]): Language {
  if (choice !== 'system') return choice;
  // `it-IT` is Italian. Traditional Chinese is another way of writing: those who read it get the next one.
  const known = computer.filter((tag) => !/^zh-(hant|tw|hk|mo)/i.test(tag)).map((tag) => tag.split('-')[0]!.toLowerCase());
  return known.find(isLanguage) ?? 'en';
}

/** Reads a language and puts it in use. */
export async function loadLanguage(next: Language): Promise<void> {
  // The name of the file comes from the fixed list above, never from outside.
  const read = next === 'en' ? {} : (await import(`./lang-${next}.js`) as { default: Dictionary }).default;
  present = next;
  words = read;
}

/**
 * Translates a text of the app. Never give it a name or a text of the user.
 *
 * @param values What takes the place of `{name}` in the text.
 */
export function t(text: string, values: Readonly<Record<string, string | number>> = {}): string {
  // In one pass: a name that contains `{count}` stays as it is.
  return (words[text] ?? text).replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? String(values[name]) : whole));
}

/** Marks a text that is translated later, where it is shown. The test of the languages looks for it. */
export const mark = <T extends string>(text: T): T => text;
