/** Small helpers to build the interface without ever parsing text as HTML. */
import { t } from '../core/i18n.js';

/** Finds an element that must exist: a missing one is a mistake in the HTML. */
export function find<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

type Child = Node | string | null | false;

/** Creates an element with a class and some content. Text stays text. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children.filter((child): child is Node | string => child !== null && child !== false));
  return element;
}

export function button(text: string, action: () => unknown, className = ''): HTMLButtonElement {
  const element = make('button', className, text);
  element.type = 'button';
  element.addEventListener('click', () => void action());
  return element;
}

/** Text field that reports its value when the user has finished writing. */
export function field(label: string, value: string, onChange: (value: string) => unknown, type = 'text'): HTMLInputElement {
  const element = make('input');
  element.type = type;
  element.value = value;
  element.setAttribute('aria-label', label);
  element.addEventListener('change', () => void onChange(element.value));
  return element;
}

export function choice(label: string, options: ReadonlyArray<readonly [value: string, text: string]>, value: string, onChange: (value: string) => unknown): HTMLSelectElement {
  const element = make('select');
  element.setAttribute('aria-label', label);
  element.replaceChildren(...options.map(([key, text]) => new Option(text, key)));
  element.value = value;
  element.addEventListener('change', () => void onChange(element.value));
  return element;
}

export function check(text: string, value: boolean, onChange: (value: boolean) => unknown): HTMLLabelElement {
  const input = make('input');
  input.type = 'checkbox';
  input.checked = value;
  input.addEventListener('change', () => void onChange(input.checked));
  return make('label', 'check', input, text);
}

/** Choices of minutes, with the present value even when it is not in the list. */
export function minutes(present: number, never: string): Array<[string, string]> {
  const values = [...new Set([2, 5, 10, 15, 30, 60, 120, 240, ...(present > 0 ? [present] : [])])].sort((a, b) => a - b);
  return [['0', never], ...values.map((value): [string, string] => [String(value), value < 60 || value % 60 ? t('{count} minutes', { count: value }) : value === 60 ? t('1 hour') : t('{count} hours', { count: value / 60 })])];
}
