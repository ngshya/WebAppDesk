/** The dialog where the user chooses what to save. */
import { t } from '../core/i18n.js';
import { isSameSite, KEEP_CHOICES, NEW_RULE, type OfflineRule, typedAddress, WIDTH_MAX, WIDTH_MIN } from '../core/offline.js';
import { desk, state } from './context.js';
import { finish, openDialog } from './dialogs.js';
import { find, make } from './dom.js';
import { close, scroller } from './offline-reader.js';

/** What to do when the user has added something to save. */
let added = (): void => undefined;
export const onRuleAdded = (action: () => void): void => { added = action; };

const form = find<HTMLFormElement>('#offline-form');
type Field = HTMLInputElement & HTMLSelectElement;
const field = (name: string): Field => find<Field>(`[name=${name}]`, form);
field('copies').append(...KEEP_CHOICES.map((count) => new Option(String(count))));
const previews = find('#offline-previews');
const note = find('#offline-note');
let edited: Partial<OfflineRule> & Pick<OfflineRule, 'serviceId'> = { serviceId: '' };

/** Width that pages have now in this window. */
const presentWidth = (): number => Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(find('main').clientWidth || find('#home-page').clientWidth || scroller.clientWidth || find('#browser').clientWidth)));
const chosenWidth = (): number => ({ now: presentWidth(), read: 800 })[field('widthKind').value] ?? Number(field('width').value);

function readForm(): OfflineRule {
  const number = (name: string): number => Number(field(name).value);
  return {
    id: edited.id ?? '', serviceId: field('serviceId').value, name: field('name').value, url: field('url').value.trim(),
    depth: number('depth'), maxPages: number('maxPages'), maxMb: number('maxMb'), width: chosenWidth(),
    look: field('look').value as OfflineRule['look'], keep: number('copies'), every: number('every'), time: field('time').value || null, extra: edited.extra ?? [],
  };
}

function drawWidth(): void {
  find('#offline-width').hidden = field('widthKind').value !== 'own';
  field('widthKind').options[0]!.textContent = t('As I see it now, {width} px', { width: presentWidth() });
}

const drawTime = (): void => { find('#offline-time').hidden = field('every').value !== '24'; };
field('every').addEventListener('change', () => {
  field('time').value ||= NEW_RULE.time;
  drawTime();
});

export function openForm(rule: Partial<OfflineRule> & Pick<OfflineRule, 'serviceId' | 'url' | 'name'>): void {
  edited = { ...rule, id: rule.id ?? crypto.randomUUID() };
  const isNew = rule.id === undefined;
  const values = { ...NEW_RULE, width: presentWidth(), ...rule };
  field('time').value = values.time ?? '';
  for (const name of ['name', 'url', 'depth', 'maxPages', 'maxMb', 'look', 'every', 'width'] as const) field(name).value = String(values[name]);
  drawTime();
  field('copies').value = String(values.keep);
  field('serviceId').replaceChildren(new Option(t('That of the small browser'), ''), ...state.config.services.map((item) => new Option(item.name, item.id)));
  field('serviceId').value = rule.serviceId;
  // The copies made until now belong to it.
  field('serviceId').disabled = !isNew;
  isNameOwn = !isNew;
  field('widthKind').value = isNew ? 'now' : values.width === 800 ? 'read' : 'own';
  drawWidth();
  previews.replaceChildren();
  note.textContent = '';
  find('#offline-title').textContent = isNew ? t('Save for offline reading') : t('Change what is saved');
  find('#offline-save').textContent = isNew ? t('Save and download') : t('Save');
  form.dataset.kind = isNew ? 'new' : 'old';
  openDialog('#offline-dialog');
}

for (const name of ['widthKind', 'width', 'look', 'url'] as const) {
  // What the preview showed is no longer true.
  field(name).addEventListener('change', () => { drawWidth(); previews.replaceChildren(); note.textContent = ''; });
}
/** A proposal follows the address, what the user wrote does not. */
let isNameOwn = false;
field('name').addEventListener('input', () => { isNameOwn = true; });
field('url').addEventListener('change', () => {
  const given = field('url').value.trim();
  field('url').value = typedAddress(given) ?? given;
  if (form.dataset.kind !== 'new' || !field('url').validity.valid || !given) return;
  const { value } = field('url');
  field('serviceId').value = state.config.services.find((item) => isSameSite(item.startUrl, value))?.id ?? '';
  if (!isNameOwn) field('name').value = new URL(value).hostname.replace(/^www\./, '');
});
/** The site is looked at first: what is answered there is true for the copies too. */
export function add(): void {
  for (const dialog of document.querySelectorAll('dialog')) dialog.close();
  close();
  void desk.browse('');
  find('#browser-address').focus();
}
let previewed = 0;
find('#offline-preview').addEventListener('click', () => {
  const start = find<HTMLButtonElement>('#offline-preview');
  const mine = previewed += 1;
  start.disabled = true;
  note.textContent = t('Opening the page. It takes a few seconds.');
  previews.replaceChildren();
  void desk.previewOffline(readForm()).then((result) => {
    if (mine !== previewed) return;
    note.textContent = result.error ?? [t('The first page has {count} links that can be followed.', { count: result.links }),
      result.pictures.some((item) => item.forced) && t('This site has no dark theme: its colors are turned around.')].filter(Boolean).join(' ');
    previews.replaceChildren(...result.pictures.map((item) => {
      const image = make('img');
      image.src = item.image;
      image.alt = item.look === 'light' ? t('Light') : t('Dark');
      return image;
    }));
  }).finally(() => { start.disabled = false; });
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const rule = readForm();
  void desk.saveOfflineRule(rule).then((result) => {
    finish(form, result);
    if (result.ok && form.dataset.kind === 'new') {
      void desk.browserGo('close');
      added();
      void desk.updateOffline(rule.id);
    }
  });
});
