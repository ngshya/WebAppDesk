/** Rules of the releases: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changelogSection, checkRelease, newestVersion } from './release-rules.mjs';

const changelog = `# Changelog

## [Unreleased]

## [1.10.0] - 2027-01-02

### Added
- Something new.

## [1.9.0] - 2027-01-01

- Older.
`;

test('the section of a version is found, without the others', () => {
  assert.equal(changelogSection(changelog, '1.10.0'), '### Added\n- Something new.');
  assert.equal(changelogSection(changelog, '1.9.0'), '- Older.');
  assert.equal(changelogSection(changelog, '1.1.0'), null, 'a dot is a dot, and a part of a number is not enough');
});

test('versions are compared as numbers, and other tags are ignored', () => {
  assert.equal(newestVersion(['v1.9.0', 'v1.10.0', 'v0.99.99', 'nightly', 'v2.0.0-beta']), '1.10.0');
  assert.equal(newestVersion([]), null);
});

test('a release needs a higher version and its own notes', () => {
  assert.deepEqual(checkRelease({ version: '1.10.0', tags: ['v1.9.0'], changelog }), []);
  assert.match(checkRelease({ version: '1.9.0', tags: ['v1.9.0'], changelog })[0], /higher/);
  assert.match(checkRelease({ version: '1.9.0', tags: ['v1.10.0'], changelog })[0], /higher/);
  assert.match(checkRelease({ version: '1.11.0', tags: [], changelog })[0], /CHANGELOG/);
  assert.match(checkRelease({ version: '1.11', tags: [], changelog })[0], /number/);
  assert.match(checkRelease({ version: '1.10.0', tags: [], changelog: '## [1.10.0] - soon\n\n- x' })[0], /date/);
  assert.match(checkRelease({ version: '1.10.0', tags: [], changelog: '## [1.10.0] - 2027-01-02\n\n## [1.9.0] - 2027-01-01' })[0], /empty/);
});
