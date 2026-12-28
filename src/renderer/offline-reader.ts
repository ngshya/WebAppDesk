/**
 * The reader. A saved page is a picture. Over it there are its links, which can be
 * clicked, and its text, which is not seen but can be selected.
 */
import { t } from '../core/i18n.js';
import { type Look, type OfflinePage, type OfflineShot, plain } from '../core/offline.js';
import { desk, state } from './context.js';
import { releasePanel } from './dialogs.js';
import { button, find, make } from './dom.js';
import { shape, whenSaved } from './offline-text.js';

/** How long all the links are shown the first time, to tell that they work. */
const HINT_MS = 2_500;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const reader = find('#reader');
export const scroller = find('#reader-page');
const sheet = find('#reader-sheet');
const missing = find('#reader-missing');
const target = find('#reader-target');

interface Place { ruleId: string; editionId: string; url: string | null; top: number }
/** Pages before the one that is open, with how far they were read. */
let past: Place[] = [];
let page: OfflinePage | null = null;
export let look: Look = 'light';
let zoom = 1;
/** Service in use when the reader was opened: when it changes, the reader closes. */
let openedOver: string | null = null;
let hasHinted = false;
/** Counts the requests: only the answer to the last one is drawn. */
let asked = 0;

/** What to do when another page is on the screen, or none. */
let changed = (): void => undefined;
export const onReaderChange = (action: () => void): void => { changed = action; };

export const isReading = (): boolean => !reader.hidden;
/** Rule of the page on the screen. */
export const ruleInReader = (): string | null => (isReading() ? page?.ruleId ?? null : null);

/** Opens a page from outside the reader: there is nothing to go back to. */
export function openInReader(place: Place, words?: string): void {
  past = [];
  void show(place, words);
}

export async function show(place: Place, words = ''): Promise<boolean> {
  const mine = asked += 1;
  const next = await desk.offlinePage(place.ruleId, place.editionId, place.url);
  if (!next || mine !== asked) return false;
  // The list of the copies opens over the reader too.
  for (const dialog of document.querySelectorAll('dialog')) dialog.close();
  if (reader.hidden) {
    reader.hidden = false;
    openedOver = state.config.activeServiceId;
    document.body.toggleAttribute('data-reading', true);
    if (state.browser) void desk.browserGo('close');
    // The page of the service would cover the reader.
    void desk.setPanelOpen(true);
  }
  page = next;
  const wanted: Look = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  look = next.shots[look] && past.length > 0 ? look : next.shots[wanted] ? wanted : next.shots.light ? 'light' : 'dark';
  drawPage(words);
  changed();
  if (!words) scroller.scrollTop = place.top;
  scroller.focus({ preventScroll: true });
  if (!hasHinted) {
    hasHinted = true;
    sheet.classList.add('all');
    setTimeout(showLinks, HINT_MS);
  }
  return true;
}

export function close(): void {
  if (reader.hidden) return;
  asked += 1;
  reader.hidden = true;
  document.body.removeAttribute('data-reading');
  past = [];
  page = null;
  // Pictures of whole pages: their memory is given back at once. See `freePictures`.
  sheet.replaceChildren();
  changed();
  void desk.fitWindow(null);
  releasePanel();
}

function goTo(ruleId: string, editionId: string, url: string): void {
  if (!page) return;
  const here: Place = { ruleId: page.ruleId, editionId: page.editionId, url: page.url, top: scroller.scrollTop };
  past.push(here);
  void show({ ruleId, editionId, url, top: 0 }).then((done) => { if (!done) past = past.filter((item) => item !== here); });
}

function goBack(): void {
  const place = past.pop();
  if (place) void show(place);
}

const showLinks = (): void => { sheet.classList.toggle('all', state.config.settings.offline.showLinks); };

