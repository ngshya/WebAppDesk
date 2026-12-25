/** The page of one service, with the rules that keep it in its place. */
import { dialog, WebContentsView, type BaseWindow, type BrowserWindow, type Session, type WebContents, type WebPreferences } from 'electron';
import { describeLoadError } from '../core/errors.js';
import { decideNavigation, decidePopup, unreadFromTitle } from '../core/links.js';
import { PASSKEY_FEATURE } from '../core/passkeys.js';
import type { Service, ServiceStatus } from '../core/model.js';
import { usesOwnIdentity } from '../core/user-agent.js';

/** Enough for any sign-in; stops a page that opens windows without end. */
const MAX_POPUPS = 5;

interface Options {
  service: Service;
  session: Session;
  ownUserAgent: string;
  window: BaseWindow;
  openExternal: (url: string) => void;
  onChange: () => void;
  onNavigate: () => void;
}

type LiveStatus = Omit<ServiceStatus, 'opened' | 'certificate' | 'otherLocalHosts'>;

export class ServiceView {
  readonly view: WebContentsView;
  readonly status: LiveStatus;
  readonly #options: Options;
  readonly #popups = new Set<BrowserWindow>();

  constructor(options: Options) {
    this.#options = options;
    this.status = { loading: true, unread: 0, url: options.service.startUrl, error: null };
    this.view = new WebContentsView({ webPreferences: this.#preferences() });
    this.view.setBackgroundColor('#ffffff');
    // Set before the first load: changing it later would reload the page.
    if (usesOwnIdentity(options.service.startUrl)) this.contents.setUserAgent(options.ownUserAgent);
    this.#guard(this.contents);
    this.#follow();
    this.home();
  }

  get contents(): WebContents {
    return this.view.webContents;
  }

  /** Opens the preset address. */
  home(): void {
    this.#load(this.#options.service.startUrl);
  }

  /** Reloads the page, or opens it again after an error. */
  reload(): void {
    if (this.status.error) this.#load(this.status.url);
    else this.contents.reload();
  }

  /** Closes the page and its windows, and frees their memory. */
  close(): void {
    for (const popup of this.#popups) popup.destroy();
    if (!this.contents.isDestroyed()) this.contents.close();
  }

  #load(url: string): void {
    this.#update({ error: null, loading: true, url });
    // The failure is already reported by `did-fail-load`.
    this.contents.loadURL(url).catch(() => undefined);
  }

  #update(change: Partial<LiveStatus>): void {
    Object.assign(this.status, change);
    this.#options.onChange();
  }

  /** Web pages get no access to Node, to the app or to its bridge. */
  #preferences(): WebPreferences {
    return {
      session: this.#options.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      safeDialogs: true,
      disableBlinkFeatures: PASSKEY_FEATURE,
      // Outside macOS the dictionaries would be downloaded from Google.
      spellcheck: process.platform === 'darwin',
    };
  }

  /** Keeps the status in step with the page. */
  #follow(): void {
    const { contents } = this;
    contents.on('did-start-loading', () => this.#update({ loading: true }));
    contents.on('did-stop-loading', () => this.#update({ loading: false }));
    contents.on('page-title-updated', (_event, title) => this.#update({ unread: unreadFromTitle(title) }));
    contents.on('did-navigate', (_event, url) => {
      this.#update({ url, error: null });
      this.#options.onNavigate();
    });
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) this.#update({ url });
    });
    contents.on('did-fail-load', (_event, code, name, url, isMainFrame) => {
      const error = isMainFrame ? describeLoadError(code, name) : null;
      if (!error) return;
      this.#update({ error, loading: false, url });
      this.#options.onNavigate();
    });
    contents.on('render-process-gone', () => this.#update({ error: 'The page stopped working.', loading: false, unread: 0 }));
  }

  /** Applies the link rules to the page and to every window it opens. */
  #guard(contents: WebContents, popup?: BrowserWindow): void {
    const { service, openExternal } = this.#options;

    // Links and scripts that change page. Redirects are left alone: company
    // sign-ins go through sites that cannot be listed in advance.
    contents.on('will-navigate', (event) => {
      const decision = decideNavigation(event.url, contents.getURL(), service);
      if (decision === 'stay') return;
      event.preventDefault();
      if (decision === 'external') openExternal(event.url);
      // An empty window that only had to open the browser is no longer useful.
      if (popup && ['', 'about:blank'].includes(contents.getURL())) popup.close();
    });

    contents.setWindowOpenHandler(({ url, disposition }) => {
      const decision = decidePopup(url, contents.getURL(), service, disposition);
      if (decision === 'external') openExternal(url);
      if (decision === 'here') contents.loadURL(url).catch(() => undefined);
      if (decision !== 'window' || this.#popups.size >= MAX_POPUPS) return { action: 'deny' };
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { webPreferences: this.#preferences(), autoHideMenuBar: true, minWidth: 320, minHeight: 320 },
      };
    });

    contents.on('did-create-window', (child) => {
      this.#popups.add(child);
      child.on('closed', () => this.#popups.delete(child));
      // These windows have no address bar: the title always starts with the
      // site, so a fake sign-in page cannot hide where it comes from.
      child.on('page-title-updated', (event, title) => {
        event.preventDefault();
        const url = child.webContents.getURL();
        child.setTitle(`${URL.canParse(url) ? new URL(url).host : ''} | ${title}`);
      });
      this.#guard(child.webContents, child);
    });

    // Without this, a page with unsent text would silently refuse to move.
    contents.on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync(this.#options.window, {
        type: 'question', message: `Leave this page of ${service.name}?`, detail: 'Unsent text may be lost.',
        buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1,
      });
      // Here "prevent" means: ignore the refusal of the page.
      if (choice === 0) event.preventDefault();
    });
  }
}
