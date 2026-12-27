/**
 * Offline reading: what to save, the list of the copies, and the reader.
 *
 * A saved page is a picture. Over it the reader puts its links, which can be
 * clicked, and its text, which is not seen but can be selected.
 */
import { locale, t } from '../core/i18n.js';
import type { AppState, DeskApi, Result, Service } from '../core/model.js';
import { isSameSite, KEEP_CHOICES, NEW_RULE, plain, typedAddress, WIDTH_MAX, WIDTH_MIN, type EditionInfo, type Look, type OfflinePage, type OfflineRule, type OfflineShot } from '../core/offline.js';
import { button, find, make } from './dom.js';

export interface OfflineParts {
  desk: DeskApi;
  state: () => AppState;
  openDialog: (id: string) => HTMLDialogElement;
  finish: (form: HTMLElement, result: Result) => void;
  /** Shows the page of the service again, if nothing else hides it. */
  release: () => void;
  icon: (name: string) => SVGSVGElement;
  /** Icon or initials of a service. */
  code: (service: Service) => HTMLElement;
  /** The mouse is pressed on a button of a list: replacing it would lose the click. */
  isPressing: () => boolean;
}
export interface OfflineView {
  readonly isReading: boolean;
  /** The part of the bar with the offline pages. It is always the same element. */
  readonly section: HTMLElement;
  draw: () => void;
  openForm: (rule: Partial<OfflineRule> & Pick<OfflineRule, 'serviceId' | 'url' | 'name'>) => void;
  openCopies: () => void;
  /** Reads a rule, or opens its choices, as asked by its menu. */
  run: (ruleId: string, action: 'read' | 'edit') => void;
  /** Opens the newest copy of a service. */
  openNewest: (serviceId: string) => void;
}

/** Newest edition of the rules of a service, or null. */
export function newestCopy(state: AppState, serviceId: string): { ruleId: string; edition: EditionInfo } | null {
  const all = state.config.offline.filter((rule) => rule.serviceId === serviceId)
    .flatMap((rule) => (state.offline.editions[rule.id] ?? []).map((edition) => ({ ruleId: rule.id, edition })));
  return all.sort((a, b) => b.edition.at - a.edition.at)[0] ?? null;
}

