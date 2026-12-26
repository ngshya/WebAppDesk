/**
 * The interface. It draws the state and sends requests; it decides nothing.
 * Text always goes through text nodes, so names and addresses typed by the user
 * or sent by a site can never become code.
 */
import { allowsOnePage, CATALOG, freeName, type CatalogEntry } from '../core/catalog.js';
import { BAR_MAX, BAR_MIN, barFrom, TOOLBAR_HEIGHT, TOP_BAR_HEIGHT, type ToolbarPlace } from '../core/layout.js';
import { hasFavorite } from '../core/favorites.js';
import { language, loadLanguage, locale, mark, t } from '../core/i18n.js';
import { suggestPattern } from '../core/links.js';
import { isOnScreen, PANE_MARK, RATIO_MAX, RATIO_MIN, SPLIT_GAP } from '../core/split.js';
import { makePalette } from '../core/palettes.js';
import { openUntil } from '../core/schedule.js';
import type { AppState, DeskApi, Forecast, NewService, NotificationReason, Result, Service, Workspace } from '../core/model.js';
import { explain } from './certificate-text.js';
import { button, find, make, minutes } from './dom.js';
import { drawSettings, showTab } from './settings.js';

const desk = (window as unknown as { desk: DeskApi }).desk;
let state: AppState;
/** Service being dragged in the bar. */
let dragged: string | null = null;
/** Workspace being dragged. */
let draggedGroup: string | null = null;
/** Number of the last notification already seen in its panel. */
let seen = 0;
/** The address bar has been opened with its button, and stays. */
let isPinned = false;

const services = (): Service[] => state.config.services;
const serviceById = (id: string | null): Service | undefined => services().find((item) => item.id === id);
const activeService = (): Service | undefined => serviceById(state.config.activeServiceId);
const workspaceOf = (service: Service): Workspace | undefined => state.config.workspaces.find((item) => item.id === service.workspaceId);
const time = (value: number): string => new Date(value).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
const size = (kb: number): string => (kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : `${Math.round(kb / 1024)} MB`);

/** Runs a drawing only when what it shows has changed, to leave focus and pointer alone. */
const drawn = new Map<string, string>();
function whenChanged(name: string, data: unknown, draw: () => void): void {
  const key = JSON.stringify(data);
  if (drawn.get(name) === key) return;
  drawn.set(name, key);
  draw();
}

// ---- Bar -----------------------------------------------------------------------

/** One of the drawings declared in index.html. */
function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.setAttribute('class', `i-${name}`);
  svg.append(use);
  return svg;
}

/** Icon of a service, or its initials with the color of the workspace. */
function code(service: Service): HTMLElement {
  const element = make('span', 'code', service.code);
  element.style.setProperty('--color', workspaceOf(service)?.color ?? '#ccc');
  const address = state.status[service.id]?.icon;
  if (address) {
    const image = make('img');
    image.alt = '';
    image.draggable = false;
    // The initials stay until the picture is ready, and when it is missing.
    image.addEventListener('load', () => { element.classList.add('picture'); element.replaceChildren(image); });
    image.src = address;
  }
  return element;
}

