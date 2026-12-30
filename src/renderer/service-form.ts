/** Adds and edits a service, from the list or by hand. */
import { allowsOnePage, CATALOG, type CatalogEntry, freeName } from '../core/catalog.js';
import { t } from '../core/i18n.js';
import { suggestPattern } from '../core/links.js';
import type { NewService, Service } from '../core/model.js';
import { activeService, code, desk, serviceById, services, state } from './context.js';
import { finish, openDialog } from './dialogs.js';
import { button, find, make, minutes } from './dom.js';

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

export function openServiceForm(service: Service | null): void {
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
    field('hibernateAfter').disabled = service.awakeOnBattery;
    field('icon').value = service.icon;
    fill('homeAfter', minutes(service.homeAfter, t('Never')), String(service.homeAfter));
  }
  openDialog('#service-dialog');
}

// Always awake wins over the time: with both to choose, one would seem to deny the other.
field('awakeOnBattery').addEventListener('change', () => { field('hibernateAfter').disabled = field('awakeOnBattery').checked; });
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

// ---- Choose from the list --------------------------------------------------

const pickDialog = find<HTMLDialogElement>('#pick-dialog');
const pickWorkspace = find<HTMLSelectElement>('#pick-workspace');
const pickSearch = find<HTMLInputElement>('#pick-search');
/** Chosen entries of each workspace, so that both can be filled in one go. */
const picked = new Map<string, Set<CatalogEntry>>();
const hostOf = (address: string): string => new URL(address).host;

export function openPicker(): void {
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
