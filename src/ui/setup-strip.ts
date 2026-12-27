import type { TunableKey, VehicleConfig } from '../shared/contract.ts';
import { isRoller, limitsOf, specOf } from '../shared/vehicle-catalog.ts';
import { button } from './buttons.ts';
import { h, LiveText, svg } from './dom.ts';
import { direction, settingName, TUNABLE_KEYS, TUNABLES, tunablesFor } from './tuning.ts';

export interface SetupStrip {
  readonly root: HTMLElement;
  update(config: VehicleConfig): void;
}

interface Actions {
  onInput(key: TunableKey, value: number): void;
  /** The setting under the pointer or the keyboard. Null once left. */
  onPoint(key: TunableKey | null): void;
}

/** Few words fit over a slider. The adjuster's card has the whole name. */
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

interface Setting {
  readonly root: HTMLElement;
  update(config: VehicleConfig): void;
}

/** A name, a value and a slider. */
function createSetting(key: TunableKey, { onInput, onPoint }: Actions): Setting {
  const { unit, format } = TUNABLES[key];
  const title = new LiveText();
  const value = new LiveText();
  const input = h('input', { type: 'range', id: `tune-${key}` });
  const stockMark = h('i', {});
  let config: VehicleConfig | null = null;

  const reset = (): void => {
    const stock = specOf(config!.modelId).stock[key];
    if (stock !== config![key]) onInput(key, stock);
  };
  const undo = button('undo', reset, svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, svg('path', { d: 'M3.500 6.500h6a3.500 3.500 0 0 1 0 7H6M6.500 3l-3.500 3.500 3.500 3.500' })));
  // Reached with Backspace from the slider; eight more Tab stops would only be in the way.
  undo.tabIndex = -1;
  const root = h(
    'div',
    { class: 'setting' },
    h('label', { for: input.id }, title.node),
    h('span', { class: 'setting-value' }, h('b', {}, value.node), h('small', {}, unit)),
    h('span', { class: 'rail' }, stockMark),
    input,
    undo,
  );

  input.addEventListener('input', () => {
    const { min, max, step } = limitsOf(config!.modelId)[key];
    const snapped = Number(Math.min(max, min + Math.round((input.valueAsNumber - min) / step) * step).toFixed(4));
    if (snapped !== config![key]) onInput(key, snapped);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Backspace' || event.key === 'Delete') reset();
  });
  input.addEventListener('focus', () => onPoint(key));
  input.addEventListener('blur', () => onPoint(null));
  root.addEventListener('pointerenter', () => onPoint(key));
  root.addEventListener('pointerleave', () => onPoint(null));

  return {
    root,
    update(next) {
      config = next;
      const { min, max, step } = limitsOf(next.modelId)[key];
      const stock = specOf(next.modelId).stock[key];
      Object.assign(input, { min: String(min), max: String(max), step: String(step) });
      if (input.valueAsNumber !== next[key]) input.value = String(next[key]);
      const text = format(next[key]);
      const label = settingName(key, next.modelId);
      title.set(isRoller(next.modelId) ? label : TITLES[key]);
      input.setAttribute('aria-valuetext', `${text} ${unit}, stock ${format(stock)}`);
      input.setAttribute('aria-label', label);
      value.set(text);
      stockMark.style.setProperty('--at', ((stock - min) / (max - min)).toFixed(4));
      const isChanged = direction(key, next[key], stock) !== 0;
      root.classList.toggle('is-changed', isChanged);
      undo.hidden = !isChanged;
      undo.title = `Back to ${format(stock)} ${unit}`;
      undo.setAttribute('aria-label', `${label}: back to stock, ${format(stock)} ${unit}`);
    },
  };
}

/** All the settings that do anything for this vehicle, in one row. */
export function createSetupStrip(actions: Actions): SetupStrip {
  const settings = TUNABLE_KEYS.map((key) => ({ key, ...createSetting(key, actions) }));
  return {
    root: h('div', { class: 'settings', role: 'group', 'aria-label': 'Setup' }, ...settings.map(({ root }) => root)),
    update(config) {
      const useful = tunablesFor(config.modelId);
      for (const { key, root, update } of settings) {
        root.hidden = !useful.includes(key);
        if (!root.hidden) update(config);
      }
    },
  };
}
