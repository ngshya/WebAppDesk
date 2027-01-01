/** Menus of the app. Shortcuts act on the open service, not on the interface. */
import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import { allowsOnePage } from '../core/catalog.js';
import { t } from '../core/i18n.js';
import type { Desk } from './desk.js';

export function buildMenu(desk: Desk): Menu {
  const zoom = (change: number | null) => (): void => {
    const contents = desk.active?.contents;
    contents?.setZoomLevel(change === null ? 0 : Math.max(-3, Math.min(5, contents.getZoomLevel() + change)));
  };
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name === 'webappdesk' ? 'WebAppDesk' : app.name,
      submenu: [
        { label: t('Settings'), accelerator: 'CmdOrCtrl+,', click: () => desk.command({ name: 'settings' }) },
        { type: 'separator' },
        { label: t('Privacy mode'), type: 'checkbox', checked: desk.privacy, accelerator: 'CmdOrCtrl+Shift+P', click: () => desk.setPrivacy(!desk.privacy) },
        { label: t('Do not disturb'), type: 'checkbox', checked: desk.quiet, enabled: !desk.locked, accelerator: 'CmdOrCtrl+Shift+D', click: () => desk.setQuiet(desk.quiet ? null : 0) },
        // Four keys: sites use the shorter ones, and it closes every page without asking.
        { label: t('Cut the network'), type: 'checkbox', checked: desk.networkOff, enabled: !desk.networkOff || !desk.locked, accelerator: 'CmdOrCtrl+Alt+Shift+X', click: () => { void desk.setNetworkOff(!desk.networkOff).finally(() => desk.onMenuChange()); } },
        { label: t('Lock now'), accelerator: 'CmdOrCtrl+Shift+L', enabled: desk.hasPin && !desk.locked, click: () => desk.lock() },
        { type: 'separator' },
        ...(process.platform === 'darwin' ? [{ role: 'hide', label: t('Hide WebAppDesk') }, { role: 'hideOthers', label: t('Hide others') }, { type: 'separator' }] as MenuItemConstructorOptions[] : []),
        { role: 'quit', label: t('Quit') },
      ],
    },
    // Needed on macOS: without it, copy and paste do not work in the pages.
    // Written out, because Electron knows its own words only in English.
    {
      label: t('Edit'),
      submenu: [
        { role: 'undo', label: t('Undo') }, { role: 'redo', label: t('Redo') }, { type: 'separator' },
        { role: 'cut', label: t('Cut') }, { role: 'copy', label: t('Copy') }, { role: 'paste', label: t('Paste') },
        { role: 'pasteAndMatchStyle', label: t('Paste without style') }, { role: 'delete', label: t('Delete') }, { type: 'separator' },
        { role: 'selectAll', label: t('Select all') },
      ],
    },
    {
      label: t('Service'),
      submenu: [
        { label: t('Home'), accelerator: 'CmdOrCtrl+Shift+0', enabled: !desk.covered, click: () => desk.goHome() },
        { label: t('Switch to'), accelerator: 'CmdOrCtrl+K', click: () => desk.command({ name: 'switch' }) },
        { label: desk.isSplit ? t('Close split view') : t('Split view'), accelerator: 'CmdOrCtrl+Shift+S', click: () => (desk.isSplit ? desk.closeSplit() : desk.command({ name: 'beside' })) },
        { label: t('Offline reading'), enabled: !desk.covered, click: () => desk.command({ name: 'copies' }) },
        { label: t('Find in page'), accelerator: 'CmdOrCtrl+F', click: () => desk.command({ name: 'find' }) },
        { type: 'separator' },
        { label: t('Back to start'), accelerator: 'CmdOrCtrl+Shift+H', click: () => desk.active?.home() },
        { label: t('Reload'), accelerator: 'CmdOrCtrl+R', click: () => desk.reload() },
        { label: t('Address bar'), accelerator: 'CmdOrCtrl+L', click: () => desk.command({ name: 'address' }) },
        { label: t('Copy address'), accelerator: 'CmdOrCtrl+Shift+C', click: () => desk.copyAddress() },
        { label: t('Hibernate all the others'), enabled: !desk.covered, click: () => void desk.sleeper.hibernateOthers() },
        { type: 'separator' },
        { label: t('Zoom in'), accelerator: 'CmdOrCtrl+Plus', click: zoom(0.5) },
        { label: t('Zoom out'), accelerator: 'CmdOrCtrl+-', click: zoom(-0.5) },
        { label: t('Actual size'), accelerator: 'CmdOrCtrl+0', click: zoom(null) },
        { type: 'separator' },
        ...Array.from({ length: 9 }, (_, index): MenuItemConstructorOptions => ({
          label: t('Service {number}', { number: index + 1 }), accelerator: `CmdOrCtrl+${index + 1}`, click: () => desk.selectAt(index),
        })),
      ],
    },
    {
      // The role lets macOS add the list of the windows.
      role: 'windowMenu', label: t('Window'),
      submenu: [{ role: 'minimize', label: t('Minimize') }, { role: 'zoom', label: t('Enlarge') }, { role: 'close', label: t('Close window') }],
    },
  ];
  return Menu.buildFromTemplate(template);
}

