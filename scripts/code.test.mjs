/** Mistakes already made once, that neither the compiler nor `npm run lint` finds. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SOURCE = fileURLToPath(new URL('../src', import.meta.url));
const files = readdirSync(SOURCE, { recursive: true }).filter((name) => /\.c?ts$/.test(name)).map((name) => ({ name: name.replaceAll('\\', '/'), text: readFileSync(join(SOURCE, name), 'utf8') }));

test('nothing is added with `+= await`: the old value is read before the wait, so what others add meanwhile is lost', () => {
  assert.deepEqual(files.filter(({ text }) => /[-+*/|&?]= await\b/.test(text)).map(({ name }) => name), []);
});

test('the rules do not know Electron, and the interface does not know the main process', () => {
  const wrong = files.filter(({ name, text }) => (name.startsWith('core/') && /from '(electron|\.\.\/(main|renderer)\/)/.test(text)) || (name.startsWith('renderer/') && /from '(electron|node:|\.\.\/main\/)/.test(text)));
  assert.deepEqual(wrong.map(({ name }) => name), []);
});

test('the tests of a rule are where one looks for them: in the file with the name of its module', () => {
  const names = (folder, end) => readdirSync(new URL(`../${folder}`, import.meta.url)).filter((name) => name.endsWith(end)).map((name) => name.slice(0, -end.length));
  const modules = names('src/core', '.ts');
  assert.deepEqual(names('test', '.test.ts').filter((name) => !modules.includes(name)), []);
});
