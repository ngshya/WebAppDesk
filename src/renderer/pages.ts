/** The toolbar and the area of the pages: messages, split view and search in the page. */
import { t } from '../core/i18n.js';
import type { Service } from '../core/model.js';
import { RATIO_MAX, RATIO_MIN, SPLIT_GAP } from '../core/split.js';
import { explain } from './certificate-text.js';
import { activeService, desk, drawn, serviceById, services, state, whenChanged } from './context.js';
import { find } from './dom.js';
import { follow } from './follow.js';
import { newestCopy, whenSaved } from './offline-text.js';
import { offline } from './panels.js';
import { openPicker } from './service-form.js';

export function drawToolbar(): void {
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

  const address = find<HTMLInputElement>('#address');
  const url = status?.opened ? status.url : '';
  // Writing it again would cancel what the user is selecting.
  if (address.value !== url) address.value = url;
  find('#place').hidden = !url;

  const split = find('#split');
  split.title = state.config.split ? t('Close split view') : t('Split view: another service beside this one');
  split.setAttribute('aria-label', state.config.split ? t('Close split view') : t('Split view'));
  split.hidden = !service;
  // While two pages are open, a button with words: the way out must be seen at once.
  split.classList.toggle('exit', Boolean(state.config.split));
  find('span', split).textContent = state.config.split ? t('Close split view') : '';

  const { matches = 0, current = 0 } = state.find ?? {};
  find('#find-count').textContent = state.find ? t('{current} of {matches}', { current, matches }) : '';
}

export const panes = [...document.querySelectorAll<HTMLElement>('.pane')];
/** Services on the screen, from left to right. */
export const onScreen = (): Array<Service | undefined> => {
  const { split } = state.config;
  return split ? [serviceById(split.left), serviceById(split.right)] : [activeService()];
};

/** Places the two parts of the split view under their pages. */
export function drawSplit(): void {
  const { split, activeServiceId } = state.config;
  document.body.toggleAttribute('data-split', split !== null);
  find('#panes').hidden = panes[1]!.hidden = split === null;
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

export function drawMessage(pane: HTMLElement, service: Service | undefined): void {
  const index = panes.indexOf(pane);
  const status = service && state.status[service.id];
  const error = status?.error;
  // The last view is asked for only when it is needed: it is a whole picture.
  const wanted = service && (status?.hibernated || status?.waking) && !error ? service.id : null;
  const { blurLastView, networkOff } = state.config.settings;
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
      drawMessage(pane, onScreen()[index]);
    });
  });

  const isNew = services().length === 0;
  let [title, text] = ['', ''];
  // Without a service there is the Home page, drawn apart.
  if (isNew) [title, text] = [t('Welcome to WebAppDesk'), t('Put your chats, mail and tools in one window. Start with the services that you use.')];
  else if (!service) title = '';
  else if (networkOff) [title, text] = [t('The network is off'), t('{name} is closed until you turn it back on. The offline copies can be read.', { name: service.name })];
  else if (error) [title, text] = [t('{name} is not available', { name: service.name }), error];
  else if (status?.detached) [title, text] = [t('{name} is in its own window', { name: service.name }), ''];
  else if (status?.hibernated) [title, text] = [t('{name} is hibernated', { name: service.name }), t('It uses no memory and receives no messages.')];
  else if (status?.waking) [title, text] = [find('.last-view', pane).hidden ? t('Waking up') : t('Waking up. This is the last view.'), ''];

  const box = find('.message', pane);
  box.hidden = !title;
  box.classList.toggle('small', Boolean(status?.waking));
  find('h1', box).textContent = title;
  find('p', box).textContent = text;
  find('.choose', box).hidden = !isNew;
  const again = find('.retry', box);
  again.hidden = !error && !status?.hibernated && !(networkOff && service);
  again.textContent = networkOff ? t('Turn on the network') : error ? t('Try again') : t('Wake up');
  find('.bring-back', box).hidden = !status?.detached;
  const copy = service && (error || networkOff) ? newestCopy(state, service.id) : null;
  const read = find('.offline-copy', box);
  read.hidden = !copy;
  read.textContent = copy ? t('Read the copy of {date}', { date: whenSaved(copy.edition.at) }) : '';
}

for (const [index, pane] of panes.entries()) {
  find('.choose', pane).addEventListener('click', () => openPicker());
  const retry = async (): Promise<void> => {
    const service = onScreen()[index];
    if (!service) return;
    if (state.config.settings.networkOff) return desk.setNetworkOff(false);
    const isAsleep = state.status[service.id]?.hibernated;
    // The action concerns the service in use: this one, from now on.
    if (isAsleep || service.id !== state.config.activeServiceId) await desk.select(service.id);
    if (!isAsleep) await desk.reload();
  };
  find('.retry', pane).addEventListener('click', () => void retry());
  find('.offline-copy', pane).addEventListener('click', () => { const service = onScreen()[index]; if (service) offline.openNewest(service.id); });
  find('.bring-back', pane).addEventListener('click', () => { const service = onScreen()[index]; if (service) void desk.attach(service.id); });
}

// ---- Split view ------------------------------------------------------------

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

// ---- Find in page ----------------------------------------------------------

const findForm = find<HTMLFormElement>('#find');
const findText = find<HTMLInputElement>('input', findForm);

export function openFind(): void {
  if (!activeService()) return;
  findForm.hidden = false;
  find('header').classList.add('finding');
  findText.focus();
  findText.select();
}
export function closeFind(): void {
  if (findForm.hidden) return;
  findForm.hidden = true;
  find('header').classList.remove('finding');
  void desk.stopFind();
}
findText.addEventListener('input', () => void desk.find(findText.value, true));
findForm.addEventListener('submit', (event) => { event.preventDefault(); void desk.find(findText.value, true); });
findForm.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.isComposing) closeFind(); });
find('#find-previous').addEventListener('click', () => void desk.find(findText.value, false));
find('#find-close').addEventListener('click', closeFind);