/** Words for what happens next to a service. */
function forecastText(next: Forecast): string {
  switch (next.kind) {
    case 'sleep': return next.minutes === 1 ? t('Goes to sleep in about a minute') : t('Goes to sleep in {count} minutes', { count: next.minutes });
    case 'check': return next.minutes === 1 ? t('Looks for news in about a minute') : t('Looks for news in {count} minutes', { count: next.minutes });
    case 'used': return t('In use: it does not go to sleep');
    case 'busy': return t('It does not go to sleep now: it is loading, plays sound or has unsent text');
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
  const states: Array<[icon: string, words: string]> = [];
  if (status?.checking) states.push(['check', t('looking for news')]);
  else if (status?.hibernated) states.push(['sleep', t('asleep')]);
  if (service.muted) states.push(['mute', t('muted')]);
  else if (status?.audible) states.push(['sound', t('playing sound')]);
  if (status?.detached) states.push(['window', t('in its own window')]);
  if (states.length) tile.title += ` (${states.map(([, words]) => words).join(', ')})`;
  // Kept apart: the forecast after it changes.
  tile.dataset.title = tile.title;
  tile.addEventListener('pointerenter', () => void drawForecast(tile));
  tile.append(code(service), make('span', 'name', service.name));
  // The words are in the title of the tile, read also by screen readers.
  if (states.length) tile.append(make('span', 'state', ...states.map(([name]) => icon(name))));
  if (status?.unread) tile.append(make('span', 'unread', status.unread > 99 ? '99+' : String(status.unread)));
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
  if (isActive && state.config.settings.toolbar === 'auto') line.append(addressToggle());
  return line;
}

/** Shows the address bar without chasing the edge of the page with the pointer. */
function addressToggle(): HTMLElement {
  const toggle = button('', () => pinToolbar(!isPinned), 'toggle');
  toggle.append(icon('address'));
  toggle.title = isPinned ? t('Hide the address bar') : t('Show the address bar');
  toggle.setAttribute('aria-label', t('Address bar'));
  toggle.setAttribute('aria-pressed', String(isPinned));
  return toggle;
}

function pinToolbar(on: boolean): void {
  isPinned = on;
  drawBar();
  drawSplit();
  placeToolbar();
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

function drawBar(): void {
  const { config, status } = state;
  drawColors();
  // Replacing the tiles during a drag would cancel it.
  if (dragged || draggedGroup) return;
  const live = config.services.map((item) => {
    const own = status[item.id];
    return [own?.opened, own?.unread, own?.hibernated, own?.audible, own?.detached, own?.checking, own?.icon];
  });
  whenChanged('groups', [config.workspaces, config.services, config.activeServiceId, config.split, config.settings.toolbar, state.resting, isPinned, live], () => {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.id;
    find('#groups').replaceChildren(...config.workspaces.map(drawGroup));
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
  const quiet = find('#quiet');
  const { quietUntil } = config.settings;
  quiet.setAttribute('aria-pressed', String(state.quiet));
  quiet.title = !state.quiet ? t('Do not disturb: no notifications and no sound. Right-click for a duration')
    : quietUntil ? t('Do not disturb until {time}. Click to turn it off', { time: time(quietUntil) }) : t('Do not disturb is on. Click to turn it off');
  const { power } = state;
  const energy = find('#energy');
  energy.hidden = power.saving === 'normal';
  find('span', energy).textContent = power.level === null ? '' : `${power.level}%`;
  energy.title = power.saving === 'low' ? t('Energy saver: low battery, everything sleeps') : t('Energy saver is on');
  energy.setAttribute('aria-label', energy.title);
  find('#memory').textContent = state.memory ? size(state.memory.totalKb) : '';
}

// ---- Toolbar and page area -------------------------------------------------------

function drawToolbar(): void {
  const service = activeService();
  const status = service && state.status[service.id];
  for (const id of ['home', 'reload', 'copy', 'more']) find<HTMLButtonElement>(`#${id}`).disabled = !service;
  find('#title').textContent = service ? status?.loading ? t('{name} (loading)', { name: service.name }) : service.name : '';

  const chip = find('#certificate');
  const { chip: text, tone } = explain(status?.certificate ?? null);
  chip.hidden = !status?.opened;
  chip.textContent = text;
  chip.title = t('Certificate details');
  chip.className = tone;

  // The toolbar may be hidden: a problem with the connection must be seen anyway.
  const shield = find('#shield');
  shield.hidden = tone === '' || !status?.opened;
  shield.title = text;

  const address = find<HTMLInputElement>('#address');
  const url = status?.opened ? status.url : '';
  // Writing it again would cancel what the user is selecting.
  if (address.value !== url) address.value = url;
  find('#place').hidden = !url;

  const split = find('#split');
  split.title = state.config.split ? t('Close split view') : t('Split view: another service beside this one');
  split.setAttribute('aria-label', state.config.split ? t('Close split view') : t('Split view'));
  split.hidden = !service;

  const { matches = 0, current = 0 } = state.find ?? {};
  find('#find-count').textContent = state.find ? t('{current} of {matches}', { current, matches }) : '';
}

const panes = [...document.querySelectorAll<HTMLElement>('.pane')];
/** Services on the screen, from left to right. */
const onScreen = (): Array<Service | undefined> => {
  const { split } = state.config;
  return split ? [serviceById(split.left), serviceById(split.right)] : [activeService()];
};

/** Places the two parts of the split view under their pages. */
function drawSplit(): void {
  const { split, settings, activeServiceId } = state.config;
  const root = document.documentElement.style;
  document.body.toggleAttribute('data-split', split !== null);
  find('#panes').hidden = panes[1]!.hidden = split === null;
  document.body.dataset.toolbar = isPinned ? 'fixed' : settings.toolbar;
  root.setProperty('--page-top', toolbarPlace() === 'hidden' ? '0px' : `${TOOLBAR_HEIGHT}px`);
  if (!split) return;
  // Not at every change of state: it would fight with a drag.
  whenChanged('ratio', split.ratio, () => setRatio(split.ratio));
  for (const [index, mark] of document.querySelectorAll('.mark').entries()) mark.classList.toggle('current', (index === 0 ? split.left : split.right) === activeServiceId);
}

function setRatio(ratio: number): void {
  const root = document.documentElement.style;
  root.setProperty('--left', `${ratio}fr`);
  root.setProperty('--right', `${1 - ratio}fr`);
}

function drawMessage(pane: HTMLElement, service: Service | undefined): void {
  const index = panes.indexOf(pane);
  const status = service && state.status[service.id];
  const error = status?.error;
  const isNew = services().length === 0;
  let [title, text] = ['', ''];
  // Without a service there is the Home page, drawn apart.
  if (isNew) [title, text] = [t('Welcome to WebAppDesk'), t('Put your chats, mail and tools in one window. Start with the services that you use.')];
  else if (!service) title = '';
  else if (error) [title, text] = [t('{name} is not available', { name: service.name }), error];
  else if (status?.detached) [title, text] = [t('{name} is in its own window', { name: service.name }), ''];
  else if (status?.hibernated) [title, text] = [t('{name} is hibernated', { name: service.name }), t('It uses no memory and receives no messages.')];
  else if (status?.waking) [title, text] = [t('Waking up. This is the last view.'), ''];

  const box = find('.message', pane);
  box.hidden = !title;
  box.classList.toggle('small', Boolean(status?.waking));
  find('h1', box).textContent = title;
  find('p', box).textContent = text;
  find('.choose', box).hidden = !isNew;
  const again = find('.retry', box);
  again.hidden = !error && !status?.hibernated;
  again.textContent = error ? t('Try again') : t('Wake up');
  find('.bring-back', box).hidden = !status?.detached;

  // The last view is asked for only when it is needed: it is a whole picture.
  const wanted = service && (status?.hibernated || status?.waking) && !error ? service.id : null;
  const { blurLastView } = state.config.settings;
  whenChanged(`last-view-${index}`, [wanted, blurLastView], () => {
    const image = find<HTMLImageElement>('.last-view', pane);
    image.hidden = true;
    image.removeAttribute('src');
    image.classList.toggle('blur', blurLastView);
    if (!wanted) return;
    void desk.lastView(wanted).then((address) => {
      // Another service may have been chosen in the meantime.
      if (!address || drawn.get(`last-view-${index}`) !== JSON.stringify([wanted, blurLastView])) return;
      image.src = address;
      image.hidden = false;
    });
  });
}

for (const [index, pane] of panes.entries()) {
  find('.choose', pane).addEventListener('click', () => openPicker());
  find('.retry', pane).addEventListener('click', async () => {
    const service = onScreen()[index];
    if (!service) return;
    const isAsleep = state.status[service.id]?.hibernated;
    // The action concerns the service in use: this one, from now on.
    if (isAsleep || service.id !== state.config.activeServiceId) await desk.select(service.id);
    if (!isAsleep) await desk.reload();
  });
  find('.bring-back', pane).addEventListener('click', () => { const service = onScreen()[index]; if (service) void desk.attach(service.id); });
}

// ---- Home ------------------------------------------------------------------------

const homePage = find('#home-page');
const modifier = (): string => (state.platform === 'darwin' ? 'Cmd' : 'Ctrl');

function drawHome(): void {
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
  if (!isHome) return;

  const now = new Date();
  const hour = now.getHours();
  find('#greeting').textContent = hour >= 5 && hour < 12 ? t('Good morning') : hour >= 12 && hour < 18 ? t('Good afternoon') : t('Good evening');
  find('#today').textContent = now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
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

function drawCover(): void {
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

// ---- Lists -----------------------------------------------------------------------

const REASONS: Record<NotificationReason, string> = {
  shown: mark('Shown'), privacy: mark('Held back by Privacy mode'), quiet: mark('Held back by do not disturb'), service: mark('Off for this service'), filter: mark('Stopped by the filter'), hours: mark('Outside the hours'), system: mark('Refused by the system'),
};

function drawLists(): void {
  const empty = (text: string): HTMLElement => make('p', 'hint', text);
  find('#refused').hidden = !state.notificationsRefused;
  const unread = services().map((service) => ({ id: service.id, count: state.status[service.id]?.unread ?? 0 })).filter((item) => item.count > 0).sort((a, b) => b.count - a.count);
  whenChanged('unread', [unread, services().map((item) => item.name), unread.map((item) => state.status[item.id]?.icon)], () => {
    find('#unread-list').replaceChildren(...unread.map(({ id, count }) => {
      const service = serviceById(id)!;
      return make('div', 'item', code(service), make('div', 'text', make('strong', '', service.name), make('div', 'hint', workspaceOf(service)?.name ?? '')),
        make('span', 'unread', String(count)), button(t('Open'), () => { find<HTMLDialogElement>('#notifications-dialog').close(); return desk.select(id); }));
    }));
    if (unread.length === 0) find('#unread-list').append(empty(t('Nothing to read. Services closed since the app was opened are not counted.')));
  });
  whenChanged('notifications', state.notifications, () => {
    find('#notifications-list').replaceChildren(...state.notifications.map((item) => {
      const service = serviceById(item.serviceId);
      const row = make('div', `item${item.highlight ? ' star' : ''}`, service ? code(service) : null,
        make('div', 'text', make('strong', '', item.title || service?.name || ''), make('div', '', item.body)),
        make('div', 'side', time(item.at), make('div', '', t(REASONS[item.reason]))));
      if (service) row.append(button(t('Open'), () => { find<HTMLDialogElement>('#notifications-dialog').close(); return desk.select(service.id); }));
      return row;
    }));
    if (state.notifications.length === 0) find('#notifications-list').append(empty(t('None yet.')));
  });
  whenChanged('downloads', state.downloads, () => {
    const words = { running: t('Downloading'), done: t('Done'), failed: t('Failed'), cancelled: t('Cancelled') };
    find('#downloads-list').replaceChildren(...state.downloads.map((item) => make('div', 'item',
      make('div', 'text', make('strong', '', item.name), make('div', 'hint', item.state === 'running' && item.total
        ? t('{percent}% of {size}', { percent: Math.floor((item.received / item.total) * 100), size: size(item.total / 1024) }) : `${words[item.state]}, ${size(item.received / 1024)}`)),
      item.state === 'running' && button(t('Cancel'), () => desk.download(item.id, 'cancel')),
      item.canOpen && button(t('Open'), () => desk.download(item.id, 'open')),
      item.state === 'done' && button(t('Show in folder'), () => desk.download(item.id, 'show')),
      item.state !== 'running' && button(t('Remove from list'), () => desk.download(item.id, 'forget')))));
    if (state.downloads.length === 0) find('#downloads-list').append(empty(t('None yet. Files go to the Downloads folder.')));
  });
  whenChanged('memory', state.memory, () => {
    const { memory } = state;
    if (!memory) return;
    find('#memory-title').textContent = t('Memory {size}, processor {percent}%', { size: size(memory.totalKb), percent: memory.cpu.toFixed(1) });
    find('#memory-list').replaceChildren(
      ...memory.rows.map((row) => make('div', 'item',
        make('div', 'text', row.serviceIds.map((id) => serviceById(id)?.name ?? '').join(', ')), make('div', '', size(row.kb)), make('div', 'side', `${row.cpu.toFixed(1)}%`),
        button(t('Hibernate'), async () => { for (const id of row.serviceIds) await desk.hibernate(id); }))),
      make('div', 'item', make('div', 'text', t('WebAppDesk itself')), make('div', '', size(memory.appKb)), make('div', 'side', `${memory.appCpu.toFixed(1)}%`)));
    find('#memory-gpu').textContent = memory.gpu ? t('Pages are drawn by the graphics card.') : t('The graphics card is not in use: the processor draws the pages and works more.');
  });
}

function drawCertificate(): void {
  const service = activeService();
  const status = service && state.status[service.id];
  const info = status?.certificate ?? null;
  const { title, text } = explain(info);
  find('#certificate-title').textContent = title;
  find('#certificate-text').textContent = text;

  // Filled only when a certificate has been read.
  const rows: Array<[string, string]> = info?.checkedAt ? [
    [t('Site'), info.host], [t('Issued to'), info.subject], [t('Issued by'), info.issuer],
    [t('Chain'), info.chain.join(' < ')], [t('Valid'), t('{from} to {to}', { from: time(info.validFrom), to: time(info.validTo) })],
    [t('Fingerprint'), info.fingerprint], [t('Checked'), time(info.checkedAt)],
  ] : [];
  find('#certificate-details').replaceChildren(...rows.flatMap(([name, value]) => [make('dt', '', name), make('dd', '', value)]));

  const others = status?.otherLocalHosts ?? [];
  const list = others.slice(0, 20).join(', ');
  const shown = others.length > 20 ? t('{names} and {count} more', { names: list, count: others.length - 20 }) : list;
  find('#certificate-others').textContent = others.length
    ? t('Other addresses contacted by this workspace with a certificate added to this computer: {names}', { names: shown }) : '';
  find<HTMLButtonElement>('#check').hidden = info?.verdict === 'none';
}

/** Texts of index.html in English, with their place: a text, or an attribute of an element. */
const fixedTexts: Array<{ english: string; write: (text: string) => void }> = [];
function readFixedTexts(): void {
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) {
    const node = all.currentNode as Text;
    const english = node.data.trim();
    // The spaces around it separate it from the field beside.
    if (english) fixedTexts.push({ english, write: (text) => { node.data = node.data.replace(node.data.trim(), () => text); } });
  }
  for (const name of ['title', 'aria-label', 'placeholder']) {
    for (const element of document.body.querySelectorAll(`[${name}]`)) {
      fixedTexts.push({ english: element.getAttribute(name)!, write: (text) => element.setAttribute(name, text) });
    }
  }
}
// Now, while they are still those of the file.
readFixedTexts();

/** Changes the language of what is already on the page. */
async function followLanguage(next: AppState['language']): Promise<void> {
  await loadLanguage(next);
  document.documentElement.lang = locale();
  for (const { english, write } of fixedTexts) write(t(english));
  // Everything else is written again, also what has not changed.
  drawn.clear();
}

/** Draws a state, after reading its language when it is a new one. */
async function receive(next: AppState): Promise<void> {
  state = next;
  if (next.language !== language()) {
    await followLanguage(next.language);
    // Drawn whole, because its fields have the old words.
    if (find<HTMLDialogElement>('#settings-dialog').open) drawSettings(desk, () => state);
  }
  // Another state may have arrived while the language was read.
  draw(state);
}

function draw(next: AppState): void {
  state = next;
  drawBar();
  drawToolbar();
  drawSplit();
  drawHome();
  onScreen().forEach((service, index) => drawMessage(panes[index]!, service));
  drawLists();
  drawCertificate();
  drawCover();
  drawLogin();
  followToolbar();
}

// ---- Dialogs -----------------------------------------------------------------------

function openDialog(id: string): HTMLDialogElement {
  const dialog = find<HTMLDialogElement>(id);
  if (dialog.open) return dialog;
  // One at a time: they are all of the same importance.
  for (const other of document.querySelectorAll('dialog')) other.close();
  find('[role=alert]', dialog).textContent = '';
  // The page of the service would cover the dialog: it is hidden meanwhile.
  void desk.setPanelOpen(true);
  dialog.showModal();
  return dialog;
}

for (const dialog of document.querySelectorAll('dialog')) {
  // `close` also covers the Esc key. It arrives later: another may be open by then.
  dialog.addEventListener('close', () => { if (!document.querySelector('dialog[open]')) void desk.setPanelOpen(false); });
  find('[data-close]', dialog).addEventListener('click', () => dialog.close());
}

/** Shows the reason in the dialog, or closes it when all went well. */
function finish(form: HTMLElement, result: Result): void {
  const dialog = form.closest('dialog')!;
  if (result.ok) dialog.close();
  else find('[role=alert]', dialog).textContent = result.error;
}

// ---- Add and edit a service ---------------------------------------------------------

const serviceForm = find<HTMLFormElement>('#service-form');
type Field = HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement;
const field = (name: string): Field => find<Field>(`[name=${name}]`, serviceForm);
const lines = (text: string): string[] => text.split(/[\n,]/).map((line) => line.trim()).filter(Boolean);
/** Pattern written by the app: it is updated until the user changes it. */
let suggested = '';
/** The user has written the initials: they no longer follow the name. */
let hasOwnCode = false;
/** Service being edited, or null for a new one. */
let edited: string | null = null;

field('startUrl').addEventListener('input', () => {
  if (field('keep').value !== suggested) return;
  suggested = suggestPattern(field('startUrl').value) ?? '';
  field('keep').value = suggested;
});
field('name').addEventListener('input', () => {
  if (!edited && !hasOwnCode) field('code').value = field('name').value.trim().slice(0, 2).toUpperCase();
});

field('code').addEventListener('input', () => { hasOwnCode = true; });

function openServiceForm(service: Service | null): void {
  serviceForm.reset();
  suggested = '';
  hasOwnCode = false;
  find<HTMLDetailsElement>('#service-advanced').open = false;
  edited = service?.id ?? null;
  find('#service-title').textContent = service ? t('Edit {name}', { name: service.name }) : t('Add another site');
  find('#service-save').textContent = service ? t('Save') : t('Add');
  find('#service-extra').hidden = service === null;
  field('workspaceId').replaceChildren(...state.config.workspaces.map((item) => new Option(item.name, item.id)));
  field('workspaceId').value = (service ?? activeService())?.workspaceId ?? state.config.workspaces[0]?.id ?? '';
  // Another workspace has other sign-ins: moving would sign the user out.
  field('workspaceId').disabled = service !== null;
  if (service) {
    const fill = (name: string, options: Array<[string, string]>, value: string): void => {
      field(name).replaceChildren(...options.map(([key, text]) => new Option(text, key)));
      field(name).value = value;
    };
    for (const name of ['name', 'code', 'startUrl'] as const) field(name).value = service[name];
    for (const name of ['keep', 'auth'] as const) field(name).value = service[name].join('\n');
    for (const name of ['messages', 'muted', 'forceDark', 'awakeOnBattery'] as const) field(name).checked = service[name];
    fill('scheduleId', [['', t('Always')], ...state.config.settings.schedules.map((item): [string, string] => [item.id, item.name])], service.scheduleId ?? '');
    fill('hibernateAfter', [['', t('As in the settings')], ...minutes(service.hibernateAfter ?? 0, t('Never'))], service.hibernateAfter === null ? '' : String(service.hibernateAfter));
    fill('checkEvery', [['', t('As in the settings')], ...minutes(service.checkEvery ?? 0, t('Never'))], service.checkEvery === null ? '' : String(service.checkEvery));
    field('icon').value = service.icon;
    fill('homeAfter', minutes(service.homeAfter, t('Never')), String(service.homeAfter));
  }
  openDialog('#service-dialog');
}

// Without messages there is nothing to look for.
field('messages').addEventListener('change', () => { field('checkEvery').value = field('messages').checked ? '' : '0'; });
field('icon').addEventListener('change', () => {
  if (field('icon').value !== 'own' || !edited) return;
  void desk.chooseIcon(edited).then((result) => {
    // Cancelled or refused: the choice goes back to what it was.
    if (!result.ok) field('icon').value = serviceById(edited)?.icon ?? 'site';
    find('[role=alert]', serviceForm).textContent = result.ok ? '' : result.error;
  });
});
serviceForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const common = {
    name: field('name').value, code: field('code').value,
    startUrl: field('startUrl').value, keep: lines(field('keep').value), auth: lines(field('auth').value),
  };
  const sent = edited === null ? desk.addService({ ...common, workspaceId: field('workspaceId').value }) : desk.updateService(edited, {
    ...common, messages: field('messages').checked, muted: field('muted').checked, forceDark: field('forceDark').checked, awakeOnBattery: field('awakeOnBattery').checked,
    scheduleId: field('scheduleId').value || null, homeAfter: Number(field('homeAfter').value),
    hibernateAfter: field('hibernateAfter').value === '' ? null : Number(field('hibernateAfter').value),
    checkEvery: field('checkEvery').value === '' ? null : Number(field('checkEvery').value),
    icon: field('icon').value as Service['icon'],
  });
  void sent.then((result) => {
    finish(serviceForm, result);
    // The reason may be in a field that is folded away.
    if (!result.ok) find<HTMLDetailsElement>('#service-advanced').open = true;
  });
});

// ---- Choose from the list ---------------------------------------------------------------

const pickDialog = find<HTMLDialogElement>('#pick-dialog');
const pickWorkspace = find<HTMLSelectElement>('#pick-workspace');
const pickSearch = find<HTMLInputElement>('#pick-search');
/** Chosen entries of each workspace, so that both can be filled in one go. */
const picked = new Map<string, Set<CatalogEntry>>();
const hostOf = (address: string): string => new URL(address).host;

function openPicker(): void {
  picked.clear();
  pickSearch.value = '';
  pickWorkspace.replaceChildren(...state.config.workspaces.map((item) => new Option(item.name, item.id)));
  pickWorkspace.value = activeService()?.workspaceId ?? state.config.workspaces[0]?.id ?? '';
  openDialog('#pick-dialog');
  drawPicker();
  pickSearch.focus();
}

/** Initials, or the icon of the same site when the app already has it. */
function pickIcon(entry: CatalogEntry): HTMLElement {
  const same = services().find((item) => hostOf(item.startUrl) === hostOf(entry.startUrl) && state.status[item.id]?.icon);
  const element = same ? code(same) : make('span', 'code', entry.code);
  element.style.setProperty('--color', state.config.workspaces.find((item) => item.id === pickWorkspace.value)?.color ?? '#ccc');
  return element;
}

function drawPicker(): void {
  const chosen = picked.get(pickWorkspace.value) ?? new Set<CatalogEntry>();
  const words = pickSearch.value.trim().toLowerCase();
  const taken = new Set(services().filter((item) => item.workspaceId === pickWorkspace.value).map((item) => hostOf(item.startUrl)));
  const found = CATALOG.filter((entry) => entry.name.toLowerCase().includes(words));
  find('#catalog').replaceChildren(...[...new Set(found.map((entry) => entry.category))].map((category) => make('section', '', make('h3', '', t(category)),
    make('div', '', ...found.filter((entry) => entry.category === category).map((entry) => {
      const pick = button('', () => {
        if (!chosen.delete(entry)) chosen.add(entry);
        picked.set(pickWorkspace.value, chosen);
        drawPicker();
        [...document.querySelectorAll<HTMLElement>('.pick')].find((item) => item.dataset.name === entry.name)?.focus();
      }, 'pick');
      pick.append(pickIcon(entry), make('span', '', entry.name));
      pick.dataset.name = entry.name;
      const isHere = taken.has(hostOf(entry.startUrl));
      pick.disabled = isHere && allowsOnePage(entry.startUrl);
      if (isHere) pick.title = t('Already in this workspace');
      pick.setAttribute('aria-pressed', String(chosen.has(entry)));
      return pick;
    })))));
  if (found.length === 0) find('#catalog').append(make('p', 'hint', t('Not in the list. Use "Another site".')));
  const notes = [...chosen].flatMap((entry) => (entry.note ? t(entry.note) : []));
  find('#catalog-note').textContent = notes.join(' ');
  find('#catalog-note').hidden = notes.length === 0;
  const total = [...picked.values()].reduce((sum, item) => sum + item.size, 0);
  find<HTMLButtonElement>('#pick-add').disabled = total === 0;
  find('#pick-add').textContent = total > 1 ? t('Add {count}', { count: total }) : t('Add');
}
pickWorkspace.addEventListener('change', drawPicker);
pickSearch.addEventListener('input', drawPicker);
find('#pick-other').addEventListener('click', () => { const workspaceId = pickWorkspace.value; openServiceForm(null); field('workspaceId').value = workspaceId; });
find('#pick-add').addEventListener('click', () => {
  const names = new Set(services().map((item) => item.name));
  const chosen = [...picked].flatMap(([workspaceId, entries]) => [...entries].map((entry): NewService => {
    // The same service twice: the name tells them apart, also in notifications.
    const isAgain = services().some((item) => item.workspaceId === workspaceId && hostOf(item.startUrl) === hostOf(entry.startUrl));
    const name = freeName(entry.name, state.config.workspaces.find((item) => item.id === workspaceId)?.name ?? '', names, isAgain);
    names.add(name);
    return { name, code: entry.code, workspaceId, startUrl: entry.startUrl, keep: [...entry.keep], auth: [...entry.auth] };
  }));
  void desk.addServices(chosen).then((result) => finish(pickDialog, result));
});

// ---- Switch to -----------------------------------------------------------------------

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
      void ({ open: desk.select, beside: desk.openBeside, favorite: desk.addFavorite })[purpose](service.id);
    });
    return option;
  }));
  switchText.setAttribute('aria-activedescendant', found.length ? `option-${choice}` : '');
  document.getElementById(`option-${choice}`)?.scrollIntoView({ block: 'nearest' });
}

