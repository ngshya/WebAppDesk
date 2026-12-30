/** The bar: workspaces, services, counters and its width. */
import { t } from '../core/i18n.js';
import { BAR_MAX, BAR_MIN, barFrom } from '../core/layout.js';
import type { Forecast, Service, Workspace } from '../core/model.js';
import { makePalette } from '../core/palettes.js';
import { isOnScreen } from '../core/split.js';
import { code, desk, drawn, icon, serviceById, services, size, state, time, whenChanged } from './context.js';
import { button, find, make } from './dom.js';
import { follow } from './follow.js';
import { offline } from './panels.js';

/** Service being dragged in the bar. */
let dragged: string | null = null;
/** Workspace being dragged. */
let draggedGroup: string | null = null;
/** Number of the last notification already seen in its panel. */
let seen = 0;
/** The list of notifications has been opened. */
export function markSeen(): void {
  seen = state.notifications[0]?.id ?? seen;
  drawBar();
}

/** Words for what happens next to a service. */
function forecastText(next: Forecast): string {
  switch (next.kind) {
    case 'sleep': return next.minutes === 1 ? t('Goes to sleep in about a minute') : t('Goes to sleep in {count} minutes', { count: next.minutes });
    case 'check': return next.minutes === 1 ? t('Looks for news in about a minute') : t('Looks for news in {count} minutes', { count: next.minutes });
    case 'used': return t('In use: it does not go to sleep');
    case 'busy': return t('It does not go to sleep now: it is loading, plays sound, or has unsent text or an open window');
    case 'awake': return t('It never goes to sleep by itself');
    case 'unchecked': return t('It does not look for news while it sleeps');
    case 'closed': return t('It does not look for news now: it is outside its hours');
  }
}

/** Memory of an open service, or null when it is asleep or not measured yet. */
function memoryText(serviceId: string): string | null {
  const row = state.status[serviceId]?.opened && state.memory?.rows.find((item) => item.serviceIds.includes(serviceId));
  if (!row) return null;
  // Pages of the same site can share a process: their memory cannot be told apart.
  const others = row.serviceIds.filter((id) => id !== serviceId).flatMap((id) => serviceById(id)?.name ?? []);
  return others.length ? t('Memory: {size}, together with {names}', { size: size(row.kb), names: others.join(', ') }) : t('Memory: {size}', { size: size(row.kb) });
}

/** Adds to the title of a tile its memory and what happens next. Asked each time: it depends on the clock and on the battery. */
async function drawForecast(tile: HTMLElement): Promise<void> {
  const next = await desk.forecast(tile.dataset.id!);
  tile.title = [tile.dataset.title, next && forecastText(next), next && memoryText(tile.dataset.id!)].filter(Boolean).join('\n');
}

