/**
 * The interface. It draws the state and sends requests; it decides nothing.
 * Text always goes through `textContent`, so names and addresses typed by the
 * user or sent by a site can never become code.
 */
import { CATALOG } from '../core/catalog.js';
import { SIDEBAR_WIDTH, TOOLBAR_HEIGHT } from '../core/layout.js';
import { suggestPattern } from '../core/links.js';
import type { AppState, DeskApi, Result, Service, Workspace } from '../core/model.js';
import { explain } from './certificate-text.js';

const desk = (window as unknown as { desk: DeskApi }).desk;
let state: AppState;
/** Service being dragged in the side bar. */
let dragged: string | null = null;

/** Finds an element that must exist: a missing one is a mistake in the HTML. */
function find<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

function make(tag: string, className: string, text = ''): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

const activeService = (): Service | undefined =>
  state.config.services.find((item) => item.id === state.config.activeServiceId);

// ---- Drawing -----------------------------------------------------------------

function drawService(service: Service): HTMLElement {
  const status = state.status[service.id];
  const button = make('button', 'service') as HTMLButtonElement;
  button.dataset.id = service.id;
  button.draggable = true;
  button.classList.toggle('closed', !status?.opened);
  button.setAttribute('aria-current', String(service.id === state.config.activeServiceId));
  button.setAttribute('aria-label', status?.unread ? `${service.name}, ${status.unread} unread` : service.name);
  button.append(make('span', 'code', service.code), make('span', 'name', service.name));
  if (status?.unread) button.append(make('span', 'unread', status.unread > 99 ? '99+' : String(status.unread)));
  button.addEventListener('click', () => void desk.select(service.id));

  // Reordering: the dragged service goes before the one it is dropped on.
  const accepts = (): boolean => dragged !== null && dragged !== service.id
    && state.config.services.find((item) => item.id === dragged)?.workspaceId === service.workspaceId;
  button.addEventListener('dragstart', () => { dragged = service.id; });
  button.addEventListener('dragend', () => { dragged = null; drawGroups(); });
  button.addEventListener('dragover', (event) => {
    if (!accepts()) return;
    event.preventDefault();
    button.classList.add('drop');
  });
  button.addEventListener('dragleave', () => button.classList.remove('drop'));
  button.addEventListener('drop', (event) => {
    event.preventDefault();
    if (accepts() && dragged) void desk.moveService(dragged, service.id);
  });
  return button;
}

function drawGroup(workspace: Workspace): HTMLElement {
  const group = make('section', 'group');
  group.style.setProperty('--color', workspace.color);
  const title = make('h2', '');
  title.append(make('span', 'dot'), make('span', '', workspace.name));
  group.append(title, ...state.config.services.filter((item) => item.workspaceId === workspace.id).map(drawService));
  // Dropping on the title moves the service to the end of its workspace.
  title.addEventListener('dragover', (event) => {
    if (state.config.services.find((item) => item.id === dragged)?.workspaceId === workspace.id) event.preventDefault();
  });
  title.addEventListener('drop', () => { if (dragged) void desk.moveService(dragged, null); });
  return group;
}

function drawGroups(): void {
  // Replacing the buttons during a drag would cancel it.
  if (dragged) return;
  const focused = (document.activeElement as HTMLElement | null)?.dataset.id;
  find('#groups').replaceChildren(...state.config.workspaces.map(drawGroup));
  if (focused) document.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();
}

function drawToolbar(): void {
  const service = activeService();
  const status = service && state.status[service.id];
  for (const id of ['home', 'reload', 'browser', 'remove']) find<HTMLButtonElement>(`#${id}`).disabled = !service;
  find('#title').textContent = service ? `${service.name}${status?.loading ? ' (loading)' : ''}` : '';

  const chip = find('#certificate');
  const { chip: text, tone } = explain(status?.certificate ?? null);
  chip.hidden = !status?.opened;
  chip.textContent = text;
  chip.title = 'Certificate details';
  chip.className = tone;
}

function drawMessage(): void {
  const service = activeService();
  const error = service && state.status[service.id]?.error;
  find('#message h1').textContent = error ? `${service.name} is not available` : service ? '' : 'Choose a service';
  find('#message p').textContent = error || (service ? '' : 'Pick one on the left, or add your own. A service uses memory only after you open it.');
  find('#retry').hidden = !error;
}

