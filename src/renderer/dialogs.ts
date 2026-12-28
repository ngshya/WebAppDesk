/** Opens and closes the dialogs. Pages are drawn above the interface, so they are hidden meanwhile. */
import type { Result } from '../core/model.js';
import { desk } from './context.js';
import { find } from './dom.js';

export function openDialog(id: string): HTMLDialogElement {
  const dialog = find<HTMLDialogElement>(id);
  if (dialog.open) return dialog;
  // One at a time: they are all of the same importance.
  for (const other of document.querySelectorAll('dialog')) other.close();
  find('[role=alert]', dialog).textContent = '';
  // The page of the service would cover the dialog: it is hidden meanwhile.
  void desk.setPanelOpen(true);
  dialog.showModal();
  return dialog;
}

/** What else hides the pages, besides the dialogs. */
const holders: Array<() => boolean> = [];
export const keepPanelWhile = (isNeeded: () => boolean): void => { holders.push(isNeeded); };

/** Shows the pages again, unless something else still needs their place. */
export const releasePanel = (): void => { if (!document.querySelector('dialog[open]') && !holders.some((isNeeded) => isNeeded())) void desk.setPanelOpen(false); };

for (const dialog of document.querySelectorAll('dialog')) {
  // `close` also covers the Esc key. It arrives later: another may be open by then.
  dialog.addEventListener('close', () => { releasePanel(); });
  find('[data-close]', dialog).addEventListener('click', () => dialog.close());
}

/** Shows the reason in the dialog, or closes it when all went well. */
export function finish(form: HTMLElement, result: Result): void {
  const dialog = form.closest('dialog')!;
  if (result.ok) dialog.close();
  else find('[role=alert]', dialog).textContent = result.error;
}
