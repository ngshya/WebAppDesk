/** What every part of the interface shares: the state, the way to ask for changes, and small helpers. */
import { locale } from '../core/i18n.js';
import type { AppState, DeskApi, Service, Workspace } from '../core/model.js';
import { make } from './dom.js';

export const desk = (window as unknown as { desk: DeskApi }).desk;
/** What the interface draws. It exists only after the first `setState`. */
export let state: AppState;
export const setState = (next: AppState): void => { state = next; };
export const services = (): Service[] => state.config.services;
export const serviceById = (id: string | null): Service | undefined => services().find((item) => item.id === id);
export const activeService = (): Service | undefined => serviceById(state.config.activeServiceId);
export const workspaceOf = (service: Service): Workspace | undefined => state.config.workspaces.find((item) => item.id === service.workspaceId);
export const time = (value: number): string => new Date(value).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
export const size = (kb: number): string => (kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : `${Math.round(kb / 1024)} MB`);

/** Runs a drawing only when what it shows has changed, to leave focus and pointer alone. */
export const drawn = new Map<string, string>();
/**
 * The mouse is pressed on a button of a list. A button that is replaced before
 * the release never gets its click, so the lists wait for it.
 */
export let isPressing = false;
export const setPressing = (on: boolean): void => { isPressing = on; };
export function whenChanged(name: string, data: unknown, draw: () => void): void {
  const key = JSON.stringify(data);
  if (drawn.get(name) === key || isPressing) return;
  drawn.set(name, key);
  draw();
}

/** One of the drawings declared in index.html. */
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.setAttribute('class', `i-${name}`);
  svg.append(use);
  return svg;
}

/** Icon of a service, or its initials with the color of the workspace. */
export function code(service: Service): HTMLElement {
  const element = make('span', 'code', service.code);
  element.style.setProperty('--color', workspaceOf(service)?.color ?? '#ccc');
  const address = state.status[service.id]?.icon;
  if (address) {
    const image = make('img');
    image.alt = '';
    image.draggable = false;
    // The initials stay until the picture is ready, and when it is missing.
    image.addEventListener('load', () => { element.classList.add('picture'); element.replaceChildren(image); });
    image.src = address;
  }
  return element;
}
