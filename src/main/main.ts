/** Entry point: one window, one bridge, safe defaults. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, type IpcMainInvokeEvent } from 'electron';
import { DEFAULT_WINDOW, MIN_WINDOW } from '../core/layout.js';
import type { DeskApi } from '../core/model.js';
import { loadConfig } from '../core/store.js';
import { resolveUiFile, UI_PAGE, UI_SCHEME } from '../core/ui-files.js';
import { Desk } from './desk.js';
import { buildMenu } from './menu.js';

/** Folder with the compiled `main`, `core` and `renderer`. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
/** The interface loads only its own files and talks to no site at all. */
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Serves the files of the interface through its private address. */
function serveInterface(): void {
  session.defaultSession.protocol.handle(UI_SCHEME, async (request) => {
    const file = resolveUiFile(ROOT, request.url);
    if (!file) return new Response('Not found', { status: 404 });
    return new Response(await readFile(file), {
      headers: { 'content-type': TYPES[extname(file)] ?? 'text/plain', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' },
    });
  });
}

/** Connects the bridge. Every message is refused unless it is from our page. */
function connectBridge(desk: Desk, window: BrowserWindow): void {
  type Actions = { [Name in Exclude<keyof DeskApi, 'onState'>]: (...args: unknown[]) => unknown };
  const actions: Actions = {
    getState: () => desk.state(),
    select: (id) => { if (typeof id === 'string') desk.select(id); },
    home: () => desk.active?.home(),
    reload: () => desk.active?.reload(),
    openInBrowser: () => desk.openCurrentInBrowser(),
    setPanelOpen: (open) => desk.setPanelOpen(open === true),
    addService: (service) => desk.addService(service),
    removeService: (id) => desk.removeService(id),
    addWorkspace: (name, color) => desk.addWorkspace(name, color),
    moveService: (id, beforeId) => desk.moveService(id, beforeId),
    checkCertificate: () => desk.checkCertificate(),
  };
  const trusted = (event: IpcMainInvokeEvent): boolean =>
    event.senderFrame === window.webContents.mainFrame && event.senderFrame.url === UI_PAGE;
  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle(name, (event, ...args: unknown[]) => {
      if (!trusted(event)) throw new Error('Refused');
      return action(...args);
    });
  }
}

function createWindow(): void {
  const configPath = join(app.getPath('userData'), 'config.json');
  const config = loadConfig(configPath, randomUUID);
  const window = new BrowserWindow({
    ...(config.window ?? DEFAULT_WINDOW),
    minWidth: MIN_WINDOW.width,
    minHeight: MIN_WINDOW.height,
    title: 'WebAppDesk',
    backgroundColor: '#EDF1F0',
    webPreferences: {
      preload: join(ROOT, 'main', 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false,
    },
  });
  const desk = new Desk(window, configPath, config);

  // The window of the interface never shows anything else.
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  connectBridge(desk, window);
  Menu.setApplicationMenu(buildMenu(desk));
  window.webContents.once('did-finish-load', () => desk.start());

  // On macOS closing the window leaves the app, and its notifications, running.
  let quitting = false;
  app.on('before-quit', () => { quitting = true; });
  window.on('close', (event) => {
    desk.saveWindow();
    if (process.platform !== 'darwin' || quitting) return desk.close();
    event.preventDefault();
    window.hide();
  });
  const show = (): void => {
    if (window.isMinimized()) window.restore();
    window.show();
  };
  app.on('activate', show);
  app.on('second-instance', show);
  app.on('window-all-closed', () => app.quit());

  void window.loadURL(UI_PAGE);
}

// Two copies would write the same files at the same time.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Every page runs in the sandbox, even one created by mistake without it.
  app.enableSandbox();
  // Must be declared before the app is ready.
  protocol.registerSchemesAsPrivileged([{ scheme: UI_SCHEME, privileges: { standard: true, secure: true } }]);

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  // Electron would send the first personal certificate it finds to any site
  // that asks. Sending none is the safe choice until there is a screen for it.
  app.on('select-client-certificate', (event, _contents, _url, _list, callback) => {
    event.preventDefault();
    callback();
  });

  app.whenReady().then(() => {
    serveInterface();
    createWindow();
  }).catch((error: unknown) => {
    dialog.showErrorBox('WebAppDesk could not start', String(error));
    app.exit(1);
  });
}