/** Menu of one service, opened from its tile or from "More". */
export function buildServiceMenu(desk: Desk, serviceId: string): Menu | null {
  const service = desk.services.find((item) => item.id === serviceId);
  if (!service || desk.covered) return null;
  const open = desk.isOpen(serviceId);
  const alone = { left: serviceId, right: null };
  const { pair } = desk;
  // WhatsApp stops the first window when a second one is opened.
  const single = allowsOnePage(service.startUrl);
  return Menu.buildFromTemplate([
    { label: t('Open on the left'), enabled: desk.canOpenAt(serviceId, 'left'), click: () => desk.openBeside(serviceId, 'left') },
    { label: t('Open on the right'), enabled: desk.canOpenAt(serviceId, 'right'), click: () => desk.openBeside(serviceId, 'right') },
    { label: t('Keep this pair on Home'), type: 'checkbox', visible: pair !== null && desk.isOnScreen(serviceId), checked: pair !== null && desk.isFavorite(pair), click: () => { if (pair) desk.toggleFavorite(pair); } },
    { label: t('Close split view'), visible: desk.isSplit, click: () => desk.closeSplit() },
    { type: 'separator' },
    { label: t('Keep on Home'), type: 'checkbox', checked: desk.isFavorite(alone), click: () => desk.toggleFavorite(alone) },
    { label: t('Edit'), click: () => desk.command({ name: 'edit', serviceId }) },
    { label: t('Mute'), type: 'checkbox', checked: service.muted, click: () => { desk.updateService(serviceId, { muted: !service.muted }); } },
    { label: t('Notifications'), type: 'checkbox', checked: service.notify, click: () => { desk.updateService(serviceId, { notify: !service.notify }); } },
    { type: 'separator' },
    { label: t('Move to its own window'), enabled: !desk.networkOff, click: () => desk.detach(serviceId) },
    { label: single ? t('Copy of this page (not possible with WhatsApp)') : t('Copy of this page in a new window'), enabled: open && !single, click: () => desk.openCopy(serviceId) },
    { label: t('Copy address'), enabled: open, click: () => desk.copyAddress(serviceId) },
    { label: t('Open in browser'), enabled: open, click: () => desk.openInBrowser(serviceId) },
    { label: t('Save for offline reading'), click: () => desk.offlineCommand(serviceId) },
    { type: 'separator' },
    { label: t('Check for news now'), enabled: !open && service.used && !desk.networkOff, click: () => void desk.sleeper.checkNow(serviceId) },
    { label: t('Hibernate'), enabled: open, click: () => void desk.sleeper.hibernate(serviceId) },
    { label: t('Remove'), click: () => void desk.removeService(serviceId) },
  ]);
}

/** Menu of a favorite of the Home page. */
export function buildFavoriteMenu(desk: Desk, index: unknown): Menu | null {
  if (typeof index !== 'number' || !desk.favorites[index] || desk.covered) return null;
  return Menu.buildFromTemplate([
    { label: t('Open'), click: () => desk.openFavorite(index) },
    { type: 'separator' },
    { label: t('Move back'), enabled: index > 0, click: () => desk.moveFavorite(index, -1) },
    { label: t('Move forward'), enabled: index < desk.favorites.length - 1, click: () => desk.moveFavorite(index, 1) },
    { type: 'separator' },
    { label: t('Remove from Home'), click: () => desk.removeFavorite(index) },
  ]);
}

