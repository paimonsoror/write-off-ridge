/** Pieces of the comic page that every menu is drawn with. */
import { h, releaseAfterClick, svg } from './dom.ts';

export function button(className: string, onClick: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const el = h('button', { type: 'button', class: className }, ...children);
  el.addEventListener('click', (event) => {
    onClick();
    releaseAfterClick(event);
  });
  return el;
}

/** The outline of a shout: `points` spikes with valleys `inner` of the way out. */
export function shout(points: number, inner: number): SVGSVGElement {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const out = i % 2 ? inner : 0.86 + 0.14 * Math.abs(Math.sin(i * 7.3));
    d += `${i ? 'L' : 'M'}${(50 + Math.cos(angle) * 50 * out).toFixed(1)} ${(30 + Math.sin(angle) * 30 * out).toFixed(1)}`;
  }
  return svg('svg', { viewBox: '0 0 100 60', preserveAspectRatio: 'none', class: 'shout', 'aria-hidden': 'true' }, svg('path', { d: `${d}z` }));
}

export interface Choices<Id> {
  readonly root: HTMLElement;
  /** Null when none of them describes how things are. */
  mark(id: Id | null): void;
}

export interface Choice<Id> {
  id: Id;
  el: HTMLElement;
}

const STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** One of several, worked like radio buttons: a single stop for the Tab key, and arrows to change. */
export function choices<Id>(root: HTMLElement, label: string, items: readonly Choice<Id>[], onPick: (id: Id) => void): Choices<Id> {
  root.setAttribute('role', 'radiogroup');
  root.setAttribute('aria-label', label);
  items.forEach(({ id, el }, i) => {
    el.setAttribute('role', 'radio');
    el.addEventListener('click', (event) => {
      onPick(id);
      releaseAfterClick(event);
    });
    el.addEventListener('keydown', (event) => {
      const step = STEPS[event.key];
      if (!step) return;
      event.preventDefault();
      const next = items[(i + step + items.length) % items.length]!;
      onPick(next.id);
      next.el.focus();
    });
  });
  return {
    root,
    mark(id) {
      const found = items.findIndex((item) => item.id === id);
      items.forEach(({ el }, i) => {
        el.setAttribute('aria-checked', String(i === found));
        el.tabIndex = i === Math.max(0, found) ? 0 : -1;
      });
    },
  };
}

/** Radio buttons that are nothing but a word. */
export const words = <Id>(className: string, items: readonly { id: Id; label: string }[]): (Choice<Id> & { label: string })[] =>
  items.map(({ id, label }) => ({ id, label, el: h('button', { type: 'button', class: className }, label) }));
