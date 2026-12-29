/** Rules of the releases, without touching files or the network. */

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const numbers = (version) => VERSION.exec(version)?.slice(1).map(Number) ?? null;

/** @returns A positive number when `a` is higher than `b`. */
export function compareVersions(a, b) {
  const [first, second] = [numbers(a), numbers(b)];
  return first[0] - second[0] || first[1] - second[1] || first[2] - second[2];
}

/** Highest version among the tags. Those that are not `vX.Y.Z` are ignored. */
export function newestVersion(tags) {
  return tags.map((tag) => tag.replace(/^v/, '')).filter((version) => numbers(version)).sort(compareVersions).at(-1) ?? null;
}

/** Lines of the changelog from the title of a version to the next title. */
function readSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start === -1) return null;
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  const end = length === -1 ? lines.length : start + 1 + length;
  return { title: lines[start], text: lines.slice(start + 1, end).join('\n').trim() };
}

/** @returns The notes of a version, or null when it is not in the changelog. */
export const changelogSection = (changelog, version) => readSection(changelog, version)?.text ?? null;

/** @returns The date of a version as `YYYY-MM-DD`, or null when the changelog has none. */
export const releaseDate = (changelog, version) => / - (\d{4}-\d{2}-\d{2})$/.exec(readSection(changelog, version)?.title ?? '')?.[1] ?? null;

/** @returns What is missing before this version can be released. Empty is good. */
export function checkRelease({ version, tags, changelog }) {
  if (!numbers(version)) return [`"${version}" is not a version number like 1.2.3.`];
  const problems = [];
  const newest = newestVersion(tags);
  if (newest && compareVersions(version, newest) <= 0) problems.push(`The version must be higher than ${newest}, the last one released. Now it is ${version}.`);
  const section = readSection(changelog, version);
  if (!section) problems.push(`CHANGELOG.md has no section "## [${version}] - YYYY-MM-DD".`);
  else if (!releaseDate(changelog, version)) problems.push(`The section of ${version} in CHANGELOG.md needs its date: "## [${version}] - YYYY-MM-DD".`);
  else if (!section.text) problems.push(`The section of ${version} in CHANGELOG.md is empty.`);
  return problems;
}

/**
 * Files of a release that people install, by system. The packages, the updates
 * and the page of the release all take the names from here.
 */
export function releaseFiles(version) {
  return [
    { file: `WebAppDesk-${version}-windows-x64-setup.exe`, system: 'Windows 10 and 11' },
    { file: `WebAppDesk-${version}-mac-arm64.dmg`, system: 'Mac with Apple chip (M1 or later)' },
    { file: `WebAppDesk-${version}-mac-x64.dmg`, system: 'Mac with Intel processor' },
    { file: `webappdesk_${version}_amd64.deb`, system: 'Linux Mint, Ubuntu, Debian' },
    { file: `WebAppDesk-${version}-mac-arm64.zip`, system: 'Used by `npm run update` on a Mac with Apple chip' },
    { file: `WebAppDesk-${version}-mac-x64.zip`, system: 'Used by `npm run update` on a Mac with Intel processor' },
  ];
}

/** @returns The file that `npm run update` installs on this computer, or null when there is none. */
export function updateFile(version, platform, arch) {
  if (platform === 'darwin' && ['arm64', 'x64'].includes(arch)) return `WebAppDesk-${version}-mac-${arch}.zip`;
  if (platform === 'linux' && arch === 'x64') return `webappdesk_${version}_amd64.deb`;
  // Windows on ARM runs programs made for x64.
  if (platform === 'win32' && ['arm64', 'x64'].includes(arch)) return `WebAppDesk-${version}-windows-x64-setup.exe`;
  return null;
}

/** @returns What is wrong with the files built for a release. Empty is good. */
export function checkFiles(version, present) {
  const wanted = releaseFiles(version).map((item) => item.file);
  return [
    ...wanted.filter((file) => !present.includes(file)).map((file) => `${file} is missing.`),
    ...present.filter((file) => !wanted.includes(file)).map((file) => `${file} does not belong to this release.`),
  ];
}

/**
 * Finds the checks of the pull request whose files can be published as they are.
 *
 * Anybody can propose a change from a copy of the repository, and its checks
 * can keep files with any name. So only a branch of this repository counts, and
 * only for the very commit that was merged.
 *
 * @returns The number of the run, or null when everything must be built again.
 */
export function checkedRun(runs, { repository, head }) {
  return runs.find((run) => run.event === 'pull_request' && run.conclusion === 'success' && run.head_sha === head
    && run.path === '.github/workflows/ci.yml' && run.head_repository?.full_name?.toLowerCase() === repository.toLowerCase())?.id ?? null;
}

/**
 * GitHub has few Macs, and cancels a job that has waited 15 minutes for one.
 *
 * @returns Whether this is the only reason why the checks failed: the job of the
 * Mac never had a machine. Anything that really ran and failed is left to a person.
 */
export function lacksMac(jobs) {
  const bad = jobs.filter((job) => !['success', 'skipped'].includes(job.conclusion));
  const isWaiting = (job) => job.name === 'macOS package' && job.conclusion === 'cancelled' && !job.runner_id;
  // "macOS" only repeats the result of the package.
  return bad.some(isWaiting) && bad.every((job) => isWaiting(job) || job.name === 'macOS');
}

/** @returns Whether these are the files of all the systems, made from this very content. */
export function hasPackages(artifacts, tree) {
  const present = artifacts.filter((item) => !item.expired && item.name.startsWith('package-')).map((item) => item.name).sort();
  return present.join() === ['linux', 'mac', 'windows'].map((system) => `package-${system}-${tree}`).join();
}

/** Text of the page of a release: what is new, and which file to take. */
export function releaseNotes({ version, changelog, repository }) {
  const rows = releaseFiles(version).map(({ file, system }) => `| ${system} | \`${file}\` |`);
  return `${changelogSection(changelog, version) ?? ''}

## Which file

| For | File |
|---|---|
${rows.join('\n')}

The app is not signed by Apple or Microsoft: the first time, the system asks for one more step.
See [how to install it](https://github.com/${repository}/blob/v${version}/docs/INSTALL.md).
`;
}

/** @returns One line for each finding of a CodeQL report, with its place. */
export function findingsOf(sarif) {
  return JSON.parse(sarif).runs.flatMap((run) => (run.results ?? []).map((result) => {
    const place = result.locations?.[0]?.physicalLocation;
    return `${place?.artifactLocation?.uri ?? 'unknown file'}:${place?.region?.startLine ?? 1} ${result.ruleId}: ${result.message.text}`;
  }));
}
