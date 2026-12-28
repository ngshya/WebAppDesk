/** Entry point: one window, one bridge, safe defaults. */
import { randomUUID } from 'node:crypto';
import { statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, protocol, session, Tray, type IpcMainInvokeEvent } from 'electron';
import { DEFAULT_WINDOW, MIN_WINDOW, TITLE_BAR_HEIGHT } from '../core/layout.js';
import { loadLanguage, resolveLanguage, t } from '../core/i18n.js';
import type { DeskActions } from '../core/model.js';
import { loadConfig } from '../core/store.js';
import { resolveUiFile, UI_PAGE, UI_SCHEME } from '../core/ui-files.js';
import { Desk } from './desk.js';
import { buildFavoriteMenu, buildOfflineMenu, buildMenu, buildQuietMenu, buildServiceMenu, buildTrayMenu, buildWorkspaceMenu } from './menu.js';
import { isCamera } from './offline-camera.js';
import { introduceToWindows } from './windows-identity.js';

/** Folder with the compiled `main`, `core` and `renderer`. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, '..', '..', 'assets');
const PRIVACY_SHORTCUT = 'CommandOrControl+Alt+Shift+P';
/** What can be asked while the app is locked. */
const WHILE_LOCKED: ReadonlySet<string> = new Set(['getState', 'setPanelOpen', 'unlock', 'unlockWithTouchId', 'forgotPin', 'reportBattery']);
/** Asks the open app to quit. The installer uses it: closing the window is not enough. */
const QUIT = '--quit';
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
/** The interface loads only its own files and talks to no site at all. */
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Serves the files of the interface through its private address. */
function serveInterface(desk: () => Desk | null): void {
  session.defaultSession.protocol.handle(UI_SCHEME, async (request) => {
    const icon = await desk()?.readIcon(request.url);
    if (icon) return new Response(new Uint8Array(icon), { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=604800' } });
    const picture = await desk()?.readOffline(request.url);
    if (picture) return new Response(new Uint8Array(picture), { headers: { 'content-type': request.url.endsWith('.webp') ? 'image/webp' : 'image/jpeg', 'cache-control': 'no-store' } });
    const file = resolveUiFile(ROOT, request.url);
    if (!file) return new Response('Not found', { status: 404 });
    return new Response(await readFile(file), {
      headers: { 'content-type': TYPES[extname(file)] ?? 'text/plain', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' },
    });
  });
}

/** Connects the bridge. Every message is refused unless it is from our page. */
function connectBridge(desk: Desk, window: BrowserWindow): void {
  type Actions = { [Name in keyof DeskActions]: (...args: unknown[]) => unknown };
  /** Actions on one item: the id is checked once, here. */
  const onService = (action: (id: string) => unknown) => (id: unknown): unknown => (typeof id === 'string' ? action(id) : undefined);
  const actions: Actions = {
    getState: () => desk.state(),
    select: onService((id) => { if (!desk.covered) desk.select(id); }),
    home: () => desk.active?.home(),
    reload: () => desk.active?.reload(),
    setPanelOpen: (open) => desk.setPanelOpen(open === true),
    serviceMenu: onService((id) => buildServiceMenu(desk, id)?.popup({ window })),
    addService: (service) => desk.addService(service),
    addServices: (services) => desk.addServices(services),
    updateService: (id, change) => desk.updateService(id, change),
    removeService: (id) => desk.removeService(id),
    moveService: (id, beforeId) => desk.moveService(id, beforeId),
    addWorkspace: (name, color) => desk.addWorkspace(name, color),
    updateWorkspace: (id, change) => desk.updateWorkspace(id, change),
    removeWorkspace: (id) => desk.removeWorkspace(id),
    moveWorkspace: (id, beforeId) => desk.moveWorkspace(id, beforeId),
    workspaceMenu: onService((id) => buildWorkspaceMenu(desk, id)?.popup({ window })),
    quietMenu: () => buildQuietMenu(desk).popup({ window }),
    appMenu: () => Menu.getApplicationMenu()?.popup({ window }),
    openBeside: onService((id) => desk.openBeside(id)),
    closeSplit: () => desk.closeSplit(),
    goHome: () => desk.goHome(),
    openFavorite: (index) => desk.openFavorite(index),
    addFavorite: onService((id) => desk.addFavorite(id)),
    favoriteMenu: (index) => buildFavoriteMenu(desk, index)?.popup({ window }),
    resizeSplit: (ratio) => desk.resizeSplit(ratio),
    setOpenAtLogin: (on) => desk.setOpenAtLogin(on === true),
    copyAddress: () => desk.copyAddress(),
    updateSettings: (change) => desk.updateSettings(change),
    checkCertificate: () => desk.checkCertificate(),
    hibernateOthers: () => desk.sleeper.hibernateOthers(),
    measure: () => desk.sleeper.measure(),
    chooseIcon: onService((id) => desk.chooseIcon(id)),
    hibernate: onService((id) => desk.sleeper.hibernate(id)),
    prepare: onService((id) => desk.sleeper.prepare(id)),
    forecast: onService((id) => desk.sleeper.forecast(id)),
    lastView: onService((id) => desk.sleeper.lastView(id)),
    detach: onService((id) => desk.detach(id)),
    attach: onService((id) => desk.attach(id)),
    setPrivacy: (on) => desk.setPrivacy(on === true),
    setNetworkOff: (off) => desk.setNetworkOff(off === true),
    ask: (question) => desk.ask(question),
    searchGo: (where, index) => desk.searchGo(where, index),
    lock: () => desk.lock(),
    unlock: (pin) => desk.unlock(pin),
    unlockWithTouchId: () => desk.unlockWithTouchId(),
    setPin: (current, next) => desk.setPin(current, next),
    forgotPin: () => desk.forgotPin(),
    find: (text, forward) => desk.find(text, forward),
    stopFind: () => desk.stopFind(),
    download: (id, action) => desk.download(id, action),
    reportBattery: (charging, level) => desk.energy.report(charging, level),
    testNotification: () => desk.notices.test(),
    openSystemNotifications: () => desk.notices.openSystemSettings(),
    clearNotifications: () => desk.notices.clear(),
    answerLogin: (id, user, password) => desk.logins.answer(id, user, password),
    saveOfflineRule: (rule) => desk.offlineRules.add(rule),
    browse: (url) => desk.browser.open(url),
    browserGo: (where) => desk.browser.go(where),
    resetBrowser: () => desk.browser.reset(),
    offlineMenu: onService((id) => buildOfflineMenu(desk, id)?.popup({ window })),
    removeOfflineRule: onService((id) => desk.offlineRules.remove(id)),
    previewOffline: (rule) => desk.offlineRules.preview(rule),
    updateOffline: onService((id) => desk.offline.update(id, true)),
    stopOffline: () => desk.offline.stop(),
    removeEdition: (ruleId, id) => desk.offline.removeEdition(ruleId, id),
    emptyOffline: () => desk.offlineRules.empty(),
    offlinePage: (ruleId, id, url) => desk.offline.page(ruleId, id, url),
    pinOffline: (ruleId, id, url, on) => desk.offline.pin(ruleId, id, url, on === true),
    searchOffline: (text) => desk.offline.search(text),
    askOffline: (ruleId, url) => desk.offlineRules.ask(ruleId, url),
    openOnline: (ruleId, url) => desk.openOnline(ruleId, url),
    fitWindow: (width) => desk.fit.fit(width),
    exportBackup: () => desk.exportBackup(),
    importBackup: () => desk.importBackup(),
  };
  const trusted = (event: IpcMainInvokeEvent): boolean =>
    event.senderFrame === window.webContents.mainFrame && event.senderFrame.url === UI_PAGE;
  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle(name, (event, ...args: unknown[]) => {
      if (!trusted(event) || (desk.locked && !WHILE_LOCKED.has(name))) throw new Error('Refused');
      return action(...args);
    });
  }
  // The only two messages accepted from the pages of the services.
  ipcMain.on('page-badge', (event, count: unknown) => {
    if (event.senderFrame === event.sender.mainFrame) desk.badge(event.sender, count);
  });
  ipcMain.on('page-notification', (event, data: unknown) => {
    if (event.senderFrame === event.sender.mainFrame) desk.notify(event.sender, data);
  });
}

/** Picture for the system bar, with a dot when something is unread. */
function trayImage(hasUnread: boolean): Electron.NativeImage {
  // On macOS a name that ends in "Template" follows the color of the bar, so the dot has that color too.
  const suffix = process.platform === 'darwin' ? 'Template' : '';
  return nativeImage.createFromPath(join(ASSETS, `tray${hasUnread ? 'Unread' : ''}${suffix}.png`));
}

/** Icon in the system bar. Some Linux desktops do not have one. */
function createTray(desk: Desk): Tray | null {
  try {
    const tray = new Tray(trayImage(false));
    tray.on('double-click', () => desk.show());
    return tray;
  } catch {
    return null;
  }
}

async function createWindow(): Promise<Desk> {
  const configPath = join(app.getPath('userData'), 'config.json');
  const config = loadConfig(configPath, randomUUID);
  // Before the menus, which are made with it.
  await loadLanguage(resolveLanguage(config.settings.language, app.getPreferredSystemLanguages()));
  const window = new BrowserWindow({
    ...(config.window ?? DEFAULT_WINDOW),
    minWidth: MIN_WINDOW.width,
    minHeight: MIN_WINDOW.height,
    title: 'WebAppDesk',
    // The interface draws the bar of the window, to put the toolbar in it. The
    // system still draws its buttons: over ours on macOS, at the end elsewhere.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 12 } } : { titleBarOverlay: { height: TITLE_BAR_HEIGHT } }),
    backgroundColor: '#EDF1F0',
    icon: join(ASSETS, 'icon.png'),
    webPreferences: {
      preload: join(ROOT, 'main', 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false,
      // A hidden window gets no news of the battery. The interface is idle
      // anyway: this does not concern the pages of the services.
      backgroundThrottling: false,
    },
  });
  const desk = new Desk(window, configPath, config);

  // The window of the interface never shows anything else.
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  connectBridge(desk, window);
  const tray = createTray(desk);
  let unread = 0;
  const describeTray = (): void => tray?.setToolTip(desk.privacy ? t('WebAppDesk, Privacy mode is on') : unread > 0 ? t('WebAppDesk, {count} unread', { count: unread }) : 'WebAppDesk');
  desk.onUnread = (count) => {
    if (count === unread) return;
    // Only when it changes: this arrives many times in a second.
    if ((count > 0) !== (unread > 0)) tray?.setImage(trayImage(count > 0));
    unread = count;
    describeTray();
  };
  const refreshMenus = (): void => {
    Menu.setApplicationMenu(buildMenu(desk));
    tray?.setContextMenu(buildTrayMenu(desk));
    describeTray();
    // Registering fails quietly when another app already uses the shortcut.
    const wanted = desk.settings.globalShortcut;
    if (wanted && !globalShortcut.isRegistered(PRIVACY_SHORTCUT)) globalShortcut.register(PRIVACY_SHORTCUT, () => desk.setPrivacy(!desk.privacy));
    if (!wanted) globalShortcut.unregister(PRIVACY_SHORTCUT);
  };
  desk.onMenuChange = refreshMenus;
  refreshMenus();
  window.webContents.once('did-finish-load', () => desk.start());

  app.on('login', (event, contents, _details, info, answer) => {
    // Offline reading works by itself: it cannot ask, and is refused.
    if (isCamera(contents)) return;
    // Without this, Electron refuses at once.
    event.preventDefault();
    desk.logins.ask(contents, info, answer);
  });

  // Closing the window can leave the app, and its notifications, running.
  let quitting = false;
  app.on('before-quit', () => { quitting = true; });
  window.on('close', (event) => {
    desk.saveWindow();
    if (quitting || !desk.settings.keepRunning || (!tray && process.platform !== 'darwin')) return desk.close();
    event.preventDefault();
    window.hide();
  });
  window.on('closed', () => app.quit());
  app.on('activate', () => desk.show());
  app.on('second-instance', (_event, args) => (args.includes(QUIT) ? app.quit() : desk.show()));

  void window.loadURL(UI_PAGE);
  return desk;
}

/**
 * Writes an unexpected error in `errors.log` and goes on. Electron would open a
 * dialog that stops the whole app, messages and calls included.
 */
function logError(error: unknown): void {
  const text = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(text);
  try {
    const path = join(app.getPath('userData'), 'errors.log');
    // It starts again when it is long: an error that repeats must not fill the disk.
    const isLong = (statSync(path, { throwIfNoEntry: false })?.size ?? 0) > 1_000_000;
    writeFileSync(path, `${new Date().toISOString()} ${text}\n`, { mode: 0o600, flag: isLong ? 'w' : 'a' });
  } catch {
    // The disk may be full: there is nowhere else to write it.
  }
}
process.on('uncaughtException', logError);
process.on('unhandledRejection', logError);

// Two copies would write the same files at the same time.
// With --quit there is nothing to open, also when no other copy is running.
if (!app.requestSingleInstanceLock() || process.argv.includes(QUIT)) {
  app.quit();
} else {
  introduceToWindows();
  // Less memory: Chromium keeps an empty process ready for the next page.
  app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess');
  // More files of the sites on disk, for each workspace: they wake up sooner.
  app.commandLine.appendSwitch('disk-cache-size', String(512 * 1024 * 1024));
  // Pages of the same site in one workspace, as those of Google, share a process.
  app.commandLine.appendSwitch('process-per-site');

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

  app.whenReady().then(async () => {
    let desk: Desk | null = null;
    serveInterface(() => desk);
    // Until there is a package, macOS would show the icon of Electron.
    if (!app.isPackaged) app.dock?.setIcon(join(ASSETS, 'icon.png'));
    desk = await createWindow();
  }).catch((error: unknown) => {
    dialog.showErrorBox(t('WebAppDesk could not start'), String(error));
    app.exit(1);
  });
}