function openSwitch(wanted: Purpose = 'open'): void {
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

// ---- Password for a proxy or a site ------------------------------------------------------

const loginForm = find<HTMLFormElement>('#login-form');
const loginDialog = find<HTMLDialogElement>('#login-dialog');
let loginId: number | null = null;

function drawLogin(): void {
  const { login } = state;
  if (state.locked || state.privacy || !login || loginId === login.id) return;
  // The user is doing something else: ask when it is finished.
  if (document.querySelector('dialog[open]')) return;
  loginId = login.id;
  loginForm.reset();
  find('#login-title').textContent = login.isProxy ? t('The proxy asks for a password') : t('This site asks for a password');
  find('#login-text').textContent = login.host;
  openDialog('#login-dialog');
}
loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const id = loginId;
  if (id !== null) void desk.answerLogin(id, String(data.get('user')), String(data.get('password')));
  loginForm.reset();
  loginDialog.dataset.answered = 'yes';
  loginDialog.close();
});
loginDialog.addEventListener('close', () => {
  // Covered by Privacy mode or by the lock: the question comes back later.
  if (!loginDialog.dataset.answered && loginId !== null) {
    if (state.locked || state.privacy) loginId = null;
    else void desk.answerLogin(loginId, null, '');
  }
  delete loginDialog.dataset.answered;
});

