/** Writes what CodeQL found, for the check of `develop`, and fails if there is anything. */
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findingsOf } from './release-rules.mjs';

const folder = process.argv[2];
const files = readdirSync(folder).filter((name) => name.endsWith('.sarif'));
// Without a report nothing was looked at: that must not pass for "nothing found".
if (files.length === 0) throw new Error(`No report in ${folder}.`);
const found = files.flatMap((name) => findingsOf(readFileSync(join(folder, name), 'utf8')));
const text = found.length === 0 ? 'Nothing found.' : found.map((line) => `- ${line}`).join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
if (found.length > 0) process.exitCode = 1;
