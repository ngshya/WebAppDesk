/**
 * A small browser inside the app, to look at a site before it is saved for
 * offline reading: the user answers its questions about privacy, or signs in,
 * and the copies are then made in the same session.
 *
 * Its page is as untrusted as the others, and may ask even less: no
 * permissions, downloads or windows of its own (see `markQuiet`).
 */
import { WebContentsView, type Session, type WebContents } from 'electron';
import { t } from '../core/i18n.js';
import type { BrowserState } from '../core/model.js';
import { markQuiet } from './offline-camera.js';

const isWeb = (url: string): boolean => /^https?:\/\//i.test(url);
/** The request was replaced by another one: not an error. */
const ABORTED = -3;

export class MiniBrowser {
  readonly view: WebContentsView;
  readonly contents: WebContents;
  #error: string | null = null;
  #url = '';

  constructor(session: Session, onChange: () => void) {
    this.view = new WebContentsView({
      webPreferences: { session, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, safeDialogs: true, spellcheck: false },
    });
    this.view.setBackgroundColor('#ffffff');
    const contents = this.contents = this.view.webContents;
    markQuiet(contents);
    // There is one page: what asks for a new window opens here.
    contents.setWindowOpenHandler(({ url }) => {
      if (isWeb(url)) this.open(url);
      return { action: 'deny' };
    });
    const guard = (event: { preventDefault: () => void; url: string }): void => { if (!isWeb(event.url)) event.preventDefault(); };
    contents.on('will-navigate', guard);
    contents.on('will-redirect', guard);
    // Here "prevent" means: ignore the refusal of the page to go away.
    contents.on('will-prevent-unload', (event) => event.preventDefault());
    contents.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      this.#error = null;
      this.#url = details.url;
      onChange();
    });
    const follow = (): void => { this.#url = contents.getURL() || this.#url; onChange(); };
    contents.on('did-navigate', follow);
    contents.on('did-navigate-in-page', follow);
    contents.on('page-title-updated', onChange);
    contents.on('did-start-loading', onChange);
    contents.on('did-stop-loading', onChange);
    contents.on('did-fail-load', (_event, code, name, url, isMainFrame) => {
      if (!isMainFrame || code === ABORTED) return;
      this.#url = url;
      this.#error = t('The page could not be opened ({reason}).', { reason: name || String(code) });
      onChange();
    });
    contents.on('render-process-gone', () => { this.#error = t('The page has stopped. Reload it.'); onChange(); });
  }

  get state(): BrowserState {
    const { contents } = this;
    if (contents.isDestroyed()) return EMPTY;
    return {
      url: this.#url, title: contents.getTitle().slice(0, 300), loading: contents.isLoadingMainFrame(), error: this.#error,
      canGoBack: contents.navigationHistory.canGoBack(), canGoForward: contents.navigationHistory.canGoForward(),
    };
  }

  open(url: string): void {
    // The failure is already reported by `did-fail-load`.
    this.contents.loadURL(url).catch(() => undefined);
  }

  go(where: 'back' | 'forward' | 'reload'): void {
    const { navigationHistory } = this.contents;
    if (where === 'back' && navigationHistory.canGoBack()) navigationHistory.goBack();
    else if (where === 'forward' && navigationHistory.canGoForward()) navigationHistory.goForward();
    else if (where === 'reload') { if (this.#error) this.open(this.#url); else this.contents.reload(); }
  }

  close(): void {
    if (!this.contents.isDestroyed()) this.contents.close();
  }
}

/** Open, with no page yet. */
export const EMPTY: BrowserState = { url: '', title: '', loading: false, error: null, canGoBack: false, canGoForward: false };
