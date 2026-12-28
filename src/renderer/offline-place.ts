/** The place of the offline pages in the bar and on Home. */
import { locale, t } from '../core/i18n.js';
import type { OfflineRule } from '../core/offline.js';
import { code, desk, icon, isPressing, state } from './context.js';
import { button, find, make } from './dom.js';
import { drawOpenCopies, openCopies, progressBar, updateButton } from './offline-copies.js';
import { add, openForm } from './offline-form.js';
import { drawReader, onReaderChange, openInReader, ruleInReader, show } from './offline-reader.js';
import { newestCopy, shape, statusOf } from './offline-text.js';

/** The part of the bar with the offline pages. It is always the same element. */
export const section = make('section', 'group offline');

/** Reads the newest copy of a rule. Without one, the list tells why. */
export function read(rule: OfflineRule): void {
  const [newest] = state.offline.editions[rule.id] ?? [];
  if (!newest) return openCopies();
  openInReader({ ruleId: rule.id, editionId: newest.id, url: null, top: 0 });
}

/** How far the update is, as a circle that closes. */
function ring(share: number): SVGElement {
  const circle = (name: string): SVGElement => shape('circle', { class: name, cx: 10, cy: 10, r: 7.5, pathLength: 100 });
  const whole = shape('svg', { class: 'ring', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  const done = circle('done');
  done.setAttribute('stroke-dasharray', `${Math.round(share * 100)} 100`);
  whole.append(circle(''), done);
  return whole;
}

function drawTile(rule: OfflineRule): HTMLElement {
  const { offline, config } = state;
  const service = config.services.find((item) => item.id === rule.serviceId);
  const isOpen = ruleInReader() === rule.id;
  const tile = button('', () => read(rule), 'service');
  tile.dataset.rule = rule.id;
  tile.title = `${rule.name}\n${statusOf(rule)}`;
  tile.setAttribute('aria-label', rule.name);
  tile.setAttribute('aria-current', String(isOpen));
  tile.classList.toggle('closed', !offline.editions[rule.id]?.length);
  const mark = offline.run?.ruleId === rule.id ? ring(offline.run.share) : offline.problems[rule.id] ? icon('warn') : null;
  tile.append(service ? code(service) : make('span', 'code', rule.name.slice(0, 2).toUpperCase()), make('span', 'name', rule.name));
  if (mark) tile.append(make('span', 'state', mark));
  tile.addEventListener('contextmenu', () => void desk.offlineMenu(rule.id));
  const line = make('div', 'tile', tile);
  line.classList.toggle('current', isOpen);
  return line;
}

let sectionKey = '';
function drawSection(): void {
  const { config, offline, status } = state;
  const key = JSON.stringify([config.offline, offline, config.settings.offline.folded, locale(), ruleInReader(),
    config.workspaces.map((item) => item.color), config.services.map((item) => [item.id, item.code, item.workspaceId, status[item.id]?.icon])]);
  if (key === sectionKey || isPressing) return;
  sectionKey = key;
  const { folded } = config.settings.offline;
  const fold = button('', () => desk.updateSettings({ offline: { ...state.config.settings.offline, folded: !folded } }), 'fold');
  fold.append(make('span', 'arrow', '▼'));
  fold.setAttribute('aria-expanded', String(!folded));
  fold.setAttribute('aria-label', t('Show the offline pages'));
  const list = button('', openCopies, 'copies');
  // Folded, the tile with the ring is not in sight.
  list.append(folded && offline.run ? ring(offline.run.share) : icon('offline'), make('span', 'label', t('Offline')));
  list.title = t('Offline pages: copies, downloads and search');
  list.setAttribute('aria-label', list.title);
  const more = button('', add, 'more');
  more.append(icon('add'));
  more.title = t('Add an offline page');
  more.setAttribute('aria-label', more.title);
  const empty = button(t('Add an offline page'), add, 'empty');
  section.classList.toggle('folded', folded);
  section.replaceChildren(make('h2', '', fold, list, more), ...(config.offline.length > 0 ? config.offline.map(drawTile) : [empty]));
}

let homeKey = '';
function drawHomeList(): void {
  const { config, offline } = state;
  const key = JSON.stringify([config.offline, offline, locale(), config.services.map((item) => [item.id, item.name])]);
  if (key === homeKey || isPressing) return;
  homeKey = key;
  find('#home-offline').hidden = config.offline.length === 0;
  find('#home-offline-list').replaceChildren(...config.offline.map((rule) => {
    const open = button('', () => read(rule), 'read');
    open.append(icon('offline'), make('span', '', make('strong', '', rule.name), make('div', 'hint', statusOf(rule)), ...progressBar(rule)));
    return make('div', 'line', open, updateButton(rule));
  }));
}
onReaderChange(drawSection);

/** Reads a rule, or opens its choices, as asked by its menu. */
export function runRule(ruleId: string, action: 'read' | 'edit'): void {
  const rule = state.config.offline.find((item) => item.id === ruleId);
  if (rule) { if (action === 'read') read(rule); else openForm(rule); }
}

/** Opens the newest copy of a service. */
export function openNewest(serviceId: string): void {
  const copy = newestCopy(state, serviceId);
  if (copy) void show({ ruleId: copy.ruleId, editionId: copy.edition.id, url: null, top: 0 });
}

/** Follows a new state, in every place where offline pages are shown. */
export function drawOffline(): void {
  drawReader();
  drawSection();
  drawHomeList();
  drawOpenCopies();
}
