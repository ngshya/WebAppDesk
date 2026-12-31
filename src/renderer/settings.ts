/** The settings panel. Each change is applied at once: there is no Save button. */
import type { AppState, DeskApi, Result, Rule, Schedule, Settings, Workspace } from '../core/model.js';
import { canBeAsked } from '../core/ask.js';
import { LANGUAGES, locale, mark, t } from '../core/i18n.js';
import { makePalette, PALETTES, type ThemeLook } from '../core/palettes.js';
import { PARALLEL_MAX, REST_CHOICES, shortestRest, UNUSED_CHOICES } from '../core/offline.js';
import { button, check, choice, field, find, make, minutes } from './dom.js';
import { space } from './offline-text.js';

/** From Monday, in the language in use. The first of January 2024 was a Monday. */
const days = (): string[] => Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(locale(), { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + day)));
/** They are translated where they are shown. */
const TABS = [mark('General'), mark('Colors'), mark('Workspaces'), mark('Notifications'), mark('Privacy'), mark('Memory and battery'), mark('Offline reading'), mark('Backup')] as const;
type Tab = (typeof TABS)[number];
let open: Tab = 'General';
/** Chooses the tab shown the next time the panel is drawn. */
export const showTab = (tab: Tab): void => { open = tab; };

/**
 * Draws the panel.
 *
 * It is called when the panel opens and after a change of its structure, not at
 * every change of state: drawing again would take the focus away from a field.
 */
