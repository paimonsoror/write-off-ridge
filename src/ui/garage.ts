import { resolveVehicle } from '../mods/index.ts';
import { AIR_CONTROLS } from '../shared/contract.ts';
import type { AirControl, CarArea, ModSlot, StageChoice, TunableKey, UiCallbacks, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { isRide, isRoller, LINEUP, reachOf, specOf, stockConfig } from '../shared/vehicle-catalog.ts';
import { ROLLER_CATALOG } from '../shared/roller-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { createAdjusterCard } from './adjuster-card.ts';
import { BUILDS, matchBuild, withPart } from './builds.ts';
import type { Build } from './builds.ts';
import { choices, words } from './buttons.ts';
import { createDestination } from './destination.ts';
import { h, LiveText, svg } from './dom.ts';
import { createDrivingKeys } from './driving-keys.ts';
import { partyOf } from './grade.ts';
import { createPartsWall } from './parts-wall.ts';
import type { Part } from './parts-wall.ts';
import { partPicture } from './pictures.ts';
import { createRoster } from './roster.ts';
import { createSetupStrip } from './setup-strip.ts';
import { createStageBoard } from './stage-board.ts';
import { AIR_MODES, effectNote, matchPreset, presetConfig, PRESETS, presetsFor, settingName } from './tuning.ts';
import type { PresetId } from './tuning.ts';

export interface Garage {
  readonly root: HTMLElement;
  show(config: VehicleConfig, stages: StageChoice): void;
  /** Open on the stages the next time the garage is shown. */
  startOnStages(): void;
  carArea(): CarArea;
}

type Page = 'setup' | 'mods';

/** What the pointer or the keyboard is on. */
type Pointed = { at: TunableKey } | { at: ModSlot; part: Part };

/** Where the roof of whatever is parked comes to, down the space left for it, and how tall its name is. */
const ROOF = 0.29;
const NAME_TALL = 0.115;
/** The garage camera's lens: this many screen heights to a metre, one metre away. */
const LENS = 1.18;
/** From the middle of a machine's body to the top of its rider's head, less the body. */
const RIDER_M = 0.95;
/** The game stands closer to small machines by these much, and further from anything longer than this. */
const CLOSER = { ride: 0.62, roller: 0.72 };
const LONGEST_M = 5.4;
/** Card and paper, and no colour of its own: the car is the bright thing. */
const NAME_COLOR = '#fffaf0';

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

function papers(modelId: VehicleModelId): string {
  const spec = specOf(modelId);
  if (isRoller(modelId)) {
    const { riderName, passenger, topSpeedKmh } = ROLLER_CATALOG[modelId];
    return `${passenger === 'runs' ? 'Run by' : 'Occupied by'} ${riderName}. ${topSpeedKmh}\u00a0km/h`;
  }
  const figures = `${spec.enginePowerKw}\u00a0kW, ${spec.topSpeedKmh}\u00a0km/h`;
  return isRide(modelId) ? `Ridden by ${partyOf(modelId).rider}. ${figures}` : `${figures}, ${driveLayout(spec)}`;
}

/** From the middle of the body up to whatever would hide the name. Only long things do: a giant cone may stand in front of it. */
function findTop(config: VehicleConfig): number {
  const { modelId } = config;
  const spec = specOf(modelId);
  const { halfExtents, trailer } = spec;
  const longLoads = resolveVehicle(config).parts.filter((part) => part.halfExtents.z * 2 > reachOf(spec).length / 6);
  return Math.max(
    halfExtents.y + (isRide(modelId) ? RIDER_M : 0),
    trailer ? trailer.hitch.y - trailer.pin.y + trailer.halfExtents.y : 0,
    ...longLoads.map((part) => part.position.y + part.halfExtents.y),
  );
}

/** The garage: the car in front of its own name, small things at the edges, and one quiet row to change it with. */
export function createGarage(callbacks: UiCallbacks): Garage {
  let config: VehicleConfig = stockConfig(LINEUP[0]!);
  let page: Page = 'setup';
  let carTop = 0;
  /** Edits made to each car this session, so browsing the line-up doesn't throw a setup away. */
  const drafts = new Map<VehicleModelId, VehicleConfig>();
  const change = (next: VehicleConfig): void => {
    config = next;
    render();
    callbacks.onConfigChange({ ...config });
  };

  // ---- the pen, from the card to the part of the car that is being talked about
  const card = createAdjusterCard();
  let pointed: Pointed | null = null;
  let isDrawing = false;
  const line = [svg('path', { class: 'pointer-paper' }), svg('path')];
  const pen = svg('svg', { class: 'pointer', 'aria-hidden': 'true' }, ...line);
  const draw = (): void => {
    isDrawing = pointed !== null && root.isConnected && board.root.hidden !== false;
    pen.toggleAttribute('hidden', !isDrawing);
    if (!isDrawing) return;
    const { x, y } = callbacks.locateOnCar(SPOTS[pointed!.at]);
    const [tx, ty] = [x * root.clientWidth, y * root.clientHeight];
    const box = card.root.getBoundingClientRect();
    const [fx, fy] = [box.right, box.top + box.height * 0.22];
    const r = root.clientWidth / 110;
    const n = (value: number): string => value.toFixed(1);
    const d =
      `M${n(fx)} ${n(fy)}Q${n(fx + (tx - fx) * 0.55)} ${n(fy - r)} ${n(tx - r * 0.75)} ${n(ty - r * 0.75)}` +
      `a${n(r)} ${n(r * 0.86)} -12 1 1 -3 3`;
    for (const path of line) path.setAttribute('d', d);
    requestAnimationFrame(draw);
  };
  const point = (next: Pointed | null): void => {
    pointed = next;
    describe();
    if (pointed && !isDrawing) draw();
  };

  // ---- the car
  /** The way it flies was the last thing changed, so the card is about that. */
  let isAboutAir = false;
  const roster = createRoster((modelId) => {
    if (modelId === config.modelId) return;
    drafts.set(config.modelId, config);
    isAboutAir = false;
    change({ ...(drafts.get(modelId) ?? stockConfig(modelId)), airControl: config.airControl });
    announce();
  });
  const keys = createDrivingKeys();
  const top = h('div', { class: 'top' }, roster.root, keys.root);

  // ---- where to
  let stages: StageChoice = { selected: null, records: {}, downhill: { lengthMeters: 0, bestMeters: null, bestTotaled: null } };
  let isStartingOnStages = false;
  const goTo = (selected: string | null): void => {
    const isNew = selected !== stages.selected;
    stages = { ...stages, selected };
    destination.show(stages);
    if (isNew) callbacks.onStageChange(selected);
  };
  const cover = (isCovered: boolean): void => {
    for (const covered of [top, splash, deck]) covered.inert = isCovered;
  };
  /** Keyboard users return to the button they came from. After a mouse click Enter should launch instead. */
  let isByKeyboard = false;
  const openBoard = (): void => {
    isByKeyboard = destination.root.matches(':focus-visible');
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
      if (isByKeyboard) destination.root.focus({ preventScroll: true });
    },
  );
  const destination = createDestination(openBoard);
  const launch = h('button', { type: 'button', class: 'big-sign launch' }, h('strong', {}, 'Launch!'), h('kbd', {}, 'Enter'));
  launch.addEventListener('click', () => {
    callbacks.onLaunch({ ...config });
  });

  const splash = h('div', { class: 'splash' }, card.root, h('div', { class: 'go' }, destination.root, launch));

  // ---- the row of choices
  const fitted = new LiveText();
  const tabs = words<Page>('tab', [{ id: 'setup', label: 'Setup' }, { id: 'mods', label: 'Mods' }]);
  tabs[1]!.el.append(h('small', {}, fitted.node));
  const pages = choices(h('div', { class: 'tabs' }, ...tabs.map(({ el }) => el)), 'Page', tabs, (id) => {
    page = id;
    pointed = null;
    render();
    announce();
  });
  const picksOf = <Id>(label: string, items: readonly { id: Id; label: string }[], onPick: (id: Id) => void, lead?: string) => {
    const picks = words('pick', items);
    return { picks, ...choices(h('div', { class: 'picks' }, ...(lead ? [h('span', {}, lead)] : []), ...picks.map(({ el }) => el)), label, picks, onPick) };
  };
  const presets = picksOf<PresetId>('Setup presets', PRESETS, (id) => change({ ...presetConfig(id, config.modelId), airControl: config.airControl, mods: config.mods }));
  const builds = picksOf<Build>('Complete builds', BUILDS.map((build) => ({ id: build, label: build.label })), ({ mods }) => change({ ...config, mods }));
  const air = picksOf<AirControl>('In the air', AIR_CONTROLS.map((id) => ({ id, label: AIR_MODES[id].label })), (airControl) => {
    isAboutAir = true;
    change({ ...config, airControl });
  }, 'In the air');

  // ---- what can be changed
  const setup = createSetupStrip({
    onInput: (key, value) => change({ ...config, [key]: value }),
    onPoint: (key) => point(key && { at: key }),
  });
  const parts = createPartsWall({
    onFit: (slot, id) => change({ ...config, mods: withPart(config.mods, slot, id) }),
    onPoint: (slot, part) => point(slot && part ? { at: slot, part } : null),
  });
  const deck = h('div', { class: 'deck' }, h('div', { class: 'tab-row' }, pages.root, presets.root, builds.root, air.root), setup.root, parts.root);

  function describe(): void {
    const { modelId, airControl } = config;
    if (pointed) isAboutAir = false;
    if (pointed && 'part' in pointed) {
      const { at, part } = pointed;
      card.showPart(partPicture(at, part.id));
      card.say(part.name, part.gist);
    } else if (pointed) {
      const { at } = pointed;
      card.drawSetting(at, config);
      card.say(settingName(at, modelId), effectNote(at, config[at], specOf(modelId).stock[at], modelId));
    } else {
      card.clearPicture();
      if (isAboutAir && page === 'setup') card.say('In the air', AIR_MODES[airControl].note);
      else card.say(specOf(modelId).style, specOf(modelId).blurb, papers(modelId));
    }
  }

  function render(): void {
    const { modelId, mods = {} } = config;
    const isMods = page === 'mods';
    carTop = findTop(config);
    roster.set(modelId);
    card.update(config);

    setup.root.hidden = presets.root.hidden = air.root.hidden = isMods;
    parts.root.hidden = !isMods;
    builds.root.hidden = !isMods || isRide(modelId) || isRoller(modelId);
    for (const [i, { label, gist }] of presetsFor(modelId).entries()) {
      const { el } = presets.picks[i]!;
      el.textContent = label;
      el.title = gist;
    }
    pages.mark(page);
    presets.mark(matchPreset(config));
    builds.mark(matchBuild(mods));
    air.mark(config.airControl);
    fitted.set(String(Object.keys(mods).length || ''));
    keys.setNitrous(mods.nitrous !== undefined);
    if (isMods) parts.update(config);
    else setup.update(config);
    describe();
  }

  /** Where the page leaves the car alone, as fractions of the screen. Only measured when the layout has changed. */
  let measured = { key: '', top: 0, bottom: 1 };
  function span(): typeof measured {
    const key = `${innerWidth} ${innerHeight} ${page} ${specOf(config.modelId).group}`;
    if (key !== measured.key && root.isConnected) measured = { key, top: splash.offsetTop / root.offsetHeight, bottom: deck.offsetTop / root.offsetHeight };
    return measured;
  }

  /** Puts the name of the car up behind it. */
  function announce(): void {
    if (!root.isConnected) return;
    const { top: from, bottom } = span();
    const room = bottom - from;
    callbacks.onHeadline({
      text: specOf(config.modelId).name.toUpperCase(),
      color: NAME_COLOR,
      // Its feet are just behind the roof.
      area: { left: 0.33, right: 0.67, top: from + room * (ROOF - NAME_TALL * 0.86), bottom: from + room * (ROOF + NAME_TALL * 0.14) },
    });
  }

  const root = h('div', { class: 'screen page garage' }, top, pen, splash, deck, board.root);
  new ResizeObserver(announce).observe(root);

  return {
    root,
    show(next, choice) {
      config = { ...next };
      stages = choice;
      isAboutAir = false;
      pointed = null;
      render();
      destination.show(stages);
      keys.greet();
      closeBoard();
      if (isStartingOnStages) openBoard();
      isStartingOnStages = false;
      announce();
    },
    startOnStages() {
      isStartingOnStages = true;
    },
    carArea() {
      const { top: from, bottom } = span();
      const room = bottom - from;
      const { modelId, rideHeight, mods = {} } = config;
      const spec = specOf(modelId);
      const aspect = innerWidth / innerHeight;
      const { length } = reachOf(spec);
      const scale = isRoller(modelId) ? CLOSER.roller : isRide(modelId) ? CLOSER.ride : Math.max(1, length / LONGEST_M);
      const lift = isRoller(modelId) ? 0 : rideHeight + (mods.suspension === 'stilts' ? 0.5 : 0) + (mods.tires === 'balloons' ? 0.35 : 0);
      const above = carTop;
      const tall = above + spec.halfExtents.y + lift;
      const metresAway = LENS * Math.max(length / (0.47 * aspect), tall / (room * 0.54));
      const middle = from + room * ROOF + (above * LENS) / metresAway;
      return { left: 0.18, right: 0.82, top: middle - 0.1, bottom: middle + 0.1, distance: metresAway / scale, height: 1 };
    },
  };
}
