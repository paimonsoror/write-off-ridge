import type { UiCallbacks } from '../shared/contract.ts';
import { button } from './buttons.ts';
import { keyButton } from './controls.ts';
import { h } from './dom.ts';

export interface Pause {
  readonly root: HTMLElement;
  /** Put it over a screen, or take it away again. */
  show(over: HTMLElement | null): void;
}

/** A run that stands still, and the three ways on from there. */
export function createPause(callbacks: UiCallbacks): Pause {
  const go = button('big-sign pause-go', () => callbacks.onPause(false), h('strong', {}, 'Carry on'), h('kbd', {}, 'P'));
  const root = h(
    'div',
    { class: 'pause page', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Paused' },
    h(
      'div',
      { class: 'pause-card' },
      h('h2', {}, 'Paused'),
      h('p', {}, 'Nothing gets any worse until you say so.'),
      go,
      h(
        'div',
        { class: 'pause-rest' },
        keyButton('Restart', 'R', 'Start again with the same setup', () => callbacks.onRestart()),
        keyButton('Finish', 'Esc', 'End the run here and file the claim', () => callbacks.onFinishRun()),
      ),
    ),
  );
  let below: HTMLElement | null = null;
  return {
    root,
    show(over) {
      if (below) below.inert = false;
      below = over;
      if (!over) return root.remove();
      over.inert = true;
      over.after(root);
      go.focus({ preventScroll: true });
    },
  };
}
