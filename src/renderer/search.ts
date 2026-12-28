/** The bar over the answers to a question, and its button beside Home. The pages are under it, placed by the window. */
import { locale, t } from '../core/i18n.js';
import { desk, state, whenChanged } from './context.js';
import { button, find, make } from './dom.js';

const section = find('#search');
const tab = find('#search-tab');
tab.addEventListener('click', () => void desk.searchGo('show'));
find('#search-close').addEventListener('click', () => {
  // What it says is about a question that is no longer there.
  find('#notice').hidden = true;
  void desk.searchGo('close');
});

export function drawSearch(): void {
  const { search } = state;
  const isShown = Boolean(search?.isShown);
  document.body.toggleAttribute('data-searching', isShown);
  section.hidden = !isShown;
  tab.hidden = !search;
  if (!search) return;
  tab.setAttribute('aria-current', String(isShown));
  tab.title = search.question;
  find('span', tab).textContent = search.question;
  tab.setAttribute('aria-label', t('Answers to: {question}', { question: search.question }));
  find('#search-names').textContent = new Intl.ListFormat(locale()).format(search.pages.map((page) => page.name));
  find('#search-question').textContent = search.question;
  // Seen only where a page could not be opened: otherwise the page is above.
  whenChanged('search-pages', search.pages.map(({ name, error }) => [name, error]), () => {
    find('#search-pages').replaceChildren(...search.pages.map(({ name, error }, index) => {
      const pane = make('div', 'message');
      if (error) pane.append(make('h1', '', t('{name} is not available', { name })), make('p', '', error), button(t('Try again'), () => desk.searchGo('reload', index)));
      return pane;
    }));
  });
}
