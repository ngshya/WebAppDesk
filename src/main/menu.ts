/** Menus of the app. Shortcuts act on the open service, not on the interface. */
import { app, Menu, type MenuItemConstructorOptions } from 'electron';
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
        { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: () => desk.command({ name: 'settings' }) },
        { type: 'separator' },
        { label: 'Privacy mode', type: 'checkbox', checked: desk.privacy, accelerator: 'CmdOrCtrl+Shift+P', click: () => desk.setPrivacy(!desk.privacy) },
        { label: 'Do not disturb', type: 'checkbox', checked: desk.quiet, enabled: !desk.locked, accelerator: 'CmdOrCtrl+Shift+D', click: () => desk.setQuiet(desk.quiet ? null : 0) },
        { label: 'Lock now', accelerator: 'CmdOrCtrl+Shift+L', enabled: desk.hasPin && !desk.locked, click: () => desk.lock() },
        { type: 'separator' },
        ...(process.platform === 'darwin' ? [{ role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }] as MenuItemConstructorOptions[] : []),
        { role: 'quit' },
      ],
    },
    // Needed on macOS: without it, copy and paste do not work in the pages.
    { role: 'editMenu' },
    {
      label: 'Service',
      submenu: [
        { label: 'Home', accelerator: 'CmdOrCtrl+Shift+0', enabled: !desk.covered, click: () => desk.goHome() },
        { label: 'Switch to', accelerator: 'CmdOrCtrl+K', click: () => desk.command({ name: 'switch' }) },
        { label: desk.isSplit ? 'Close split view' : 'Split view', accelerator: 'CmdOrCtrl+Shift+S', click: () => (desk.isSplit ? desk.closeSplit() : desk.command({ name: 'beside' })) },
        { label: 'Find in page', accelerator: 'CmdOrCtrl+F', click: () => desk.command({ name: 'find' }) },
        { type: 'separator' },
        { label: 'Back to start', accelerator: 'CmdOrCtrl+Shift+H', click: () => desk.active?.home() },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => desk.active?.reload() },
        { label: 'Address bar', accelerator: 'CmdOrCtrl+L', click: () => desk.command({ name: 'address' }) },
        { label: 'Copy address', accelerator: 'CmdOrCtrl+Shift+C', click: () => desk.copyAddress() },
        { label: 'Hibernate all the others', enabled: !desk.covered, click: () => void desk.hibernateOthers() },
        { type: 'separator' },
        { label: 'Zoom in', accelerator: 'CmdOrCtrl+Plus', click: zoom(0.5) },
        { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: zoom(-0.5) },
        { label: 'Actual size', accelerator: 'CmdOrCtrl+0', click: zoom(null) },
        { type: 'separator' },
        ...Array.from({ length: 9 }, (_, index): MenuItemConstructorOptions => ({
          label: `Service ${index + 1}`, accelerator: `CmdOrCtrl+${index + 1}`, click: () => desk.selectAt(index),
        })),
      ],
    },
    { role: 'windowMenu' },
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
  const single = new URL(service.startUrl).host === 'web.whatsapp.com';
  return Menu.buildFromTemplate([
    { label: 'Open on the left', enabled: desk.canOpenAt(serviceId, 'left'), click: () => desk.openBeside(serviceId, 'left') },
    { label: 'Open on the right', enabled: desk.canOpenAt(serviceId, 'right'), click: () => desk.openBeside(serviceId, 'right') },
    { label: 'Keep this pair on Home', type: 'checkbox', visible: pair !== null && desk.isOnScreen(serviceId), checked: pair !== null && desk.isFavorite(pair), click: () => { if (pair) desk.toggleFavorite(pair); } },
    { label: 'Close split view', visible: desk.isSplit, click: () => desk.closeSplit() },
    { type: 'separator' },
    { label: 'Keep on Home', type: 'checkbox', checked: desk.isFavorite(alone), click: () => desk.toggleFavorite(alone) },
    { label: 'Edit', click: () => desk.command({ name: 'edit', serviceId }) },
    { label: 'Mute', type: 'checkbox', checked: service.muted, click: () => { desk.updateService(serviceId, { muted: !service.muted }); } },
    { label: 'Notifications', type: 'checkbox', checked: service.notify, click: () => { desk.updateService(serviceId, { notify: !service.notify }); } },
    { type: 'separator' },
    { label: 'Move to its own window', click: () => desk.detach(serviceId) },
    { label: single ? 'Copy of this page (not possible with WhatsApp)' : 'Copy of this page in a new window', enabled: open && !single, click: () => desk.openCopy(serviceId) },
    { label: 'Copy address', enabled: open, click: () => desk.copyAddress(serviceId) },
    { label: 'Open in browser', enabled: open, click: () => desk.openInBrowser(serviceId) },
    { type: 'separator' },
    { label: 'Check for news now', enabled: !open && service.used, click: () => void desk.checkNow(serviceId) },
    { label: 'Hibernate', enabled: open, click: () => void desk.hibernate(serviceId) },
    { label: 'Remove', click: () => void desk.removeService(serviceId) },
  ]);
}