export function drawSettings(desk: DeskApi, getState: () => AppState): void {
  const state = getState();
  const { settings } = state.config;
  const alert = find('#settings-dialog [role=alert]');
  const redraw = async (): Promise<void> => {
    // The new state may still be on its way: ask for it.
    const next = await desk.getState();
    drawSettings(desk, () => next);
  };
  const save = async (change: Partial<Settings>, structure = false): Promise<void> => {
    await desk.updateSettings(change);
    if (structure) await redraw();
  };
  const report = async (result: Promise<Result>, structure = true): Promise<boolean> => {
    const answer = await result;
    if (answer.ok && structure) await redraw();
    alert.textContent = answer.ok ? '' : answer.error;
    return answer.ok;
  };
  const row = (text: string, control: HTMLElement): HTMLElement => make('label', '', text, control);

  const tabs: Record<Tab, () => HTMLElement[]> = {
    General: () => [
      row(t('Language'), choice(t('Language'), [['system', t('Same as the computer')], ...Object.entries(LANGUAGES)], settings.language,
        (value) => save({ language: value as Settings['language'] }))),
      row(t('When the app starts, show'), choice(t('When the app starts, show'), [['home', t('Home')], ['last', t('The last service')]], settings.startWith,
        (value) => save({ startWith: value as Settings['startWith'] }))),
      ...questions(),
      row(t('Position of the bar'), choice(t('Position of the bar'), [['left', t('Left')], ['right', t('Right')], ['top', t('Top')]], settings.bar.position,
        async (value) => save({ bar: { ...(await desk.getState()).config.settings.bar, position: value as Settings['bar']['position'] } }))),
      check(t('Show the address of the page and its buttons, in the bar of the window'), settings.addressBar, (addressBar) => save({ addressBar })),
      check(t('Keep running when the window is closed, to receive notifications'), settings.keepRunning, (keepRunning) => save({ keepRunning })),
      check(t('Show the icon in the system bar'), settings.trayIcon, (trayIcon) => save({ trayIcon })),
      make('p', 'hint', t('Without the icon the app works in the same way. To see the window again, open WebAppDesk as you do to start it.')),
      state.openAtLogin !== null && check(t('Start when I log in to the computer'), state.openAtLogin, (on) => report(desk.setOpenAtLogin(on))),
      check(t('Mute all services'), settings.muted, (muted) => save({ muted })),
      check(t('Ask where to save each download'), settings.askDownload, (askDownload) => save({ askDownload })),
      ...spelling(),
    ].filter((item): item is HTMLElement => Boolean(item)),
    Colors: () => [
      row(t('Theme'), choice(t('Theme'), [['system', t('Same as the computer')], ['light', t('Light')], ['dark', t('Dark')], ['black', t('Black')]], settings.theme,
        (value) => save({ theme: value as Settings['theme'] }))),
      make('p', 'hint', t('Sites that have a dark theme and follow the browser change too. For the others, use "Force dark colors" in the service.')),
      make('p', 'hint', t('Each theme has its own colors. Whatever you choose, the text stays readable.')),
      ...(['light', 'dark', 'black'] as const).flatMap(palettes),
    ],
    Workspaces: () => [
      make('p', 'hint', t('Services in one workspace share their sign-ins. For a second account of the same service, use another workspace.')),
      make('p', 'hint', t('With hours, a workspace is silent outside them, and its services sleep. The one on the screen stays open. The hours are made in Notifications.')),
      ...state.config.workspaces.map(workspaceBox),
      newWorkspace(),
    ],
    Notifications: () => [
      check(t('Show who writes, but not the message'), settings.hideMessages, (hideMessages) => save({ hideMessages })),
      make('p', 'hint', t('Notifications then have the title given by the site, almost always the name of the person or of the group, and the service. If a site writes part of the message in the title, that part stays. The list of the bell keeps the whole text.')),
      make('h3', '', t('Hours')),
      make('p', 'hint', t('Give a name to your hours here, then choose them in each service, or in a whole workspace. An end before the start passes midnight. The same time twice means all day.')),
      ...settings.schedules.map(scheduleBox),
      button(t('Add hours'), () => save({ schedules: [...settings.schedules, { id: crypto.randomUUID(), name: t('New hours'), days: days().map((_, day) => ({ on: day < 5, from: '09:00', to: '18:00' })) }] }, true)),
      make('h3', '', t('Filter')), ...filter()],
    Privacy: () => [
      make('p', 'hint', t('Privacy mode hides everything, stops notifications and sound, and leaves calls alone. Use the crossed eye in the bar, the icon in the system bar, or {keys}.', { keys: `${state.platform === 'darwin' ? 'Cmd' : 'Ctrl'}+Shift+P` })),
      check(t('Also from any other app, with {keys}', { keys: `${state.platform === 'darwin' ? 'Cmd+Option' : 'Ctrl+Alt'}+Shift+P` }), settings.globalShortcut, (globalShortcut) => save({ globalShortcut })),
      check(t('Blur the last view while a service wakes up'), settings.blurLastView, (blurLastView) => save({ blurLastView })),
      make('h3', '', t('Lock')), pinBox(),
      row(t('Lock when the computer is not used for'), choice(t('Lock when the computer is not used for'), minutes(settings.lockAfter, t('Never')), String(settings.lockAfter), (value) => save({ lockAfter: Number(value) }))),
      make('p', 'hint', t('With a PIN the app also starts locked. The PIN keeps curious eyes away. It does not encrypt the data on the disk.')),
      make('h3', '', t('Microphone and camera')), ...allowedSites(),
    ],
    'Memory and battery': resources,
    'Offline reading': () => {
      const own = settings.offline;
      const change = (part: Partial<Settings['offline']>): Promise<void> => save({ offline: Object.assign(own, part) });
      const together = field(t('Pages read at the same time'), String(own.parallel), (value) => {
        // Without a number nothing changes.
        const wanted = value === '' ? own.parallel : Math.min(PARALLEL_MAX, Math.max(1, Math.round(Number(value))));
        together.value = String(wanted);
        return change({ parallel: wanted });
      }, 'number');
      Object.assign(together, { min: '1', max: String(PARALLEL_MAX), step: '1' });
      const sizes = [...new Set([500, 1000, 2048, 5000, 10_000, 20_000, own.limitMb])].sort((a, b) => a - b);
      return [
        make('p', 'hint', t('Pages are saved as pictures, with links that work. To add a site use + beside "Offline" in the bar, or the menu of a service.')),
        row(t('Space for all the copies'), choice(t('Space for all the copies'), sizes.map((mb): [string, string] => [String(mb), space(mb * 1e6)]), String(own.limitMb), (value) => change({ limitMb: Number(value) }))),
        row(t('Read the pages when the app is not used for'), choice(t('Read the pages when the app is not used for'), UNUSED_CHOICES.map((count): [string, string] => [String(count), count === 1 ? t('1 minute') : t('{count} minutes', { count })]), String(own.unused), (value) => change({ unused: Number(value) }))),
        make('p', 'hint', t('The app reads the pages only when you have not clicked or pressed a key in it for these minutes, and pauses as soon as you come back. What you start by hand begins at once, then follows the same rule.')),
        row(t('Wait between two pages'), choice(t('Wait between two pages'), REST_CHOICES.map((most): [string, string] => [String(most), most === 0 ? t('No wait') : t('{from} to {to} seconds', { from: shortestRest(most), to: most })]), String(own.rest), (value) => change({ rest: Number(value) }))),
        row(t('Pages read at the same time'), together),
        make('p', 'hint', t('From 1 to {max}. Each page uses memory while it is read: above 4 the gain is often small. A site may also ask to slow down: the app then stops that update by itself.', { max: PARALLEL_MAX })),
        check(t('Update also on battery'), own.onBattery, (onBattery) => change({ onBattery })),
        check(t('Always mark the links in the copies'), own.showLinks, (showLinks) => change({ showLinks })),
        row(t('Cookies, sign-ins and cache of the small browser'), button(t('Reset'), () => desk.resetBrowser())),
        make('p', 'hint', t('The copies can hold private pages, and are not encrypted: who can read the disk can read them.')),
        make('div', 'line', button(t('Delete all the copies'), async () => { await desk.emptyOffline(); await redraw(); }), make('span', 'hint', t('{size} in use', { size: space(state.offline.bytes) }))),
      ];
    },
    Backup: () => [
      make('p', '', t('The backup holds workspaces, services and settings. It never holds sign-ins, messages, the PIN or passwords.')),
      make('div', 'line', button(t('Save a backup'), () => report(desk.exportBackup(), false)), button(t('Restore a backup'), () => report(desk.importBackup()))),
    ],
  };

  /**
   * Memory and energy together: both decide when a service sleeps. One table
   * shows every case, and every time in it can be changed.
   */
  function resources(): HTMLElement[] {
    const { power, memoryLimit, graceAfter } = settings;
    const { services } = state.config;
    const changePower = (part: Partial<Settings['power']>): Promise<void> => save({ power: Object.assign(power, part) }, true);
    const { onBattery, level, saving } = state.power;
    const count = (key: 'opened' | 'hibernated'): number => services.filter((service) => state.status[service.id]?.[key]).length;
    const steps = (values: number[], present: number): number[] => [...new Set([...values, ...(present ? [present] : [])])].sort((a, b) => a - b);

    const chats = t('Chats and mail sleep after');
    const others = t('Other services sleep after');
    const news = t('Then look for new messages every');
    const pick = (what: string, when: string, value: number, change: (value: number) => Promise<void>): HTMLElement =>
      choice(`${what}, ${when}`, minutes(value, t('Never')), String(value), (next) => change(Number(next)));
    const columns: Array<{ title: string; cells: HTMLElement[] }> = [{
      title: t('Normally'),
      cells: [pick(chats, t('normally'), settings.sleepChatsAfter, (sleepChatsAfter) => save({ sleepChatsAfter }, true)), pick(others, t('normally'), settings.hibernateAfter, (hibernateAfter) => save({ hibernateAfter }, true)),
        pick(news, t('normally'), settings.checkEvery, (checkEvery) => save({ checkEvery }, true))],
    }];
    if (power.mode !== 'never') {
      columns.push({
        title: power.mode === 'always' ? t('Saving') : t('On battery'),
        cells: [pick(chats, t('saving'), power.sleepChatsAfter, (sleepChatsAfter) => changePower({ sleepChatsAfter })),
          pick(others, t('saving'), power.sleepOthersAfter, (sleepOthersAfter) => changePower({ sleepOthersAfter })),
          pick(news, t('saving'), power.checkEvery, (checkEvery) => changePower({ checkEvery }))],
      });
      if (power.lowLevel > 0) {
        columns.push({ title: t('Below {percent}%', { percent: power.lowLevel }), cells: [
          pick(chats, t('low battery'), power.lowSleepChatsAfter, (lowSleepChatsAfter) => changePower({ lowSleepChatsAfter })),
          pick(others, t('low battery'), power.lowSleepOthersAfter, (lowSleepOthersAfter) => changePower({ lowSleepOthersAfter })),
          pick(news, t('low battery'), power.lowCheckEvery, (lowCheckEvery) => changePower({ lowCheckEvery }))] });
      }
    }
    const table = make('table', 'cases',
      make('thead', '', make('tr', '', make('td'), ...columns.map((column) => make('th', '', column.title)))),
      make('tbody', '', ...[chats, others, news].map((what, index) => make('tr', '', make('th', '', what), ...columns.map((column) => make('td', '', column.cells[index]!))))));

    // A page that starts again costs more than one that waits.
    const checks = [settings.checkEvery, ...(power.mode === 'never' ? [] : [power.checkEvery, power.lowLevel ? power.lowCheckEvery : 0])];
    const isCostly = checks.some((value) => value > 0 && value < 15);
    // Those that would otherwise sleep only follow the table: here are the ones where it matters.
    const candidates = services.filter((service) => service.messages || service.awakeOnBattery);

    const parts: Array<HTMLElement | false> = [
      make('div', 'line', make('span', '', [
        state.memory && t('{size} in use', { size: `${Math.round(state.memory.totalKb / 1024)} MB` }), t('{count} open', { count: count('opened') }), t('{count} asleep', { count: count('hibernated') }),
        `${onBattery ? t('on battery') : t('plugged in')}${level === null ? '' : `, ${level}%`}`, { normal: t('energy saver off'), saving: t('energy saver on'), low: t('energy saver on, low battery') }[saving],
      ].filter(Boolean).join(', ')), button(t('Hibernate all the others now'), async () => { await desk.hibernateOthers(); await redraw(); })),

      make('h3', '', t('When services sleep')),
      make('div', 'pair',
        row(t('Energy saver'), choice(t('Energy saver'), [['auto', t('On battery')], ['always', t('Always')], ['never', t('Never')]], power.mode, (value) => changePower({ mode: value as Settings['power']['mode'] }))),
        power.mode !== 'never' && row(t('Low battery'), choice(t('Low battery'), [['0', t('Not used')], ...steps([5, 10, 15, 20, 25, 30, 40, 50], power.lowLevel).map((value): [string, string] => [String(value), t('Below {percent}%', { percent: value })])], String(power.lowLevel), (value) => changePower({ lowLevel: Number(value) })))),
      table,
      power.mode !== 'never' && power.lowLevel > 0 && level === null && onBattery && make('p', 'hint', t('This computer does not say its charge, so the part for low battery cannot start.')),
      row(t('Outside the hours of a workspace, its services sleep after'), choice(t('Outside the hours of a workspace, its services sleep after'), minutes(settings.restAfter, t('The same as in the table')), String(settings.restAfter), (value) => save({ restAfter: Number(value) }))),
      make('p', 'hint', t('What is on the screen or in a window, calls, sound and unsent text are never interrupted. A single service can have its own times: right-click it, then Edit.')),
      isCostly && make('p', 'hint', t('Below 15 minutes, looking for messages can use more energy than leaving the service open.')),

      make('h3', '', t('Memory limit')),
      make('div', 'pair',
        row(t('Keep memory below'), choice(t('Keep memory below'), [...steps([1024, 1536, 2048, 3072, 4096, 6144, 8192], memoryLimit).map((mb): [string, string] => [String(mb), `${Number((mb / 1024).toFixed(1))} GB`]), ['0', t('No limit')]],
          String(memoryLimit), (value) => save({ memoryLimit: Number(value) }, true))),
        memoryLimit > 0 && row(t('But not a service used in the last'), choice(t('But not a service used in the last'), minutes(graceAfter, '').slice(1).filter(([value]) => Number(value) >= 5 && Number(value) <= 120), String(graceAfter), (value) => save({ graceAfter: Number(value) })))),
      memoryLimit > 0 && make('p', 'hint', t('Above the memory limit, the services used least go to sleep before their time, one at a time and chats last. After writing in a service the wait is twice as long.')),

      candidates.length > 0 && make('h3', '', t('Always awake')),
      candidates.length > 0 && make('p', 'hint', t('For the messages that you want at once. These services ignore the table, the battery and the memory limit, and sleep only outside the hours of their workspace.')),
      candidates.length > 0 && make('div', 'pair', ...candidates.map((service) =>
        check(service.name, service.awakeOnBattery, (awakeOnBattery) => report(desk.updateService(service.id, { awakeOnBattery }), false)))),
    ];
    return parts.filter((item) => item !== false);
  }

  /** Ready palettes and a free color for one theme. */
  function palettes(look: ThemeLook): HTMLElement[] {
    const present = settings.palettes[look];
    const title = { light: t('Light'), dark: t('Dark'), black: t('Black') }[look];
    const use = (value: string): Promise<void> => save({ palettes: { ...settings.palettes, [look]: value } }, true);
    const grid = make('div', 'palettes', ...Object.entries(PALETTES).map(([key, palette]) => {
      const colors = makePalette(look, key);
      const sample = make('span', 'sample', make('i'));
      for (const [name, color] of [['bg', colors.bg], ['from', colors.nav], ['to', colors['nav-end']], ['accent', colors.accent], ['pop', colors.pop]] as const) {
        sample.style.setProperty(`--s-${name}`, color);
      }
      const item = button('', () => use(key), 'swatch');
      item.append(sample, t(palette.name));
      item.setAttribute('role', 'radio');
      item.setAttribute('aria-checked', String(present === key));
      return item;
    }));
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', t('Colors of the theme: {theme}', { theme: title }));
    return [make('h3', '', title), grid,
      make('label', 'own-color', field(t('Own color for the theme: {theme}', { theme: title }), PALETTES[present]?.accent ?? present, use, 'color'), present in PALETTES ? t('Or start from a color of yours') : t('Your color, in use'))];
  }

  function questions(): HTMLElement[] {
    const keepAsk = async (change: Partial<Settings['ask']>): Promise<void> => save({ ask: { ...(await desk.getState()).config.settings.ask, ...change } });
    const names = state.config.services.filter(canBeAsked).map((service): [string, string] =>
      [service.id, `${service.name} (${state.config.workspaces.find((item) => item.id === service.workspaceId)?.name ?? ''})`]);
    const side = (text: string, value: string | null, keep: (id: string | null) => Promise<void>): HTMLElement =>
      row(text, choice(text, [['', t('Found by the app')], ...names], names.some(([id]) => id === value) ? value! : '', (id) => keep(id || null)));
    return [
      side(t('Questions from Home, on the left'), settings.ask.left, (left) => keepAsk({ left })),
      side(t('Questions from Home, on the right'), settings.ask.right, (right) => keepAsk({ right })),
      check(t('Send the question by itself. Otherwise you press Enter in each page'), settings.ask.send, (send) => keepAsk({ send })),
      make('p', 'hint', t('The terms of some sites do not allow that a program writes for you. Your account is yours: decide if you want it.')),
    ];
  }

  function spelling(): HTMLElement[] {
    const { spellcheck } = settings;
    const list = [check(t('Check spelling'), spellcheck.enabled, (enabled) => save({ spellcheck: { ...spellcheck, enabled } }, true))];
    if (!spellcheck.enabled) return list;
    if (state.platform === 'darwin') return [...list, make('p', 'hint', t('macOS recognizes the language by itself.'))];
    const names = new Intl.DisplayNames([locale()], { type: 'language' });
    const line = make('div', 'line',
      ...spellcheck.languages.map((code) => button(`${names.of(code)} ×`, () => save({ spellcheck: { ...spellcheck, languages: spellcheck.languages.filter((item) => item !== code) } }, true))),
      choice(t('Add a language'), [['', t('Add a language')], ...state.dictionaries.filter((code) => !spellcheck.languages.includes(code)).map((code): [string, string] => [code, names.of(code) ?? code])], '',
        (code) => save({ spellcheck: { ...spellcheck, languages: [...spellcheck.languages, code] } }, true)));
    return [...list, line, make('p', 'hint', t('Dictionaries are downloaded from Google when you add a language.'))];
  }

  function workspaceBox(workspace: Workspace): HTMLElement {
    const { proxy } = workspace;
    const count = state.config.services.filter((item) => item.workspaceId === workspace.id).length;
    const address = field(t('Proxy address'), proxy.address, () => undefined);
    address.placeholder = proxy.mode === 'pac' ? 'https://example.com/proxy.pac' : 'proxy.example.com:8080';
    const bypass = field(t('Sites without proxy'), proxy.bypass, () => undefined);
    bypass.placeholder = t('Without proxy: *.example.com, 10.0.0.1');
    const mode = choice('Proxy', [['system', t('Proxy of the computer')], ['direct', t('No proxy')], ['fixed', t('This proxy')], ['pac', t('PAC file')]], proxy.mode, (value) => {
      // These need an address first: only the fields appear, nothing changes yet.
      const needsAddress = value === 'fixed' || value === 'pac';
      details.hidden = !needsAddress;
      bypass.hidden = value !== 'fixed';
      if (!needsAddress) void report(desk.updateWorkspace(workspace.id, { proxy: { mode: value as 'system' | 'direct', address: '', bypass: '' } }));
    });
    const details = make('div', 'line', address, bypass, button(t('Use'), () =>
      report(desk.updateWorkspace(workspace.id, { proxy: { mode: mode.value as 'fixed' | 'pac', address: address.value, bypass: bypass.value } }))));
    details.hidden = proxy.mode !== 'fixed' && proxy.mode !== 'pac';
    bypass.hidden = proxy.mode !== 'fixed';
    return make('div', 'box',
      make('div', 'line',
        field(t('Color of {name}', { name: workspace.name }), workspace.color, (color) => report(desk.updateWorkspace(workspace.id, { color }), false), 'color'),
        field(t('Name of {name}', { name: workspace.name }), workspace.name, (name) => report(desk.updateWorkspace(workspace.id, { name }))),
        mode,
        button(t('Delete'), () => report(desk.removeWorkspace(workspace.id)))),
      details,
      row(t('Active'), choice(t('Hours of {name}', { name: workspace.name }), [['', t('Always')], ...settings.schedules.map((item): [string, string] => [item.id, item.name])], workspace.scheduleId ?? '',
        (id) => report(desk.updateWorkspace(workspace.id, { scheduleId: id || null }), false))),
      make('span', 'hint', count === 1 ? t('1 service') : t('{count} services', { count })));
  }

  function newWorkspace(): HTMLElement {
    const color = field(t('Color of the new workspace'), '#8fb8e8', () => undefined, 'color');
    const name = field(t('Name of the new workspace'), '', () => undefined);
    name.placeholder = t('New workspace');
    return make('div', 'box', make('div', 'line', color, name, button(t('Add workspace'), () => report(desk.addWorkspace(name.value, color.value)))));
  }

  function scheduleBox(schedule: Schedule): HTMLElement {
    // Changed in place and sent whole, so quick changes do not cancel each other.
    const send = (): Promise<void> => save({ schedules: settings.schedules });
    return make('div', 'box',
      make('div', 'line',
        field(t('Name of {name}', { name: schedule.name }), schedule.name, (name) => { schedule.name = name.trim() || schedule.name; return send(); }),
        button(t('Delete'), () => save({ schedules: settings.schedules.filter((item) => item !== schedule) }, true))),
      ...schedule.days.map((day, index) => {
        const name = days()[index]!;
        const toggle = check(name, day.on, (on) => { day.on = on; return send(); });
        toggle.classList.add('day');
        const time = (label: string, key: 'from' | 'to'): HTMLInputElement =>
          field(`${name} ${label}`, day[key], (value) => { if (value) day[key] = value; return send(); }, 'time');
        return make('div', 'line', toggle, time(t('from'), 'from'), t('to'), time(t('to'), 'to'));
      }));
  }

  function filter(): HTMLElement[] {
    const { filter: value } = settings;
    const send = (structure = false): Promise<void> => save({ filter: value }, structure);
    const list = [check(t('Use the filter'), value.enabled, (enabled) => { value.enabled = enabled; return send(true); })];
    if (!value.enabled) return list;
    return [...list,
      make('p', 'hint', t('A notification passes when it contains the words of a rule. Capitals and accents do not matter. * stands for any text. Services without rules are not filtered.')),
      make('div', 'line', t('All the others are'), choice(t('All the others are'), [['hide', t('not shown')], ['silent', t('shown without sound')]], value.otherwise,
        (otherwise) => { value.otherwise = otherwise as 'hide' | 'silent'; return send(); })),
      ...value.rules.map((rule) => ruleBox(rule, send, () => { value.rules = value.rules.filter((item) => item !== rule); return send(true); })),
      newRule((text) => { value.rules.push({ id: crypto.randomUUID(), text, action: 'pass', serviceIds: [], anytime: false }); return send(true); }),
    ];
  }

  function ruleBox(rule: Rule, send: () => Promise<void>, remove: () => Promise<void>): HTMLElement {
    const services: Array<[string, string]> = [['', t('All services')], ...state.config.services.map((item): [string, string] => [item.id, item.name])];
    return make('div', 'box',
      make('div', 'line',
        field(t('Words'), rule.text, (text) => { rule.text = text.trim() || rule.text; return send(); }),
        choice(t('What to do'), [['pass', t('Show')], ['highlight', t('Show with a star')]], rule.action, (action) => { rule.action = action as Rule['action']; return send(); }),
        choice(t('Where'), services, rule.serviceIds[0] ?? '', (id) => { rule.serviceIds = id ? [id] : []; return send(); }),
        button(t('Delete'), remove)),
      check(t('Also outside the hours'), rule.anytime, (anytime) => { rule.anytime = anytime; return send(); }));
  }

  function newRule(add: (text: string) => Promise<void>): HTMLElement {
    const text = field(t('Words of the new rule'), '', () => undefined);
    text.placeholder = t('Words, for example: urgent, or invoice*overdue');
    return make('div', 'line', text, button(t('Add rule'), () => (text.value.trim() ? add(text.value.trim()) : undefined)));
  }

  /** Sites that no longer ask for microphone or camera, each with a way to take it back. */
  function allowedSites(): HTMLElement[] {
    const lines = state.config.workspaces.flatMap((workspace) => workspace.media.map((grant, index) => {
      const values = { host: new URL(grant.site).host, workspace: workspace.name };
      const text = grant.kind === 'audio' ? t('{host} in {workspace}: microphone', values) : t('{host} in {workspace}: camera', values);
      const back = button(t('Ask again'), async () => {
        // Another site may have been allowed since the panel was drawn.
        const now = (await desk.getState()).config.workspaces.find((item) => item.id === workspace.id);
        if (now) await report(desk.updateWorkspace(workspace.id, { media: now.media.filter((item) => item.site !== grant.site || item.kind !== grant.kind) }));
      });
      // Several buttons have the same word: a screen reader must tell them apart.
      const name = make('span', '', text);
      name.id = `media-${workspace.id}-${index}`;
      back.setAttribute('aria-describedby', name.id);
      return make('div', 'line', name, back);
    }));
    return lines.length > 0
      ? [make('p', 'hint', t('These sites use them without asking. After "Ask again", a call already open goes on until its page is loaded again.')), ...lines]
      : [make('p', 'hint', t('No site can use them without asking. Those that you allow are listed here.'))];
  }

  function pinBox(): HTMLElement {
    const secret = (label: string): HTMLInputElement => {
      const input = field(label, '', () => undefined, 'password');
      input.placeholder = label;
      input.inputMode = 'numeric';
      input.maxLength = 12;
      input.autocomplete = 'off';
      return input;
    };
    const current = secret(t('Current PIN'));
    const next = secret(state.hasPin ? t('New PIN') : t('PIN, 4 to 12 digits'));
    const again = secret(t('Repeat it'));
    const set = async (): Promise<void> => {
      if (next.value !== again.value) alert.textContent = t('The two PINs are different.');
      else await report(desk.setPin(current.value, next.value));
    };
    return make('div', 'box', make('div', 'line', state.hasPin && current, next, again,
      button(state.hasPin ? t('Change PIN') : t('Set PIN'), set),
      state.hasPin && button(t('Remove PIN'), () => report(desk.setPin(current.value, null))),
      state.hasPin && button(t('Lock now'), () => desk.lock())));
  }

  alert.textContent = '';
  // A name, a number and a date: there is nothing to translate. The day is the same in every time zone.
  const date = state.released && new Date(state.released).toLocaleDateString(locale(), { dateStyle: 'long', timeZone: 'UTC' });
  find('#version').textContent = [`WebAppDesk ${state.version}`, date].filter(Boolean).join(' · ');
  find('#settings-tabs').replaceChildren(...TABS.map((name) => {
    const tab = button(t(name), () => { open = name; return redraw(); });
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(name === open));
    return tab;
  }));
  find('#settings-panel').replaceChildren(...tabs[open]());
}
