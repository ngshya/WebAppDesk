/** Rules of the releases: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changelogSection, checkFiles, checkRelease, newestVersion, releaseFiles, releaseNotes, updateFile } from './release-rules.mjs';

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

test('each system updates with a file that is in the release', () => {
  const files = releaseFiles('1.2.3').map((item) => item.file);
  for (const [platform, arch] of [['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64'], ['win32', 'x64'], ['win32', 'arm64']]) {
    assert.ok(files.includes(updateFile('1.2.3', platform, arch)), `${platform} ${arch}`);
  }
  assert.equal(updateFile('1.2.3', 'linux', 'arm64'), null, 'not built');
  assert.equal(updateFile('1.2.3', 'freebsd', 'x64'), null);
});

test('a release with a missing or a foreign file is refused', () => {
  const files = releaseFiles('1.2.3').map((item) => item.file);
  assert.deepEqual(checkFiles('1.2.3', files), []);
  assert.match(checkFiles('1.2.3', files.slice(1))[0], /setup\.exe is missing/);
  assert.match(checkFiles('1.2.3', [...files, 'WebAppDesk-1.2.2-mac-x64.dmg'])[0], /does not belong/);
});

test('the page of a release has the news, the files and the instructions', () => {
  const notes = releaseNotes({ version: '1.10.0', changelog, repository: 'owner/name' });
  assert.match(notes, /^### Added\n- Something new\./);
  for (const { file } of releaseFiles('1.10.0')) assert.ok(notes.includes(file), file);
  assert.ok(notes.includes('https://github.com/owner/name/blob/v1.10.0/docs/INSTALL.md'));
});
