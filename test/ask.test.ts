/** A question from Home: who gets it, and where. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { asCode, askTargets, newChatOf, readQuestion } from '../src/core/ask.js';
import type { Service } from '../src/core/model.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

const service = (id: string, startUrl: string, messages = false) => ({ id, startUrl, messages }) as Service;
const all = [service('w', 'https://web.whatsapp.com/', true), service('g', 'https://gemini.google.com/app'), service('t', 'https://chatgpt.com/'), service('c', 'https://claude.ai/new'), service('x', 'https://assistant.example/')];
const targets = (services: Service[], left: string | null = null, right: string | null = null) =>
  askTargets({ services, settings: { ...defaultSettings(), ask: { left, right, send: true } } }).map((item) => item.id);

test('Claude and ChatGPT get the question, unless others are chosen', () => {
  assert.deepEqual(targets(all), ['c', 't']);
  assert.deepEqual(targets(all, null, 'g'), ['c', 'g']);
  assert.deepEqual(targets(all, 't'), ['t', 'c']);
  assert.deepEqual(targets(all, 'x', 'g'), ['x', 'g']);
});

test('a missing choice is found again, the same one is asked once, and people never get a question', () => {
  assert.deepEqual(targets(all, 'gone', 'gone'), ['c', 't']);
  assert.deepEqual(targets(all, 'c', 'c'), ['c']);
  assert.deepEqual(targets(all, 'w', 'w'), ['c', 't']);
  assert.deepEqual([targets(all.slice(0, 2)), targets(all.slice(0, 1))], [['g'], []]);
});

test('each site begins from a new chat, and the question is one line', () => {
  assert.equal(newChatOf(service('c', 'https://claude.ai/recents')), 'https://claude.ai/new');
  assert.equal(newChatOf(all[4]!), 'https://assistant.example/');
  assert.equal(readQuestion('  one\n\u0007 two  '), 'one two');
  assert.deepEqual([readQuestion(' \n'), readQuestion(3), readQuestion('x'.repeat(9_000))!.length], [null, null, 4_000]);
});

test('older settings, and wrong ones, get the default', () => {
  const wanted = { left: null, right: null, send: true };
  assert.deepEqual([parseSettings({}).ask, parseSettings({ ask: { left: '../x', right: 4, send: 'no' } }).ask], [wanted, wanted]);
  assert.deepEqual(parseSettings({ ask: { left: 'a', right: null, send: false } }).ask, { left: 'a', right: null, send: false });
});

test('a question written inside code stays a text, whatever it holds', () => {
  for (const text of ['plain', 'quotes " \' ` ${1 + 1} \\', '</script><script>alert(1)</script>', 'a\u2028b\u2029c', '"; throw 1; "', '日本語 😀']) {
    const code = asCode(text);
    assert.equal(runInNewContext(code), text);
    assert.doesNotMatch(code, /[<>/\u2028\u2029]/);
  }
});
