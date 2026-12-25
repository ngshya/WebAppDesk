/** Connects configuration, pages and interface. The only owner of the state. */
import { randomUUID } from 'node:crypto';
import { app, dialog, shell, type BrowserWindow } from 'electron';
import { certificateForPage } from '../core/certificates.js';
import { addService, addWorkspace, moveService, parseNewService, removeService } from '../core/config.js';
import { SIDEBAR_WIDTH, TOOLBAR_HEIGHT } from '../core/layout.js';
import { RateLimiter } from '../core/limiter.js';
import { decideNavigation } from '../core/links.js';
import type { AppState, Config, Result, Service } from '../core/model.js';
import { saveConfig } from '../core/store.js';
import { cleanUserAgent } from '../core/user-agent.js';
import { checkCertificate } from './certificate-check.js';
import { ServiceView } from './service-view.js';
import { createWorkspaceSession, type WorkspaceSession } from './workspace-session.js';

/** A site is not checked again by itself before this time. */
const CHECK_EVERY_MS = 5 * 60_000;

export class Desk {
  #config: Config;
  #panelOpen = false;
  #saveFailed = false;
  #publishing = false;
  readonly #views = new Map<string, ServiceView>();
  readonly #sessions = new Map<string, WorkspaceSession>();
  readonly #checkedAt = new Map<string, number>();
  readonly #ownUserAgent = app.userAgentFallback;
  readonly #userAgent = cleanUserAgent(app.userAgentFallback);
  /** Ten links in ten seconds: more than a person, less than a broken page. */
  readonly #externalLimit = new RateLimiter(10, 10_000);

