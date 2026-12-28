/** Search of words in the page in use. */
import type { FoundInPageResult, WebContents } from 'electron';
import type { AppState } from '../core/model.js';

export class Finder {
  state: AppState['find'] = null;
  #text = '';
  #isRepeated = false;

  constructor(private readonly onChange: () => void) {}

  find(contents: WebContents, words: string, forward: boolean): void {
    this.state ??= { matches: 0, current: 0 };
    if (words !== this.#text) this.#isRepeated = false;
    this.#text = words;
    contents.findInPage(words, { forward, findNext: true });
  }

  stop(contents: WebContents | undefined): void {
    if (!this.state) return;
    this.state = null;
    this.#text = '';
    contents?.stopFindInPage('keepSelection');
    this.onChange();
  }

  /** The answer of a page. */
  found(contents: WebContents, result: FoundInPageResult): void {
    if (!this.state) return;
    // The first search in a new page can end before its text is ready:
    // nothing found is believed only the second time.
    if (result.finalUpdate && result.matches === 0 && !this.#isRepeated) {
      this.#isRepeated = true;
      setTimeout(() => { if (this.state && !contents.isDestroyed()) contents.findInPage(this.#text, { findNext: true }); }, 150);
      return;
    }
    this.state = { matches: result.matches, current: result.activeMatchOrdinal };
    this.onChange();
  }
}
