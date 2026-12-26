/**
 * Runs beside the background workers of the services. Like page-preload, it
 * only brings their notifications and unread counts to the app.
 */
import { contextBridge, ipcRenderer } from 'electron';

interface Bridge {
  show(id: number, title: string, body: string, silent: boolean): void;
  badge(count: number): void;
  onClick(listener: (id: number) => void): void;
}

const bridge: Bridge = {
  show: (id, title, body, silent) => ipcRenderer.send('page-notification', { id, title, body, silent }),
  badge: (count) => ipcRenderer.send('page-badge', count),
  onClick: (listener) => { ipcRenderer.on('page-notification-click', (_event, id: number) => listener(id)); },
};

/** Runs inside the worker, so it can use nothing from the lines above. */
function install(app: Bridge): void {
  /** What a site finds in its own `notificationclick`. */
  interface Shown { title: string; body: string; tag: string; data: unknown; close(): void }
  const recent = new Map<number, Shown>();
  let last = 0;

  ServiceWorkerRegistration.prototype.showNotification = async (title, options = {}) => {
    last += 1;
    const shown: Shown = { title: String(title), body: String(options.body ?? ''), tag: String(options.tag ?? ''), data: options.data ?? null, close: () => undefined };
    recent.set(last, shown);
    if (recent.size > 100) recent.delete(recent.keys().next().value!);
    app.show(last, shown.title, shown.body, Boolean(options.silent));
  };
  app.onClick((id) => {
    const event = new Event('notificationclick');
    // Read by the site to know which chat to open.
    Object.assign(event, { notification: recent.get(id), action: '', waitUntil: () => undefined });
    if (recent.has(id)) self.dispatchEvent(event);
  });
  Object.assign(navigator, {
    setAppBadge: async (count?: number) => app.badge(count ?? 1),
    clearAppBadge: async () => app.badge(0),
  });
}

contextBridge.executeInMainWorld({ func: install, args: [bridge] });
