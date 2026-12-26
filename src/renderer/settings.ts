/** The settings panel. Each change is applied at once: there is no Save button. */
import type { AppState, DeskApi, Result, Rule, Schedule, Settings, Workspace } from '../core/model.js';
import { makePalette, PALETTES, type ThemeLook } from '../core/palettes.js';
import { button, check, choice, field, find, make, minutes } from './dom.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
type Tab = 'General' | 'Colors' | 'Workspaces' | 'Notifications' | 'Privacy' | 'Resources' | 'Energy' | 'Backup';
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
      row('When the app starts, show', choice('When the app starts, show', [['home', 'Home'], ['last', 'The last service']], settings.startWith,
        (value) => save({ startWith: value as Settings['startWith'] }))),
      row('Position of the bar', choice('Position of the bar', [['left', 'Left'], ['right', 'Right'], ['top', 'Top']], settings.bar.position,
        async (value) => save({ bar: { ...(await desk.getState()).config.settings.bar, position: value as Settings['bar']['position'] } }))),
      row('Toolbar above the page', choice('Toolbar above the page', [['auto', 'Only when needed'], ['fixed', 'Always visible']], settings.toolbar,
        (value) => save({ toolbar: value as Settings['toolbar'] }))),
      make('p', 'hint', 'When needed: use the small window icon beside the open service, or move the pointer to the top edge of the page. It also appears for a moment when a page loads.'),
      check('Keep running when the window is closed, to receive notifications', settings.keepRunning, (keepRunning) => save({ keepRunning })),
      state.openAtLogin !== null && check('Start when I log in to the computer', state.openAtLogin, (on) => report(desk.setOpenAtLogin(on))),
      check('Mute all services', settings.muted, (muted) => save({ muted })),
      check('Ask where to save each download', settings.askDownload, (askDownload) => save({ askDownload })),
      ...spelling(),
    ].filter((item): item is HTMLElement => Boolean(item)),
    Colors: () => [
      row('Theme', choice('Theme', [['system', 'Same as the computer'], ['light', 'Light'], ['dark', 'Dark'], ['black', 'Black']], settings.theme,
        (value) => save({ theme: value as Settings['theme'] }))),
      make('p', 'hint', 'Sites that have a dark theme and follow the browser change too. For the others, use "Force dark colors" in the service.'),
      make('p', 'hint', 'Each theme has its own colors. Whatever you choose, the text stays readable.'),
      ...(['light', 'dark', 'black'] as const).flatMap(palettes),
    ],
    Workspaces: () => [
      make('p', 'hint', 'Services in one workspace share their sign-ins. For a second account of the same service, use another workspace.'),
      make('p', 'hint', 'With hours, a workspace is silent outside them, and its services sleep. The one on the screen stays open. The hours are made in Notifications.'),
      ...state.config.workspaces.map(workspaceBox),
      newWorkspace(),
    ],
    Notifications: () => [make('h3', '', 'Hours'),
      make('p', 'hint', 'Give a name to your hours here, then choose them in each service, or in a whole workspace. An end before the start passes midnight. The same time twice means all day.'),
      ...settings.schedules.map(scheduleBox),
      button('Add hours', () => save({ schedules: [...settings.schedules, { id: crypto.randomUUID(), name: 'New hours', days: DAYS.map((_, day) => ({ on: day < 5, from: '09:00', to: '18:00' })) }] }, true)),
      make('h3', '', 'Filter'), ...filter()],
    Privacy: () => [
      make('p', 'hint', `Privacy mode hides everything, stops notifications and sound, and leaves calls alone. Use the crossed eye in the bar, the icon in the system bar, or ${state.platform === 'darwin' ? 'Cmd' : 'Ctrl'}+Shift+P.`),
      check(`Also from any other app, with ${state.platform === 'darwin' ? 'Cmd+Option' : 'Ctrl+Alt'}+Shift+P`, settings.globalShortcut, (globalShortcut) => save({ globalShortcut })),
      make('h3', '', 'Lock'), pinBox(),
      row('Lock when the computer is not used for', choice('Lock when the computer is not used for', minutes(settings.lockAfter, 'Never'), String(settings.lockAfter), (value) => save({ lockAfter: Number(value) }))),
      make('p', 'hint', 'With a PIN the app also starts locked. The PIN keeps curious eyes away. It does not encrypt the data on the disk.'),
    ],
    Resources: () => [
      row('Keep memory below', choice('Keep memory below', [...[...new Set([1024, 1536, 2048, 3072, 4096, 6144, 8192, ...(settings.memoryLimit ? [settings.memoryLimit] : [])])].sort((a, b) => a - b).map((mb): [string, string] => [String(mb), `${Number((mb / 1024).toFixed(1))} GB`]), ['0', 'No limit']],
        String(settings.memoryLimit), (value) => save({ memoryLimit: Number(value) }, true))),
      row('Leave a service alone after use for', choice('Leave a service alone after use for', minutes(settings.graceAfter, '').slice(1).filter(([value]) => Number(value) >= 5 && Number(value) <= 120), String(settings.graceAfter), (value) => save({ graceAfter: Number(value) }))),
      make('p', 'hint', 'The limit can be passed for a while: a service used a short time ago stays open, and twice as long if you wrote in it.'),
      make('p', 'hint', 'Above the limit the services used least go to sleep, one at a time and chats last. Sleeping chats are checked for news as chosen below. The one on the screen, calls, sound, unsent text and services with "Keep awake" are never touched.'),
      row('Hibernate services not used for', choice('Hibernate services not used for', minutes(settings.hibernateAfter, 'Never'), String(settings.hibernateAfter), (value) => save({ hibernateAfter: Number(value) }))),
      make('p', 'hint', 'Chats, mail and services that you added yourself stay awake, unless you choose otherwise in the service. Calls, sound and unsent text are never interrupted.'),
      row('Look for news in sleeping services every', choice('Look for news in sleeping services every', minutes(settings.checkEvery, 'Never'), String(settings.checkEvery), (value) => save({ checkEvery: Number(value) }))),
      make('p', 'hint', 'The service opens out of sight, one at a time, reads its unread count and goes back to sleep. Never outside its notification hours.'),
      check('Blur the last view while a service wakes up', settings.blurLastView, (blurLastView) => save({ blurLastView })),
      button('Hibernate all the others now', () => desk.hibernateOthers()),
      make('p', 'hint', 'Services that play sound stay open, also when they are muted.'),
    ],
    Energy: energy,
    Backup: () => [
      make('p', '', 'The backup holds workspaces, services and settings. It never holds sign-ins, messages, the PIN or passwords.'),
      make('div', 'line', button('Save a backup', () => report(desk.exportBackup(), false)), button('Restore a backup', () => report(desk.importBackup()))),
    ],
  };

  function energy(): HTMLElement[] {
    const { power } = settings;
    const change = (part: Partial<Settings['power']>, structure = false): Promise<void> => {
      Object.assign(power, part);
      return save({ power }, structure);
    };
    const pick = (text: string, key: 'sleepChatsAfter' | 'checkEvery' | 'lowCheckEvery'): HTMLElement =>
      row(text, choice(text, minutes(power[key], 'Never'), String(power[key]), (value) => change({ [key]: Number(value) }, true)));
    const { onBattery, level, saving } = state.power;
    const charge = level === null ? 'charge unknown' : `charge ${level}%`;
    const list = [
      make('p', '', `${onBattery ? 'On battery' : 'Plugged in'}, ${charge}. The energy saver is ${{ normal: 'off', saving: 'on', low: 'on, with low battery' }[saving]}.`),
      row('Energy saver', choice('Energy saver', [['auto', 'Automatic, on battery'], ['always', 'Always'], ['never', 'Never']], power.mode, (value) => change({ mode: value as Settings['power']['mode'] }, true))),
    ];
    if (power.mode === 'never') return list;
    const levels = [...new Set([5, 10, 15, 20, 25, 30, 40, 50, ...(power.lowLevel ? [power.lowLevel] : [])])].sort((a, b) => a - b);
    // A page that starts again costs more than one that waits.
    const costly = [power.checkEvery, power.lowLevel ? power.lowCheckEvery : 0].some((value) => value > 0 && value < 15);
    return [...list,
      make('p', 'hint', 'Services without messages sleep after 5 minutes. Calls, sound and unsent text are never interrupted.'),
      pick('Chats and mail sleep after', 'sleepChatsAfter'),
      pick('Check their messages every', 'checkEvery'),
      costly && make('p', 'hint', 'Below 15 minutes, checking can use more energy than leaving the service open.'),
      make('h3', '', 'Keep awake'),
      ...state.config.services.filter((service) => service.hibernateAfter === 0 || service.awakeOnBattery).map((service) =>
        check(service.name, service.awakeOnBattery, (awakeOnBattery) => report(desk.updateService(service.id, { awakeOnBattery }), false))),
      make('h3', '', 'Low battery'),
      row('Everything sleeps below', choice('Everything sleeps below', [['0', 'Never'], ...levels.map((value): [string, string] => [String(value), `${value}%`])], String(power.lowLevel), (value) => change({ lowLevel: Number(value) }, true))),
      power.lowLevel > 0 && pick('Then check messages every', 'lowCheckEvery'),
      level === null && onBattery && make('p', 'hint', 'This computer does not say its charge, so this part cannot start.'),
    ].filter((item): item is HTMLElement => Boolean(item));
  }

  /** Ready palettes and a free color for one theme. */
  function palettes(look: ThemeLook): HTMLElement[] {
    const present = settings.palettes[look];
    const title = { light: 'Light', dark: 'Dark', black: 'Black' }[look];
    const use = (value: string): Promise<void> => save({ palettes: { ...settings.palettes, [look]: value } }, true);
    const grid = make('div', 'palettes', ...Object.entries(PALETTES).map(([key, palette]) => {
      const colors = makePalette(look, key);
      const sample = make('span', 'sample', make('i'));
      for (const [name, color] of [['bg', colors.bg], ['from', colors.nav], ['to', colors['nav-end']], ['accent', colors.accent], ['pop', colors.pop]] as const) {
        sample.style.setProperty(`--s-${name}`, color);
      }
      const item = button('', () => use(key), 'swatch');
      item.append(sample, palette.name);
      item.setAttribute('role', 'radio');
      item.setAttribute('aria-checked', String(present === key));
      return item;
    }));
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', `Colors of ${title}`);
    return [make('h3', '', title), grid,
      make('label', 'own-color', field(`Own color for ${title}`, PALETTES[present]?.accent ?? present, use, 'color'), present in PALETTES ? 'Or start from a color of yours' : 'Your color, in use')];
  }

  function spelling(): HTMLElement[] {
    const { spellcheck } = settings;
    const list = [check('Check spelling', spellcheck.enabled, (enabled) => save({ spellcheck: { ...spellcheck, enabled } }, true))];
    if (!spellcheck.enabled) return list;
    if (state.platform === 'darwin') return [...list, make('p', 'hint', 'macOS recognizes the language by itself.')];
    const names = new Intl.DisplayNames(['en'], { type: 'language' });
    const line = make('div', 'line',
      ...spellcheck.languages.map((code) => button(`${names.of(code)} ×`, () => save({ spellcheck: { ...spellcheck, languages: spellcheck.languages.filter((item) => item !== code) } }, true))),
      choice('Add a language', [['', 'Add a language'], ...state.dictionaries.filter((code) => !spellcheck.languages.includes(code)).map((code): [string, string] => [code, names.of(code) ?? code])], '',
        (code) => save({ spellcheck: { ...spellcheck, languages: [...spellcheck.languages, code] } }, true)));
    return [...list, line, make('p', 'hint', 'Dictionaries are downloaded from Google when you add a language.')];
  }

  function workspaceBox(workspace: Workspace): HTMLElement {
    const { proxy } = workspace;
    const count = state.config.services.filter((item) => item.workspaceId === workspace.id).length;
    const address = field('Proxy address', proxy.address, () => undefined);
    address.placeholder = proxy.mode === 'pac' ? 'https://example.com/proxy.pac' : 'proxy.example.com:8080';
    const bypass = field('Sites without proxy', proxy.bypass, () => undefined);
    bypass.placeholder = 'Without proxy: *.example.com, 10.0.0.1';
    const mode = choice('Proxy', [['system', 'Proxy of the computer'], ['direct', 'No proxy'], ['fixed', 'This proxy'], ['pac', 'PAC file']], proxy.mode, (value) => {
      // These need an address first: only the fields appear, nothing changes yet.
      const needsAddress = value === 'fixed' || value === 'pac';
      details.hidden = !needsAddress;
      bypass.hidden = value !== 'fixed';
      if (!needsAddress) void report(desk.updateWorkspace(workspace.id, { proxy: { mode: value as 'system' | 'direct', address: '', bypass: '' } }));
    });
    const details = make('div', 'line', address, bypass, button('Use', () =>
      report(desk.updateWorkspace(workspace.id, { proxy: { mode: mode.value as 'fixed' | 'pac', address: address.value, bypass: bypass.value } }))));
    details.hidden = proxy.mode !== 'fixed' && proxy.mode !== 'pac';
    bypass.hidden = proxy.mode !== 'fixed';
    return make('div', 'box',
      make('div', 'line',
        field(`Color of ${workspace.name}`, workspace.color, (color) => report(desk.updateWorkspace(workspace.id, { color }), false), 'color'),
        field(`Name of ${workspace.name}`, workspace.name, (name) => report(desk.updateWorkspace(workspace.id, { name }))),
        mode,
        button('Delete', () => report(desk.removeWorkspace(workspace.id)))),
      details,
      row('Active', choice(`Hours of ${workspace.name}`, [['', 'Always'], ...settings.schedules.map((item): [string, string] => [item.id, item.name])], workspace.scheduleId ?? '',
        (id) => report(desk.updateWorkspace(workspace.id, { scheduleId: id || null }), false))),
      make('span', 'hint', count === 1 ? '1 service' : `${count} services`));
  }

  function newWorkspace(): HTMLElement {
    const color = field('Color of the new workspace', '#8fb8e8', () => undefined, 'color');
    const name = field('Name of the new workspace', '', () => undefined);
    name.placeholder = 'New workspace';
    return make('div', 'box', make('div', 'line', color, name, button('Add workspace', () => report(desk.addWorkspace(name.value, color.value)))));
  }

  function scheduleBox(schedule: Schedule): HTMLElement {
    // Changed in place and sent whole, so quick changes do not cancel each other.
    const send = (): Promise<void> => save({ schedules: settings.schedules });
    return make('div', 'box',
      make('div', 'line',
        field(`Name of ${schedule.name}`, schedule.name, (name) => { schedule.name = name.trim() || schedule.name; return send(); }),
        button('Delete', () => save({ schedules: settings.schedules.filter((item) => item !== schedule) }, true))),
      ...schedule.days.map((day, index) => {
        const name = DAYS[index]!;
        const toggle = check(name, day.on, (on) => { day.on = on; return send(); });
        toggle.classList.add('day');
        const time = (label: string, key: 'from' | 'to'): HTMLInputElement =>
          field(`${name} ${label}`, day[key], (value) => { if (value) day[key] = value; return send(); }, 'time');
        return make('div', 'line', toggle, time('from', 'from'), 'to', time('to', 'to'));
      }));
  }

  function filter(): HTMLElement[] {
    const { filter: value } = settings;
    const send = (structure = false): Promise<void> => save({ filter: value }, structure);
    const list = [check('Use the filter', value.enabled, (enabled) => { value.enabled = enabled; return send(true); })];
    if (!value.enabled) return list;
    return [...list,
      make('p', 'hint', 'A notification passes when it contains the words of a rule. Capitals and accents do not matter. * stands for any text. Services without rules are not filtered.'),
      make('div', 'line', 'All the others are', choice('All the others are', [['hide', 'not shown'], ['silent', 'shown without sound']], value.otherwise,
        (otherwise) => { value.otherwise = otherwise as 'hide' | 'silent'; return send(); })),
      ...value.rules.map((rule) => ruleBox(rule, send, () => { value.rules = value.rules.filter((item) => item !== rule); return send(true); })),
      newRule((text) => { value.rules.push({ id: crypto.randomUUID(), text, action: 'pass', serviceIds: [], anytime: false }); return send(true); }),
    ];
  }

  function ruleBox(rule: Rule, send: () => Promise<void>, remove: () => Promise<void>): HTMLElement {
    const services: Array<[string, string]> = [['', 'All services'], ...state.config.services.map((item): [string, string] => [item.id, item.name])];
    return make('div', 'box',
      make('div', 'line',
        field('Words', rule.text, (text) => { rule.text = text.trim() || rule.text; return send(); }),
        choice('What to do', [['pass', 'Show'], ['highlight', 'Show with a star']], rule.action, (action) => { rule.action = action as Rule['action']; return send(); }),
        choice('Where', services, rule.serviceIds[0] ?? '', (id) => { rule.serviceIds = id ? [id] : []; return send(); }),
        button('Delete', remove)),
      check('Also outside the hours', rule.anytime, (anytime) => { rule.anytime = anytime; return send(); }));
  }

  function newRule(add: (text: string) => Promise<void>): HTMLElement {
    const text = field('Words of the new rule', '', () => undefined);
    text.placeholder = 'Words, for example: urgent, or invoice*overdue';
    return make('div', 'line', text, button('Add rule', () => (text.value.trim() ? add(text.value.trim()) : undefined)));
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
    const current = secret('Current PIN');
    const next = secret(state.hasPin ? 'New PIN' : 'PIN, 4 to 12 digits');
    const again = secret('Repeat it');
    const set = async (): Promise<void> => {
      if (next.value !== again.value) alert.textContent = 'The two PINs are different.';
      else await report(desk.setPin(current.value, next.value));
    };
    return make('div', 'box', make('div', 'line', state.hasPin && current, next, again,
      button(state.hasPin ? 'Change PIN' : 'Set PIN', set),
      state.hasPin && button('Remove PIN', () => report(desk.setPin(current.value, null))),
      state.hasPin && button('Lock now', () => desk.lock())));
  }

  alert.textContent = '';
  find('#settings-tabs').replaceChildren(...(Object.keys(tabs) as Tab[]).map((name) => {
    const tab = button(name, () => { open = name; return redraw(); });
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(name === open));
    return tab;
  }));
  find('#settings-panel').replaceChildren(...tabs[open]());
}
