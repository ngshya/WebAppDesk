/** The box that finds a service while the user writes. */
import { hasFavorite } from '../core/favorites.js';
import { t } from '../core/i18n.js';
import { isOnScreen } from '../core/split.js';
import { activeService, code, desk, services, state, workspaceOf } from './context.js';
import { openDialog } from './dialogs.js';
import { find, make } from './dom.js';

const switchText = find<HTMLInputElement>('#switch-text');
let choice = 0;
/** What the choice is for: to open it, to put it beside the service in use, or to keep it on Home. */
type Purpose = 'open' | 'beside' | 'favorite';
let purpose: Purpose = 'open';

function drawSwitch(): void {
  const words = switchText.value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = services().filter((service) => {
    if (purpose === 'beside' && isOnScreen(state.config, service.id)) return false;
    if (purpose === 'favorite' && hasFavorite(state.config, { left: service.id, right: null })) return false;
    const text = `${service.name} ${workspaceOf(service)?.name ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  choice = Math.max(0, Math.min(choice, found.length - 1));
  find('#switch-list').replaceChildren(...found.map((service, index) => {
    const option = make('div', '', code(service), make('span', '', service.name), make('span', 'hint', workspaceOf(service)?.name ?? ''));
    option.id = `option-${index}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(index === choice));
    option.addEventListener('click', () => {
      find<HTMLDialogElement>('#switch-dialog').close();
      void desk[({ open: 'select', beside: 'openBeside', favorite: 'addFavorite' } as const)[purpose]](service.id);
    });
    return option;
  }));
  switchText.setAttribute('aria-activedescendant', found.length ? `option-${choice}` : '');
  document.getElementById(`option-${choice}`)?.scrollIntoView({ block: 'nearest' });
}

export function openSwitch(wanted: Purpose = 'open'): void {
  purpose = wanted === 'beside' && !activeService() ? 'open' : wanted;
  switchText.value = '';
  switchText.placeholder = { open: t('Service or workspace'), beside: t('Service to open beside this one'), favorite: t('Service to keep on Home') }[purpose];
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
