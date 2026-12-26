// Copies the static files of the interface next to the compiled code.
import { cp } from 'node:fs/promises';

for (const file of ['index.html', 'style.css']) {
  await cp(`src/renderer/${file}`, `dist/src/renderer/${file}`);
}
