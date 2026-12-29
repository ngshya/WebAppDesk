/** Rules of the releases: written before the code they check. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { changelogSection, checkedRun, checkFiles, checkRelease, hasPackages, lacksMac, newestVersion, releaseDate, releaseFiles, releaseNotes, updateFile, findingsOf } from './release-rules.mjs';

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

test('the date of a version comes from its title', () => {
  assert.equal(releaseDate(changelog, '1.10.0'), '2027-01-02');
  assert.equal(releaseDate(changelog, '1.11.0'), null);
  assert.equal(releaseDate('## [1.10.0] - soon', '1.10.0'), null);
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

test('files already checked are taken only from this repository, for the commit that was merged', () => {
  const good = { id: 7, event: 'pull_request', conclusion: 'success', head_sha: 'abc', path: '.github/workflows/ci.yml', head_repository: { full_name: 'Me/App' } };
  const where = { repository: 'me/app', head: 'abc' };
  assert.equal(checkedRun([good], where), 7);
  assert.equal(checkedRun([], where), null);
  for (const other of [{ head_repository: { full_name: 'stranger/App' } }, { head_repository: null }, { head_sha: 'abd' }, { conclusion: 'failure' },
    { conclusion: null }, { event: 'push' }, { path: '.github/workflows/other.yml' }]) assert.equal(checkedRun([{ ...good, ...other }], where), null, JSON.stringify(other));
});

test('files are published again only when they are all there, and made from the same content', () => {
  const files = ['windows', 'linux', 'mac'].map((system) => ({ name: `package-${system}-t1`, expired: false }));
  assert.equal(hasPackages([...files, { name: 'log', expired: false }], 't1'), true);
  assert.equal(hasPackages(files, 't2'), false, 'main has something else');
  assert.equal(hasPackages(files.slice(1), 't1'), false);
  assert.equal(hasPackages([{ ...files[0], expired: true }, ...files.slice(1)], 't1'), false);
  assert.equal(hasPackages([...files, { name: 'package-extra', expired: false }], 't1'), false, 'it would be published too');
});

test('the checks are run again only when the Mac never came', () => {
  const never = { name: 'macOS package', conclusion: 'cancelled', runner_id: 0 };
  const jobs = [{ name: 'Linux', conclusion: 'success', runner_id: 1 }, never, { name: 'macOS', conclusion: 'failure', runner_id: 2 }];
  assert.equal(lacksMac(jobs), true);
  assert.equal(lacksMac([]), false);
  assert.equal(lacksMac([jobs[0]]), false, 'all is well');
  assert.equal(lacksMac([...jobs, { name: 'Windows', conclusion: 'failure', runner_id: 3 }]), false, 'something else failed');
  assert.equal(lacksMac([jobs[0], { ...never, runner_id: 4 }, jobs[2]]), false, 'stopped while it ran');
  assert.equal(lacksMac([jobs[0], { ...never, conclusion: 'failure', runner_id: 4 }, jobs[2]]), false, 'a test failed on the Mac');
});

test('the checks run every file of the app tests, once', () => {
  const files = readdirSync(new URL('../test/e2e', import.meta.url)).filter((name) => name.endsWith('.e2e.ts')).map((name) => name.slice(0, -'.e2e.ts'.length));
  const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
  const listed = [...workflow('ci.yml').matchAll(/part: \d+, files: ([a-z ]+?) \}/g)].flatMap((match) => match[1].split(' '));
  assert.deepEqual(listed.sort(), files.sort());
  for (const name of ['macos-app.yml', 'windows-app.yml']) assert.match(workflow(name), /npm run test:e2e$/m, `${name} runs them all`);
});

test('the findings of a security scan are written with their place', () => {
  const result = { ruleId: 'js/example', message: { text: 'Not safe' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/a.ts' }, region: { startLine: 7 } } }] };
  assert.deepEqual(findingsOf(JSON.stringify({ runs: [{ results: [result] }, {}] })), ['src/a.ts:7 js/example: Not safe']);
  assert.deepEqual(findingsOf(JSON.stringify({ runs: [{ results: [{ ruleId: 'x', message: { text: 'y' } }] }] })), ['unknown file:1 x: y']);
});
