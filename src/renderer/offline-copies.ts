/** The list of the copies, with their updates and the search. */
import { locale, t } from '../core/i18n.js';
import type { OfflineRule } from '../core/offline.js';
import { desk, state } from './context.js';
import { openDialog } from './dialogs.js';
import { button, find, make } from './dom.js';
import { add, onRuleAdded, openForm } from './offline-form.js';
import { openInReader, show } from './offline-reader.js';
import { levelsOf, space, statusOf, whenSaved } from './offline-text.js';

const search = find<HTMLInputElement>('#copies-search');
let searched = 0;

/** The bar of the update of this rule, if there is one. */
export function progressBar(rule: OfflineRule): HTMLElement[] {
  const { run } = state.offline;
  if (run?.ruleId !== rule.id) return [];
  const bar = make('progress');
  bar.value = run.share;
  bar.setAttribute('aria-label', t('Pages saved'));
  const levels = levelsOf(rule);
  return levels ? [bar, make('div', 'hint levels', levels)] : [bar];
}

export const updateButton = (rule: OfflineRule): HTMLButtonElement => {
  const { run } = state.offline;
  if (run?.ruleId !== rule.id) {
    const update = button(t('Update now'), () => desk.updateOffline(rule.id));
    update.disabled = state.config.settings.networkOff;
    return update;
  }
  return run.waiting ? button(t('Go on now'), () => desk.updateOffline(rule.id)) : button(t('Stop'), () => desk.stopOffline());
};

function ruleBox(rule: OfflineRule): HTMLElement {
  const editions = state.offline.editions[rule.id] ?? [];
  const service = state.config.services.find((item) => item.id === rule.serviceId);
  return make('section', 'box',
    make('div', 'line', make('strong', 'text', rule.name), make('span', 'hint', service?.name ?? ''),
      updateButton(rule), button(t('Change'), () => openForm(rule)), button(t('Remove'), () => desk.removeOfflineRule(rule.id))),
    make('div', 'hint', statusOf(rule)), ...progressBar(rule),
    ...editions.map((edition) => make('div', 'item',
      make('div', 'text', whenSaved(edition.at), make('div', 'hint', [edition.pages === 1 ? t('1 page') : t('{count} pages', { count: edition.pages }),
        ...edition.levels.map((count, level) => count > 0 && (level === 0 ? t('First page') : t('Level {level}: {count}', { level, count }))),
        !edition.complete && t('Not whole'), edition.pinned > 0 && t('{count} kept', { count: edition.pinned })].filter(Boolean).join(' | '))),
      button(t('Read'), () => show({ ruleId: rule.id, editionId: edition.id, url: null, top: 0 })),
      button(t('Delete'), () => desk.removeEdition(rule.id, edition.id)))));
}

function drawCopies(): void {
  const { offline } = state.config;
  find('#copies-space').textContent = t('{size} in use', { size: space(state.offline.bytes) });
  // What is being saved comes first.
  const running = state.offline.run?.ruleId;
  find('#copies-list').replaceChildren(...[...offline].sort((a, b) => Number(b.id === running) - Number(a.id === running)).map(ruleBox));
  if (offline.length === 0) find('#copies-list').append(make('p', 'hint', t('Open a site, then choose "Save for offline reading" in its menu.')));
}

export function openCopies(): void {
  search.value = '';
  find('#copies-found').replaceChildren();
  drawCopies();
  openDialog('#copies-dialog');
}

search.addEventListener('input', () => {
  const mine = searched += 1;
  const words = search.value;
  // A moment after the last letter: every page is read.
  setTimeout(() => {
    if (mine !== searched) return;
    void desk.searchOffline(words).then((matches) => {
      if (mine !== searched) return;
      const list = find('#copies-found');
      list.replaceChildren(...matches.map((match) => {
        const line = button('', () => openInReader({ ruleId: match.ruleId, editionId: match.editionId, url: match.url, top: 0 }, words), 'read');
        line.append(make('span', ''), make('span', '', make('strong', '', match.title), make('div', 'hint', match.text)));
        return line;
      }));
      if (matches.length === 0 && words.trim().length > 1) list.append(make('p', 'hint', t('Nothing found.')));
    });
  }, 250);
});
find('#copies-empty').addEventListener('click', () => void desk.emptyOffline());
find('#home-copies').addEventListener('click', openCopies);
find('#copies-add').addEventListener('click', add);
onRuleAdded(openCopies);

let copiesKey = '';
/** Follows a new state, while the list is open. */
export function drawOpenCopies(): void {
  if (!find<HTMLDialogElement>('#copies-dialog').open) return;
  const { config, offline } = state;
  const key = JSON.stringify([config.offline, offline, locale(), config.services.map((item) => [item.id, item.name])]);
  if (key === copiesKey) return;
  copiesKey = key;
  drawCopies();
}