// ---- Toolbar that hides ---------------------------------------------------------

const header = find('header');
/** How long the toolbar stays after a page has loaded, and after the pointer leaves. */
const AFTER_LOAD_MS = 2000;
const AFTER_POINTER_MS = 500;
/** Some pages never say that they are complete. */
const LONGEST_LOAD_MS = 8000;
/** A pointer that only crosses the edge, going to the tabs or out, does not count. */
const CROSSING_MS = 120;
let pointer: 'away' | 'edge' | 'inside' = 'away';
let pointerTimer: ReturnType<typeof setTimeout> | undefined;
let loadTimer: ReturnType<typeof setTimeout> | undefined;
const wanted = { pointer: false, load: false };
let isEnding = false;
/** Service and number of its loads when last looked at. */
let followed: { id: string | null; loads: number } = { id: null, loads: 0 };

let isBusy = false;

/** Opened with the button, the toolbar gives the page less room: nothing of it may stay out of the window for long. */
function toolbarPlace(): ToolbarPlace {
  if (isPinned || state.config.settings.toolbar === 'fixed') return 'fixed';
  return wanted.pointer || wanted.load || isBusy ? 'shown' : 'hidden';
}

function placeToolbar(): void {
  // A button keeps the focus after a click: only the address, being selected, counts.
  const busy = !findForm.hidden || (document.hasFocus() && document.activeElement?.id === 'address');
  isBusy = busy;
  document.documentElement.style.setProperty('--page-top', toolbarPlace() === 'hidden' ? '0px' : `${TOOLBAR_HEIGHT}px`);
  void desk.setToolbar(toolbarPlace());
}

