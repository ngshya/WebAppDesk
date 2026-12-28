/** Icons of the services, kept as small PNG files in the data folder. */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { nativeImage, type Session } from 'electron';
import { iconCandidates } from '../core/icons.js';
import type { Service } from '../core/model.js';
import { UI_ORIGIN } from '../core/ui-files.js';

const SIZE = 64;
const MAX_BYTES = 500_000;
/** Sites rarely change their icon. */
const KEEP_MS = 7 * 24 * 3_600_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** The site chooses this text and it goes into a script: only a plain name is accepted, whole. */
const ICON_TYPE = /^(?:image\/[a-z0-9.+-]{1,60}|application\/octet-stream)$/i;
/** Runs a script beside the page of a service, where the site cannot see it. */
export type RunBeside = (code: string) => Promise<unknown>;

export class Icons {
  constructor(private readonly folder: string) {
    mkdirSync(folder, { recursive: true });
  }

  #path(serviceId: string, kind: 'site' | 'own'): string {
    return join(this.folder, `${serviceId}.${kind}.png`);
  }

  /** Address of the icon for the interface, or null to show the initials. */
  address(service: Service): string | null {
    if (service.icon === 'initials') return null;
    const path = this.#path(service.id, service.icon);
    if (!existsSync(path)) return null;
    // The time makes the address new when the picture changes.
    return `${UI_ORIGIN}/icon/${service.id}/${service.icon}?${statSync(path).mtimeMs}`;
  }

  /** Reads the file behind such an address. */
  async read(address: string): Promise<Buffer | null> {
    const match = /^\/icon\/([A-Za-z0-9-]{1,64})\/(site|own)$/.exec(new URL(address).pathname);
    return match ? readFile(this.#path(match[1]!, match[2] as 'site' | 'own')).catch(() => null) : null;
  }

  needsSite(serviceId: string): boolean {
    const path = this.#path(serviceId, 'site');
    return !existsSync(path) || Date.now() - statSync(path).mtimeMs > KEEP_MS;
  }

  /**
   * Saves the picture of a site.
   *
   * The file of the site is opened only inside the sandbox of its own page,
   * which gives back a small PNG drawn again: a malformed picture can do no
   * more there than on the site itself.
   */
  async fetchSite(serviceId: string, page: string, declared: readonly string[], own: Session, run: RunBeside): Promise<boolean> {
    for (const address of iconCandidates(page, declared)) {
      const answer = await own.fetch(address, { credentials: 'omit', signal: AbortSignal.timeout(8000) }).catch(() => null);
      const type = answer?.headers.get('content-type')?.split(';')[0]!.trim() ?? '';
      if (!answer?.ok || Number(answer.headers.get('content-length') ?? 0) > MAX_BYTES || !ICON_TYPE.test(type)) {
        await answer?.body?.cancel().catch(() => undefined);
        continue;
      }
      const bytes = await readAtMost(answer, MAX_BYTES).catch(() => null);
      if (!bytes?.length) continue;
      const drawn = await run(redraw(bytes.toString('base64'), type));
      const png = typeof drawn === 'string' ? Buffer.from(drawn, 'base64') : null;
      if (!png?.subarray(0, 4).equals(PNG) || png.length > 100_000) continue;
      writeFileSync(this.#path(serviceId, 'site'), png);
      return true;
    }
    return false;
  }

  /** Saves an image chosen by the user. */
  saveOwn(serviceId: string, path: string): boolean {
    if (statSync(path).size > 20_000_000) return false;
    const image = nativeImage.createFromPath(path);
    if (image.isEmpty()) return false;
    const { width, height } = image.getSize();
    const scale = SIZE / Math.max(width, height);
    const small = image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' });
    writeFileSync(this.#path(serviceId, 'own'), small.toPNG());
    return true;
  }

  forget(serviceId: string): void {
    for (const kind of ['site', 'own'] as const) rmSync(this.#path(serviceId, kind), { force: true });
  }

  /** Removes the files of services that no longer exist. */
  clean(serviceIds: readonly string[]): void {
    const known = new Set(serviceIds);
    for (const name of readdirSync(this.folder)) if (!known.has(name.split('.')[0]!)) rmSync(join(this.folder, name), { force: true });
  }
}

/** Reads an answer, or gives null as soon as it is too long: a site can send without an end, and without saying how much. */
async function readAtMost(answer: Response, max: number): Promise<Buffer | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of answer.body ?? []) {
    size += part.length;
    // Leaving the loop also closes the connection.
    if (size > max) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** Script that draws a picture in a small square and returns it as PNG. Neither text can close its quotes: see `ICON_TYPE`. */
function redraw(base64: string, type: string): string {
  return `(async () => {
    const blob = new Blob([Uint8Array.from(atob('${base64}'), (c) => c.charCodeAt(0))], { type: '${type}' });
    const viaImage = () => new Promise((done, fail) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = fail;
      // Some drawings have no size of their own.
      image.width = image.height = ${SIZE};
      image.src = URL.createObjectURL(blob);
      setTimeout(fail, 3000);
    });
    // Drawings (SVG) cannot be read by the first way.
    const picture = await createImageBitmap(blob).catch(viaImage);
    const [width, height] = [picture.width || ${SIZE}, picture.height || ${SIZE}];
    const scale = ${SIZE} / Math.max(width, height);
    const canvas = new OffscreenCanvas(${SIZE}, ${SIZE});
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, (${SIZE} - width * scale) / 2, (${SIZE} - height * scale) / 2, width * scale, height * scale);
    const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  })().catch(() => null)`;
}
