/** The languages: every text of the app is in each of them, and nothing else. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { CATALOG } from '../src/core/catalog.js';
import { language, LANGUAGES, loadLanguage, resolveLanguage, t, type Dictionary, type Language } from '../src/core/i18n.js';
import { PALETTES } from '../src/core/palettes.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

after(() => loadLanguage('en'));

/** The same in every language. */
const NAMES = new Set(['WebAppDesk', 'PIN', 'https://']);

/** Texts between tags and in the attributes that are read by people. */
function textsOfPage(): string[] {
  const body = readFileSync('src/renderer/index.html', 'utf8').split('</head>')[1]!;
  // Each part after the first begins with a comment.
  const html = body.split('<!--').map((part, index) => (index === 0 ? part : part.slice(part.indexOf('-->') + 3))).join('\n');
  return [
    ...html.split(/<[^>]*>|\n/).map((line) => line.trim()),
    ...[...html.matchAll(/\b(?:title|aria-label|placeholder)="([^"]*)"/g)].map((match) => match[1]!),
  ].filter((text) => text && !NAMES.has(text));
}

/** Texts given to `t` or `mark` anywhere in the code. */
function textsOfCode(): string[] {
  const files = ['core', 'main', 'renderer'].flatMap((folder) => readdirSync(join('src', folder)).filter((name) => name.endsWith('.ts')).map((name) => join('src', folder, name)));
  return files.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/\b(?:t|mark)\('((?:[^'\\\n]|\\.)*)'/g)].map((match) => match[1]!.replace(/\\(.)/g, '$1')));
}

const texts = new Set([...textsOfPage(), ...textsOfCode(), ...CATALOG.flatMap((entry) => [entry.category, ...(entry.note ? [entry.note] : [])]), ...Object.values(PALETTES).map((palette) => palette.name)]);
if (process.env.LIST_TEXTS) console.error([...texts].join('\n'));
const fields = (text: string): string => [...text.matchAll(/\{\w+\}/g)].map((match) => match[0]).sort().join(' ');

for (const code of Object.keys(LANGUAGES).filter((item) => item !== 'en')) {
  test(`${code}: every text is translated, with the same fields`, async () => {
    const { default: words } = await import(`../src/core/lang-${code}.js`) as { default: Dictionary };
    assert.deepEqual([...texts].filter((text) => !words[text]?.trim()), [], 'missing');
    assert.deepEqual(Object.keys(words).filter((text) => !texts.has(text)), [], 'no longer used');
    assert.deepEqual(Object.entries(words).filter(([text, translated]) => fields(text) !== fields(translated)), [], 'other fields');
  });
}

test('the language of the computer is used when it is known, otherwise the next one, or English', () => {
  assert.equal(resolveLanguage('system', ['it-IT', 'en-US']), 'it');
  assert.equal(resolveLanguage('system', ['sv-SE', 'fr-CA', 'en']), 'fr');
  assert.equal(resolveLanguage('system', ['zh-Hans-CN']), 'zh');
  assert.equal(resolveLanguage('system', ['zh-Hant-TW', 'en-US']), 'en', 'another way of writing');
  assert.equal(resolveLanguage('system', ['constructor', 'sv']), 'en');
  assert.equal(resolveLanguage('system', []), 'en');
  assert.equal(resolveLanguage('de', ['it-IT']), 'de', 'a choice counts more');
});

test('settings of older versions follow the computer, and an unknown language does too', () => {
  const { language: _, ...old } = defaultSettings();
  assert.equal(parseSettings(old).language, 'system');
  assert.equal(parseSettings({ ...old, language: 'xx' }).language, 'system');
  assert.equal(parseSettings({ ...old, language: 'it' }).language, 'it');
});

test('a text is translated, and names are never touched', async () => {
  await loadLanguage('it');
  assert.equal(language(), 'it');
  assert.equal(t('Cancel'), 'Annulla');
  assert.equal(t('Edit {name}', { name: '{count} $& Cancel' }), 'Modifica {count} $& Cancel');
  assert.equal(t('Not in any list'), 'Not in any list');
  await loadLanguage('en' satisfies Language);
  assert.equal(t('Edit {name}', { name: 'Mail' }), 'Edit Mail');
});
