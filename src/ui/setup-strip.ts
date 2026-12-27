import type { TunableKey, VehicleConfig } from '../shared/contract.ts';
import { isRide, limitsOf, specOf } from '../shared/vehicle-catalog.ts';
import { button } from './comic.ts';
import { h, LiveText, svg } from './dom.ts';
import { portrait } from './pictures.ts';
import { drawSetting } from './setting-art.ts';
import { direction, sliderShare, TUNABLE_KEYS, TUNABLES } from './tuning.ts';

export interface SetupStrip {
  readonly root: HTMLElement;
  update(config: VehicleConfig): void;
}

interface Actions {
  onInput(key: TunableKey, value: number): void;
  /** The setting under the pointer or the keyboard, and the element that names it. Null once left. */
  onPoint(key: TunableKey | null, from: HTMLElement | null): void;
}

/** Few words fit on a panel. The note above the strip has the whole name. */
const TITLES: Readonly<Record<TunableKey, string>> = {
  massKg: 'Weight',
  suspensionStiffness: 'Springs',
  suspensionDamping: 'Damping',
  rideHeight: 'Ride height',
  tireGrip: 'Tire grip',
  downforce: 'Downforce',
  chassisDurability: 'Chassis',
  crashBounce: 'Crash bounce',
};

/** Dragging a picture this many times its width runs through the whole range: slow enough for single steps. */
const DRAG_WIDTHS = 2.4;

interface Panel {
  readonly root: HTMLElement;
  update(config: VehicleConfig): void;
}

/** One frame of the strip: a drawing that acts out the setting, its value, and a slider to change it. */
function createPanel(key: TunableKey, { onInput, onPoint }: Actions): Panel {
  const { label, unit, format } = TUNABLES[key];
  const drawing = svg('svg', { viewBox: '0 0 100 60', preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': 'true' });
  const value = new LiveText();
  const was = new LiveText();
  const input = h('input', { type: 'range', id: `tune-${key}` });
  const stockMark = h('i', {});
  const title = h('label', { for: `tune-${key}` }, TITLES[key]);
  let config: VehicleConfig | null = null;

  const set = (next: number): void => {
    const { min, max, step } = limitsOf(config!.modelId)[key];
    const snapped = Number(Math.min(max, Math.max(min, min + Math.round((next - min) / step) * step)).toFixed(4));
    if (snapped !== config![key]) onInput(key, snapped);
  };
  const reset = (): void => set(specOf(config!.modelId).stock[key]);
  const undo = button('undo', reset, 'was ', was.node);
  // Reached with Backspace from the slider; eight more Tab stops would only be in the way.
  undo.tabIndex = -1;
  const root = h('div', { class: 'panel' }, drawing, title, h('span', { class: 'panel-value' }, h('strong', {}, value.node), h('small', {}, unit)), undo, h('span', { class: 'panel-rail' }, stockMark), input);

  input.addEventListener('input', () => set(input.valueAsNumber));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Backspace' || event.key === 'Delete') reset();
  });
  input.addEventListener('focus', () => onPoint(key, title));
  input.addEventListener('blur', () => onPoint(null, null));
  root.addEventListener('pointerenter', () => onPoint(key, title));
  root.addEventListener('pointerleave', () => onPoint(null, null));

  // The rail jumps to where it is clicked. The picture is dragged on from wherever it stands.
  let grab: { x: number; value: number } | null = null;
  root.addEventListener('pointerdown', (event) => {
    if (event.target === input || undo.contains(event.target as Node) || event.button !== 0) return;
    event.preventDefault();
    root.setPointerCapture(event.pointerId);
    grab = { x: event.clientX, value: config![key] };
  });
  root.addEventListener('pointermove', (event) => {
    if (!grab) return;
    const { min, max } = limitsOf(config!.modelId)[key];
    set(grab.value + ((event.clientX - grab.x) / (root.clientWidth * DRAG_WIDTHS)) * (max - min));
  });
  const letGo = (): void => {
    grab = null;
  };
  root.addEventListener('pointerup', letGo);
  root.addEventListener('pointercancel', letGo);

  let drawn = '';
  return {
    root,
    update(next) {
      config = next;
      const { modelId } = next;
      const { min, max, step } = limitsOf(modelId)[key];
      const { stock, paint } = specOf(modelId);
      Object.assign(input, { min: String(min), max: String(max), step: String(step) });
      if (input.valueAsNumber !== next[key]) input.value = String(next[key]);
      const text = format(next[key]);
      input.setAttribute('aria-valuetext', `${text} ${unit}, stock ${format(stock[key])}`);
      input.setAttribute('aria-label', label);
      value.set(text);
      was.set(format(stock[key]));
      stockMark.style.setProperty('--at', ((stock[key] - min) / (max - min)).toFixed(4));
      const isChanged = direction(key, next[key], stock[key]) !== 0;
      root.classList.toggle('is-changed', isChanged);
      undo.hidden = !isChanged;
      undo.setAttribute('aria-label', `${label}: back to stock, ${format(stock[key])} ${unit}`);
      const share = sliderShare(next, key);
      const look = `${modelId} ${share}`;
      if (look === drawn) return;
      drawn = look;
      drawing.innerHTML = drawSetting(key, share, `#${paint.toString(16).padStart(6, '0')}`, portrait(modelId), isRide(modelId));
    },
  };
}

/** The setup as a strip of eight frames. */
export function createSetupStrip(actions: Actions): SetupStrip {
  const panels = TUNABLE_KEYS.map((key) => createPanel(key, actions));
  return {
    root: h('div', { class: 'strip setup-strip', role: 'group', 'aria-label': 'Setup' }, ...panels.map(({ root }) => root)),
    update(config) {
      for (const panel of panels) panel.update(config);
    },
  };
}
