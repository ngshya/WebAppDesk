/**
 * Helps to make a release. Used by GitHub, and by hand before a pull request.
 *
 *   node scripts/release.mjs check   says what is missing, and fails if something is
 *   node scripts/release.mjs notes   prints the notes of the present version
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { changelogSection, checkRelease } from './release-rules.mjs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const { version } = JSON.parse(read('package.json'));
const changelog = read('CHANGELOG.md');

if (process.argv[2] === 'notes') {
  console.log(changelogSection(changelog, version) ?? '');
} else if (process.argv[2] === 'check') {
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const problems = checkRelease({ version, tags, changelog });
  // The two files say the version twice: `npm version` keeps them in step.
  if (JSON.parse(read('package-lock.json')).version !== version) problems.push('package-lock.json has another version. Use `npm version`, not an editor.');
  for (const problem of problems) console.error(`- ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`Version ${version} is ready to be released.`);
} else {
  console.error('Use: node scripts/release.mjs check | notes');
  process.exit(1);
}
