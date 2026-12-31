/** Notifications: which are shown, how the system takes them, and the list of all. */
import { Notification, shell } from 'electron';
import { t } from '../core/i18n.js';
import { RateLimiter } from '../core/limiter.js';
import type { NotificationRecord, Result, Service } from '../core/model.js';
import { decideNotification, type NotificationFacts } from '../core/notifications.js';
import { isRecord } from '../core/read.js';

const MAX_NOTIFICATIONS = 200;

interface Hooks {
  /** What decides for a service at this moment, besides the text. */
  facts: (service: Service) => Omit<NotificationFacts, 'title' | 'body'>;
  show: () => void;
  /** After a click. False when the service cannot be shown now. */
  open: (serviceId: string) => boolean;
  onChange: () => void;
}

export class Notices {
  /** The newest first. In memory only, never on disk. */
  list: NotificationRecord[] = [];
  /** Id of the newest, also after the list is emptied. */
  lastId = 0;
  /** Held back by Privacy mode since it was turned on. */
  heldBack = 0;
  /** The system did not accept the last one. */
  isRefused = false;
  /** Notifications on the screen. */
  readonly #onScreen = new Set<Notification>();
  readonly #limit = new RateLimiter(20, 10_000);

  constructor(private readonly hooks: Hooks) {}

  /** Tells if something newer than this id came from a service. */
  hasNewer(id: number, serviceId: string): boolean {
    return this.list.some((item) => item.id > id && item.serviceId === serviceId);
  }

  forget(serviceId: string): void {
    this.list = this.list.filter((item) => item.serviceId !== serviceId);
  }

  /** Reads a notification of a page or of a worker. The data can be anything. */
  receive(service: Service, data: unknown, reply: (id: unknown) => void): void {
    if (!isRecord(data) || !Number.isInteger(data.id) || !this.#limit.take()) return;
    const title = String(data.title ?? '').slice(0, 300);
    const body = String(data.body ?? '').slice(0, 2000);
    this.announce(service, title, body, () => reply(data.id), data.silent === true);
  }

  /** Decides on a notification, writes it in the list and shows it if allowed. */
  announce(service: Service, title: string, body: string, onOpen: () => void = () => undefined, silent = false): void {
    const decision = decideNotification({ ...this.hooks.facts(service), title, body });
    if (decision.reason === 'privacy') this.heldBack += 1;
    this.lastId += 1;
    this.list = [
      { id: this.lastId, serviceId: service.id, title, body, at: Date.now(), reason: decision.reason, highlight: decision.highlight },
      ...this.list,
    ].slice(0, MAX_NOTIFICATIONS);
    this.hooks.onChange();
    if (!decision.show) return;

    const id = this.lastId;
    void this.#display({
      title: decision.hideText ? 'WebAppDesk' : `${decision.highlight ? '★ ' : ''}${title || service.name}`,
      body: decision.hideText || decision.hideBody ? t('New notification from {name}', { name: service.name }) : body,
      silent: decision.silent || silent,
    }, () => { if (this.hooks.open(service.id)) onOpen(); }).then((shown) => {
      if (shown) return;
      // The list must not say "shown" of something that nobody has seen.
      this.list = this.list.map((item) => (item.id === id ? { ...item, reason: 'system' } : item));
      this.hooks.onChange();
    });
  }

  /**
   * Hands a notification to the system.
   *
   * @returns False when the system refuses it: on macOS for an app without a
   *   signature, or one that the user has not allowed. It says so only here.
   */
  #display(content: { title: string; body: string; silent: boolean }, onClick: () => void): Promise<boolean> {
    if (!Notification.isSupported()) return Promise.resolve(false);
    return new Promise((done) => {
      const notification = new Notification(content);
      // Kept until it closes: once forgotten, a click on it would do nothing.
      this.#onScreen.add(notification);
      if (this.#onScreen.size > 50) this.#onScreen.delete(this.#onScreen.values().next().value!);
      const finish = (shown: boolean): void => {
        if (this.isRefused === shown) {
          this.isRefused = !shown;
          this.hooks.onChange();
        }
        done(shown);
      };
      notification.on('show', () => finish(true));
      notification.on('failed', (_event, reason) => {
        this.#onScreen.delete(notification);
        console.error(`Notification refused by the system: ${reason}`);
        finish(false);
      });
      notification.on('close', () => this.#onScreen.delete(notification));
      notification.on('click', () => {
        this.#onScreen.delete(notification);
        onClick();
      });
      notification.show();
    });
  }

  async test(): Promise<Result> {
    // Some systems answer nothing when a notification is held back.
    const silence = new Promise<null>((done) => setTimeout(() => done(null), 4000));
    const shown = await Promise.race([this.#display({ title: 'WebAppDesk', body: t('Notifications work.'), silent: false }, () => this.hooks.show()), silence]);
    if (shown) return { ok: true };
    return { ok: false, error: shown === null ? t('The system gave no answer. Check its notification settings.') : t('The system refused the notification. Check that WebAppDesk is allowed in its notification settings.') };
  }

  openSystemSettings(): void {
    // Fixed addresses: nothing from a page can reach this point.
    const address = { darwin: 'x-apple.systempreferences:com.apple.Notifications-Settings.extension', win32: 'ms-settings:notifications' }[process.platform as string];
    if (address) shell.openExternal(address).catch(() => undefined);
  }

  clear(): void {
    this.list = [];
    this.hooks.onChange();
  }
}