  constructor(private readonly window: BrowserWindow, private readonly configPath: string, config: Config) {
    this.#config = config;
    window.on('resize', () => this.#layout());
  }

  // ---- State ---------------------------------------------------------------

  state(): AppState {
    const status: AppState['status'] = {};
    for (const service of this.#config.services) {
      const page = this.#views.get(service.id);
      const log = this.#sessions.get(service.workspaceId)?.certificates;
      const certificate = page && log ? certificateForPage(page.status.url, log) : null;
      status[service.id] = {
        ...(page?.status ?? { loading: false, unread: 0, url: service.startUrl, error: null }),
        opened: page !== undefined,
        certificate,
        otherLocalHosts: log?.otherLocalHosts(certificate?.host ?? '') ?? [],
      };
    }
    return { config: this.#config, status };
  }

  /** Sends the state to the interface, once for many changes close together. */
  readonly #publish = (): void => {
    if (this.#publishing) return;
    this.#publishing = true;
    setImmediate(() => {
      this.#publishing = false;
      if (this.window.isDestroyed()) return;
      this.#layout();
      this.window.webContents.send('state', this.state());
      // The app icon shows the total, where the system supports it.
      const unread = [...this.#views.values()].reduce((total, page) => total + page.status.unread, 0);
      app.setBadgeCount(unread);
    });
  };

  #apply(config: Config): void {
    if (config === this.#config) return;
    this.#config = config;
    this.#save();
    this.#publish();
  }

  #save(): void {
    try {
      saveConfig(this.configPath, this.#config);
      this.#saveFailed = false;
    } catch (error) {
      // Told once: a full disk must not open a dialog at every click.
      if (!this.#saveFailed) dialog.showErrorBox('Settings not saved', String(error));
      this.#saveFailed = true;
    }
  }

  // ---- Pages ---------------------------------------------------------------

  /** Opens the last used service, if any. Called when the interface is ready. */
  start(): void {
    if (this.#config.activeServiceId) this.select(this.#config.activeServiceId);
  }

  select(serviceId: string): void {
    const service = this.#config.services.find((item) => item.id === serviceId);
    if (!service) return;
    // The page is created at the first click: unused services cost no memory.
    if (!this.#views.has(serviceId)) this.#views.set(serviceId, this.#createView(service));
    this.#apply({ ...this.#config, activeServiceId: serviceId });
    this.#publish();
    void this.#autoCheck(serviceId);
  }

  /** Opens the service at a position of the side bar, counting from 0. */
  selectAt(index: number): void {
    const ordered = this.#config.workspaces.flatMap((workspace) =>
      this.#config.services.filter((service) => service.workspaceId === workspace.id));
    const service = ordered[index];
    if (service) this.select(service.id);
  }

  #createView(service: Service): ServiceView {
    const page = new ServiceView({
      service,
      session: this.#session(service.workspaceId).session,
      ownUserAgent: this.#ownUserAgent,
      window: this.window,
      openExternal: (url) => this.#openExternal(url),
      onChange: this.#publish,
      onNavigate: () => void this.#autoCheck(service.id),
    });
    this.window.contentView.addChildView(page.view);
    return page;
  }

  #session(workspaceId: string): WorkspaceSession {
    let own = this.#sessions.get(workspaceId);
    if (!own) {
      own = createWorkspaceSession({
        workspaceId,
        userAgent: this.#userAgent,
        ownUserAgent: this.#ownUserAgent,
        window: this.window,
        services: () => this.#config.services.filter((item) => item.workspaceId === workspaceId),
        onCertificate: this.#publish,
      });
      this.#sessions.set(workspaceId, own);
    }
    return own;
  }

  /** Shows the active page and hides the others. */
  #layout(): void {
    const [width = 0, height = 0] = this.window.getContentSize();
    for (const [id, page] of this.#views) {
      // Pages are drawn above the interface, so dialogs and messages of the
      // interface can be seen only while the page is hidden.
      const visible = id === this.#config.activeServiceId && !this.#panelOpen && page.status.error === null;
      page.view.setVisible(visible);
      if (visible) {
        page.view.setBounds({
          x: SIDEBAR_WIDTH, y: TOOLBAR_HEIGHT,
          width: Math.max(0, width - SIDEBAR_WIDTH), height: Math.max(0, height - TOOLBAR_HEIGHT),
        });
      }
    }
  }

  get active(): ServiceView | undefined {
    return this.#views.get(this.#config.activeServiceId ?? '');
  }

  setPanelOpen(open: boolean): void {
    this.#panelOpen = open;
    this.#layout();
    // Keyboard shortcuts of dialogs must reach the interface, not the page.
    if (open) this.window.webContents.focus();
    else this.active?.contents.focus();
  }

  openCurrentInBrowser(): void {
    if (this.active) this.#openExternal(this.active.status.url);
  }

  #openExternal(url: string): void {
    // Checked again here, because this is the only door to the computer.
    if (decideNavigation(url, '', { keep: [], auth: [] }) !== 'external') return;
    if (this.#externalLimit.take()) shell.openExternal(url).catch(() => undefined);
  }

  // ---- Certificates --------------------------------------------------------

  async checkCertificate(): Promise<Result> {
    const active = this.#config.activeServiceId;
    return active ? this.#check(active) : { ok: false, error: 'Open a service first.' };
  }

  async #autoCheck(serviceId: string): Promise<void> {
    const url = this.#views.get(serviceId)?.status.url;
    if (!url || !URL.canParse(url)) return;
    const last = this.#checkedAt.get(new URL(url).hostname) ?? -Infinity;
    if (Date.now() - last >= CHECK_EVERY_MS) await this.#check(serviceId);
  }

  async #check(serviceId: string): Promise<Result> {
    const service = this.#config.services.find((item) => item.id === serviceId);
    const url = this.#views.get(serviceId)?.status.url;
    if (!service || !url?.startsWith('https:')) return { ok: false, error: 'This page has no certificate.' };
    const { hostname } = new URL(url);
    this.#checkedAt.set(hostname, Date.now());
    const info = await checkCertificate(url, this.#userAgent);
    if (!info) {
      // Not a result: the next visit tries again.
      this.#checkedAt.delete(hostname);
      return { ok: false, error: 'The site did not answer. The details below are from the last check.' };
    }
    this.#session(service.workspaceId).certificates.record(info);
    this.#publish();
    return { ok: true };
  }

  // ---- Changes asked by the interface ----------------------------------------

  addService(input: unknown): Result {
    const service = parseNewService(input);
    if (!service) return { ok: false, error: 'The service could not be read.' };
    const { config, result } = addService(this.#config, service, randomUUID);
    this.#apply(config);
    if (result.ok && config.activeServiceId) this.select(config.activeServiceId);
    return result;
  }

  addWorkspace(name: unknown, color: unknown): Result {
    if (typeof name !== 'string' || typeof color !== 'string') return { ok: false, error: 'The workspace could not be read.' };
    const { config, result } = addWorkspace(this.#config, name, color, randomUUID);
    this.#apply(config);
    return result;
  }

  moveService(serviceId: unknown, beforeId: unknown): void {
    if (typeof serviceId !== 'string' || (beforeId !== null && typeof beforeId !== 'string')) return;
    this.#apply(moveService(this.#config, serviceId, beforeId));
  }

  async removeService(serviceId: unknown): Promise<boolean> {
    const service = this.#config.services.find((item) => item.id === serviceId);
    if (!service) return false;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: `Remove ${service.name}?`,
      detail: 'Its sign-in stays in the workspace. To delete it, sign out of the site first.',
      buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return false;
    const page = this.#views.get(service.id);
    if (page) {
      this.window.contentView.removeChildView(page.view);
      this.#views.delete(service.id);
      page.close();
    }
    this.#apply(removeService(this.#config, service.id));
    return true;
  }

  /** Remembers the window size. Called while the window is closing. */
  saveWindow(): void {
    const { width, height } = this.window.getNormalBounds();
    this.#config = { ...this.#config, window: { width, height } };
    this.#save();
  }

  /** Closes every page together with the windows it opened. */
  close(): void {
    for (const page of this.#views.values()) page.close();
    this.#views.clear();
  }
}
