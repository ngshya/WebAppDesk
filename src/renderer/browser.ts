/** The bar of the small browser where a site is looked at before it is saved. The page itself is under it, placed by the window. */
import { typedAddress } from '../core/offline.js';
import { t } from '../core/i18n.js';
import { BROWSER_BAR_HEIGHT } from '../core/layout.js';
import type { AppState, BrowserState, DeskApi } from '../core/model.js';
import { find } from './dom.js';

export function setUpBrowser(desk: DeskApi, state: () => AppState, save: (page: BrowserState) => void): { draw: () => void } {
  const section = find('#browser');
  const address = find<HTMLInputElement>('#browser-address');
  const message = find('#browser-message');
  document.documentElement.style.setProperty('--browser-bar', `${BROWSER_BAR_HEIGHT}px`);
  /** What was written is not an address. */
  let isWrong = false;

  find<HTMLFormElement>('#browser-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const url = typedAddress(address.value);
    isWrong = url === null;
    if (url) { address.blur(); void desk.browse(url); }
    draw();
  });
  // With the first click the whole address is ready to be replaced.
  address.addEventListener('focus', () => address.select());
  address.addEventListener('blur', () => draw());
  for (const where of ['back', 'forward', 'reload', 'close'] as const) find(`#browser-${where}`).addEventListener('click', () => void desk.browserGo(where));
  find('#browser-reset').addEventListener('click', () => void desk.resetBrowser());
  find('#browser-save').addEventListener('click', () => { const page = state().browser; if (page?.url) save(page); });

  function draw(): void {
    const page = state().browser;
    const wasHidden = section.hidden;
    section.hidden = !page;
    document.body.toggleAttribute('data-browsing', Boolean(page));
    if (!page) { isWrong = false; return; }
    if (document.activeElement !== address) address.value = page.url;
    if (wasHidden) {
      address.value = page.url;
      if (!page.url) address.focus();
    }
    find<HTMLButtonElement>('#browser-back').disabled = !page.canGoBack;
    find<HTMLButtonElement>('#browser-forward').disabled = !page.canGoForward;
    find<HTMLButtonElement>('#browser-reload').disabled = !page.url;
    find<HTMLButtonElement>('#browser-save').disabled = !page.url || page.error !== null;
    section.toggleAttribute('data-loading', page.loading);
    message.classList.toggle('error', isWrong || page.error !== null);
    message.textContent = isWrong ? t('Write an address, for example www.example.com')
      : page.error ?? (page.url ? '' : t('Write the address of a site. Answer its questions about privacy, or sign in: the copies are made with the same answers. Nothing is shared with the workspaces.'));
  }
  return { draw };
}
