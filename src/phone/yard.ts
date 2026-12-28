import { MOD_SLOTS } from '../shared/contract.ts';
import type { CarArea, ModLoadout, StageChoice, UiCallbacks, VehicleConfig } from '../shared/contract.ts';
import type { RollerModelId } from '../shared/roller-catalog.ts';
import { LINEUP, isRide, isRoller, limitsOf, specOf, stockConfig } from '../shared/vehicle-catalog.ts';
import { leaderText } from '../ui/board-words.ts';
import { BUILDS, matchBuild } from '../ui/builds.ts';
import { h } from '../ui/dom.ts';
import { partPicture, picture, portrait, poster, shortName } from '../ui/pictures.ts';
import { boardAt, findPlace, PLACES } from '../ui/places.ts';
import { refusalFor } from '../ui/refusals.ts';
import { NO_PARTS, rollerParts } from '../ui/roller-parts.ts';
import { TUNABLES, matchPreset, presetConfig, presetsFor, settingName, tunablesFor } from '../ui/tuning.ts';
import { choice, choices, tap } from './controls.ts';
import { isBoxy, pageShape } from './shape.ts';

export interface Yard {
  readonly root: HTMLElement;
  show(config: VehicleConfig, stages: StageChoice): void;
  /** Somewhere else was picked. */
  goingTo(placeId: string | null): void;
  /** The page has another size. */
  fit(): void;
  carArea(): CarArea;
}

type Drawer = 'machine' | 'setup' | 'parts' | 'by-hand';

const NAME_COLOR = '#fffaf0';
const NAME_AREA = { left: 0.3, right: 0.7, top: 0.1, bottom: 0.32 } as const;