function drawService(service: Service): HTMLElement {
  const status = state.status[service.id];
  const isActive = service.id === state.config.activeServiceId;
  const tile = button('', () => desk.select(service.id), 'service');
  tile.dataset.id = service.id;
  tile.draggable = true;
  tile.title = service.name;
  tile.classList.toggle('closed', !status?.opened);
  tile.classList.toggle('hibernated', Boolean(status?.hibernated));
  tile.setAttribute('aria-current', String(isActive));
  tile.setAttribute('aria-label', status?.unread ? t('{name}, {count} unread', { name: service.name, count: status.unread }) : service.name);
  const states: Array<[icon: string | null, words: string]> = [];
  if (status?.checking) states.push(['check', t('looking for news')]);
  // With a count, its gray says the same: an icon more would be out of line with the others.
  else if (status?.hibernated) states.push([status.unread ? null : 'sleep', t('asleep')]);
  if (service.muted) states.push(['mute', t('muted')]);
  else if (status?.audible) states.push(['sound', t('playing sound')]);
  if (status?.detached) states.push(['window', t('in its own window')]);
  if (states.length) tile.title += ` (${states.map(([, words]) => words).join(', ')})`;
  // Kept apart: the forecast after it changes.
  tile.dataset.title = tile.title;
  tile.addEventListener('pointerenter', () => void drawForecast(tile));
  tile.append(code(service), make('span', 'name', service.name));
  // The words are in the title of the tile, read also by screen readers.
  const icons = states.flatMap(([name]) => (name ? [icon(name)] : []));
  if (icons.length) tile.append(make('span', 'state', ...icons));
  if (status?.unread) tile.append(make('span', status.hibernated ? 'unread asleep' : 'unread', status.unread > 99 ? '99+' : String(status.unread)));
  tile.addEventListener('contextmenu', () => void desk.serviceMenu(service.id));
  if (!status?.opened) {
    // A pointer that stops here is about to click. One that passes by is not.
    let rest: ReturnType<typeof setTimeout> | undefined;
    tile.addEventListener('pointerenter', () => {
      // A tile drawn again is replaced without a "leave": the old one must not act.
      rest = setTimeout(() => { if (tile.isConnected) void desk.prepare(service.id); }, 200);
    });
    tile.addEventListener('pointerleave', () => clearTimeout(rest));
  }

  // Reordering: the dragged service goes before the one it is dropped on.
  const accepts = (): boolean => dragged !== null && dragged !== service.id && serviceById(dragged)?.workspaceId === service.workspaceId;
  tile.addEventListener('dragstart', () => { dragged = service.id; draggedGroup = null; });
  tile.addEventListener('dragend', () => { dragged = null; drawn.delete('groups'); drawBar(); });
  tile.addEventListener('dragover', (event) => {
    if (!accepts()) return;
    event.preventDefault();
    tile.classList.add('drop');
  });
  tile.addEventListener('dragleave', () => tile.classList.remove('drop'));
  tile.addEventListener('drop', (event) => {
    event.preventDefault();
    if (accepts() && dragged) void desk.moveService(dragged, service.id);
  });
  const line = make('div', 'tile', tile);
  line.classList.toggle('current', isActive);
  line.classList.toggle('seen', !isActive && isOnScreen(state.config, service.id));
  return line;
}

/** Shows the address as chosen in the settings, or while it is in use after its shortcut. */
export function drawAddress(): void {
  document.body.toggleAttribute('data-address', state.config.settings.addressBar || document.activeElement === find('#address'));
}

function drawGroup(workspace: Workspace): HTMLElement {
  const own = services().filter((item) => item.workspaceId === workspace.id);
  const unread = own.reduce((total, item) => total + (state.status[item.id]?.unread ?? 0), 0);
  const fold = button('', () => desk.updateWorkspace(workspace.id, { collapsed: !workspace.collapsed }));
  fold.append(make('span', 'arrow', '▼'), make('span', 'dot'), make('span', 'label', workspace.name));
  const isResting = state.resting.includes(workspace.id);
  if (isResting) fold.append(icon('moon'));
  if (unread > 0) fold.append(make('span', 'unread', unread > 99 ? '99+' : String(unread)));
  fold.dataset.id = workspace.id;
  fold.title = isResting ? t('{name} (outside its hours: silent and asleep)', { name: workspace.name }) : workspace.name;
  fold.setAttribute('aria-expanded', String(!workspace.collapsed));
  fold.setAttribute('aria-label', unread > 0 ? t('{name}, {count} unread', { name: workspace.name, count: unread }) : workspace.name);
  const title = make('h2', '', fold);
  // Dropping on the title moves the service to the end of its workspace.
  // Dropping another title moves that workspace before this one.
  const accepts = (): boolean => (draggedGroup ? draggedGroup !== workspace.id : serviceById(dragged)?.workspaceId === workspace.id);
  title.addEventListener('dragover', (event) => {
    if (!accepts()) return;
    event.preventDefault();
    title.classList.add('drop');
  });
  title.addEventListener('dragleave', () => title.classList.remove('drop'));
  title.addEventListener('drop', (event) => {
    event.preventDefault();
    if (draggedGroup) void desk.moveWorkspace(draggedGroup, workspace.id);
    else if (dragged) void desk.moveService(dragged, null);
  });
  fold.draggable = true;
  fold.addEventListener('dragstart', () => { draggedGroup = workspace.id; dragged = null; });
  fold.addEventListener('dragend', () => { draggedGroup = null; drawn.delete('groups'); drawBar(); });
  fold.addEventListener('contextmenu', () => void desk.workspaceMenu(workspace.id));
  const group = make('section', 'group', title, ...(workspace.collapsed ? [] : own.map(drawService)));
  group.style.setProperty('--color', workspace.color);
  return group;
}

function setBar(position: string, width: number): void {
  document.documentElement.style.setProperty('--bar', `${width}px`);
  document.body.dataset.bar = position;
  document.body.toggleAttribute('data-compact', position !== 'top' && width < 150);
}

