import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup, readBackup } from '../src/core/backup.js';
import { parseConfig, removeService, removeWorkspace } from '../src/core/config.js';
import { hasFavorite, MAX_FAVORITES, moveFavorite, removeFavorite, toggleFavorite } from '../src/core/favorites.js';
import type { Favorite } from '../src/core/model.js';
import { newIds, sampleConfig } from './sample.js';

const start = sampleConfig(newIds());

const id = (name: string): string => start.services.find((item) => item.name === name)!.id;

const one = (name: string): Favorite => ({ left: id(name), right: null });

const pair: Favorite = { left: id('Telegram'), right: id('Claude') };

test('favorites: a service or a pair is added once, moved and removed', () => {
  let config = toggleFavorite(toggleFavorite(start, one('Slack')), pair);
  assert.deepEqual(config.favorites, [one('Slack'), pair]);
  assert.ok(hasFavorite(config, pair) && !hasFavorite(config, { left: pair.right!, right: pair.left }), 'the sides matter');
  config = moveFavorite(config, 1, -1);
  assert.deepEqual(config.favorites, [pair, one('Slack')]);
  for (const [index, by] of [[0, -1], [1, 1], [9, -1]] as const) assert.equal(moveFavorite(config, index, by), config);
  assert.deepEqual(removeFavorite(config, 0).favorites, [one('Slack')]);
  assert.deepEqual(toggleFavorite(config, pair).favorites, [one('Slack')], 'a second time removes it');
});

test('favorites disappear with their services', () => {
  const config = toggleFavorite(toggleFavorite(start, one('Slack')), pair);
  assert.deepEqual(removeService(config, id('Claude')).favorites, [one('Slack')]);
  assert.deepEqual(removeWorkspace(config, start.workspaces[0]!.id).config.favorites, [pair]);
});

test('favorites are saved, and wrong ones are dropped alone', () => {
  const config = toggleFavorite(toggleFavorite(start, one('Slack')), pair);
  assert.deepEqual(parseConfig(JSON.parse(JSON.stringify(config))), config);
  assert.deepEqual(readBackup(createBackup(config))?.favorites, config.favorites);
  const read = (favorites: unknown) => parseConfig(JSON.parse(JSON.stringify({ ...config, favorites })))?.favorites;
  assert.deepEqual(read([{ left: 'gone', right: null }, pair, pair, 7, { left: pair.left, right: pair.left }, { left: pair.left, right: 'gone' }]), [pair]);
  assert.deepEqual(read(undefined), []);
  assert.ok(read(Array.from({ length: 500 }, () => pair))!.length <= MAX_FAVORITES);
});
