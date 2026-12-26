/**
 * The interface. It draws the state and sends requests; it decides nothing.
 * Text always goes through text nodes, so names and addresses typed by the user
 * or sent by a site can never become code.
 */
import { CATALOG } from '../core/catalog.js';
import { BAR_MAX, BAR_MIN, barFrom, TOOLBAR_HEIGHT, TOP_BAR_HEIGHT } from '../core/layout.js';
import { suggestPattern } from '../core/links.js';
import { makePalette } from '../core/palettes.js';
import type { AppState, DeskApi, NotificationReason, Result, Service, Workspace } from '../core/model.js';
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

const services = (): Service[] => state.config.services;
const serviceById = (id: string | null): Service | undefined => services().find((item) => item.id === id);
const activeService = (): Service | undefined => serviceById(state.config.activeServiceId);
const workspaceOf = (service: Service): Workspace | undefined => state.config.workspaces.find((item) => item.id === service.workspaceId);
const time = (value: number): string => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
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

function drawService(service: Service): HTMLElement {
  const status = state.status[service.id];
  const tile = button('', () => desk.select(service.id), 'service');
  tile.dataset.id = service.id;
  tile.draggable = true;
  tile.title = service.name;
  tile.classList.toggle('closed', !status?.opened);
  tile.classList.toggle('hibernated', Boolean(status?.hibernated));
  tile.setAttribute('aria-current', String(service.id === state.config.activeServiceId));
  tile.setAttribute('aria-label', status?.unread ? `${service.name}, ${status.unread} unread` : service.name);
  const states: Array<[icon: string, words: string]> = [];
  if (status?.checking) states.push(['check', 'looking for news']);
  else if (status?.hibernated) states.push(['sleep', 'asleep']);
  if (service.muted) states.push(['mute', 'muted']);
  else if (status?.audible) states.push(['sound', 'playing sound']);
  if (status?.detached) states.push(['window', 'in its own window']);
  if (states.length) tile.title += ` (${states.map(([, words]) => words).join(', ')})`;
  tile.append(code(service), make('span', 'name', service.name));
  // The words are in the title of the tile, read also by screen readers.
  if (states.length) tile.append(make('span', 'state', ...states.map(([name]) => icon(name))));
  if (status?.unread) tile.append(make('span', 'unread', status.unread > 99 ? '99+' : String(status.unread)));
  tile.addEventListener('contextmenu', () => void desk.serviceMenu(service.id));
  if (!status?.opened) {
    // A pointer that stops here is about to click. One that passes by is not.
    let rest: ReturnType<typeof setTimeout> | undefined;
    tile.addEventListener('pointerenter', () => { rest = setTimeout(() => void desk.prepare(service.id), 200); });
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
  return tile;
}

function drawGroup(workspace: Workspace): HTMLElement {
  const own = services().filter((item) => item.workspaceId === workspace.id);
  const unread = own.reduce((total, item) => total + (state.status[item.id]?.unread ?? 0), 0);
  const fold = button('', () => desk.updateWorkspace(workspace.id, { collapsed: !workspace.collapsed }));
  fold.append(make('span', 'arrow', '▼'), make('span', 'dot'), make('span', 'label', workspace.name));
  if (unread > 0) fold.append(make('span', 'unread', unread > 99 ? '99+' : String(unread)));
  fold.dataset.id = workspace.id;
  fold.title = workspace.name;
  fold.setAttribute('aria-expanded', String(!workspace.collapsed));
  fold.setAttribute('aria-label', unread > 0 ? `${workspace.name}, ${unread} unread` : workspace.name);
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
  whenChanged('groups', [config.workspaces, config.services, config.activeServiceId, config.settings.muted, live], () => {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.id;
    find('#groups').replaceChildren(...config.workspaces.map(drawGroup));
    if (focused) document.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();
  });
  whenChanged('bar', config.settings.bar, () => setBar(config.settings.bar.position, config.settings.bar.size));

  const count = (id: string, value: number): void => {
    if (value > 0) find(id).dataset.count = value > 99 ? '99+' : String(value);
    else delete find(id).dataset.count;
  };
  // Only those that were not shown: the others have already been seen.
  count('#notifications', state.notifications.filter((item) => item.id > seen && item.reason !== 'shown').length);
  count('#downloads', state.downloads.filter((item) => item.state === 'running').length);
  const { muted } = config.settings;
  const mute = find('#mute');
  // Do not disturb covers sound too: this one appears only when chosen in the settings.
  mute.hidden = !muted;
  mute.setAttribute('aria-pressed', 'true');
  const quiet = find('#quiet');
  const { quietUntil } = config.settings;
  quiet.setAttribute('aria-pressed', String(state.quiet));
  quiet.title = !state.quiet ? 'Do not disturb: no notifications and no sound. Right-click for a duration'
    : quietUntil ? `Do not disturb until ${time(quietUntil)}. Click to turn it off` : 'Do not disturb is on. Click to turn it off';
  const { power } = state;
  const energy = find('#energy');
  energy.hidden = power.saving === 'normal';
  find('span', energy).textContent = power.level === null ? '' : `${power.level}%`;
  energy.title = power.saving === 'low' ? 'Energy saver: low battery, everything sleeps' : 'Energy saver is on';
  energy.setAttribute('aria-label', energy.title);
  find('#memory').textContent = state.memory ? size(state.memory.totalKb) : '';
}

// ---- Toolbar and page area -------------------------------------------------------

function drawToolbar(): void {
  const service = activeService();
  const status = service && state.status[service.id];
  for (const id of ['home', 'reload', 'copy', 'more']) find<HTMLButtonElement>(`#${id}`).disabled = !service;
  find('#title').textContent = service ? `${service.name}${status?.loading ? ' (loading)' : ''}` : '';

  const chip = find('#certificate');
  const { chip: text, tone } = explain(status?.certificate ?? null);
  chip.hidden = !status?.opened;
  chip.textContent = text;
  chip.title = 'Certificate details';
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

  const { matches = 0, current = 0 } = state.find ?? {};
  find('#find-count').textContent = state.find ? `${current} of ${matches}` : '';
}

function drawMessage(): void {
  const service = activeService();
  const status = service && state.status[service.id];
  const error = status?.error;
  let [title, text] = ['', ''];
  if (!service) [title, text] = ['Choose a service', 'Pick one in the bar, or add your own. A service uses memory only after you open it.'];
  else if (error) [title, text] = [`${service.name} is not available`, error];
  else if (status?.detached) [title, text] = [`${service.name} is in its own window`, ''];
  else if (status?.hibernated) [title, text] = [`${service.name} is hibernated`, 'It uses no memory and receives no messages.'];
  else if (status?.waking) [title, text] = ['Waking up. This is the last view.', ''];

  const box = find('#message');
  box.hidden = !title;
  box.classList.toggle('small', Boolean(status?.waking));
  find('h1', box).textContent = title;
  find('p', box).textContent = text;
  const again = find('#retry', box);
  again.hidden = !error && !status?.hibernated;
  again.textContent = error ? 'Try again' : 'Wake up';
  find('#bring-back', box).hidden = !status?.detached;

  // The last view is asked for only when it is needed: it is a whole picture.
  const wanted = service && (status?.hibernated || status?.waking) && !error ? service.id : null;
  whenChanged('last-view', [wanted, state.config.settings.blurLastView], () => {
    const image = find<HTMLImageElement>('#last-view');
    image.hidden = true;
    image.removeAttribute('src');
    image.classList.toggle('blur', state.config.settings.blurLastView);
    if (!wanted) return;
    void desk.lastView(wanted).then((address) => {
      // Another service may have been chosen in the meantime.
      if (!address || drawn.get('last-view') !== JSON.stringify([wanted, state.config.settings.blurLastView])) return;
      image.src = address;
      image.hidden = false;
    });
  });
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
  find('h1', cover).textContent = state.locked ? 'WebAppDesk is locked' : 'Privacy mode is on';
  find('p', cover).textContent = state.locked ? '' : state.heldBack === 0 ? 'Notifications and sound are off.'
    : `${state.heldBack} ${state.heldBack === 1 ? 'notification' : 'notifications'} held back. You will find them in the list.`;
  find('#show').hidden = state.locked;
  find('#unlock').hidden = !state.locked;
  find('#touch-id').hidden = !state.touchId;
  if (appeared) find(state.locked ? '#unlock input' : '#show').focus();
}

// ---- Lists -----------------------------------------------------------------------

const REASONS: Record<NotificationReason, string> = {
  shown: 'Shown', privacy: 'Held back by Privacy mode', quiet: 'Held back by do not disturb', service: 'Off for this service', filter: 'Stopped by the filter', hours: 'Outside the hours', system: 'Refused by the system',
};

function drawLists(): void {
  const empty = (text: string): HTMLElement => make('p', 'hint', text);
  find('#refused').hidden = !state.notificationsRefused;
  whenChanged('notifications', state.notifications, () => {
    find('#notifications-list').replaceChildren(...state.notifications.map((item) => {
      const service = serviceById(item.serviceId);
      const row = make('div', `item${item.highlight ? ' star' : ''}`, service ? code(service) : null,
        make('div', 'text', make('strong', '', item.title || service?.name || ''), make('div', '', item.body)),
        make('div', 'side', time(item.at), make('div', '', REASONS[item.reason])));
      if (service) row.append(button('Open', () => { find<HTMLDialogElement>('#notifications-dialog').close(); return desk.select(service.id); }));
      return row;
    }));
    if (state.notifications.length === 0) find('#notifications-list').append(empty('None yet.'));
  });
  whenChanged('downloads', state.downloads, () => {
    const words = { running: 'Downloading', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' };
    find('#downloads-list').replaceChildren(...state.downloads.map((item) => make('div', 'item',
      make('div', 'text', make('strong', '', item.name), make('div', 'hint', item.state === 'running' && item.total
        ? `${Math.floor((item.received / item.total) * 100)}% of ${size(item.total / 1024)}` : `${words[item.state]}, ${size(item.received / 1024)}`)),
      item.state === 'running' && button('Cancel', () => desk.download(item.id, 'cancel')),
      item.canOpen && button('Open', () => desk.download(item.id, 'open')),
      item.state === 'done' && button('Show in folder', () => desk.download(item.id, 'show')),
      item.state !== 'running' && button('Remove from list', () => desk.download(item.id, 'forget')))));
    if (state.downloads.length === 0) find('#downloads-list').append(empty('None yet. Files go to the Downloads folder.'));
  });
  whenChanged('memory', state.memory, () => {
    const { memory } = state;
    if (!memory) return;
    find('#memory-title').textContent = `Memory ${size(memory.totalKb)}, processor ${memory.cpu.toFixed(1)}%`;
    find('#memory-list').replaceChildren(
      ...memory.rows.map((row) => make('div', 'item',
        make('div', 'text', row.serviceIds.map((id) => serviceById(id)?.name ?? '').join(', ')), make('div', '', size(row.kb)), make('div', 'side', `${row.cpu.toFixed(1)}%`),
        button('Hibernate', async () => { for (const id of row.serviceIds) await desk.hibernate(id); }))),
      make('div', 'item', make('div', 'text', 'WebAppDesk itself'), make('div', '', size(memory.appKb)), make('div', 'side', `${memory.appCpu.toFixed(1)}%`)));
    find('#memory-gpu').textContent = memory.gpu ? 'Pages are drawn by the graphics card.' : 'The graphics card is not in use: the processor draws the pages and works more.';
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
    ['Site', info.host], ['Issued to', info.subject], ['Issued by', info.issuer],
    ['Chain', info.chain.join(' < ')], ['Valid', `${time(info.validFrom)} to ${time(info.validTo)}`],
    ['Fingerprint', info.fingerprint], ['Checked', time(info.checkedAt)],
  ] : [];
  find('#certificate-details').replaceChildren(...rows.flatMap(([name, value]) => [make('dt', '', name), make('dd', '', value)]));

  const others = status?.otherLocalHosts ?? [];
  const shown = others.slice(0, 20).join(', ') + (others.length > 20 ? ` and ${others.length - 20} more` : '');
  find('#certificate-others').textContent = others.length
    ? `Other addresses contacted by this workspace with a certificate added to this computer: ${shown}` : '';
  find<HTMLButtonElement>('#check').hidden = info?.verdict === 'none';
}

function draw(next: AppState): void {
  state = next;
  drawBar();
  drawToolbar();
  drawMessage();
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
  if (result.ok) form.closest('dialog')?.close();
  else find('[role=alert]', form).textContent = result.error;
}

// ---- Add and edit a service ---------------------------------------------------------

const serviceForm = find<HTMLFormElement>('#service-form');
type Field = HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement;
const field = (name: string): Field => find<Field>(`[name=${name}]`, serviceForm);
const lines = (text: string): string[] => text.split(/[\n,]/).map((line) => line.trim()).filter(Boolean);
/** Pattern written by the app: it is updated until the user changes it. */
let suggested = '';
/** Service being edited, or null for a new one. */
let edited: string | null = null;

for (const category of new Set(CATALOG.map((entry) => entry.category))) {
  find('#catalog').append(make('span', '', category), make('div', '', ...CATALOG.filter((entry) => entry.category === category).map((entry) => button(entry.name, () => {
    field('name').value = entry.name;
    field('code').value = entry.code;
    field('startUrl').value = entry.startUrl;
    field('keep').value = entry.keep.join('\n');
    field('auth').value = entry.auth.join('\n');
    find('#catalog-note').textContent = entry.note ?? '';
    find('#catalog-note').hidden = !entry.note;
  }))));
}

field('startUrl').addEventListener('input', () => {
  if (field('keep').value !== suggested) return;
  suggested = suggestPattern(field('startUrl').value) ?? '';
  field('keep').value = suggested;
});
field('name').addEventListener('input', () => {
  if (!edited) field('code').value = field('name').value.trim().slice(0, 2).toUpperCase();
});

function openServiceForm(service: Service | null): void {
  serviceForm.reset();
  suggested = '';
  edited = service?.id ?? null;
  find('#service-title').textContent = service ? `Edit ${service.name}` : 'Add a service';
  find('#service-save').textContent = service ? 'Save' : 'Add';
  find('#catalog').hidden = service !== null;
  find('#service-extra').hidden = service === null;
  find('#catalog-note').hidden = true;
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
    for (const name of ['muted', 'forceDark', 'awakeOnBattery'] as const) field(name).checked = service[name];
    fill('scheduleId', [['', 'Always'], ...state.config.settings.schedules.map((item): [string, string] => [item.id, item.name])], service.scheduleId ?? '');
    fill('hibernateAfter', [['', 'Same as the others'], ...minutes(service.hibernateAfter ?? 0, 'Never')], service.hibernateAfter === null ? '' : String(service.hibernateAfter));
    fill('checkEvery', [['', 'Same as the others'], ...minutes(service.checkEvery ?? 0, 'Never')], service.checkEvery === null ? '' : String(service.checkEvery));
    field('icon').value = service.icon;
    fill('homeAfter', minutes(service.homeAfter, 'Never'), String(service.homeAfter));
  }
  openDialog('#service-dialog');
}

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
    ...common, muted: field('muted').checked, forceDark: field('forceDark').checked, awakeOnBattery: field('awakeOnBattery').checked,
    scheduleId: field('scheduleId').value || null, homeAfter: Number(field('homeAfter').value),
    hibernateAfter: field('hibernateAfter').value === '' ? null : Number(field('hibernateAfter').value),
    checkEvery: field('checkEvery').value === '' ? null : Number(field('checkEvery').value),
    icon: field('icon').value as Service['icon'],
  });
  void sent.then((result) => finish(serviceForm, result));
});

