// Copies the static files of the interface next to the compiled code, and writes the date of this version.
import { cp, readFile, writeFile } from 'node:fs/promises';
import { releaseDate } from './release-rules.mjs';

for (const file of ['index.html', 'style.css']) {
  await cp(`src/renderer/${file}`, `dist/src/renderer/${file}`);
}

// The changelog is not in the packages: the app finds here the only thing that it needs from it.
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
await writeFile('dist/src/main/release.json', `${JSON.stringify({ date: releaseDate(await readFile('CHANGELOG.md', 'utf8'), version) })}\n`);
