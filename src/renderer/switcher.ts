/** The box that finds a service while the user writes, or takes a question for two of them. */
import { askTargets, canBeAsked, readQuestion } from '../core/ask.js';
import { hasFavorite } from '../core/favorites.js';
import { locale, t } from '../core/i18n.js';
import { isOnScreen } from '../core/split.js';
import { activeService, code, desk, icon, services, state, workspaceOf } from './context.js';
import { openDialog } from './dialogs.js';
import { choice, find, make } from './dom.js';
import { close as closeReader } from './offline-reader.js';

/** What the choice is for: to open it, to put it beside the service in use, to keep it on Home, or only to write a question. */
type Purpose = 'open' | 'beside' | 'favorite' | 'ask';
let dialogPurpose: Purpose = 'open';

/** Whether there is somebody to ask. */
export const canAsk = (): boolean => !state.config.settings.networkOff && askTargets(state.config).length > 0;
const isAsking = (purpose: Purpose): boolean => (purpose === 'open' || purpose === 'ask') && canAsk();
export const askLabel = (): string => t('Ask {names}', { names: new Intl.ListFormat(locale()).format(askTargets(state.config).map((service) => service.name)) });

/** What went wrong is shown in the bar of the window: the pages cover the rest. */
async function ask(question: string): Promise<void> {
  const notice = find('#notice');
  notice.hidden = true;
  // It would stay above the two pages.
  closeReader();
  const result = await desk.ask(question);
  if (result.ok || !result.error) return;
  notice.textContent = notice.title = result.error;
  notice.hidden = false;
}
find('#notice').addEventListener('click', () => { find('#notice').hidden = true; });

/** A field and the list under it. The same one works in the dialog and on Home. */
interface Box { text: HTMLInputElement; list: HTMLElement; purpose: () => Purpose; choice: number; close: () => void }

function draw(box: Box): void {
  const { text: field, list } = box;
  const purpose = box.purpose();
  const words = field.value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = purpose === 'ask' ? [] : services().filter((service) => {
    if (purpose === 'beside' && isOnScreen(state.config, service.id)) return false;
    if (purpose === 'favorite' && hasFavorite(state.config, { left: service.id, right: null })) return false;
    const text = `${service.name} ${workspaceOf(service)?.name ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const options = found.map((service) => ({
    row: make('div', '', code(service), make('span', '', service.name), make('span', 'hint', workspaceOf(service)?.name ?? '')),
    run: (): unknown => desk[({ open: 'select', ask: 'select', beside: 'openBeside', favorite: 'addFavorite' } as const)[purpose]](service.id),
  }));
  const question = isAsking(purpose) ? readQuestion(field.value) : null;
  // Last: who writes the name of a service wants to open it.
  if (question) options.push({ row: make('div', '', icon('send'), make('span', '', askLabel()), make('span', 'hint question', question)), run: () => ask(question) });
  box.choice = Math.max(0, Math.min(box.choice, options.length - 1));
  const idOf = (index: number): string => `${list.id}-${index}`;
  list.replaceChildren(...options.map(({ row: option, run }, index) => {
    option.id = idOf(index);
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(index === box.choice));
    option.addEventListener('click', () => {
      box.close();
      void run();
    });
    return option;
  }));
  field.setAttribute('aria-activedescendant', options.length ? idOf(box.choice) : '');
  list.children[box.choice]?.scrollIntoView({ block: 'nearest' });
}

function listen(box: Box, show: () => void): void {
  box.text.addEventListener('input', () => { box.choice = 0; show(); });
  box.text.addEventListener('keydown', (event) => {
    // In Chinese or Japanese these keys choose the characters, which are not written yet.
    if (event.isComposing) return;
    if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    // Also for Enter: once the panel is closed, the same key would press the
    // button that opened it.
    event.preventDefault();
    // Hidden, the list may be old: the first key only shows it.
    if (box.list.hidden) return show();
    if (event.key === 'Enter') return (box.list.children[box.choice] as HTMLElement | undefined)?.click();
    box.choice += event.key === 'ArrowDown' ? 1 : -1;
    show();
  });
}

/** In the dialog, over any page. */
const dialogBox: Box = { text: find('#switch-text'), list: find('#switch-list'), purpose: () => dialogPurpose, choice: 0, close: () => find<HTMLDialogElement>('#switch-dialog').close() };
listen(dialogBox, () => draw(dialogBox));

/** Who gets the question: already chosen, and changed here when needed. It is the choice of the settings. */
function drawWho(): void {
  const who = find('#ask-who');
  who.hidden = dialogPurpose !== 'ask';
  if (who.hidden) return who.replaceChildren();
  const names = state.config.services.filter(canBeAsked).map((service): [string, string] => [service.id, `${service.name} (${workspaceOf(service)?.name ?? ''})`]);
  const [left, right] = askTargets(state.config);
  const save = async (): Promise<void> => {
    // The same service twice is asked once.
    await desk.updateSettings({ ask: { ...state.config.settings.ask, left: first.value, right: second.value || first.value } });
    dialogBox.text.focus();
  };
  const first = choice(t('Left'), names, left?.id ?? '', save);
  const second = choice(t('Right'), [...names, ['', t('Only one service')]], right?.id ?? '', save);
  who.replaceChildren(make('label', '', t('Left'), first), make('label', '', t('Right'), second));
}

/** The names of who is asked follow the choice. */
export function followWho(): void {
  if (dialogPurpose !== 'ask' || !find<HTMLDialogElement>('#switch-dialog').open) return;
  dialogBox.text.placeholder = askLabel();
  draw(dialogBox);
}

/** On Home the list opens under its own field: nothing has to cover the page. */
const homeBox: Box = { text: find('#home-text'), list: find('#home-list'), purpose: () => 'open', choice: 0, close: () => closeHomeList() };
function showHomeList(): void {
  homeBox.list.hidden = false;
  homeBox.text.setAttribute('aria-expanded', 'true');
  draw(homeBox);
}
/** @param keepText What was written stays, when the user only looks elsewhere. */
export function closeHomeList(keepText = false): void {
  homeBox.list.hidden = true;
  homeBox.list.replaceChildren();
  homeBox.text.setAttribute('aria-expanded', 'false');
  homeBox.text.removeAttribute('aria-activedescendant');
  if (!keepText) homeBox.text.value = '';
  homeBox.choice = 0;
}
listen(homeBox, showHomeList);
homeBox.text.addEventListener('click', showHomeList);
homeBox.text.addEventListener('blur', () => closeHomeList(true));
homeBox.text.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.isComposing) closeHomeList(); });
// A press on the list must not take the cursor away: the list would close before the click.
homeBox.list.addEventListener('mousedown', (event) => event.preventDefault());

export function openSwitch(wanted: Purpose = 'open'): void {
  dialogPurpose = wanted === 'beside' && !activeService() ? 'open' : wanted;
  // Not under the reader, the small browser or another dialog.
  if (dialogPurpose === 'open' && homeBox.text.checkVisibility() && !document.querySelector('dialog[open]')) {
    homeBox.text.focus();
    return showHomeList();
  }
  const { text } = dialogBox;
  text.value = '';
  text.placeholder = { open: isAsking('open') ? t('Service, workspace or question') : t('Service or workspace'), beside: t('Service to open beside this one'), favorite: t('Service to keep on Home'), ask: askLabel() }[dialogPurpose];
  dialogBox.choice = 0;
  drawWho();
  openDialog('#switch-dialog');
  draw(dialogBox);
}
