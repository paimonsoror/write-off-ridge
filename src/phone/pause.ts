import type { UiCallbacks } from '../shared/contract.ts';
import { SCHEMES, schemeInfo } from '../touch/steering.ts';
import type { SchemeId } from '../touch/steering.ts';
import { h } from '../ui/dom.ts';
import { tap } from './controls.ts';

export interface PauseState {
  /** What stopped the run, if it wasn't the player. */
  why: string | null;
  scheme: SchemeId;
  isMuted: boolean;
}

export interface PauseActions {
  onCarryOn(): void;
  onScheme(id: SchemeId): void;
  /** Shows the numbers. Null for everybody who isn't looking for something. */
  onNumbers: (() => void) | null;
}

/** A run that stands still. The rest of the settings live here too, because this is where their effect can be tried. */
export function drawPause(root: HTMLElement, { why, scheme, isMuted }: PauseState, callbacks: UiCallbacks, actions: PauseActions): void {
  const schemes = SCHEMES.map(({ id, label }) => {
    const el = tap('quiet', () => actions.onScheme(id), label);
    el.setAttribute('aria-pressed', String(id === scheme));
    return el;
  });
  root.replaceChildren(
    h('h1', {}, why ?? 'Nobody move'),
    h('p', {}, schemeInfo(scheme).hint),
    tap('loud', actions.onCarryOn, 'Carry on'),
    h(
      'div',
      { class: 'acts' },
      tap('quiet', () => callbacks.onRestart(), 'Start over'),
      tap('quiet', () => callbacks.onFinishRun(), 'Give up'),
      ...schemes,
      tap('quiet', () => callbacks.onToggleMute(!isMuted), isMuted ? 'Sound on' : 'Sound off'),
      ...(actions.onNumbers ? [tap('quiet', actions.onNumbers, 'Numbers')] : []),
    ),
  );
}
