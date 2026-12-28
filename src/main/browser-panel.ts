/** The place of the small browser in the window: closed, open without a page, or with one. */
import { dialog, type BrowserWindow, type Session, type WebContents } from 'electron';
import { t } from '../core/i18n.js';
import { BROWSER_BAR_HEIGHT, type Bounds } from '../core/layout.js';
import type { BrowserState } from '../core/model.js';
import { typedAddress } from '../core/offline.js';
import { EMPTY, MiniBrowser } from './mini-browser.js';

interface Hooks {
  /** Its session is its own: what is signed in there has nothing to do with the workspaces. */
  session: () => Promise<Session>;
  /** Deletes that session. */
  clear: () => Promise<void>;
  isCovered: () => boolean;
  onPage: (contents: WebContents) => void;
  /** Something changed on the screen. */
  onChange: () => void;
}

export class BrowserPanel {
  #page: MiniBrowser | 'empty' | null = null;

  constructor(private readonly window: BrowserWindow, private readonly hooks: Hooks) {}

  get isOpen(): boolean { return this.#page !== null; }
  get state(): BrowserState | null { return this.#page === 'empty' ? EMPTY : this.#page?.state ?? null; }

  /** Opens an address. An empty one opens the panel, without a page. */
  async open(address: unknown): Promise<void> {
    if (typeof address !== 'string' || this.hooks.isCovered()) return;
    const url = typedAddress(address);
    if (!url) {
      if (address === '' && !this.#page) { this.#page = 'empty'; this.hooks.onChange(); }
      return;
    }
    if (this.#page instanceof MiniBrowser) return this.#page.open(url);
    this.#page = 'empty';
    this.hooks.onChange();
    const session = await this.hooks.session();
    // Closed, or replaced by another request, in the meantime.
    if (this.#page !== 'empty' || this.hooks.isCovered() || this.window.isDestroyed()) return;
    const page = this.#page = new MiniBrowser(session, () => this.hooks.onChange());
    this.hooks.onPage(page.contents);
    this.window.contentView.addChildView(page.view);
    page.open(url);
    this.hooks.onChange();
  }

  /** Asks, then makes the small browser as new. The page that is open is opened again. */
  async reset(): Promise<void> {
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: t('Reset the small browser?'),
      detail: t('Its cookies, sign-ins, answers about privacy and cache are deleted. The workspaces and the offline copies stay.'),
      buttons: [t('Reset'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return;
    const url = this.#page instanceof MiniBrowser ? this.#page.state.url : null;
    this.close();
    await this.hooks.clear();
    if (url) await this.open(url);
  }

  go(where: unknown): void {
    if (where === 'close') this.close();
    else if (this.#page instanceof MiniBrowser && (where === 'back' || where === 'forward' || where === 'reload')) this.#page.go(where);
  }

  focus(): void {
    if (this.#page instanceof MiniBrowser) this.#page.contents.focus();
  }

  /** Puts the page under the bar with its address. */
  place(area: Bounds, isVisible: boolean): void {
    if (!(this.#page instanceof MiniBrowser)) return;
    this.#page.view.setBounds({ ...area, y: area.y + BROWSER_BAR_HEIGHT, height: Math.max(0, area.height - BROWSER_BAR_HEIGHT) });
    // Under it there is the reason, when it could not be opened.
    this.#page.view.setVisible(isVisible && this.#page.state.error === null);
  }

  close(): void {
    const old = this.#page;
    if (!old) return;
    this.#page = null;
    if (old instanceof MiniBrowser) {
      if (!this.window.isDestroyed()) this.window.contentView.removeChildView(old.view);
      old.close();
    }
    this.hooks.onChange();
  }
}
