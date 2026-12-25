/**
 * The bridge between the interface and the app. Only the window of the
 * interface has it: the pages of the services never do.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, DeskApi } from '../core/model.js' with { 'resolution-mode': 'import' };

const api: DeskApi = {
  getState: () => ipcRenderer.invoke('getState'),
  // The event object stays here: it would give access to more than the state.
  onState: (listener) => { ipcRenderer.on('state', (_event, state: AppState) => listener(state)); },
  select: (serviceId) => ipcRenderer.invoke('select', serviceId),
  home: () => ipcRenderer.invoke('home'),
  reload: () => ipcRenderer.invoke('reload'),
  openInBrowser: () => ipcRenderer.invoke('openInBrowser'),
  setPanelOpen: (open) => ipcRenderer.invoke('setPanelOpen', open),
  addService: (service) => ipcRenderer.invoke('addService', service),
  removeService: (serviceId) => ipcRenderer.invoke('removeService', serviceId),
  addWorkspace: (name, color) => ipcRenderer.invoke('addWorkspace', name, color),
  moveService: (serviceId, beforeId) => ipcRenderer.invoke('moveService', serviceId, beforeId),
  checkCertificate: () => ipcRenderer.invoke('checkCertificate'),
};

contextBridge.exposeInMainWorld('desk', api);
