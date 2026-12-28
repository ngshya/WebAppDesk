/** The width of the window while an offline page is read. */
import { screen, type BrowserWindow } from 'electron';
import { withWidth, type Bounds } from '../core/layout.js';
import { within } from '../core/wait.js';

export class WindowFit {
  /** Window before it was fitted to an offline page, and its width since then. */
  #fitted: { before: Bounds; wasMaximized: boolean; width: number } | null = null;

  constructor(private readonly window: BrowserWindow) {}

  /** The size that the user chose, not the one of an offline page. */
  get ownSize(): { width: number; height: number } {
    const { width, height } = this.#fitted?.before ?? this.window.getNormalBounds();
    return { width, height };
  }

  /**
   * Makes the window as wide as an offline page needs, so it is read as it was
   * saved. Then it goes back, unless the user has changed it in the meantime.
   */
  async fit(width: unknown): Promise<void> {
    const { window } = this;
    if (width === null) {
      void this.#freePictures();
      const fitted = this.#fitted;
      this.#fitted = null;
      if (!fitted || window.isMaximized() || window.isFullScreen() || window.getBounds().width !== fitted.width) return;
      window.setBounds(fitted.before);
      if (fitted.wasMaximized) window.maximize();
      return;
    }
    if (typeof width !== 'number' || !Number.isFinite(width) || width < 300 || width > 5_000) return;
    // On some systems the window leaves the whole screen little by little.
    const leave = (name: 'leave-full-screen' | 'unmaximize', go: () => void): Promise<unknown> =>
      within(1_500, new Promise<void>((done) => { window.once(name as 'unmaximize', () => done()); go(); }), null);
    const wasMaximized = window.isMaximized();
    if (window.isFullScreen()) await leave('leave-full-screen', () => window.setFullScreen(false));
    if (window.isMaximized()) await leave('unmaximize', () => window.unmaximize());
    if (window.isDestroyed()) return;
    const bounds = window.getBounds();
    const frame = bounds.width - window.getContentSize()[0]!;
    window.setBounds(withWidth(bounds, width + frame, screen.getDisplayMatching(bounds).workArea));
    this.#fitted = { before: this.#fitted?.before ?? bounds, wasMaximized: this.#fitted?.wasMaximized ?? wasMaximized, width: window.getBounds().width };
  }

  /**
   * After an offline page is closed the browser keeps its pictures, hundreds of
   * MB, until the computer is short of memory. This tells it that it is.
   */
  async #freePictures(): Promise<void> {
    const { debugger: channel } = this.window.webContents;
    if (channel.isAttached()) return;
    try {
      channel.attach();
      // The first level empties the pictures, the second also what held them.
      for (const level of ['moderate', 'critical']) await within(2_000, channel.sendCommand('Memory.simulatePressureNotification', { level }), null);
    } catch {
      // Only memory that goes back later.
    } finally {
      if (!this.window.isDestroyed() && channel.isAttached()) channel.detach();
    }
  }
}
