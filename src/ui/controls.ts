import { CAMERA_MODES } from '../shared/contract.ts';
import type { CameraMode } from '../shared/contract.ts';
import { animate, h, LiveText, svg } from './dom.ts';

/** On-screen button for something that also has a key. Lets go of focus so Space can't press it again. */
export function keyButton(label: string | Text, key: string, title: string, onClick: () => void): HTMLButtonElement {
  const button = h('button', { type: 'button', class: 'act act-plain', title }, label, h('kbd', {}, key));
  button.addEventListener('click', () => {
    button.blur();
    onClick();
  });
  return button;
}

export interface CameraControl {
  readonly root: HTMLElement;
  /** `announce` names the camera beside the button for a moment. */
  set(mode: CameraMode, announce: boolean): void;
}

export function createCameraControl(onCycle: () => void): CameraControl {
  const icon = svg(
    'svg',
    { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    svg('path', { d: 'M8 4h8l1.500 3H22v13H2V7h4.500zM12 9a4.300 4.300 0 1 0 0 8.600a4.300 4.300 0 0 0 0-8.600z', 'fill-rule': 'evenodd', fill: 'currentColor' }),
    svg('circle', { cx: 12, cy: 13.3, r: 2, fill: 'currentColor' }),
  );
  const button = h('button', { type: 'button', class: 'act act-plain act-icon' }, icon, h('kbd', {}, 'C'));
  button.addEventListener('click', () => {
    button.blur();
    onCycle();
  });
  const name = new LiveText();
  const tag = h('span', { class: 'camera-tag', role: 'status' }, name.node);
  let running: Animation | null = null;
  return {
    root: h('div', { class: 'camera' }, button, tag),
    set(mode, announce) {
      const { label } = CAMERA_MODES.find((entry) => entry.mode === mode)!;
      button.title = `Change camera (C). Now: ${label}`;
      button.setAttribute('aria-label', `Change camera, now ${label}`);
      running?.cancel();
      if (!announce) return;
      name.set(`${label} camera`);
      running = animate(tag, [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 1700 });
    },
  };
}