function movePointer(next: typeof pointer): void {
  if (next === pointer) return;
  pointer = next;
  clearTimeout(pointerTimer);
  pointerTimer = setTimeout(() => {
    wanted.pointer = pointer !== 'away';
    placeToolbar();
  }, pointer === 'edge' ? CROSSING_MS : pointer === 'inside' ? 0 : AFTER_POINTER_MS);
}
header.addEventListener('pointerenter', () => movePointer('inside'));
header.addEventListener('pointerleave', () => movePointer('away'));
for (const name of ['focusin', 'focusout']) header.addEventListener(name, () => setTimeout(placeToolbar));
// The page took the focus.
addEventListener('blur', () => setTimeout(placeToolbar));

/** Shows the toolbar while a new page loads, and a little longer. */
function followToolbar(): void {
  const id = state.config.activeServiceId;
  const status = id ? state.status[id] : undefined;
  const loads = status?.loads ?? 0;
  const isNew = id === followed.id && loads > followed.loads;
  followed = { id, loads };
  const hasEnded = wanted.load && !isEnding && !status?.loading;
  if (!isNew && !hasEnded) return;
  wanted.load = true;
  isEnding = !status?.loading;
  clearTimeout(loadTimer);
  loadTimer = setTimeout(() => { wanted.load = false; placeToolbar(); }, isEnding ? AFTER_LOAD_MS : LONGEST_LOAD_MS);
  placeToolbar();
}

