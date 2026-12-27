import { h } from '../ui/dom.ts';

export interface Bar {
  readonly root: HTMLElement;
  progress(fraction: number, label: string): void;
  /** Loaded: the bar makes room for the way on. */
  ready(): void;
}

/** A bar that can turn into buttons. Both take the same room, so nothing moves under a thumb. */
export function createBar(label: string, ...acts: HTMLElement[]): Bar {
  const fill = h('i', {});
  const text = h('p', {}, label);
  const root = h('div', { class: 'wait', role: 'status' }, h('div', { class: 'bar' }, fill), text);
  return {
    root,
    progress(fraction, now) {
      fill.style.transform = `scaleX(${fraction})`;
      text.textContent = now;
    },
    ready: () => root.replaceChildren(h('div', { class: 'acts' }, ...acts)),
  };
}
