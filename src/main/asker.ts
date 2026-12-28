/**
 * Writes the question of the user in the page of a service, and sends it.
 *
 * It uses the keyboard of Electron and pretends nothing: no invented pauses, no
 * movements of the mouse. When the page shows something else than an empty box,
 * for example a sign-in, a warning or a check that asks whether you are human,
 * it stops and leaves the page to the user.
 */
import { matchesAny } from '../core/links.js';
import type { ServiceView } from './service-view.js';

/** For the page to load and to show its box. */
const LIMIT_MS = 25_000;
const STEP_MS = 300;
/** Steps with something in the box before giving up: some pages put a sentence there for a moment. */
const BUSY_STEPS = 10;

/** The box to write in: the one with the cursor, or the widest. */
const FIND = `const boxes = [...document.querySelectorAll('textarea, [contenteditable]')]
    .filter((box) => box.checkVisibility() && (box.isContentEditable || (box.tagName === 'TEXTAREA' && !box.disabled && !box.readOnly)));
  const box = boxes.find((item) => item === document.activeElement) ?? boxes.sort((a, b) => b.clientWidth - a.clientWidth)[0];
  const text = box && (box.tagName === 'TEXTAREA' ? box.value : box.innerText).replace(/\\s+/g, ' ').trim();`;
/** Nothing is written under a warning or a question of the site: the user must see it first. */
const HAS_QUESTION = `[...document.querySelectorAll('dialog[open], [aria-modal=true]')].some((item) => item.checkVisibility())`;
const FOCUS_EMPTY = `(() => { ${FIND} if (!box || ${HAS_QUESTION}) return 'none'; if (text) return 'busy'; box.focus(); return document.activeElement === box ? 'ready' : 'none'; })()`;
const readBox = `(() => { ${FIND} return document.activeElement === box && !${HAS_QUESTION} ? text : ''; })()`;

const pause = (): Promise<void> => new Promise((done) => setTimeout(done, STEP_MS));

/**
 * @param mayGoOn Asked before each step: the user may have closed the page, covered the window or cut the network.
 * @returns Whether the question is in the page, and sent if it had to be.
 */
export async function askPage(page: ServiceView, address: string, question: string, send: boolean, mayGoOn: () => boolean): Promise<boolean> {
  const { contents } = page;
  const deadline = Date.now() + LIMIT_MS;
  const isInPlace = (): boolean => mayGoOn() && !contents.isDestroyed() && Date.now() < deadline;
  /** Its own pages only: a sign-in has boxes too. */
  const isAtHome = (): boolean => page.status.error === null && matchesAny(contents.getURL(), page.service.keep);
  await page.goTo(address, LIMIT_MS);

  // Twice in a row: a page that has just appeared often draws its box again.
  for (let seen = 0, busy = 0; seen < 2;) {
    if (!isInPlace()) return false;
    const box = !page.status.loading && isAtHome() ? await page.runBeside(FOCUS_EMPTY) : 'none';
    seen = box === 'ready' ? seen + 1 : 0;
    busy = box === 'busy' ? busy + 1 : 0;
    if (busy > BUSY_STEPS) return false;
    await pause();
  }
  if (!isInPlace() || !isAtHome() || await page.runBeside(FOCUS_EMPTY) !== 'ready') return false;
  await contents.insertText(question);
  // The site needs a moment to take it. If it is not there whole, nothing is sent.
  do {
    await pause();
    if (!isInPlace()) return false;
  } while (await page.runBeside(readBox) !== question);
  if (!send) return true;
  if (!isInPlace() || !isAtHome()) return false;
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  contents.sendInputEvent({ type: 'char', keyCode: 'Return' });
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
  return true;
}
