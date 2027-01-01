/** Icon in the system bar: what it shows, and whether it is there at all. */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dialog, nativeImage, Tray } from 'electron';
import { t } from '../core/i18n.js';
import type { Desk } from './desk.js';
import { buildTrayMenu } from './menu.js';

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'assets');

/** Picture of the icon, with a dot when something is unread. */
function picture(hasUnread: boolean): Electron.NativeImage {
  // On macOS a name that ends in "Template" follows the color of the bar, so the dot has that color too.
  const suffix = process.platform === 'darwin' ? 'Template' : '';
  return nativeImage.createFromPath(join(ASSETS, `tray${hasUnread ? 'Unread' : ''}${suffix}.png`));
}

export class TrayIcon {
  #tray: Tray | null = null;
  #unread = 0;
  /** The system has no place for it, as some Linux desktops. Not the same as hidden by the user. */
  isMissing = false;

  constructor(private readonly desk: Desk) {}

  /** Follows the settings, the language and Privacy mode. */
  update(): void {
    if (!this.desk.settings.trayIcon) {
      this.#tray?.destroy();
      this.#tray = null;
      return;
    }
    this.#tray ??= this.#create();
    this.#tray?.setContextMenu(buildTrayMenu(this.desk, () => void this.#askToHide()));
    this.#describe();
  }

  setUnread(count: number): void {
    // Only when it changes: this arrives many times in a second.
    if (count === this.#unread) return;
    const hadUnread = this.#unread > 0;
    this.#unread = count;
    if (hadUnread !== count > 0) this.#tray?.setImage(picture(count > 0));
    this.#describe();
  }

  #create(): Tray | null {
    if (this.isMissing) return null;
    try {
      const tray = new Tray(picture(this.#unread > 0));
      tray.on('double-click', () => this.desk.show());
      return tray;
    } catch {
      this.isMissing = true;
      return null;
    }
  }

  #describe(): void {
    this.#tray?.setToolTip(this.desk.privacy ? t('WebAppDesk, Privacy mode is on')
      : this.#unread > 0 ? t('WebAppDesk, {count} unread', { count: this.#unread }) : 'WebAppDesk');
  }

  /** With the window closed nothing would be left on the screen: the way back is told first. */
  async #askToHide(): Promise<void> {
    // Without a parent: the window can be closed.
    const { response } = await dialog.showMessageBox({
      type: 'question', message: t('Hide the icon in the system bar?'),
      detail: `${t('The app keeps running, and notifications arrive.')} ${t('To see the window again, open WebAppDesk as you do to start it.')} ${t('The icon comes back from Settings, General.')}`,
      buttons: [t('Hide the icon'), t('Cancel')], defaultId: 0, cancelId: 1,
    });
    if (response === 0 && !this.desk.locked) this.desk.updateSettings({ trayIcon: false });
  }
}