// ---- Switch to -----------------------------------------------------------------------

const switchText = find<HTMLInputElement>('#switch-text');
let choice = 0;

function drawSwitch(): void {
  const words = switchText.value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = services().filter((service) => {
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
      void desk.select(service.id);
    });
    return option;
  }));
  switchText.setAttribute('aria-activedescendant', found.length ? `option-${choice}` : '');
  document.getElementById(`option-${choice}`)?.scrollIntoView({ block: 'nearest' });
}

function openSwitch(): void {
  switchText.value = '';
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
  find('#login-title').textContent = login.isProxy ? 'The proxy asks for a password' : 'This site asks for a password';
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

function placeToolbar(): void {
  // A button keeps the focus after a click: only the address, being selected, counts.
  const busy = !findForm.hidden || (document.hasFocus() && document.activeElement?.id === 'address');
  void desk.setToolbar(wanted.pointer || wanted.load || busy);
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
  document.body.dataset.toolbar = state.config.settings.toolbar;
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
  button.title = 'Copied';
  setTimeout(() => { button.replaceChildren(icon('copy')); button.title = 'Copy address'; }, 1500);
});
find<HTMLInputElement>('#address').addEventListener('focus', (event) => (event.target as HTMLInputElement).select());
onClick('#home', () => desk.home());
onClick('#reload', () => desk.reload());
onClick('#more', () => { const service = activeService(); return service && desk.serviceMenu(service.id); });
onClick('#retry', () => {
  const service = activeService();
  if (!service) return undefined;
  return state.status[service.id]?.hibernated ? desk.select(service.id) : desk.reload();
});
onClick('#bring-back', () => { const service = activeService(); return service && desk.attach(service.id); });
onClick('#switch', openSwitch);
onClick('#add-service', () => openServiceForm(null));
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
onClick('#energy', () => { showTab('Energy'); openSettings(); });
onClick('#privacy', () => desk.setPrivacy(true));
onClick('#show', () => desk.setPrivacy(false));
onClick('#certificate', () => openDialog('#certificate-dialog'));
onClick('#check', async () => {
  const check = find<HTMLButtonElement>('#check');
  const alert = find('[role=alert]', find('#certificate-dialog'));
  check.disabled = true;
  check.textContent = 'Checking';
  const result = await desk.checkCertificate();
  alert.textContent = result.ok ? '' : result.error;
  check.disabled = false;
  check.textContent = 'Check now';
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
edge.addEventListener('pointerdown', (event) => {
  const { position } = state.config.settings.bar;
  if (position === 'top') return;
  // Follows the pointer outside the window too, where the system allows it.
  edge.setPointerCapture(event.pointerId);
  // The page would take the pointer as soon as it passes over it.
  void desk.setPanelOpen(true);
  let width = state.config.settings.bar.size;
  const events = new AbortController();
  const stop = (): void => {
    if (events.signal.aborted) return;
    events.abort();
    void desk.updateSettings({ bar: { position, size: width } }).then(() => desk.setPanelOpen(false));
  };
  // On the window, not on the edge: hiding the page can release the pointer.
  addEventListener('pointermove', (next) => {
    // Sent by the system when the page is hidden: nobody moved the pointer.
    if (next.buttons === 0) return;
    width = barFrom(position, next.clientX, innerWidth);
    setBar(position, width);
  }, { signal: events.signal });
  addEventListener('pointerup', stop, { signal: events.signal });
  addEventListener('pointercancel', stop, { signal: events.signal });
  // Released outside the window: the next click or a change of app ends it.
  addEventListener('pointerdown', stop, { signal: events.signal, capture: true });
  addEventListener('blur', stop, { signal: events.signal });
});
edge.addEventListener('keydown', (event) => {
  const { position, size: width } = state.config.settings.bar;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const wider = (event.key === 'ArrowRight') === (position === 'left');
  void desk.updateSettings({ bar: { position, size: Math.min(BAR_MAX, Math.max(BAR_MIN, width + (wider ? 16 : -16))) } });
});

// ---- Start -----------------------------------------------------------------------------------------

document.documentElement.style.setProperty('--toolbar', `${TOOLBAR_HEIGHT}px`);
document.documentElement.style.setProperty('--topbar', `${TOP_BAR_HEIGHT}px`);
desk.onState(draw);
desk.onCommand((command) => {
  if (command.name === 'edge' && pointer !== 'inside') movePointer(command.near ? 'edge' : 'away');
  if (command.name === 'find') openFind();
  if (command.name === 'switch') openSwitch();
  if (command.name === 'settings') openSettings();
  if (command.name === 'edit') openServiceForm(serviceById(command.serviceId) ?? null);
});
draw(await desk.getState());

// The charge is known only here, by the browser (see core/power.ts).
type Battery = EventTarget & { charging: boolean; level: number };
const { getBattery } = navigator as Navigator & { getBattery?: () => Promise<Battery> };
void getBattery?.call(navigator).then((battery) => {
  const report = (): void => void desk.reportBattery(battery.charging, battery.level);
  battery.addEventListener('chargingchange', report);
  battery.addEventListener('levelchange', report);
  report();
}, () => undefined);
