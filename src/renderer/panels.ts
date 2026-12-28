/** Offline reading and the small browser, as the rest of the interface sees them. */
import { setUpBrowser } from './browser.js';
import { desk, state } from './context.js';
import { keepPanelWhile } from './dialogs.js';
import { openCopies } from './offline-copies.js';
import { openForm } from './offline-form.js';
import { drawOffline, openNewest, runRule, section } from './offline-place.js';
import { isReading } from './offline-reader.js';

export const offline = { get isReading() { return isReading(); }, draw: drawOffline, openForm, openCopies, section, run: runRule, openNewest };
keepPanelWhile(isReading);
export const browser = setUpBrowser(desk, () => state, (page) => offline.openForm({ serviceId: '', url: page.url, name: (page.title || new URL(page.url).hostname).slice(0, 100) }));