const time = (value: number): string => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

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
  drawGroups();
  drawToolbar();
  drawMessage();
  drawCertificate();
}

// ---- Dialogs -----------------------------------------------------------------

function openDialog(id: string): HTMLDialogElement {
  const dialog = find<HTMLDialogElement>(id);
  find('[role=alert]', dialog).textContent = '';
  // The page of the service would cover the dialog: it is hidden meanwhile.
  void desk.setPanelOpen(true);
  dialog.showModal();
  return dialog;
}

for (const dialog of document.querySelectorAll('dialog')) {
  // `close` also covers the Esc key.
  dialog.addEventListener('close', () => void desk.setPanelOpen(false));
  find('[data-close]', dialog).addEventListener('click', () => dialog.close());
}

/** Shows the reason in the dialog, or closes it when all went well. */
function finish(form: HTMLElement, result: Result): void {
  const dialog = form.closest('dialog');
  if (result.ok) dialog?.close();
  else find('[role=alert]', form).textContent = result.error;
}

const serviceForm = find<HTMLFormElement>('#service-form');
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const field = (name: string): Field => find<Field>(`[name=${name}]`, serviceForm);
const lines = (text: string): string[] => text.split(/[\n,]/).map((line) => line.trim()).filter(Boolean);
/** Pattern written by the app: it is updated until the user changes it. */
let suggested = '';

for (const entry of CATALOG) {
  const button = make('button', '', entry.name) as HTMLButtonElement;
  button.type = 'button';
  button.title = entry.category;
  button.addEventListener('click', () => {
    field('name').value = entry.name;
    field('code').value = entry.code;
    field('startUrl').value = entry.startUrl;
    field('keep').value = entry.keep.join('\n');
    field('auth').value = entry.auth.join('\n');
  });
  find('#catalog').append(button);
}

field('startUrl').addEventListener('input', () => {
  if (field('keep').value !== suggested) return;
  suggested = suggestPattern(field('startUrl').value) ?? '';
  field('keep').value = suggested;
});
field('name').addEventListener('input', () => {
  field('code').value = field('name').value.trim().slice(0, 2).toUpperCase();
});

find('#add-service').addEventListener('click', () => {
  serviceForm.reset();
  suggested = '';
  field('workspaceId').replaceChildren(...state.config.workspaces.map((item) => new Option(item.name, item.id)));
  field('workspaceId').value = activeService()?.workspaceId ?? state.config.workspaces[0]?.id ?? '';
  openDialog('#service-dialog');
});
serviceForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void desk.addService({
    name: field('name').value, code: field('code').value, workspaceId: field('workspaceId').value,
    startUrl: field('startUrl').value, keep: lines(field('keep').value), auth: lines(field('auth').value),
  }).then((result) => finish(serviceForm, result));
});

const workspaceForm = find<HTMLFormElement>('#workspace-form');
find('#add-workspace').addEventListener('click', () => {
  workspaceForm.reset();
  openDialog('#workspace-dialog');
});
workspaceForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(workspaceForm);
  void desk.addWorkspace(String(data.get('name')), String(data.get('color'))).then((result) => finish(workspaceForm, result));
});

// ---- Toolbar -----------------------------------------------------------------

find('#home').addEventListener('click', () => void desk.home());
find('#reload').addEventListener('click', () => void desk.reload());
find('#retry').addEventListener('click', () => void desk.reload());
find('#browser').addEventListener('click', () => void desk.openInBrowser());
find('#remove').addEventListener('click', () => {
  const service = activeService();
  if (service) void desk.removeService(service.id);
});
find('#certificate').addEventListener('click', () => openDialog('#certificate-dialog'));
find('#check').addEventListener('click', async () => {
  const button = find<HTMLButtonElement>('#check');
  const alert = find('[role=alert]', find('#certificate-dialog'));
  button.disabled = true;
  button.textContent = 'Checking';
  const result = await desk.checkCertificate();
  alert.textContent = result.ok ? '' : result.error;
  button.disabled = false;
  button.textContent = 'Check now';
});

// ---- Start -------------------------------------------------------------------

document.documentElement.style.setProperty('--sidebar', `${SIDEBAR_WIDTH}px`);
document.documentElement.style.setProperty('--toolbar', `${TOOLBAR_HEIGHT}px`);
desk.onState(draw);
draw(await desk.getState());