/** Menu of a favorite of the Home page. */
export function buildFavoriteMenu(desk: Desk, index: unknown): Menu | null {
  if (typeof index !== 'number' || !desk.favorites[index] || desk.covered) return null;
  return Menu.buildFromTemplate([
    { label: 'Open', click: () => desk.openFavorite(index) },
    { type: 'separator' },
    { label: 'Move back', enabled: index > 0, click: () => desk.moveFavorite(index, -1) },
    { label: 'Move forward', enabled: index < desk.favorites.length - 1, click: () => desk.moveFavorite(index, 1) },
    { type: 'separator' },
    { label: 'Remove from Home', click: () => desk.removeFavorite(index) },
  ]);
}

/** Menu of a workspace: the way to move it without dragging. */
export function buildWorkspaceMenu(desk: Desk, workspaceId: string): Menu | null {
  const ids = desk.workspaces.map((item) => item.id);
  const index = ids.indexOf(workspaceId);
  if (index === -1 || desk.covered) return null;
  return Menu.buildFromTemplate([
    { label: 'Move up', enabled: index > 0, click: () => desk.moveWorkspace(workspaceId, ids[index - 1] ?? null) },
    // Before the one after the next, or last.
    { label: 'Move down', enabled: index < ids.length - 1, click: () => desk.moveWorkspace(workspaceId, ids[index + 2] ?? null) },
    { type: 'separator' },
    { label: 'Workspace settings', click: () => desk.command({ name: 'settings' }) },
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
    { label: 'For 30 minutes', click: after(30) },
    { label: 'For 1 hour', click: after(60) },
    { label: 'For 2 hours', click: after(120) },
    { label: 'Until tomorrow at 8:00', click: tomorrow },
    { label: 'Until I turn it off', click: () => desk.setQuiet(0) },
    { type: 'separator' },
    { label: 'Turn off', enabled: desk.quiet, click: () => desk.setQuiet(null) },
  ]);
}

/** Menu of the icon in the system bar. */
export function buildTrayMenu(desk: Desk): Menu {
  return Menu.buildFromTemplate([
    { label: 'Show WebAppDesk', click: () => desk.show() },
    { type: 'separator' },
    { label: 'Privacy mode', type: 'checkbox', checked: desk.privacy, click: () => desk.setPrivacy(!desk.privacy) },
    { label: 'Do not disturb', type: 'checkbox', checked: desk.quiet, enabled: !desk.locked, click: () => desk.setQuiet(desk.quiet ? null : 0) },
    { label: 'Mute all', type: 'checkbox', checked: desk.settings.muted, enabled: !desk.locked, click: () => desk.updateSettings({ muted: !desk.settings.muted }) },
    { label: 'Lock now', enabled: desk.hasPin && !desk.locked, click: () => desk.lock() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}
