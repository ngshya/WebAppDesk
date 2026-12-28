/**
 * The answers to a question: one or two pages of their own, over the services.
 *
 * Each one uses the session of the service that was chosen, so the user is
 * already signed in there, but it is another page: those of the services stay
 * where they are. Nothing of this is saved, and closing it changes nothing else.
 */
import type { BrowserWindow, WebContents } from 'electron';
import { BROWSER_BAR_HEIGHT, type Bounds } from '../core/layout.js';
import type { SearchState, Service } from '../core/model.js';
import { paneBounds } from '../core/split.js';
import type { ServiceView } from './service-view.js';

interface Hooks {
  /** Makes a page of the service, at an address, without giving it to the service. */
  newPage: (service: Service, onFocus: () => void) => ServiceView;
  /** Something changed on the screen. */
  onChange: () => void;
}

export class SearchPanel {
  #question = '';
  #pages: ServiceView[] = [];
  /** The user can look at a service in the meantime: the answers wait. */
  #isShown = false;
  #active = 0;

  constructor(private readonly window: BrowserWindow, private readonly hooks: Hooks) {}

  get isShown(): boolean { return this.#isShown; }
  get pages(): readonly ServiceView[] { return this.#pages; }
  /** The page that menus and shortcuts act on. */
  get active(): ServiceView | undefined { return this.#pages[this.#active]; }
  get state(): SearchState | null {
    if (this.#pages.length === 0) return null;
    return {
      question: this.#question, isShown: this.#isShown,
      pages: this.#pages.map(({ service, status }) => ({ name: service.name, loading: status.loading, error: status.error })),
    };
  }

  /** Takes the place of the search before. */
  open(question: string, services: readonly Service[]): readonly ServiceView[] {
    this.close();
    this.#question = question;
    this.#pages = services.map((service, index) => this.hooks.newPage(service, () => { this.#active = index; }));
    this.#active = 0;
    this.show();
    return this.#pages;
  }

  show(): void {
    if (this.#pages.length === 0) return;
    this.#isShown = true;
    this.hooks.onChange();
  }

  hide(): void {
    if (!this.#isShown) return;
    this.#isShown = false;
    this.hooks.onChange();
  }

  reload(index: unknown): void {
    if (typeof index === 'number') this.#pages[index]?.reload();
  }

  owner(contents: WebContents): ServiceView | undefined { return this.#pages.find((page) => page.owns(contents)); }

  /** Puts the pages side by side, under the bar with the question. */
  place(area: Bounds, isVisible: boolean, covered: boolean): void {
    const free = { ...area, y: area.y + BROWSER_BAR_HEIGHT, height: Math.max(0, area.height - BROWSER_BAR_HEIGHT) };
    const places = this.#pages.length > 1 ? paneBounds(free, 0.5) : [free];
    for (const [index, page] of this.#pages.entries()) {
      page.cover(covered);
      page.view.setBounds(places[index]!);
      // Under it there is the reason, when it could not be opened.
      page.view.setVisible(isVisible && this.#isShown && page.status.error === null);
    }
  }

  close(): void {
    const old = this.#pages;
    if (old.length === 0) return;
    this.#pages = [];
    this.#isShown = false;
    for (const page of old) {
      if (!this.window.isDestroyed()) this.window.contentView.removeChildView(page.view);
      page.close();
    }
    this.hooks.onChange();
  }
}
