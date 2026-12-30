/**
 * Writes the question of the user in the page of a service, and sends it.
 *
 * It uses the keyboard of Electron and pretends nothing: no invented pauses, no
 * movements of the mouse. When the page shows something else than an empty box,
 * for example a sign-in, a warning or a check that asks whether you are human,
 * it stops and leaves the page to the user.
 */
import { asCode } from '../core/ask.js';
import { matchesAny } from '../core/links.js';
import type { ServiceView } from './service-view.js';

/** For the page to load and to show its box. */
const LIMIT_MS = 25_000;
const STEP_MS = 300;
/** A page that goes on loading is stopped after this time: until the end of it Electron lets nobody look inside. */
const LOADING_MS = 10_000;
/** Steps with something in the box before giving up: some pages put a sentence there for a moment. */
const BUSY_STEPS = 10;

/** The text is written again when it did not arrive: a page can draw its box anew in the meantime. */
const TRIES = 3;
const STEPS_FOR_A_TRY = 5;

/** Why a question is not in the page. `done` when it is. */
export type Outcome = 'done' | 'page' | 'window' | 'box' | 'text' | 'write';

/**
 * What the page shows: the box to write in, which is the one with the cursor or
 * the widest, and its text. The hint of an empty box is no text, also where the
 * site writes it as if it were.
 */
const LOOK = `
  const seen = (item) => item.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && item.getBoundingClientRect().width > 0;
  const boxes = [...document.querySelectorAll('textarea, [contenteditable]')]
    .filter((item) => seen(item) && (item.isContentEditable || (item.tagName === 'TEXTAREA' && !item.disabled && !item.readOnly)))
    .filter((item) => !item.parentElement?.isContentEditable);
  const box = boxes.find((item) => item.contains(document.activeElement)) ?? boxes.sort((a, b) => b.clientWidth - a.clientWidth)[0];
  const plain = (value) => (value ?? '').replace(/[\\u200B\\uFEFF]/g, '').replace(/\\s+/g, ' ').trim();
  const hints = box ? [box, ...box.querySelectorAll('[data-placeholder]')].flatMap((item) => ['placeholder', 'aria-placeholder', 'data-placeholder'].map((name) => plain(item.getAttribute(name)))) : [];
  const written = box ? plain(box.tagName === 'TEXTAREA' ? box.value : box.innerText) : '';
  const text = box?.tagName !== 'TEXTAREA' && hints.includes(written) ? '' : written;
  // A warning or a question of the site: the user must see it first.
  const hasWindow = [...document.querySelectorAll('dialog[open], [aria-modal=true]')].some((item) => seen(item) && !item.contains(box ?? null));`;
const PREPARE = `(() => { ${LOOK}
  if (hasWindow) return 'window';
  if (!box) return 'box';
  if (text) return 'text';
  box.focus();
  return box.contains(document.activeElement) ? 'ready' : 'box';
})()`;

/**
 * Asked just before Return: remembers whether the key reaches the box. A page can
 * draw its box anew in that very moment, and the key would be lost in silence.
 * The place where it arrives tells it, not the text: a site that takes the
 * question empties the box at once.
 */
const listen = (question: string): string => `(() => { ${LOOK}
  const isThere = !hasWindow && box?.contains(document.activeElement) && text === ${asCode(question)};
  if (!isThere) return false;
  globalThis.returnArrived = null;
  globalThis.addEventListener('keydown', (event) => {
    globalThis.returnArrived = box.contains(event.target) || (() => { ${LOOK} return Boolean(box?.contains(event.target)) && text === ${asCode(question)}; })();
  }, { capture: true, once: true });
  return true;
})()`;
const ARRIVED = 'globalThis.returnArrived';

const pause = (): Promise<void> => new Promise((done) => setTimeout(done, STEP_MS));

/** The keyboard belongs to one page at a time: the others wait for their turn. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(work);
  turn = mine.catch(() => undefined);
  return mine;
}

/**
 * @param mayGoOn Asked before each step: the user may have closed the page, covered the window or cut the network.
 * @returns Whether the question is in the page, and sent if it had to be, or why not.
 */
export async function askPage(page: ServiceView, question: string, send: boolean, mayGoOn: () => boolean): Promise<Outcome> {
  const { contents } = page;
  // The page has just been made, and is on its way there.
  const site = new URL(page.status.url).origin;
  const deadline = Date.now() + LIMIT_MS;
  const patience = Date.now() + LOADING_MS;
  const canGoOn = (): boolean => mayGoOn() && !contents.isDestroyed();
  /** Pages of the service, or of the site of the new chat: a sign-in elsewhere has boxes too. */
  const isAtHome = (): boolean => {
    const url = contents.getURL();
    return page.status.error === null && URL.canParse(url) && (new URL(url).origin === site || matchesAny(url, page.service.keep));
  };
  const look = async (): Promise<unknown> => {
    if (!canGoOn() || !isAtHome()) return 'page';
    if (page.status.loading) {
      if (Date.now() > patience) contents.stop();
      return 'page';
    }
    return await page.runBeside(PREPARE) ?? 'page';
  };

  // Twice in a row: a page that has just appeared often draws its box again.
  let last: unknown = 'page';
  for (let ready = 0, busy = 0; ready < 2;) {
    last = await look();
    ready = last === 'ready' ? ready + 1 : 0;
    busy = last === 'text' ? busy + 1 : 0;
    if (!canGoOn() || busy > BUSY_STEPS || (ready === 0 && Date.now() > deadline)) return last === 'ready' ? 'page' : last as Outcome;
    await pause();
  }
  return inTurn(async () => {
    for (let tries = 0; tries < TRIES; tries += 1) {
      // Only an empty box: what came late is never doubled.
      last = await look();
      if (last !== 'ready') return last as Outcome;
      // Behind another page it would take the keyboard from it.
      if (page.view.getVisible()) contents.focus();
      await contents.insertText(question);
      for (let steps = 0; steps < STEPS_FOR_A_TRY; steps += 1) {
        await pause();
        if (!canGoOn() || !isAtHome()) return 'page';
        // If it is not there whole, nothing is sent.
        if (await page.runBeside(listen(question)) !== true) continue;
        if (!send) return 'done';
        if (!canGoOn() || !isAtHome()) return 'page';
        for (const type of ['keyDown', 'char', 'keyUp'] as const) contents.sendInputEvent({ type, keyCode: 'Return' });
        await pause();
        // Only when it surely went elsewhere: without an answer, as when the page has moved on, a second one could send it twice.
        if (!canGoOn() || await page.runBeside(ARRIVED) !== false) return 'done';
        break;
      }
    }
    return 'write';
  });
}
