/** Application menu. Shortcuts act on the open service, not on the interface. */
import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { Desk } from './desk.js';

export function buildMenu(desk: Desk): Menu {
  const zoom = (change: number | null) => (): void => {
    const contents = desk.active?.contents;
    contents?.setZoomLevel(change === null ? 0 : Math.max(-3, Math.min(5, contents.getZoomLevel() + change)));
  };
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' } as const] : [{ role: 'fileMenu' } as const]),
    // Needed on macOS: without it, copy and paste do not work in the pages.
    { role: 'editMenu' },
    {
      label: 'Service',
      submenu: [
        { label: 'Back to start', accelerator: 'CmdOrCtrl+Shift+H', click: () => desk.active?.home() },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => desk.active?.reload() },
        { label: 'Open in browser', accelerator: 'CmdOrCtrl+Shift+O', click: () => desk.openCurrentInBrowser() },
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
