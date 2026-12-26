/** Rules for the names and the types of downloaded files. */
import { extname } from 'node:path';

/** Documents that cannot run code by themselves. Everything else is only shown in its folder. */
const SAFE = new Set([
  '.pdf', '.txt', '.csv', '.md', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.mp3', '.m4a', '.ogg', '.wav',
  '.mp4', '.mov', '.webm', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp',
]);

export const isSafeToOpen = (name: string): boolean => SAFE.has(extname(name).toLowerCase());

/** Removes folders and characters that a system refuses or that deceive the eye. */
export function safeName(name: string): string {
  const last = name.split(/[\\/]/).at(-1) ?? '';
  const clean = last.replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '_').replace(/^[.\s]+|[.\s]+$/g, '').slice(-200);
  return clean || 'download';
}

/** Adds a number to the name until it is free. */
export function uniqueName(name: string, isTaken: (name: string) => boolean): string {
  if (!isTaken(name)) return name;
  const extension = extname(name);
  const stem = name.slice(0, name.length - extension.length);
  for (let number = 1; ; number += 1) {
    const next = `${stem} (${number})${extension}`;
    if (!isTaken(next)) return next;
  }
}
