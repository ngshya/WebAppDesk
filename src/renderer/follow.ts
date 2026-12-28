/** Follows the pointer that drags a line: the edge of the bar, or the one between two pages. */
import { desk } from './context.js';
import { releasePanel } from './dialogs.js';

/** Follows the pointer from the press of a button until its release. */
export function follow(line: HTMLElement, pointerId: number, move: (x: number) => void, end: () => Promise<void>): void {
  // Follows the pointer outside the window too, where the system allows it.
  line.setPointerCapture(pointerId);
  // The page would take the pointer as soon as it passes over it.
  void desk.setPanelOpen(true);
  const events = new AbortController();
  const stop = (): void => {
    if (events.signal.aborted) return;
    events.abort();
    void end().then(releasePanel);
  };
  // On the window, not on the line: hiding the page can release the pointer.
  // Without a button pressed it is not a movement of the user: the system sends it when the page is hidden.
  addEventListener('pointermove', (event) => { if (event.buttons !== 0) move(event.clientX); }, { signal: events.signal });
  addEventListener('pointerup', stop, { signal: events.signal });
  addEventListener('pointercancel', stop, { signal: events.signal });
  // Released outside the window: the next click or a change of app ends it.
  addEventListener('pointerdown', stop, { signal: events.signal, capture: true });
  addEventListener('blur', stop, { signal: events.signal });
}
