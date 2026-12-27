import { h } from '../ui/dom.ts';

type Child = Node | string;

export function tap(className: string, onTap: () => void, ...children: Child[]): HTMLButtonElement {
  const el = h('button', { type: 'button', class: className }, ...children);
  el.addEventListener('click', onTap);
  return el;
}

/** One of several, of which one is taken. Goes into a `choices` row. */
export function choice(isTaken: boolean, onTap: () => void, ...children: Child[]): HTMLButtonElement {
  const el = tap('choice', onTap, ...children);
  el.setAttribute('role', 'radio');
  el.setAttribute('aria-checked', String(isTaken));
  return el;
}

export const choices = (label: string, ...options: HTMLElement[]): HTMLElement =>
  h('div', { class: 'row', role: 'radiogroup', 'aria-label': label }, ...options);