function drawBar(): void {
  if (!page) return;
  find('#reader-title').textContent = page.title;
  find('#reader-date').textContent = t('Copy of {date}', { date: whenSaved(page.at) });
  find<HTMLButtonElement>('#reader-back').disabled = past.length === 0;
  find('#reader-links').setAttribute('aria-pressed', String(state.config.settings.offline.showLinks));
  find<HTMLButtonElement>('#reader-online').disabled = state.config.settings.networkOff;
  find('#reader-pin').setAttribute('aria-pressed', String(page.pinned));
  const other = find('#reader-look');
  other.hidden = !page.shots.light || !page.shots.dark;
  other.textContent = look === 'light' ? t('Dark') : t('Light');
}

function drawPage(words = ''): void {
  const shot = page?.shots[look];
  if (!page || !shot) return;
  drawBar();
  missing.hidden = true;
  target.hidden = true;
  const strips = shot.strips.map(({ address, height }) => {
    const image = make('img');
    image.alt = '';
    image.draggable = false;
    // Only the parts near the screen are read and drawn.
    image.loading = 'lazy';
    image.decoding = 'async';
    image.style.aspectRatio = `${shot.width} / ${height}`;
    image.src = address;
    return image;
  });
  const layer = shape('svg', { viewBox: `0 0 ${shot.width} ${shot.height}` });
  const found = drawText(layer, shot, words);
  for (const link of shot.links) layer.append(drawLink(link));
  sheet.replaceChildren(...strips, layer);
  sheet.classList.toggle('dark', look === 'dark');
  sheet.classList.toggle('all', state.config.settings.offline.showLinks);
  fit();
  scroller.scrollTop = found === null ? 0 : Math.max(0, found * scaleOf(shot) - 120);
}

/** Text over the picture, not seen. @returns The height of the first match of the search. */
function drawText(layer: SVGElement, shot: OfflineShot, words: string): number | null {
  const wanted = plain(words.trim());
  let first: number | null = null;
  for (const [x, y, width, height, text] of shot.runs) {
    if (wanted && plain(text).includes(wanted)) {
      first ??= y;
      layer.append(shape('rect', { x, y, width, height, class: 'match' }));
    }
    const line = shape('text', { x, y: y + height * 0.8, 'font-size': Math.max(1, height * 0.8), textLength: width, lengthAdjust: 'spacingAndGlyphs' });
    line.textContent = text;
    layer.append(line);
  }
  return first;
}

/** All the places of a link together: picture, title and summary of the same article. */
function drawLink(link: OfflineShot['links'][number]): SVGElement {
  const group = shape('g', { class: `link${link.page ? '' : ' missing'}`, tabindex: 0, role: 'link' });
  const name = link.page ? `${link.page.read ? '✓ ' : ''}${link.page.title}` : `${t('Not in the copy')}: ${link.url}`;
  group.setAttribute('aria-label', name);
  for (const [x, y, width, height] of link.boxes) group.append(shape('rect', { x: x - 2, y: y - 2, width: width + 4, height: height + 4, rx: 5 }));
  const tell = (): void => { target.textContent = name; target.hidden = false; };
  const hush = (): void => { target.hidden = true; };
  group.addEventListener('pointerenter', tell);
  group.addEventListener('focus', tell);
  group.addEventListener('pointerleave', hush);
  group.addEventListener('blur', hush);
  const open = (): void => { if (link.page) goTo(link.page.ruleId, link.page.editionId, link.url); else offerMissing(link); };
  group.addEventListener('click', open);
  group.addEventListener('keydown', (event) => { if ((event as KeyboardEvent).key === 'Enter') open(); });
  return group;
}

