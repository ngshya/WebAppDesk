/** List of the downloads of this run. It is never saved. */
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { app, shell, type DownloadItem } from 'electron';
import { isSafeToOpen, safeName, uniqueName } from '../core/downloads.js';
import { RateLimiter } from '../core/limiter.js';
import type { DownloadInfo } from '../core/model.js';

interface Entry { info: DownloadInfo; item: DownloadItem | null; path: string }

export class Downloads {
  #entries: Entry[] = [];
  #last = 0;
  /** A page must not be able to fill the disk with thousands of files. */
  readonly #limit = new RateLimiter(20, 60_000);

  constructor(private readonly onChange: () => void) {}

  list(): DownloadInfo[] {
    return this.#entries.map((entry) => ({ ...entry.info }));
  }

  /** Takes charge of a download started by a page. */
  add(item: DownloadItem, ask: boolean): void {
    if (!this.#limit.take()) return item.cancel();
    const folder = app.getPath('downloads');
    const busy = new Set(this.#entries.filter((entry) => entry.item).map((entry) => entry.path));
    const name = uniqueName(safeName(item.getFilename()), (next) => existsSync(join(folder, next)) || busy.has(join(folder, next)));
    // Without a path Electron asks for it.
    if (ask) item.setSaveDialogOptions({ defaultPath: join(folder, name) });
    else item.setSavePath(join(folder, name));

    this.#last += 1;
    const entry: Entry = {
      item, path: join(folder, name),
      info: { id: this.#last, name, received: 0, total: item.getTotalBytes(), state: 'running', canOpen: false },
    };
    this.#entries = [entry, ...this.#entries].slice(0, 100);
    item.on('updated', () => {
      entry.info.received = item.getReceivedBytes();
      entry.info.total = item.getTotalBytes();
      this.onChange();
    });
    item.once('done', (_event, state) => {
      entry.item = null;
      // The user may have chosen another name.
      entry.path = item.getSavePath() || entry.path;
      Object.assign(entry.info, {
        name: basename(entry.path), received: item.getReceivedBytes(),
        state: state === 'completed' ? 'done' : state === 'cancelled' ? 'cancelled' : 'failed',
        canOpen: state === 'completed' && isSafeToOpen(entry.path),
      });
      this.onChange();
    });
    this.onChange();
  }

  cancelAll(): void {
    for (const { item } of [...this.#entries]) item?.cancel();
  }

  /** The files stay where they are: only the list and what is still on its way go. */
  forgetAll(): void {
    this.cancelAll();
    this.#entries = [];
  }

  act(id: number, action: string): void {
    const entry = this.#entries.find((item) => item.info.id === id);
    if (!entry) return;
    if (action === 'cancel') entry.item?.cancel();
    if (action === 'open' && entry.info.canOpen) void shell.openPath(entry.path);
    // If the file was moved, at least its folder opens.
    if (action === 'show') {
      if (existsSync(entry.path)) shell.showItemInFolder(entry.path);
      else void shell.openPath(dirname(entry.path));
    }
    if (action === 'forget' && !entry.item) this.#entries = this.#entries.filter((item) => item !== entry);
    this.onChange();
  }
}
