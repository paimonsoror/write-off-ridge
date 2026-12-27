import { AIR_CONTROLS } from '../shared/contract.ts';
import type { AirControl, CarArea, ModSlot, StageChoice, TunableKey, UiCallbacks, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { isRide, LINEUP, specOf, stockConfig } from '../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { BUILDS, matchBuild, withPart } from './builds.ts';
import type { Build } from './builds.ts';
import { choices, shout, words } from './comic.ts';
import { h, LiveText, svg } from './dom.ts';
import { createPartsWall } from './parts-wall.ts';
import { letterColor } from './pictures.ts';
import { createRoster } from './roster.ts';
import { createSetupStrip } from './setup-strip.ts';
import { createStageBoard } from './stage-board.ts';
import { createTickets } from './tickets.ts';
import { AIR_MODES, effectNote, estimateHandling, HANDLING_LABELS, matchPreset, presetConfig, PRESETS, TUNABLES } from './tuning.ts';
import type { HandlingId, PresetId } from './tuning.ts';

export interface Garage {
  readonly root: HTMLElement;
  show(config: VehicleConfig, stages: StageChoice): void;
  /** Open on the stages the next time the garage is shown. */
  startOnStages(): void;
  carArea(): CarArea;
}

type Page = 'setup' | 'mods';

/** What each control changes on the car, in fractions of the body: right, up, back. The pen circles it. */
type Spot = readonly [x: number, y: number, z: number];
const SPOTS: Readonly<Record<TunableKey | ModSlot, Spot>> = {
  massKg: [0, 0.4, -0.6],
  suspensionStiffness: [-1, -0.5, -0.62],
  suspensionDamping: [-1, -0.5, 0.62],
  tireGrip: [-1.05, -0.8, -0.62],
  chassisDurability: [-0.6, 0.9, 0.1],
  downforce: [0, 0.5, 0.95],
  rideHeight: [-1, -1, 0],
  crashBounce: [-0.3, -0.3, -1],
  tires: [-1.05, -0.8, 0.62],
  suspension: [-1, -0.7, -0.62],
  aero: [0, 0.6, 0.95],
  body: [-0.4, -0.7, -1],
  exhaust: [-0.6, -0.7, 1],
  nitrous: [0, 1, 0.5],
};

function driveLayout({ frontDriveShare }: VehicleSpec): string {
  if (frontDriveShare === 0) return 'rear-wheel drive';
  return frontDriveShare === 1 ? 'front-wheel drive' : 'all-wheel drive';
}

/** Keys first, then what they do. */
const keyHint = (action: string, ...keys: string[]): HTMLElement => h('li', {}, ...keys.map((key) => h('kbd', {}, key)), ` ${action}`);

/** The line about the car that is picked, then what it says on its papers. */
function createCaption() {
  const blurb = new LiveText();
  const papers = new LiveText();
  return {
    root: h('div', { class: 'caption' }, h('p', {}, blurb.node), h('small', {}, papers.node)),
    update(modelId: VehicleModelId) {
      const spec = specOf(modelId);
      blurb.set(spec.blurb);
      const extra = isRide(modelId) ? [] : [driveLayout(spec)];
      papers.set([spec.style, `${spec.enginePowerKw} kW`, `${spec.topSpeedKmh} km/h`, ...extra].join(', '));
    },
  };
}

/** What the adjuster expects of this setup. Carnage gets the shout. */
function createOutlook() {
  const score = new LiveText();
  const carnage = h('div', { class: 'burst carnage' }, shout(13, 0.68), h('span', {}, HANDLING_LABELS.carnage), h('strong', {}, score.node));
  const rows = (Object.keys(HANDLING_LABELS) as HandlingId[])
    .filter((id) => id !== 'carnage')
    .map((id) => {
      const figure = new LiveText();
      const meter = h('span', { class: 'meter' }, h('i', { class: 'meter-now' }), h('i', { class: 'meter-stock' }));
      return { id, figure, meter, root: h('div', {}, h('dt', {}, HANDLING_LABELS[id]), h('dd', {}, meter, h('b', {}, figure.node))) };
    });
  return {
    root: h('section', { class: 'outlook', 'aria-label': 'Estimated handling' }, carnage, h('dl', {}, ...rows.map(({ root }) => root))),
    update(config: VehicleConfig) {
      const now = estimateHandling(config);
      const stock = estimateHandling(specOf(config.modelId).stock);
      score.set((now.carnage * 10).toFixed(1));
      carnage.style.setProperty('--now', now.carnage.toFixed(3));
      for (const { id, figure, meter } of rows) {
        figure.set((now[id] * 10).toFixed(1));
        meter.style.setProperty('--now', now[id].toFixed(3));
        meter.style.setProperty('--stock', stock[id].toFixed(3));
      }
    },
  };
}

/** The garage as a splash page: the car in front of its own name, and under it the strip where it is changed. */
export function createGarage(callbacks: UiCallbacks): Garage {
  let config: VehicleConfig = stockConfig(LINEUP[0]!);
  let page: Page = 'setup';
  /** Edits made to each car this session, so browsing the line-up doesn't throw a setup away. */
  const drafts = new Map<VehicleModelId, VehicleConfig>();
  const change = (next: VehicleConfig): void => {
    config = next;
    render();
    callbacks.onConfigChange({ ...config });
  };

  // ---- the pen
  let pointed: { at: TunableKey | ModSlot; from: HTMLElement } | null = null;
  /** The setting the note is about: the one in hand, or the last one that was. */
  let topic: TunableKey | null = null;
  let isDrawing = false;
  const line = [svg('path', { class: 'pointer-paper' }), svg('path')];
  const pen = svg('svg', { class: 'pointer', 'aria-hidden': 'true' }, ...line);
  const draw = (): void => {
    isDrawing = pointed !== null && root.isConnected && board.root.hidden !== false;
    pen.toggleAttribute('hidden', !isDrawing);
    if (!isDrawing) return;
    const { x, y } = callbacks.locateOnCar(SPOTS[pointed!.at]);
    const [tx, ty] = [x * root.clientWidth, y * root.clientHeight];
    const box = pointed!.from.getBoundingClientRect();
    const [fx, fy] = [box.left + box.width / 2, note.getBoundingClientRect().top];
    const r = root.clientWidth / 90;
    const side = Math.sign(tx - fx) || 1;
    const n = (value: number): string => value.toFixed(1);
    const d =
      `M${n(fx)} ${n(fy)}Q${n(fx + (tx - fx) * 0.12)} ${n(ty + (fy - ty) * 0.35)} ${n(tx - side * r * 0.75)} ${n(ty + r * 0.75)}` +
      `a${n(r)} ${n(r * 0.86)} -12 1 1 ${side * 3} 3`;
    for (const path of line) path.setAttribute('d', d);
    requestAnimationFrame(draw);
  };
  const point = (at: TunableKey | ModSlot | null, from: HTMLElement | null): void => {
    pointed = at && from ? { at, from } : null;
    if (pointed && !isDrawing) draw();
  };

  // ---- the car
  const roster = createRoster((modelId) => {
    if (modelId === config.modelId) return;
    drafts.set(config.modelId, config);
    topic = null;
    change({ ...(drafts.get(modelId) ?? stockConfig(modelId)), airControl: config.airControl });
    announce();
  });
  const caption = createCaption();
  const outlook = createOutlook();

  // ---- where to
  let stages: StageChoice = { selected: null, records: {}, downhill: { lengthMeters: 0, bestMeters: null, bestTotaled: null } };
  let isStartingOnStages = false;
  const goTo = (selected: string | null): void => {
    const isNew = selected !== stages.selected;
    stages = { ...stages, selected };
    tickets.show(stages);
    if (isNew) callbacks.onStageChange(selected);
  };
  const cover = (isCovered: boolean): void => {
    for (const covered of [roster.root, splash, deck]) covered.inert = isCovered;
  };
  /** Keyboard users return to the button they came from. After a mouse click Enter should launch instead. */
  let isByKeyboard = false;
  const openBoard = (): void => {
    isByKeyboard = tickets.browse.matches(':focus-visible');
    cover(true);
    board.open(stages);
  };
  const closeBoard = (): void => {
    board.close();
    cover(false);
  };
  const board = createStageBoard(
    (id) => {
      goTo(id);
      closeBoard();
      // Enter picked the place, so Enter again should launch.
      launch.focus({ preventScroll: true });
    },
    () => {
      closeBoard();
      if (isByKeyboard) tickets.browse.focus({ preventScroll: true });
    },
  );
  const tickets = createTickets(goTo, openBoard);
  const launch = h('button', { type: 'button', class: 'launch' }, shout(15, 0.78), h('strong', {}, 'Launch!'), h('kbd', {}, 'Enter'));
  launch.addEventListener('click', () => callbacks.onLaunch({ ...config }));

  const splash = h('div', { class: 'splash' }, caption.root, outlook.root, h('div', { class: 'go' }, tickets.root, launch));

  // ---- the row of choices above the strip
  const fitted = new LiveText();
  const tabs = words<Page>('tab', [{ id: 'setup', label: 'Setup' }, { id: 'mods', label: 'Mods' }]);
  tabs[1]!.el.append(h('small', {}, fitted.node));
  const pages = choices(h('div', { class: 'tabs' }, ...tabs.map(({ el }) => el)), 'Page', tabs, (id) => {
    page = id;
    point(null, null);
    render();
    announce();
  });
  const row = <Id>(label: string, items: readonly { id: Id; label: string }[], onPick: (id: Id) => void, lead?: string) => {
    const picks = words('pick', items);
    return choices(h('div', { class: 'picks' }, ...(lead ? [h('span', {}, lead)] : []), ...picks.map(({ el }) => el)), label, picks, onPick);
  };
  const presets = row<PresetId>('Setup presets', PRESETS, (id) => change({ ...presetConfig(id, config.modelId), airControl: config.airControl, mods: config.mods }));
  const builds = row<Build>('Complete builds', BUILDS.map((build) => ({ id: build, label: build.label })), ({ mods }) => change({ ...config, mods }));
  const air = row<AirControl>('In the air', AIR_CONTROLS.map((id) => ({ id, label: AIR_MODES[id].label })), (airControl) => {
    topic = null;
    change({ ...config, airControl });
  }, 'In the air');

  // ---- the strip
  const lead = new LiveText();
  const text = new LiveText();
  const say = (about: string, what: string): void => {
    lead.set(`${about}. `);
    text.set(what);
  };
  const setup = createSetupStrip({
    onInput(key, value) {
      topic = key;
      change({ ...config, [key]: value });
    },
    onPoint(key, from) {
      if (key) topic = key;
      point(key, from);
      describe();
    },
  });
  const parts = createPartsWall({ onFit: (slot, id) => change({ ...config, mods: withPart(config.mods, slot, id) }), onPoint: point, onHint: say });
  const bottleKey = keyHint('nitrous', 'F');
  const note = h(
    'div',
    { class: 'note-bar' },
    h('p', { role: 'status' }, h('b', {}, lead.node), text.node),
    h('ul', { 'aria-label': 'Controls' }, keyHint('drive', 'W', 'A', 'S', 'D'), keyHint('handbrake, tricks', 'Space'), bottleKey, keyHint('camera', 'C'), keyHint('restart', 'R'), keyHint('mute', 'M')),
  );
  const deck = h('div', { class: 'deck' }, h('div', { class: 'tab-row' }, pages.root, presets.root, builds.root, air.root), note, setup.root, parts.root);

  /** The note over the strip. While a part is being looked at, the parts wall writes it. */
  function describe(): void {
    const { modelId, airControl } = config;
    if (page === 'setup') {
      if (topic) say(TUNABLES[topic].label, effectNote(topic, config[topic], specOf(modelId).stock[topic]));
      else say('In the air', AIR_MODES[airControl].note);
    } else if (isRide(modelId)) say('Form 27B', 'Request to modify a vehicle with fewer than four doors.');
    else if (!pointed) say('Mods', 'Pick a part and the car wears it straight away.');
  }

  function render(): void {
    const { modelId, mods = {} } = config;
    const isMods = page === 'mods';
    roster.set(modelId);
    caption.update(modelId);
    outlook.update(config);

    setup.root.hidden = presets.root.hidden = air.root.hidden = isMods;
    parts.root.hidden = !isMods;
    builds.root.hidden = !isMods || isRide(modelId);
    pages.mark(page);
    presets.mark(matchPreset(config));
    builds.mark(matchBuild(mods));
    air.mark(config.airControl);
    fitted.set(String(Object.keys(mods).length || ''));
    bottleKey.hidden = mods.nitrous === undefined;
    if (isMods) parts.update(config);
    else setup.update(config);
    describe();
  }

  /** Where the page leaves the car alone, as fractions of the screen. Only measured when the layout has changed. */
  let measured = { key: '', top: 0, bottom: 1, em: 0.02 };
  function span(): typeof measured {
    const key = `${innerWidth} ${innerHeight} ${page} ${isRide(config.modelId)}`;
    if (key !== measured.key && root.isConnected) {
      const height = root.offsetHeight;
      measured = { key, top: splash.offsetTop / height, bottom: deck.offsetTop / height, em: parseFloat(getComputedStyle(root).fontSize) / height };
    }
    return measured;
  }

  /** Puts the name of the car up behind it. */
  function announce(): void {
    if (!root.isConnected) return;
    const { top, bottom, em } = span();
    callbacks.onHeadline({
      text: specOf(config.modelId).name.toUpperCase(),
      color: letterColor(config.modelId),
      area: { left: 0.012, right: 0.988, top: top + em * 2.3, bottom: Math.min(top + em * 11.8, top + (bottom - top) * 0.52) },
    });
  }

  const root = h('div', { class: 'screen comic garage' }, roster.root, pen, splash, deck, board.root);
  new ResizeObserver(announce).observe(root);

  return {
    root,
    show(next, choice) {
      config = { ...next };
      stages = choice;
      topic = null;
      pointed = null;
      render();
      tickets.show(stages);
      closeBoard();
      if (isStartingOnStages) openBoard();
      isStartingOnStages = false;
      announce();
    },
    startOnStages() {
      isStartingOnStages = true;
    },
    carArea() {
      const { top, bottom } = span();
      const room = bottom - top;
      // Riders sit well above the middle of their machine.
      if (isRide(config.modelId)) return { left: 0.18, right: 0.8, top: top + room * 0.42, bottom: top + room * 0.97, distance: 8.8, height: 1 };
      const { halfExtents } = specOf(config.modelId);
      const { tires, suspension, aero, nitrous } = config.mods ?? {};
      const load = Math.max(aero === 'picnic_table' ? 0.7 : 0, aero === 'track_wing' ? 0.4 : 0, nitrous ? 0.3 : 0);
      const metres = config.rideHeight + halfExtents.y * 2 + (suspension === 'stilts' ? 0.5 : 0) + (tires === 'balloons' ? 0.35 : 0) + load;
      // Long ones already stand further back, which makes them less tall as well.
      const tall = metres / Math.max(1, (halfExtents.z * 2) / 5.4);
      const raise = Math.min(0.36, Math.max(0, tall - 1.6) * 0.2);
      return { left: 0.18, right: 0.8, top: top + room * (0.22 + raise), bottom, distance: 9.4 * Math.max(0.74, tall / 2.8), height: 1 };
    },
  };
}
