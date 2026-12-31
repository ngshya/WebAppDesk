/**
 * Runs beside the pages of the services. It gives them nothing of the app: it
 * only replaces the browser's notifications, so that Privacy mode, the filter
 * and the hours can decide on each one before it appears.
 */
import { contextBridge, ipcRenderer } from 'electron';

interface Bridge {
  show(id: number, title: string, body: string, silent: boolean): void;
  /** Unread count that the site wants on the icon of the app. */
  badge(count: number): void;
  onClick(listener: (id: number) => void): void;
}

const bridge: Bridge = {
  // Everything is checked again by the app: a page can send anything here.
  show: (id, title, body, silent) => ipcRenderer.send('page-notification', { id, title, body, silent }),
  badge: (count) => ipcRenderer.send('page-badge', count),
  onClick: (listener) => { ipcRenderer.on('page-notification-click', (_event, id: number) => listener(id)); },
};

/** Runs inside the page, so it can use nothing from the lines above. */
function install(app: Bridge): void {
  let last = 0;
  /** Only recent ones: a page open for weeks must not fill the memory. */
  const recent = new Map<number, PageNotification>();

  class PageNotification extends EventTarget {
    static readonly permission = 'granted';
    static readonly maxActions = 0;
    static requestPermission(done?: (answer: string) => void): Promise<string> {
      done?.('granted');
      return Promise.resolve('granted');
    }

    readonly title: string;
    readonly body: string;
    readonly tag: string;
    readonly icon: string;
    readonly data: unknown;
    readonly silent: boolean;
    onclick: ((event: Event) => void) | null = null;
    onshow: ((event: Event) => void) | null = null;
    onclose: ((event: Event) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;

    constructor(title: string, options: NotificationOptions = {}) {
      super();
      this.title = String(title);
      this.body = String(options.body ?? '');
      this.tag = String(options.tag ?? '');
      this.icon = String(options.icon ?? '');
      this.data = options.data ?? null;
      this.silent = Boolean(options.silent);
      for (const name of ['click', 'show', 'close', 'error'] as const) {
        this.addEventListener(name, (event) => this[`on${name}`]?.(event));
      }
      last += 1;
      recent.set(last, this);
      if (recent.size > 100) recent.delete(recent.keys().next().value!);
      app.show(last, this.title, this.body, this.silent);
      setTimeout(() => this.dispatchEvent(new Event('show')));
    }

    close(): void {
      this.dispatchEvent(new Event('close'));
    }
  }

  app.onClick((id) => recent.get(id)?.dispatchEvent(new Event('click', { cancelable: true })));
  Object.defineProperty(PageNotification, 'name', { value: 'Notification' });
  Object.defineProperty(window, 'Notification', { value: PageNotification, configurable: true, writable: true });
  // The browser says "denied" while a rule of the app holds notifications back. A site that
  // hears it turns its own off, also for later. Here they always reach the app, which decides.
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = async (wanted) => {
    const status = await query(wanted);
    if (['notifications', 'push'].includes(wanted.name)) Object.defineProperty(status, 'state', { value: 'granted' });
    return status;
  };
  // Telegram and others give their unread count only here, not in the title.
  for (const [name, value] of Object.entries({
    setAppBadge: async (count?: number) => app.badge(count ?? 1),
    clearAppBadge: async () => app.badge(0),
  })) Object.defineProperty(navigator, name, { value, configurable: true, writable: true });
  // Some sites show notifications through their background worker.
  if (typeof ServiceWorkerRegistration === 'function') {
    PushManager.prototype.permissionState = async () => 'granted';
    /** As in `worker-preload`: neither closed nor replaced. The page and the worker do not see each other's. */
    const present = new Set<PageNotification>();
    ServiceWorkerRegistration.prototype.showNotification = async (title, options) => {
      const shown = new PageNotification(title, options);
      if (shown.tag) for (const item of present) if (item.tag === shown.tag) present.delete(item);
      present.add(shown);
      if (present.size > 100) present.delete(present.values().next().value!);
      shown.addEventListener('close', () => present.delete(shown));
    };
    // The one of Electron never answers, and leaves the site waiting.
    ServiceWorkerRegistration.prototype.getNotifications = async (filter = {}) =>
      [...present].filter((item) => !filter.tag || item.tag === filter.tag) as unknown as Notification[];
  }
}

contextBridge.executeInMainWorld({ func: install, args: [bridge] });