// ---- Find in page ----------------------------------------------------------------------------

const findForm = find<HTMLFormElement>('#find');
const findText = find<HTMLInputElement>('input', findForm);

function openFind(): void {
  if (!activeService()) return;
  findForm.hidden = false;
  find('header').classList.add('finding');
  placeToolbar();
  findText.focus();
  findText.select();
}
function closeFind(): void {
  if (findForm.hidden) return;
  findForm.hidden = true;
  find('header').classList.remove('finding');
  void desk.stopFind();
  placeToolbar();
}
findText.addEventListener('input', () => void desk.find(findText.value, true));
findForm.addEventListener('submit', (event) => { event.preventDefault(); void desk.find(findText.value, true); });
findForm.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeFind(); });
find('#find-previous').addEventListener('click', () => void desk.find(findText.value, false));
find('#find-close').addEventListener('click', closeFind);

// ---- Buttons ----------------------------------------------------------------------------------

const onClick = (id: string, action: () => unknown): void => find(id).addEventListener('click', () => void action());
onClick('#copy', async () => {
  await desk.copyAddress();
  const button = find('#copy');
  button.replaceChildren('✓');
  button.title = t('Copied');
  setTimeout(() => { button.replaceChildren(icon('copy')); button.title = t('Copy address'); }, 1500);
});
find<HTMLInputElement>('#address').addEventListener('focus', (event) => (event.target as HTMLInputElement).select());
onClick('#home', () => desk.home());
onClick('#reload', () => desk.reload());
onClick('#more', () => { const service = activeService(); return service && desk.serviceMenu(service.id); });
onClick('#split', () => (state.config.split ? desk.closeSplit() : openSwitch('beside')));
onClick('#switch', () => openSwitch());
onClick('#go-home', () => desk.goHome());
onClick('#home-switch', () => openSwitch());
onClick('#add-service', openPicker);
onClick('#notifications', () => {
  openDialog('#notifications-dialog');
  seen = state.notifications[0]?.id ?? seen;
  drawBar();
});
onClick('#notifications-system', () => desk.openSystemNotifications());
onClick('#notifications-test', async () => {
  const alert = find('#notifications-dialog [role=alert]');
  alert.textContent = '';
  const result = await desk.testNotification();
  alert.textContent = result.ok ? '' : result.error;
});
onClick('#notifications-clear', () => desk.clearNotifications());
onClick('#downloads', () => openDialog('#downloads-dialog'));
onClick('#memory', () => {
  const dialog = openDialog('#memory-dialog');
  // Kept up to date only while somebody is looking.
  void desk.measure();
  const timer = setInterval(() => void desk.measure(), 3000);
  dialog.addEventListener('close', () => clearInterval(timer), { once: true });
});
onClick('#mute', () => desk.updateSettings({ muted: false }));
onClick('#quiet', () => desk.updateSettings({ quietUntil: state.quiet ? null : 0 }));
find('#quiet').addEventListener('contextmenu', () => void desk.quietMenu());
onClick('#shield', () => openDialog('#certificate-dialog'));
const openSettings = (): void => { openDialog('#settings-dialog'); drawSettings(desk, () => state); };
onClick('#settings', openSettings);
onClick('#energy', () => { showTab('Memory and battery'); openSettings(); });
onClick('#privacy', () => desk.setPrivacy(true));
onClick('#show', () => desk.setPrivacy(false));
onClick('#certificate', () => openDialog('#certificate-dialog'));
onClick('#check', async () => {
  const check = find<HTMLButtonElement>('#check');
  const alert = find('[role=alert]', find('#certificate-dialog'));
  check.disabled = true;
  check.textContent = t('Checking');
  const result = await desk.checkCertificate();
  alert.textContent = result.ok ? '' : result.error;
  check.disabled = false;
  check.textContent = t('Check now');
});