/** Menu of an offline page, opened from its place in the bar. */
export function buildOfflineMenu(desk: Desk, ruleId: string): Menu | null {
  const rule = desk.offlineRules.find(ruleId);
  if (!rule || desk.covered) return null;
  const { run, editions } = desk.offline.state();
  const isRunning = run?.ruleId === ruleId && !run.waiting;
  return Menu.buildFromTemplate([
    { label: t('Read'), enabled: (editions[ruleId]?.length ?? 0) > 0, click: () => desk.command({ name: 'offline-rule', ruleId, action: 'read' }) },
    { label: t('Open online'), enabled: !desk.networkOff, click: () => desk.openOnline(ruleId, rule.url) },
    { type: 'separator' },
    { label: t('Update now'), visible: !isRunning, enabled: !desk.networkOff, click: () => void desk.offline.update(ruleId, true) },
    { label: t('Stop'), visible: isRunning, click: () => desk.offline.stop() },
    { label: t('Change'), click: () => desk.command({ name: 'offline-rule', ruleId, action: 'edit' }) },
    { label: t('Remove'), click: () => void desk.offlineRules.remove(ruleId) },
  ]);
}

/** Menu of a workspace: the way to move it without dragging. */
export function buildWorkspaceMenu(desk: Desk, workspaceId: string): Menu | null {
  const ids = desk.workspaces.map((item) => item.id);
  const index = ids.indexOf(workspaceId);
  if (index === -1 || desk.covered) return null;
  return Menu.buildFromTemplate([
    { label: t('Move up'), enabled: index > 0, click: () => desk.moveWorkspace(workspaceId, ids[index - 1] ?? null) },
    // Before the one after the next, or last.
    { label: t('Move down'), enabled: index < ids.length - 1, click: () => desk.moveWorkspace(workspaceId, ids[index + 2] ?? null) },
    { type: 'separator' },
    { label: t('Workspace settings'), click: () => desk.command({ name: 'settings' }) },
  ]);
}

/** Durations of do not disturb. */
export function buildQuietMenu(desk: Desk): Menu {
  const after = (minutes: number) => (): void => desk.setQuiet(Date.now() + minutes * 60_000);
  const tomorrow = (): void => {
    const morning = new Date();
    morning.setDate(morning.getDate() + 1);
    morning.setHours(8, 0, 0, 0);
    desk.setQuiet(morning.getTime());
  };
  return Menu.buildFromTemplate([
    { label: t('For 30 minutes'), click: after(30) },
    { label: t('For 1 hour'), click: after(60) },
    { label: t('For 2 hours'), click: after(120) },
    { label: t('Until tomorrow at 8:00'), click: tomorrow },
    { label: t('Until I turn it off'), click: () => desk.setQuiet(0) },
    { type: 'separator' },
    { label: t('Turn off'), enabled: desk.quiet, click: () => desk.setQuiet(null) },
  ]);
}

/** Menu of the icon in the system bar. */
export function buildTrayMenu(desk: Desk, onHide: () => void): Menu {
  return Menu.buildFromTemplate([
    { label: t('Show WebAppDesk'), click: () => desk.show() },
    { type: 'separator' },
    { label: t('Privacy mode'), type: 'checkbox', checked: desk.privacy, click: () => desk.setPrivacy(!desk.privacy) },
    { label: t('Do not disturb'), type: 'checkbox', checked: desk.quiet, enabled: !desk.locked, click: () => desk.setQuiet(desk.quiet ? null : 0) },
    { label: t('Mute all'), type: 'checkbox', checked: desk.settings.muted, enabled: !desk.locked, click: () => desk.updateSettings({ muted: !desk.settings.muted }) },
    { label: t('Cut the network'), type: 'checkbox', checked: desk.networkOff, enabled: !desk.networkOff || !desk.locked, click: () => { void desk.setNetworkOff(!desk.networkOff).finally(() => desk.onMenuChange()); } },
    { label: t('Lock now'), enabled: desk.hasPin && !desk.locked, click: () => desk.lock() },
    { type: 'separator' },
    { label: t('Hide this icon'), enabled: !desk.locked, click: onHide },
    { label: t('Quit'), click: () => app.quit() },
  ]);
}
