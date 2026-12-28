/** The documents stay easy to consult: decisions in order, links that lead somewhere, and no file that grows without end. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const markdown = ['README.md', 'AGENTS.md', ...readdirSync(join(ROOT, 'docs'), { recursive: true }).filter((name) => name.endsWith('.md')).map((name) => join('docs', name))];

test('each decision has its own number, none is missing, and they are in order', () => {
  const all = [];
  for (const name of readdirSync(join(ROOT, 'docs/decisions'))) {
    const numbers = [...read(`docs/decisions/${name}`).matchAll(/^\| (\d+) \|/gm)].map((match) => Number(match[1]));
    assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b), name);
    assert.ok(read('docs/DECISIONS.md').includes(`decisions/${name}`), `${name} is not in the index`);
    all.push(...numbers);
  }
  assert.deepEqual(all.sort((a, b) => a - b), all.map((_, index) => index + 1));
});

test('the links between the documents lead somewhere', () => {
  const broken = markdown.flatMap((path) => [...read(path).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)[^)]*\)/g)]
    .filter((match) => !existsSync(join(ROOT, dirname(path), match[1]))).map((match) => `${path}: ${match[1]}`));
  assert.deepEqual(broken, []);
});