const unlockForm = find<HTMLFormElement>('#unlock');
const showUnlock = (result: Result): void => { find('#cover [role=alert]').textContent = result.ok ? '' : result.error; };
unlockForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const input = find<HTMLInputElement>('input', unlockForm);
  const pin = input.value;
  input.value = '';
  void desk.unlock(pin).then(showUnlock);
});
onClick('#touch-id', () => desk.unlockWithTouchId().then(showUnlock));
onClick('#forgot', () => desk.forgotPin());

// ---- Width of the bar ----------------------------------------------------------------------------

const edge = find('#edge');
// Otherwise the browser would also start to drag the tile next to the edge.
edge.addEventListener('mousedown', (event) => event.preventDefault());

/** Follows the pointer from the press of a button until its release. */
function follow(line: HTMLElement, pointerId: number, move: (x: number) => void, end: () => Promise<void>): void {
  // Follows the pointer outside the window too, where the system allows it.
  line.setPointerCapture(pointerId);
  // The page would take the pointer as soon as it passes over it.
  void desk.setPanelOpen(true);
  const events = new AbortController();
  const stop = (): void => {
    if (events.signal.aborted) return;
    events.abort();
    void end().then(() => desk.setPanelOpen(false));
  };
  // On the window, not on the line: hiding the page can release the pointer.
  // Without a button pressed it is not a movement of the user: the system sends it when the page is hidden.
  addEventListener('pointermove', (event) => { if (event.buttons !== 0) move(event.clientX); }, { signal: events.signal });
  addEventListener('pointerup', stop, { signal: events.signal });
  addEventListener('pointercancel', stop, { signal: events.signal });
  // Released outside the window: the next click or a change of app ends it.
  addEventListener('pointerdown', stop, { signal: events.signal, capture: true });
  addEventListener('blur', stop, { signal: events.signal });
}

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

