/** The Home page, and the cover of Privacy mode and of the lock. */
import { locale, t } from '../core/i18n.js';
import { openUntil } from '../core/schedule.js';
import { code, desk, icon, serviceById, services, size, state, whenChanged, workspaceOf } from './context.js';
import { button, find, make } from './dom.js';
import { closeFind } from './pages.js';
import { askLabel, canAsk, closeHomeList, followWho, openSwitch } from './switcher.js';

const homePage = find('#home-page');
const modifier = (): string => (state.platform === 'darwin' ? 'Cmd' : 'Ctrl');

export function drawHome(): void {
  const { config, status } = state;
  const isHome = config.activeServiceId === null && services().length > 0;
  homePage.hidden = !isHome;
  document.body.toggleAttribute('data-home', isHome);
  const go = find('#go-home');
  go.hidden = services().length === 0;
  go.setAttribute('aria-current', String(isHome));
  go.title = `${t('Home')} (${modifier()}+Shift+0)`;
  // The bar shows only a house when it is narrow.
  go.setAttribute('aria-label', t('Home'));
  const askButton = find('#ask');
  askButton.hidden = !canAsk();
  askButton.title = askLabel();
  whenChanged('ask-who', [config.settings.ask, config.services], followWho);
  if (!isHome) return closeHomeList();

  const now = new Date();
  const hour = now.getHours();
  find('#greeting').textContent = hour >= 5 && hour < 12 ? t('Good morning') : hour >= 12 && hour < 18 ? t('Good afternoon') : t('Good evening');
  find('#today').textContent = now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  const field = find<HTMLInputElement>('#home-text');
  field.placeholder = canAsk() ? t('Open a service or ask a question') : t('Open a service');
  field.setAttribute('aria-label', field.placeholder);
  find('kbd', homePage).textContent = `${modifier()}+K`;

  const unread = services().map((service) => ({
    id: service.id, name: service.name, place: workspaceOf(service)?.name ?? '', count: status[service.id]?.unread ?? 0, icon: status[service.id]?.icon,
    // Only when, never who or what: the text is in the panel of the bell.
    at: state.notifications.find((item) => item.serviceId === service.id)?.at ?? 0,
  })).filter((item) => item.count > 0).sort((a, b) => b.at - a.at || b.count - a.count);
  whenChanged('home-unread', unread, () => {
    find('#home-unread').replaceChildren(...unread.map((item) => {
      const line = button('', () => desk.select(item.id), 'read');
      const when = item.at ? `, ${new Date(item.at).toLocaleTimeString(locale(), { timeStyle: 'short' })}` : '';
      line.append(code(serviceById(item.id)!), make('span', '', make('strong', '', item.name), make('div', 'hint', `${item.place}${when}`)), make('span', 'unread', item.count > 99 ? '99+' : String(item.count)));
      line.setAttribute('aria-label', t('{name}, {count} unread', { name: item.name, count: item.count }));
      return line;
    }));
    if (unread.length === 0) find('#home-unread').append(make('p', 'hint', t('Nothing to read.')));
  });

  const looks = config.favorites.map(({ left, right }) => [left, right].map((id) => id && [serviceById(id)?.name, serviceById(id)?.code, status[id]?.icon]));
  whenChanged('home-favorites', [config.favorites, looks, config.workspaces.map((item) => item.color)], () => {
    find('#home-favorites').replaceChildren(...config.favorites.map((favorite, index) => {
      const both = [favorite.left, favorite.right].flatMap((id) => serviceById(id) ?? []);
      const tile = button('', () => desk.openFavorite(index), 'favorite');
      tile.append(make('span', '', ...both.map(code)), make('span', '', both.map((item) => item.name).join(' + ')));
      tile.title = t('{names}. Right-click to move or remove', { names: both.map((item) => `${item.name} (${workspaceOf(item)?.name ?? ''})`).join(' + ') });
      tile.setAttribute('aria-label', new Intl.ListFormat(locale()).format(both.map((item) => item.name)));
      tile.addEventListener('contextmenu', () => void desk.favoriteMenu(index));
      return tile;
    }));
    const add = button('', () => openSwitch('favorite'), 'favorite add');
    add.append(make('span', '', icon('add')), make('span', '', t('Add a favorite')));
    find('#home-favorites').append(add);
  });

  const asleep = services().filter((item) => status[item.id]?.hibernated).length;
  const awake = services().filter((item) => status[item.id]?.opened).length;
  const hours = config.workspaces.flatMap((workspace) => {
    const schedule = config.settings.schedules.find((item) => item.id === workspace.scheduleId);
    if (!schedule) return [];
    if (state.resting.includes(workspace.id)) return t('{name}: outside its hours', { name: workspace.name });
    const end = openUntil(schedule, now);
    return end ? t('{name} until {time}', { name: workspace.name, time: end }) : [];
  });
  const facts = [state.memory && t('{size} in use', { size: size(state.memory.totalKb) }), t('{count} open', { count: awake }), asleep > 0 && t('{count} asleep', { count: asleep }), state.quiet && t('Do not disturb is on'), ...hours];
  find('#home-status').replaceChildren(...facts.filter((item): item is string => Boolean(item)).map((item) => make('span', '', item)));
}

export function drawCover(): void {
  const cover = find('#cover');
  const covered = state.locked || state.privacy;
  if (covered && cover.hidden) {
    // Open dialogs are above everything: they must go first.
    for (const dialog of document.querySelectorAll('dialog')) dialog.close();
    closeFind();
    find<HTMLInputElement>('#unlock input').value = '';
    find('[role=alert]', cover).textContent = '';
  }
  const appeared = covered && cover.hidden;
  cover.hidden = !covered;
  find('h1', cover).textContent = state.locked ? t('WebAppDesk is locked') : t('Privacy mode is on');
  find('p', cover).textContent = state.locked ? '' : state.heldBack === 0 ? t('Notifications and sound are off.')
    : state.heldBack === 1 ? t('1 notification held back. You will find it in the list.')
      : t('{count} notifications held back. You will find them in the list.', { count: state.heldBack });
  find('#show').hidden = state.locked;
  find('#unlock').hidden = !state.locked;
  find('#touch-id').hidden = !state.touchId;
  if (appeared) find(state.locked ? '#unlock input' : '#show').focus();
}

// The greeting, the date and the hours change also when nothing else does.
setInterval(() => { if (!homePage.hidden) drawHome(); }, 60_000);
