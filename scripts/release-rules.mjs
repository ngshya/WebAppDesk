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

/** @returns What is missing before this version can be released. Empty is good. */
export function checkRelease({ version, tags, changelog }) {
  if (!numbers(version)) return [`"${version}" is not a version number like 1.2.3.`];
  const problems = [];
  const newest = newestVersion(tags);
  if (newest && compareVersions(version, newest) <= 0) problems.push(`The version must be higher than ${newest}, the last one released. Now it is ${version}.`);
  const section = readSection(changelog, version);
  if (!section) problems.push(`CHANGELOG.md has no section "## [${version}] - YYYY-MM-DD".`);
  else if (!/ - \d{4}-\d{2}-\d{2}$/.test(section.title)) problems.push(`The section of ${version} in CHANGELOG.md needs its date: "## [${version}] - YYYY-MM-DD".`);
  else if (!section.text) problems.push(`The section of ${version} in CHANGELOG.md is empty.`);
  return problems;
}
