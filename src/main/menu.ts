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
        { label: 'Switch to', accelerator: 'CmdOrCtrl+K', click: () => desk.command({ name: 'switch' }) },
        { label: 'Find in page', accelerator: 'CmdOrCtrl+F', click: () => desk.command({ name: 'find' }) },
        { type: 'separator' },
        { label: 'Back to start', accelerator: 'CmdOrCtrl+Shift+H', click: () => desk.active?.home() },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => desk.active?.reload() },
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
  // WhatsApp stops the first window when a second one is opened.
  const single = new URL(service.startUrl).host === 'web.whatsapp.com';
  return Menu.buildFromTemplate([
    { label: 'Edit', click: () => desk.command({ name: 'edit', serviceId }) },
    { label: 'Mute', type: 'checkbox', checked: service.muted, click: () => { desk.updateService(serviceId, { muted: !service.muted }); } },
    { label: 'Notifications', type: 'checkbox', checked: service.notify, click: () => { desk.updateService(serviceId, { notify: !service.notify }); } },
    { type: 'separator' },
    { label: 'Move to its own window', click: () => desk.detach(serviceId) },
    { label: single ? 'Copy of this page (not possible with WhatsApp)' : 'Copy of this page in a new window', enabled: open && !single, click: () => desk.openCopy(serviceId) },
    { label: 'Open in browser', enabled: open, click: () => desk.openInBrowser(serviceId) },
    { type: 'separator' },
    { label: 'Check for news now', enabled: !open && service.used, click: () => void desk.checkNow(serviceId) },
    { label: 'Hibernate', enabled: open, click: () => void desk.hibernate(serviceId) },
    { label: 'Remove', click: () => void desk.removeService(serviceId) },
  ]);
}

/** Menu of the icon in the system bar. */
export function buildTrayMenu(desk: Desk): Menu {
  return Menu.buildFromTemplate([
    { label: 'Show WebAppDesk', click: () => desk.show() },
    { type: 'separator' },
    { label: 'Privacy mode', type: 'checkbox', checked: desk.privacy, click: () => desk.setPrivacy(!desk.privacy) },
    { label: 'Mute all', type: 'checkbox', checked: desk.settings.muted, enabled: !desk.locked, click: () => desk.updateSettings({ muted: !desk.settings.muted }) },
    { label: 'Lock now', enabled: desk.hasPin && !desk.locked, click: () => desk.lock() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}