/** Day and time of a copy. */
export const whenSaved = (at: number): string => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const space = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`);

const SVG = 'http://www.w3.org/2000/svg';
const shape = (name: string, values: Record<string, string | number>): SVGElement => {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(values)) element.setAttribute(key, String(value));
  return element;
};

/** How long all the links are shown the first time, to tell that they work. */
const HINT_MS = 2_500;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function setUpOffline({ desk, state, openDialog, finish, release, icon, code, isPressing }: OfflineParts): OfflineView {
  const reader = find('#reader');
  const scroller = find('#reader-page');
  const sheet = find('#reader-sheet');
  const missing = find('#reader-missing');
  const target = find('#reader-target');

  interface Place { ruleId: string; editionId: string; url: string | null; top: number }
  /** Pages before the one that is open, with how far they were read. */
  let past: Place[] = [];
  const section = make('section', 'group offline');
  let page: OfflinePage | null = null;
  let look: Look = 'light';
  let zoom = 1;
  /** Service in use when the reader was opened: when it changes, the reader closes. */
  let openedOver: string | null = null;
  let hasHinted = false;
  /** Counts the requests: only the answer to the last one is drawn. */
  let asked = 0;

  // ---- Reader --------------------------------------------------------------------

  async function show(place: Place, words = ''): Promise<boolean> {
    const mine = asked += 1;
    const next = await desk.offlinePage(place.ruleId, place.editionId, place.url);
    if (!next || mine !== asked) return false;
    if (reader.hidden) {
      for (const dialog of document.querySelectorAll('dialog')) dialog.close();
      reader.hidden = false;
      openedOver = state().config.activeServiceId;
      document.body.toggleAttribute('data-reading', true);
      if (state().browser) void desk.browserGo('close');
      // The page of the service would cover the reader.
      void desk.setPanelOpen(true);
    }
    page = next;
    const wanted: Look = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    look = next.shots[look] && past.length > 0 ? look : next.shots[wanted] ? wanted : next.shots.light ? 'light' : 'dark';
    drawPage(words);
    drawSection();
    if (!words) scroller.scrollTop = place.top;
    scroller.focus({ preventScroll: true });
    if (!hasHinted) {
      hasHinted = true;
      sheet.classList.add('all');
      setTimeout(showLinks, HINT_MS);
    }
    return true;
  }

  function close(): void {
    if (reader.hidden) return;
    asked += 1;
    reader.hidden = true;
    document.body.removeAttribute('data-reading');
    past = [];
    page = null;
    // Pictures of whole pages: their memory is given back at once. See `freePictures`.
    sheet.replaceChildren();
    drawSection();
    void desk.fitWindow(null);
    release();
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

  const showLinks = (): void => { sheet.classList.toggle('all', state().config.settings.offline.showLinks); };

  function drawBar(): void {
    if (!page) return;
    find('#reader-title').textContent = page.title;
    find('#reader-date').textContent = t('Copy of {date}', { date: whenSaved(page.at) });
    find<HTMLButtonElement>('#reader-back').disabled = past.length === 0;
    find('#reader-links').setAttribute('aria-pressed', String(state().config.settings.offline.showLinks));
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
    sheet.classList.toggle('all', state().config.settings.offline.showLinks);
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
      navigator.onLine && button(t('Open online'), () => { hide(); close(); return desk.openOnline(from.ruleId, link.url); }),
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
    const { offline } = state().config.settings;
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
    find(id).addEventListener('click', (event) => { if (!section.contains(event.target as Node)) close(); }, { capture: true });
  }

  // ---- What to save ----------------------------------------------------------------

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

  function openForm(rule: Partial<OfflineRule> & Pick<OfflineRule, 'serviceId' | 'url' | 'name'>): void {
    edited = { ...rule, id: rule.id ?? crypto.randomUUID() };
    const isNew = rule.id === undefined;
    const values = { ...NEW_RULE, width: presentWidth(), ...rule };
    field('time').value = values.time ?? '';
    for (const name of ['name', 'url', 'depth', 'maxPages', 'maxMb', 'look', 'every', 'width'] as const) field(name).value = String(values[name]);
    drawTime();
    field('copies').value = String(values.keep);
    field('serviceId').replaceChildren(new Option(t('That of the small browser'), ''), ...state().config.services.map((item) => new Option(item.name, item.id)));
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
    field('serviceId').value = state().config.services.find((item) => isSameSite(item.startUrl, value))?.id ?? '';
    if (!isNameOwn) field('name').value = new URL(value).hostname.replace(/^www\./, '');
  });
  /** The site is looked at first: what is answered there is true for the copies too. */
  function add(): void {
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
        openCopies();
        void desk.updateOffline(rule.id);
      }
    });
  });

  // ---- List of the copies ------------------------------------------------------------

  const search = find<HTMLInputElement>('#copies-search');
  let searched = 0;

  /** What a rule is doing now, or when it was updated. */
  function statusOf(rule: OfflineRule): string {
    const { run, problems, late, editions } = state().offline;
    if (run?.ruleId === rule.id) {
      const { done, total, minutesLeft: count } = run;
      const size = run.bytes > 0 && space(run.bytes);
      if (run.waiting) return [t('{done} of {total} pages. It goes on when you do not use the app.', { done, total }), size].filter(Boolean).join(' | ');
      if (done === 0) return t('Opening the first page');
      if (!run.isSure) return [t('Saving: {done} pages of at least {total}', { done, total }), size].filter(Boolean).join(' | ');
      const left = count === null || done >= total ? null : count <= 1 ? t('about a minute left') : t('about {count} minutes left', { count });
      return [t('Saving: {done} of {total} pages', { done, total }), size, left].filter(Boolean).join(' | ');
    }
    const [newest] = editions[rule.id] ?? [];
    const facts = [newest?.pages === 1 ? t('1 page, saved on {date}', { date: whenSaved(newest.at) }) : newest ? t('{count} pages, saved on {date}', { count: newest.pages, date: whenSaved(newest.at) }) : t('No copy yet'),
      rule.extra.length > 0 && t('{count} pages asked for the next update', { count: rule.extra.length }),
      late.includes(rule.id) && t('The update waits until you do not use the app.'), problems[rule.id]];
    return facts.filter(Boolean).join(' | ');
  }

  /** Which pages the total is made of, level by level. */
  function levelsOf(rule: OfflineRule): string {
    const { run } = state().offline;
    if (run?.ruleId !== rule.id || run.levels.length < 2) return '';
    return [t('First page'), ...run.levels.slice(1).map(({ done, total, isSure }, index) => {
      const level = index + 1;
      if (isSure) return t('Level {level}: {done} of {total}', { level, done, total });
      return total === 0 ? t('Level {level}: not known yet', { level }) : t('Level {level}: {done} of at least {total}', { level, done, total });
    })].join(' | ');
  }

  /** The bar of the update of this rule, if there is one. */
  function progressBar(rule: OfflineRule): HTMLElement[] {
    const { run } = state().offline;
    if (run?.ruleId !== rule.id) return [];
    const bar = make('progress');
    bar.value = run.share;
    bar.setAttribute('aria-label', t('Pages saved'));
    const levels = levelsOf(rule);
    return levels ? [bar, make('div', 'hint levels', levels)] : [bar];
  }

  const updateButton = (rule: OfflineRule): HTMLButtonElement => {
    const { run } = state().offline;
    if (run?.ruleId !== rule.id) return button(t('Update now'), () => desk.updateOffline(rule.id));
    return run.waiting ? button(t('Go on now'), () => desk.updateOffline(rule.id)) : button(t('Stop'), () => desk.stopOffline());
  };

  function ruleBox(rule: OfflineRule): HTMLElement {
    const editions = state().offline.editions[rule.id] ?? [];
    const service = state().config.services.find((item) => item.id === rule.serviceId);
    return make('section', 'box',
      make('div', 'line', make('strong', 'text', rule.name), make('span', 'hint', service?.name ?? ''),
        updateButton(rule), button(t('Change'), () => openForm(rule)), button(t('Remove'), () => desk.removeOfflineRule(rule.id))),
      make('div', 'hint', statusOf(rule)), ...progressBar(rule),
      ...editions.map((edition) => make('div', 'item',
        make('div', 'text', whenSaved(edition.at), make('div', 'hint', [edition.pages === 1 ? t('1 page') : t('{count} pages', { count: edition.pages }),
          ...edition.levels.map((count, level) => count > 0 && (level === 0 ? t('First page') : t('Level {level}: {count}', { level, count }))),
          !edition.complete && t('Not whole'), edition.pinned > 0 && t('{count} kept', { count: edition.pinned })].filter(Boolean).join(' | '))),
        button(t('Read'), () => show({ ruleId: rule.id, editionId: edition.id, url: null, top: 0 })),
        button(t('Delete'), () => desk.removeEdition(rule.id, edition.id)))));
  }

  function drawCopies(): void {
    const { offline } = state().config;
    find('#copies-space').textContent = t('{size} in use', { size: space(state().offline.bytes) });
    // What is being saved comes first.
    const running = state().offline.run?.ruleId;
    find('#copies-list').replaceChildren(...[...offline].sort((a, b) => Number(b.id === running) - Number(a.id === running)).map(ruleBox));
    if (offline.length === 0) find('#copies-list').append(make('p', 'hint', t('Open a site, then choose "Save for offline reading" in its menu.')));
  }

  function openCopies(): void {
    search.value = '';
    find('#copies-found').replaceChildren();
    drawCopies();
    openDialog('#copies-dialog');
  }

  search.addEventListener('input', () => {
    const mine = searched += 1;
    const words = search.value;
    // A moment after the last letter: every page is read.
    setTimeout(() => {
      if (mine !== searched) return;
      void desk.searchOffline(words).then((matches) => {
        if (mine !== searched) return;
        const list = find('#copies-found');
        list.replaceChildren(...matches.map((match) => {
          const line = button('', () => { past = []; return show({ ruleId: match.ruleId, editionId: match.editionId, url: match.url, top: 0 }, words); }, 'read');
          line.append(make('span', ''), make('span', '', make('strong', '', match.title), make('div', 'hint', match.text)));
          return line;
        }));
        if (matches.length === 0 && words.trim().length > 1) list.append(make('p', 'hint', t('Nothing found.')));
      });
    }, 250);
  });
  find('#copies-empty').addEventListener('click', () => void desk.emptyOffline());
  find('#home-copies').addEventListener('click', openCopies);
  find('#copies-add').addEventListener('click', add);

  // ---- Place in the bar --------------------------------------------------------------

  /** Reads the newest copy of a rule. Without one, the list tells why. */
  function read(rule: OfflineRule): void {
    const [newest] = state().offline.editions[rule.id] ?? [];
    if (!newest) return openCopies();
    past = [];
    void show({ ruleId: rule.id, editionId: newest.id, url: null, top: 0 });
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
    const { offline, config } = state();
    const service = config.services.find((item) => item.id === rule.serviceId);
    const isOpen = !reader.hidden && page?.ruleId === rule.id;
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
    const { config, offline, status } = state();
    const key = JSON.stringify([config.offline, offline, config.settings.offline.folded, locale(), page?.ruleId,
      config.workspaces.map((item) => item.color), config.services.map((item) => [item.id, item.code, item.workspaceId, status[item.id]?.icon])]);
    if (key === sectionKey || isPressing()) return;
    sectionKey = key;
    const { folded } = config.settings.offline;
    const fold = button('', () => desk.updateSettings({ offline: { ...state().config.settings.offline, folded: !folded } }), 'fold');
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

  /** Runs a drawing only when what it shows has changed. */
  let homeKey = '';
  let copiesKey = '';
  function draw(): void {
    const { config, offline, locked, privacy } = state();
    if (!reader.hidden) {
      if (locked || privacy || config.activeServiceId !== openedOver) close();
      else { drawBar(); if (homeKey && !sheet.matches(':empty')) showLinks(); }
    }
    drawSection();
    const key = JSON.stringify([config.offline, offline, locale(), config.services.map((item) => [item.id, item.name])]);
    if (key !== homeKey && !isPressing()) {
      homeKey = key;
      find('#home-offline').hidden = config.offline.length === 0;
      find('#home-offline-list').replaceChildren(...config.offline.map((rule) => {
        const open = button('', () => read(rule), 'read');
        open.append(icon('offline'), make('span', '', make('strong', '', rule.name), make('div', 'hint', statusOf(rule)), ...progressBar(rule)));
        return make('div', 'line', open, updateButton(rule));
      }));
    }
    if (key !== copiesKey && find<HTMLDialogElement>('#copies-dialog').open) {
      copiesKey = key;
      drawCopies();
    }
  }

  return {
    get isReading() { return !reader.hidden; },
    draw, openForm, openCopies, section,
    run: (ruleId, action) => {
      const rule = state().config.offline.find((item) => item.id === ruleId);
      if (rule) { if (action === 'read') read(rule); else openForm(rule); }
    },
    openNewest: (serviceId) => {
      const copy = newestCopy(state(), serviceId);
      if (copy) void show({ ruleId: copy.ruleId, editionId: copy.edition.id, url: null, top: 0 });
    },
  };
}
