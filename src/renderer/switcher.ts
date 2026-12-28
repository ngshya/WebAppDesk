/** The box that finds a service while the user writes, or takes a question for two of them. */
import { askTargets, readQuestion } from '../core/ask.js';
import { hasFavorite } from '../core/favorites.js';
import { locale, t } from '../core/i18n.js';
import { isOnScreen } from '../core/split.js';
import { activeService, code, desk, icon, services, state, workspaceOf } from './context.js';
import { openDialog } from './dialogs.js';
import { find, make } from './dom.js';
import { close as closeReader } from './offline-reader.js';

const switchText = find<HTMLInputElement>('#switch-text');
let choice = 0;
/** What the choice is for: to open it, to put it beside the service in use, to keep it on Home, or only to write a question. */
type Purpose = 'open' | 'beside' | 'favorite' | 'ask';
let purpose: Purpose = 'open';

/** Whether there is somebody to ask. */
export const canAsk = (): boolean => !state.config.settings.networkOff && askTargets(state.config).length > 0;
const isAsking = (): boolean => (purpose === 'open' || purpose === 'ask') && canAsk();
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

function drawSwitch(): void {
  const words = switchText.value.toLowerCase().split(/\s+/).filter(Boolean);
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
  const question = isAsking() ? readQuestion(switchText.value) : null;
  // Last: who writes the name of a service wants to open it.
  if (question) {
    options.push({ row: make('div', '', icon('send'), make('span', '', askLabel()), make('span', 'hint question', question)), run: () => ask(question) });
  }
  choice = Math.max(0, Math.min(choice, options.length - 1));
  find('#switch-list').replaceChildren(...options.map(({ row: option, run }, index) => {
    option.id = `option-${index}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(index === choice));
    option.addEventListener('click', () => {
      find<HTMLDialogElement>('#switch-dialog').close();
      void run();
    });
    return option;
  }));
  switchText.setAttribute('aria-activedescendant', options.length ? `option-${choice}` : '');
  document.getElementById(`option-${choice}`)?.scrollIntoView({ block: 'nearest' });
}

export function openSwitch(wanted: Purpose = 'open'): void {
  purpose = wanted === 'beside' && !activeService() ? 'open' : wanted;
  switchText.value = '';
  switchText.placeholder = { open: isAsking() ? t('Service, workspace or question') : t('Service or workspace'), beside: t('Service to open beside this one'), favorite: t('Service to keep on Home'), ask: askLabel() }[purpose];
  choice = 0;
  openDialog('#switch-dialog');
  drawSwitch();
}
switchText.addEventListener('input', () => { choice = 0; drawSwitch(); });
switchText.addEventListener('keydown', (event) => {
  if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
  // Also for Enter: once the panel is closed, the same key would press the
  // button that opened it.
  event.preventDefault();
  if (event.key === 'Enter') return document.getElementById(`option-${choice}`)?.click();
  choice += event.key === 'ArrowDown' ? 1 : -1;
  drawSwitch();
});