/** The machine, where it goes, and Launch. Everything there is to change waits in a drawer. */
export function createYard(callbacks: UiCallbacks, onPlaces: () => void): Yard {
  const root = h('section', { class: 'yard' });
  let config: VehicleConfig = stockConfig('86_coupe');
  let stages: StageChoice | null = null;
  let placeId: string | null = null;
  let drawer: Drawer | null = null;
  let sliderAt = 0;

  const change = (next: VehicleConfig): void => {
    config = next;
    draw();
  };
  const step = (by: number): void => {
    const at = LINEUP.indexOf(config.modelId);
    change(stockConfig(LINEUP[(at + by + LINEUP.length) % LINEUP.length]!));
  };
  const open = (next: Drawer | null): void => {
    drawer = next;
    draw();
  };

  const machines = (): HTMLElement =>
    choices('Machine', ...LINEUP.map((id) => choice(id === config.modelId, () => change(stockConfig(id)), picture(portrait(id)), shortName(id))));

  const setups = (): HTMLElement => {
    const current = matchPreset(config);
    return choices(
      'Setup',
      ...presetsFor(config.modelId).map(({ id, label, gist }) => choice(id === current, () => change({ ...presetConfig(id, config.modelId), mods: config.mods ?? {} }), label, h('small', {}, gist))),
      choice(current === null, () => open('by-hand'), 'By hand', h('small', {}, current ? 'One thing at a time' : 'Yours, as it stands')),
    );
  };

  const kits = (): HTMLElement => {
    const current = matchBuild(config.mods);
    return choices(
      'Parts',
      ...BUILDS.map((build) => choice(build === current, () => change({ ...config, mods: build.mods }), picture(kitPicture(build.mods)), build.label)),
    );
  };

  /** Not things to pick: nothing fits on a wheel. */
  const contents = (modelId: RollerModelId): HTMLElement =>
    h('div', { class: 'contents' }, h('p', {}, NO_PARTS), h('dl', { class: 'row' }, ...rollerParts(modelId).map(({ place, part }) => h('div', {}, h('dt', {}, place), h('dd', {}, part)))));

  /** Nor on anything with a saddle, and there is a letter about it. */
  const refusal = (): HTMLElement => {
    const { stamp, reason } = refusalFor(config.modelId);
    return h('div', { class: 'refusal' }, h('strong', {}, stamp), h('p', {}, reason));
  };

  const parts = (): HTMLElement => {
    const { modelId } = config;
    return isRoller(modelId) ? contents(modelId) : isRide(modelId) ? refusal() : kits();
  };

  /** One slider, as wide as the screen, and a button to the next. */
  const byHand = (): HTMLElement => {
    const keys = tunablesFor(config.modelId);
    const key = keys[sliderAt % keys.length]!;
    const { unit, format } = TUNABLES[key];
    const label = settingName(key, config.modelId);
    const { min, max, step: size } = limitsOf(config.modelId)[key];
    const reading = (): string => `${format(config[key])} ${unit}`;
    const value = h('output', {}, reading());
    const input = h('input', { type: 'range', min, max, step: size, value: config[key], 'aria-label': label });
    input.addEventListener('input', () => {
      config = { ...config, [key]: Number(input.value) };
      value.textContent = reading();
      callbacks.onConfigChange(config);
    });
    const next = tap('quiet', () => {
      sliderAt = (sliderAt + 1) % keys.length;
      draw();
    }, `${label} ›`);
    return h('div', { class: 'by-hand' }, next, input, value);
  };

  const DRAWERS: Readonly<Record<Drawer, () => HTMLElement>> = { machine: machines, setup: setups, parts, 'by-hand': byHand };

  function drawDrawer(shown: Drawer): HTMLElement {
    const tab = (id: Drawer, label: string): HTMLButtonElement => {
      const el = tap('', () => open(id), label);
      if (id === shown || (id === 'setup' && shown === 'by-hand')) el.setAttribute('aria-current', 'true');
      return el;
    };
    return h(
      'div',
      { class: 'drawer', 'data-id': shown },
      h('nav', {}, tab('machine', 'Vehicle'), tab('setup', 'Setup'), tab('parts', 'Parts'), tap('done', () => open(null), 'Done')),
      DRAWERS[shown](),
    );
  }

  function draw(): void {
    const place = findPlace(placeId);
    const { name, style } = specOf(config.modelId);
    const best = stages && place.best(stages);
    const where = tap('where card', onPlaces, picture(poster(placeId)), h('span', {}, place.name, h('small', {}, (stages && leaderText(boardAt(stages, placeId))) ?? best?.text ?? `Next stop, one of ${PLACES.length}`)));
    where.setAttribute('aria-label', `Where to? ${place.name}`);
    const tag = h('div', { class: 'tag card' }, ...(drawer ? [name] : []), h('small', {}, style));

    const scrolled = root.querySelector<HTMLElement>('.drawer')?.dataset['id'] === drawer ? root.querySelector('.row')?.scrollLeft : undefined;
    if (drawer) root.replaceChildren(where, tag, drawDrawer(drawer));
    else {
      const [back, on] = [tap('arrow prev', () => step(-1), '‹'), tap('arrow next', () => step(1), '›')];
      back.setAttribute('aria-label', 'Previous machine');
      on.setAttribute('aria-label', 'Next machine');
      root.replaceChildren(where, tag, back, on, tap('quiet change', () => open('machine'), 'Vehicle & parts'), tap('loud go', () => callbacks.onLaunch(config), 'Launch'));
    }
    const row = root.querySelector('.row');
    if (row && scrolled !== undefined) row.scrollLeft = scrolled;
    else row?.querySelector('[aria-checked="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    letter();
    // Also moves the camera to whatever the drawer leaves free.
    callbacks.onConfigChange(config);
  }

  /** The name stands behind the machine, unless the drawer takes that room. */
  function letter(): void {
    callbacks.onHeadline(drawer ? null : { text: specOf(config.modelId).name, color: NAME_COLOR, area: NAME_AREA });
  }

  return {
    root,
    show(next, where) {
      config = { ...next };
      stages = where;
      placeId = where.selected;
      drawer = null;
      draw();
    },
    goingTo(id) {
      placeId = id;
      draw();
    },
    fit: letter,
    carArea() {
      const isBox = isBoxy(pageShape());
      if (drawer) return { left: 0.1, top: 0.02, right: 0.9, bottom: 0.6, distance: isBox ? 12 : 10.4, height: 1.5 };
      // A wheel is taller than anything else that small, and its name stands behind it.
      return { left: 0.1, top: isRoller(config.modelId) ? 0.2 : 0.1, right: 0.9, bottom: 0.98, distance: isBox ? 9 : isRoller(config.modelId) ? 7.6 : 6.6, height: 1.4 };
    },
  };
}

/** A kit is known by the first thing in it. */
function kitPicture(mods: ModLoadout): string {
  const slot = MOD_SLOTS.find((each) => mods[each]) ?? 'tires';
  return partPicture(slot, mods[slot] ?? null);
}
