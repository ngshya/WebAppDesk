/** The fixed texts of `index.html`, in the language in use. */
import { loadLanguage, locale, t } from '../core/i18n.js';
import type { AppState } from '../core/model.js';
import { drawn } from './context.js';

/** Texts of index.html in English, with their place: a text, or an attribute of an element. */
const fixedTexts: Array<{ english: string; write: (text: string) => void }> = [];
function readFixedTexts(): void {
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) {
    const node = all.currentNode as Text;
    const english = node.data.trim();
    // The spaces around it separate it from the field beside.
    if (english) fixedTexts.push({ english, write: (text) => { node.data = node.data.replace(node.data.trim(), () => text); } });
  }
  for (const name of ['title', 'aria-label', 'placeholder']) {
    for (const element of document.body.querySelectorAll(`[${name}]`)) {
      fixedTexts.push({ english: element.getAttribute(name)!, write: (text) => element.setAttribute(name, text) });
    }
  }
}
// Now, while they are still those of the file.
readFixedTexts();

/** Changes the language of what is already on the page. */
export async function followLanguage(next: AppState['language']): Promise<void> {
  await loadLanguage(next);
  document.documentElement.lang = locale();
  for (const { english, write } of fixedTexts) write(t(english));
  // Everything else is written again, also what has not changed.
  drawn.clear();
}
