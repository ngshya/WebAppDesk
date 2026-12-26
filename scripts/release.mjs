/**
 * Helps to make a release. Used by GitHub, and by hand before a pull request.
 *
 *   node scripts/release.mjs check   says what is missing, and fails if something is
 *   node scripts/release.mjs notes   prints the page of the present version
 *   node scripts/release.mjs files <folder>   fails if a file of the release is missing
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { checkFiles, checkRelease, releaseNotes } from './release-rules.mjs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const { version, repository } = JSON.parse(read('package.json'));
const changelog = read('CHANGELOG.md');

if (process.argv[2] === 'notes') {
  console.log(releaseNotes({ version, changelog, repository: repository.replace('github:', '') }));
} else if (process.argv[2] === 'check') {
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const problems = checkRelease({ version, tags, changelog });
  // The two files say the version twice: `npm version` keeps them in step.
  if (JSON.parse(read('package-lock.json')).version !== version) problems.push('package-lock.json has another version. Use `npm version`, not an editor.');
  for (const problem of problems) console.error(`- ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`Version ${version} is ready to be released.`);
} else if (process.argv[2] === 'files' && process.argv[3]) {
  const problems = checkFiles(version, readdirSync(process.argv[3]));
  for (const problem of problems) console.error(`- ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`All the files of version ${version} are there.`);
} else {
  console.error('Use: node scripts/release.mjs check | notes | files <folder>');
  process.exit(1);
}
