/**
 * The bridge between the interface and the app. Only the window of the
 * interface has it: the pages of the services never do.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, Command, DeskActions, DeskApi } from '../core/model.js' with { 'resolution-mode': 'import' };

/** Every action, written once. The type makes a missing or wrong name an error. */
const ACTIONS: Record<keyof DeskActions, true> = {
  getState: true, select: true, home: true, reload: true, setPanelOpen: true, serviceMenu: true,
  addService: true, addServices: true, openBeside: true, closeSplit: true, goHome: true, openFavorite: true, addFavorite: true, favoriteMenu: true, resizeSplit: true, setOpenAtLogin: true, updateService: true, removeService: true, moveService: true,
  addWorkspace: true, moveWorkspace: true, workspaceMenu: true, quietMenu: true, appMenu: true, copyAddress: true, updateWorkspace: true, removeWorkspace: true, updateSettings: true,
  checkCertificate: true, hibernate: true, hibernateOthers: true, measure: true, chooseIcon: true, lastView: true, forecast: true, prepare: true, detach: true, attach: true,
  setPrivacy: true, setNetworkOff: true, ask: true, searchGo: true, lock: true, unlock: true, unlockWithTouchId: true, setPin: true, forgotPin: true,
  find: true, stopFind: true, download: true, clearNotifications: true, testNotification: true, openSystemNotifications: true, reportBattery: true, answerLogin: true,
  saveOfflineRule: true, removeOfflineRule: true, previewOffline: true, updateOffline: true, stopOffline: true, removeEdition: true, emptyOffline: true,
  browse: true, browserGo: true, resetBrowser: true, offlineMenu: true, offlinePage: true, pinOffline: true, searchOffline: true, askOffline: true, openOnline: true, fitWindow: true,
  exportBackup: true, importBackup: true,
};

const api = {
  ...Object.fromEntries(Object.keys(ACTIONS).map((name) => [name, (...args: unknown[]) => ipcRenderer.invoke(name, ...args)])),
  // The event object stays here: it would give access to more than the data.
  onState: (listener: (state: AppState) => void) => { ipcRenderer.on('state', (_event, state: AppState) => listener(state)); },
  onCommand: (listener: (command: Command) => void) => { ipcRenderer.on('command', (_event, command: Command) => listener(command)); },
} as unknown as DeskApi;

contextBridge.exposeInMainWorld('desk', api);
