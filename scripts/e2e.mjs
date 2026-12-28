/**
 * Runs the tests of the real app, one file after the other: they share the
 * screen and the keyboard. `npm run test:e2e -- offline sleep` runs only two.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('../dist/test/e2e/', import.meta.url));
const all = readdirSync(folder).filter((name) => name.endsWith('.e2e.js')).map((name) => name.slice(0, -'.e2e.js'.length));
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !all.includes(name));
if (unknown.length) {
  console.error(`There is no ${unknown.join(', ')}. The files are: ${all.join(', ')}.`);
  process.exit(1);
}
const files = (wanted.length ? wanted : all).map((name) => `${folder}${name}.e2e.js`);
process.exit(spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], { stdio: 'inherit' }).status ?? 1);