// ---- Split view -----------------------------------------------------------------------------------

const divider = find('#divider');
divider.addEventListener('mousedown', (event) => event.preventDefault());
divider.addEventListener('pointerdown', (event) => {
  if (!state.config.split) return;
  let { ratio } = state.config.split;
  const { left, width } = find('#panes').getBoundingClientRect();
  follow(divider, event.pointerId, (x) => {
    ratio = Math.min(RATIO_MAX, Math.max(RATIO_MIN, (x - left - SPLIT_GAP / 2) / (width - SPLIT_GAP)));
    setRatio(ratio);
  }, () => desk.resizeSplit(ratio));
});
divider.addEventListener('keydown', (event) => {
  if (!state.config.split || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
  void desk.resizeSplit(state.config.split.ratio + (event.key === 'ArrowRight' ? 0.02 : -0.02));
});

// The greeting, the date and the hours change also when nothing else does.
setInterval(() => { if (!homePage.hidden) drawHome(); }, 60_000);

// ---- Start -----------------------------------------------------------------------------------------

document.documentElement.style.setProperty('--toolbar', `${TOOLBAR_HEIGHT}px`);
document.documentElement.style.setProperty('--gap', `${SPLIT_GAP}px`);
document.documentElement.style.setProperty('--mark', `${PANE_MARK}px`);
document.documentElement.style.setProperty('--topbar', `${TOP_BAR_HEIGHT}px`);
desk.onState((next) => void receive(next));
desk.onCommand((command) => {
  if (command.name === 'edge' && pointer !== 'inside') movePointer(command.near ? 'edge' : 'away');
  if (command.name === 'find') openFind();
  if (command.name === 'switch') openSwitch();
  if (command.name === 'beside') openSwitch('beside');
  if (command.name === 'address' && activeService()) {
    pinToolbar(true);
    find('#address').focus();
  }
  if (command.name === 'settings') openSettings();
  if (command.name === 'edit') openServiceForm(serviceById(command.serviceId) ?? null);
});
await receive(await desk.getState());

// The charge is known only here, by the browser (see core/power.ts).
type Battery = EventTarget & { charging: boolean; level: number };
const { getBattery } = navigator as Navigator & { getBattery?: () => Promise<Battery> };
void getBattery?.call(navigator).then((battery) => {
  const report = (): void => void desk.reportBattery(battery.charging, battery.level);
  battery.addEventListener('chargingchange', report);
  battery.addEventListener('levelchange', report);
  report();
}, () => undefined);
