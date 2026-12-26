import type { UiCallbacks } from '../shared/contract.ts';
import { createCameraControl, keyButton } from './controls.ts';
import type { CameraControl } from './controls.ts';
import { h, LiveText } from './dom.ts';

export interface Replay {
  readonly root: HTMLElement;
  readonly camera: CameraControl;
  show(label: string): void;
}

/** Broadcast-style overlay: the picture, what it is, and the way out. */
export function createReplay(callbacks: UiCallbacks): Replay {
  const text = new LiveText();
  const camera = createCameraControl(() => callbacks.onCycleCamera());
  const root = h(
    'div',
    { class: 'screen replay' },
    h('div', { class: 'hud-controls' }, keyButton('Back to claim', 'Esc', 'Leave the replay', () => callbacks.onExitReplay()), camera.root),
    h('p', { class: 'sign scenic replay-tag', role: 'status' }, h('b', {}, 'Replay'), h('span', {}, text.node)),
  );
  return { root, camera, show: (label) => text.set(label) };
}