/** Says that a page is not there, and what can be done. */
function offerMissing(link: OfflineShot['links'][number]): void {
  const from = page;
  if (!from) return;
  const hide = (): void => { missing.hidden = true; };
  const text = make('span', 'text', t('This page is not in the copy.'));
  missing.replaceChildren(...[text,
    navigator.onLine && !state.config.settings.networkOff && button(t('Open online'), () => { hide(); close(); return desk.openOnline(from.ruleId, link.url); }),
    link.canAsk && button(t('Save it with the next update'), async (): Promise<void> => {
      await desk.askOffline(from.ruleId, link.url);
      text.textContent = t('It will be in the next copy.');
      setTimeout(hide, 2_500);
    }),
    button(t('Close'), hide)].filter((item): item is HTMLElement => Boolean(item)));
  missing.hidden = false;
}

/** Never larger than it was, unless asked: it would lose its sharpness. */
const scaleOf = (shot: OfflineShot): number => Math.min(1, scroller.clientWidth / shot.width) * zoom;
function fit(): void {
  const shot = page?.shots[look];
  if (!shot) return;
  sheet.style.width = `${Math.round(shot.width * scaleOf(shot))}px`;
  // Nothing to do when it already is as it was saved.
  find<HTMLButtonElement>('#reader-fit').disabled = zoom === 1 && scroller.clientWidth === shot.width;
}
find('#reader-fit').addEventListener('click', () => {
  const shot = page?.shots[look];
  if (!shot) return;
  zoom = 1;
  fit();
  // The bars around the page keep their width.
  void desk.fitWindow(innerWidth - scroller.clientWidth + shot.width);
});
new ResizeObserver(fit).observe(scroller);

function changeZoom(step: number): void {
  const middle = (scroller.scrollTop + scroller.clientHeight / 2) / Math.max(1, sheet.offsetHeight);
  zoom = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + step))]!;
  fit();
  scroller.scrollTop = middle * sheet.offsetHeight - scroller.clientHeight / 2;
}

find('#reader-back').addEventListener('click', goBack);
find('#reader-close').addEventListener('click', close);
find('#reader-smaller').addEventListener('click', () => changeZoom(-1));
find('#reader-larger').addEventListener('click', () => changeZoom(1));
find('#reader-online').addEventListener('click', () => { const from = page; if (from) { close(); void desk.openOnline(from.ruleId, from.url); } });
find('#reader-look').addEventListener('click', () => {
  const { scrollTop } = scroller;
  look = look === 'light' ? 'dark' : 'light';
  drawPage();
  scroller.scrollTop = scrollTop;
});
find('#reader-links').addEventListener('click', () => {
  const { offline } = state.config.settings;
  void desk.updateSettings({ offline: { ...offline, showLinks: !offline.showLinks } });
});
find('#reader-pin').addEventListener('click', () => {
  if (!page) return;
  page.pinned = !page.pinned;
  void desk.pinOffline(page.ruleId, page.editionId, page.url, page.pinned);
  drawBar();
});
addEventListener('keydown', (event) => {
  if (reader.hidden || document.querySelector('dialog[open]')) return;
  if (event.key === 'Alt') sheet.classList.add('all');
  if (event.key === 'Escape') { if (missing.hidden) close(); else missing.hidden = true; }
  if (event.key === 'ArrowLeft' && (event.altKey || event.metaKey)) goBack();
});
addEventListener('keyup', (event) => { if (event.key === 'Alt' && !reader.hidden) showLinks(); });
addEventListener('blur', () => { if (!reader.hidden) showLinks(); });
// The button of the mouse for going back.
addEventListener('mouseup', (event) => { if (event.button === 3 && !reader.hidden) goBack(); });
// A click on a service, also on the one in use, or on Home leaves the reader.
for (const id of ['#groups', '#go-home']) {
  // Among the offline pages the reader stays: another one takes its place.
  find(id).addEventListener('click', (event) => { if (!(event.target as Element).closest('.group.offline')) close(); }, { capture: true });
}

/** Follows a new state. */
export function drawReader(): void {
  if (reader.hidden) return;
  const { config, locked, privacy } = state;
  if (locked || privacy || config.activeServiceId !== openedOver) close();
  else { drawBar(); if (!sheet.matches(':empty')) showLinks(); }
}