const darkScheme = matchMedia('(prefers-color-scheme: dark)');
/** Applies the colors chosen for the theme in use. */
function drawColors(): void {
  const { theme, palettes } = state.config.settings;
  const look = !darkScheme.matches ? 'light' : theme === 'black' ? 'black' : 'dark';
  whenChanged('colors', [look, palettes[look]], () => {
    for (const [name, color] of Object.entries(makePalette(look, palettes[look]))) document.documentElement.style.setProperty(`--${name}`, color);
  });
}
darkScheme.addEventListener('change', drawColors);

export function drawBar(): void {
  const { config, status } = state;
  drawColors();
  drawAddress();
  // Replacing the tiles during a drag would cancel it.
  if (dragged || draggedGroup) return;
  const live = config.services.map((item) => {
    const own = status[item.id];
    return [own?.opened, own?.unread, own?.hibernated, own?.audible, own?.detached, own?.checking, own?.icon];
  });
  whenChanged('groups', [config.workspaces, config.services, config.activeServiceId, config.split, state.resting, live], () => {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.id;
    find('#groups').replaceChildren(...config.workspaces.map(drawGroup), offline.section);
    if (focused) document.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();
  });
  // The state may have changed the times, for example when the charger is unplugged.
  const under = document.querySelector<HTMLElement>('.service:hover');
  if (under) void drawForecast(under);
  whenChanged('bar', config.settings.bar, () => setBar(config.settings.bar.position, config.settings.bar.size));

  const count = (id: string, value: number): void => {
    if (value > 0) find(id).dataset.count = value > 99 ? '99+' : String(value);
    else delete find(id).dataset.count;
  };
  // Only those that were not shown: the others have already been seen.
  count('#notifications', state.notifications.filter((item) => item.id > seen && item.reason !== 'shown').length);
  // Only when there is something to see, so that the buttons fit in one row.
  find('#downloads').hidden = state.downloads.length === 0;
  count('#downloads', state.downloads.filter((item) => item.state === 'running').length);
  const { muted } = config.settings;
  const mute = find('#mute');
  // Do not disturb covers sound too: this one appears only when chosen in the settings.
  mute.hidden = !muted;
  mute.setAttribute('aria-pressed', 'true');
  const { networkOff } = config.settings;
  find('#cut').setAttribute('aria-pressed', String(networkOff));
  find('#cut').title = networkOff ? t('The network is off. Click to turn it back on') : t('Cut the network: closes every page and stops every connection');
  find('#network-off').hidden = !networkOff;
  const quiet = find('#quiet');
  const { quietUntil } = config.settings;
  quiet.setAttribute('aria-pressed', String(state.quiet));
  quiet.title = !state.quiet ? t('Do not disturb: no notifications and no sound. Right-click for a duration')
    : quietUntil ? t('Do not disturb until {time}. Click to turn it off', { time: time(quietUntil) }) : t('Do not disturb is on. Click to turn it off');
  const { power } = state;
  const energy = find('#energy');
  energy.hidden = power.saving === 'normal';
  find('span', energy).textContent = power.level === null ? '' : `${power.level}%`;
  energy.title = power.saving === 'low' ? t('Energy saver: low battery, only what is always awake stays open') : t('Energy saver is on');
  energy.setAttribute('aria-label', energy.title);
  find('#memory').textContent = state.memory ? size(state.memory.totalKb) : '';
}

// ---- Width of the bar ------------------------------------------------------

const edge = find('#edge');
// Otherwise the browser would also start to drag the tile next to the edge.
edge.addEventListener('mousedown', (event) => event.preventDefault());

edge.addEventListener('pointerdown', (event) => {
  const { position, size: before } = state.config.settings.bar;
  if (position === 'top') return;
  let width = before;
  follow(edge, event.pointerId, (x) => { width = barFrom(position, x, innerWidth); setBar(position, width); },
    () => desk.updateSettings({ bar: { position, size: width } }));
});
edge.addEventListener('keydown', (event) => {
  const { position, size: width } = state.config.settings.bar;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const wider = (event.key === 'ArrowRight') === (position === 'left');
  void desk.updateSettings({ bar: { position, size: Math.min(BAR_MAX, Math.max(BAR_MIN, width + (wider ? 16 : -16))) } });
});
