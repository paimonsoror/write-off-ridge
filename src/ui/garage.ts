import { AIR_CONTROLS } from '../shared/contract.ts';
import type { AirControl, ScreenArea, StageChoice, TunableKey, TunableLimit, UiCallbacks, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { isRide, limitsOf, LINEUP, specOf, stockConfig } from '../shared/vehicle-catalog.ts';
import { matchBuild } from './builds.ts';
import { createDestinations, DOWNHILL_NAME, findStage } from './destinations.ts';
import { h, LiveText, releaseAfterClick } from './dom.ts';
import { createModsPage } from './mods-page.ts';
import { createStageBoard } from './stage-board.ts';
import {
  AIR_MODES,
  direction,
  effectNote,
  estimateHandling,
  HANDLING_LABELS,
  matchPreset,
  presetConfig,
  PRESETS,
  TUNABLE_KEYS,
  TUNABLES,
} from './tuning.ts';
import type { HandlingId, PresetId } from './tuning.ts';
import { CARS, createVehiclePicker, RIDES } from './vehicle-picker.ts';

export interface Garage {
  readonly root: HTMLElement;
  show(config: VehicleConfig, stages: StageChoice): void;
  /** Open on the stages the next time the garage is shown. */
  startOnStages(): void;
  carArea(): ScreenArea;
}

interface SliderRow {
  readonly root: HTMLElement;
  update(value: number, stock: number, limit: TunableLimit): void;
}

const fraction = ({ min, max }: TunableLimit, value: number) => (value - min) / (max - min);

function placeBar(el: HTMLElement, now: number, stock: number): void {
  el.style.setProperty('--now', now.toFixed(4));
  el.style.setProperty('--stock', stock.toFixed(4));
  el.style.setProperty('--from', Math.min(now, stock).toFixed(4));
  el.style.setProperty('--span', Math.abs(now - stock).toFixed(4));
}

function createSlider(key: TunableKey, onInput: (value: number) => void): SliderRow {
  const { label, unit, format } = TUNABLES[key];
  const id = `tune-${key}`;
  const value = new LiveText();
  const stockValue = new LiveText();
  const note = new LiveText();
  const input = h('input', { type: 'range', id, 'aria-describedby': `${id}-note` });
  const track = h('div', { class: 'slider' }, h('i', { class: 'slider-change' }), h('i', { class: 'slider-stock' }), input);
  const wasStock = h('span', { class: 'was-stock' }, 'stock ', stockValue.node);
  const root = h(
    'div',
    { class: 'tunable' },
    h('label', { for: id }, label),
    wasStock,
    h('output', { for: id, class: 'entry' }, value.node, h('small', {}, unit)),
    track,
    h('p', { id: `${id}-note`, class: 'note' }, note.node),
  );
  input.addEventListener('input', () => onInput(input.valueAsNumber));
  let range: TunableLimit | null = null;
  return {
    root,
    update(current, stock, limit) {
      if (limit !== range) {
        range = limit;
        Object.assign(input, { min: String(limit.min), max: String(limit.max), step: String(limit.step) });
      }
      if (input.valueAsNumber !== current) input.value = String(current);
      const text = format(current);
      input.setAttribute('aria-valuetext', `${text} ${unit}, stock ${format(stock)}`);
      value.set(text);
      stockValue.set(format(stock));
      note.set(effectNote(key, current, stock));
      root.classList.toggle('is-changed', direction(key, current, stock) !== 0);
      placeBar(track, fraction(limit, current), fraction(limit, stock));
    },
  };
}

/** Keys first, then what they do. `isExtra` hints also appear on the HUD's own buttons. */
interface KeyHint {
  keys: readonly string[];
  action: string;
  isExtra?: boolean;
  /** Only shown while there is something for the key to do. */
  needsBottle?: boolean;
}

const ROAD_KEYS: readonly KeyHint[] = [
  { keys: ['W', 'A', 'S', 'D'], action: 'or arrows to drive' },
  { keys: ['Space'], action: 'Handbrake' },
  { keys: ['C'], action: 'Camera' },
  { keys: ['F'], action: 'Nitrous', needsBottle: true },
  { keys: ['R'], action: 'Restart', isExtra: true },
  { keys: ['M'], action: 'Mute', isExtra: true },
];

const AIR_KEYS: Readonly<Record<AirControl, { lead: string; hints: readonly KeyHint[] }>> = {
  assist: {
    lead: 'In the air, hold',
    hints: [
      { keys: ['Space'], action: 'and press' },
      { keys: ['A', 'D'], action: 'to roll' },
      { keys: ['W', 'S'], action: 'to flip' },
    ],
  },
  manual: {
    lead: 'In the air,',
    hints: [
      { keys: ['A', 'D'], action: 'roll' },
      { keys: ['W', 'S'], action: 'flip' },
      { keys: ['Space'], action: 'full speed' },
    ],
  },
  off: { lead: 'In the air, the keys do nothing.', hints: [] },
};

const keyHint = ({ keys, action, isExtra }: KeyHint) =>
  h('li', { class: isExtra ? 'is-extra' : undefined }, ...keys.map((key) => h('kbd', {}, key)), h('span', {}, action));

interface AirChoice {
  readonly root: HTMLElement;
  update(mode: AirControl): void;
}

function createAirChoice(onPick: (mode: AirControl) => void): AirChoice {
  const inputs = new Map<AirControl, HTMLInputElement>();
  const note = new LiveText();
  const options = AIR_CONTROLS.map((mode) => {
    const input = h('input', { type: 'radio', name: 'air-control', value: mode, 'aria-describedby': 'air-note' });
    input.addEventListener('change', () => onPick(mode));
    inputs.set(mode, input);
    return h('label', {}, input, AIR_MODES[mode].label);
  });
  return {
    root: h(
      'fieldset',
      { class: 'air-choice' },
      h('legend', {}, 'In the air'),
      h('div', { class: 'air-options' }, ...options),
      h('p', { id: 'air-note', class: 'note' }, note.node),
    ),
    update(mode) {
      inputs.get(mode)!.checked = true;
      note.set(AIR_MODES[mode].note);
    },
  };
}

export function createGarage(callbacks: UiCallbacks): Garage {
  let config: VehicleConfig = stockConfig(LINEUP[0]);
  /** Edits made to each car this session, so browsing the line-up doesn't throw a setup away. */
  const drafts = new Map<VehicleModelId, VehicleConfig>();

  const change = (next: VehicleConfig) => {
    config = next;
    render();
    callbacks.onConfigChange({ ...config });
  };

  // ---- inspection sheet
  const presetButtons = new Map<PresetId, HTMLButtonElement>();
  for (const { id, label } of PRESETS) {
    const button = h('button', { type: 'button', class: 'tick', 'aria-pressed': 'false' }, h('i', { class: 'tick-box' }), label);
    button.addEventListener('click', (event) => {
      change({ ...presetConfig(id, config.modelId), airControl: config.airControl, mods: config.mods });
      releaseAfterClick(event);
    });
    presetButtons.set(id, button);
  }
  const customText = new LiveText();
  const custom = h('span', { class: 'tick is-static' }, h('i', { class: 'tick-box' }), customText.node);
  /** Ticked when no preset, or no ready-made build, matches the page that is open. */
  const showCustom = (): void => {
    const isMods = setupPage.hidden;
    customText.set(isMods ? 'Custom build' : 'Custom setup');
    custom.classList.toggle('is-ticked', (isMods ? matchBuild(config.mods) : matchPreset(config)) === null);
  };

  const sliders = new Map<TunableKey, SliderRow>();
  for (const key of TUNABLE_KEYS) {
    sliders.set(key, createSlider(key, (value) => change({ ...config, [key]: value })));
  }

  const airChoice = createAirChoice((airControl) => change({ ...config, airControl }));

  const meters = new Map<HandlingId, { bar: HTMLElement; score: LiveText }>();
  const meterRows = (Object.keys(HANDLING_LABELS) as HandlingId[]).map((id) => {
    const bar = h('i', { class: 'meter-bar' }, h('i', { class: 'meter-fill' }), h('i', { class: 'meter-stock' }));
    const score = new LiveText();
    meters.set(id, { bar, score });
    return h('div', { class: 'meter' }, h('dt', {}, HANDLING_LABELS[id]), h('dd', {}, bar, h('span', {}, score.node)));
  });

  // ---- the sheet's two pages
  const modsPage = createModsPage((mods) => change({ ...config, mods }));
  const setupPage = h(
    'div',
    { class: 'setup-page' },
    h('div', { class: 'ticks', role: 'group', 'aria-label': 'Setup presets' }, ...presetButtons.values()),
    h('div', { class: 'tunables' }, ...[...sliders.values()].map((row) => row.root)),
    airChoice.root,
  );
  const fittedCount = new LiveText();
  const pages = [
    { root: setupPage, tab: h('button', { type: 'button' }, 'Setup') },
    { root: modsPage.root, tab: h('button', { type: 'button' }, 'Mods', h('span', { class: 'pen-count' }, fittedCount.node)) },
  ];
  const openPage = (page: (typeof pages)[number]): void => {
    for (const { root, tab } of pages) {
      root.hidden = root !== page.root;
      tab.setAttribute('aria-pressed', String(root === page.root));
    }
    showCustom();
  };
  for (const page of pages) {
    page.tab.addEventListener('click', (event) => {
      openPage(page);
      releaseAfterClick(event);
    });
  }
  openPage(pages[0]!);

  const sheet = h(
    'section',
    { class: 'paper sheet', 'aria-label': 'Car setup' },
    h(
      'header',
      { class: 'sheet-head' },
      h('h1', {}, 'Write-Off Ridge'),
      h('div', { class: 'pages', role: 'group', 'aria-label': 'Sheet page' }, ...pages.map(({ tab }) => tab)),
      h('p', {}, 'Pre-run inspection sheet'),
      custom,
    ),
    ...pages.map(({ root }) => root),
    h('div', { class: 'handling' }, h('h2', {}, 'Estimated handling'), h('dl', {}, ...meterRows)),
  );

  // ---- where to
  let stages: StageChoice = { selected: null, records: {}, downhill: { lengthMeters: 0, bestMeters: null, bestTotaled: null } };
  /** Kept while the downhill run is selected, so going back to the jumps finds the same one. */
  let lastStage: string | null = null;
  let isStartingOnStages = false;

  const goTo = (selected: string | null) => {
    const isNew = selected !== stages.selected;
    stages = { ...stages, selected };
    if (selected) lastStage = selected;
    showDestination();
    if (isNew) callbacks.onStageChange(selected);
  };
  const board = createStageBoard(
    (id) => {
      goTo(id);
      closeBoard();
      // Enter picked the stage, so Enter again should launch.
      launch.focus({ preventScroll: true });
    },
    () => {
      closeBoard();
      opener?.focus({ preventScroll: true });
    },
  );
  /** Keyboard users return to the button they came from. After a mouse click Enter should launch instead. */
  let opener: HTMLElement | null = null;
  const openBoard = () => {
    opener = root.querySelector<HTMLElement>('button:focus-visible');
    for (const covered of [destinations.root, picker.root]) covered.inert = true;
    board.open({ ...stages, selected: stages.selected ?? lastStage });
  };
  const closeBoard = () => {
    board.close();
    for (const covered of [destinations.root, picker.root]) covered.inert = false;
  };
  const destinations = createDestinations({
    onDownhill: () => goTo(null),
    // Nobody can choose a jump before having seen the choice.
    onStage: () => (lastStage ? goTo(lastStage) : openBoard()),
    onBrowse: () => openBoard(),
  });

  // ---- car picker, keys, launch
  const picker = createVehiclePicker<VehicleModelId>([CARS, RIDES], (modelId) => {
    if (modelId === config.modelId) return;
    drafts.set(config.modelId, config);
    change({ ...(drafts.get(modelId) ?? stockConfig(modelId)), airControl: config.airControl });
  });
  const destinationName = new LiveText();
  const launch = h(
    'button',
    { type: 'button', class: 'act act-primary launch' },
    h('span', { class: 'launch-text' }, h('b', {}, 'Launch'), h('span', {}, destinationName.node)),
    h('kbd', {}, 'Enter'),
  );
  launch.addEventListener('click', () => callbacks.onLaunch({ ...config }));

  function showDestination(): void {
    destinations.show({ ...stages });
    destinationName.set(findStage(stages.selected)?.name ?? DOWNHILL_NAME);
  }

  const roadKeys = ROAD_KEYS.map((hint) => ({ hint, item: keyHint(hint) }));
  const airKeys = h('ul', { class: 'keys', 'aria-label': 'Controls in the air' });
  let shownAirKeys: AirControl | null = null;

  const dock = h('section', { class: 'paper dock', 'aria-label': 'Choose a car' }, picker.root);
  const foot = h(
    'section',
    { class: 'paper dock-foot', 'aria-label': 'Launch' },
    h('div', { class: 'key-lines' }, h('ul', { class: 'keys', 'aria-label': 'Controls' }, ...roadKeys.map(({ item }) => item)), airKeys),
    launch,
  );

  function render(): void {
    const spec = specOf(config.modelId);
    const limits = limitsOf(config.modelId);
    picker.set(config.modelId);
    const active = matchPreset(config);
    for (const [id, button] of presetButtons) button.setAttribute('aria-pressed', String(id === active));
    showCustom();
    for (const [key, slider] of sliders) slider.update(config[key], spec.stock[key], limits[key]);

    const mods = config.mods ?? {};
    modsPage.update(mods, !isRide(config.modelId));
    const count = Object.keys(mods).length;
    fittedCount.set(count > 0 ? String(count) : '');
    for (const { hint, item } of roadKeys) if (hint.needsBottle) item.hidden = mods.nitrous === undefined;

    airChoice.update(config.airControl);
    if (config.airControl !== shownAirKeys) {
      shownAirKeys = config.airControl;
      const { lead, hints } = AIR_KEYS[config.airControl];
      airKeys.replaceChildren(h('li', {}, lead), ...hints.map(keyHint));
    }

    const now = estimateHandling(config);
    const stock = estimateHandling(spec.stock);
    for (const [id, { bar, score }] of meters) {
      placeBar(bar, now[id], stock[id]);
      score.set((now[id] * 10).toFixed(1));
    }
  }

  const root = h('div', { class: 'screen garage' }, sheet, destinations.root, dock, board.root, foot);
  return {
    root,
    show(next, choice) {
      config = { ...next };
      stages = choice;
      if (choice.selected) lastStage = choice.selected;
      render();
      showDestination();
      closeBoard();
      if (isStartingOnStages) openBoard();
      isStartingOnStages = false;
    },
    startOnStages() {
      isStartingOnStages = true;
    },
    carArea() {
      const all = root.getBoundingClientRect();
      const left = sheet.getBoundingClientRect().right / all.width;
      // Stacked on narrow screens: the car has the page to itself.
      if (!(left < 0.9)) return { left: 0, top: 0, right: 1, bottom: 1 };
      const top = destinations.root.getBoundingClientRect().bottom / all.height;
      return { left, top, right: 1, bottom: dock.getBoundingClientRect().top / all.height };
    },
  };
}
