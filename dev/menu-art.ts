/**
 * Cut-outs for the menus, drawn from the game's own models: every vehicle and every part.
 *   ?set=vehicles|plans|parts|stages   a contact sheet; &only=name,name &scale=0.5
 */
import * as THREE from 'three';
import type { Mood } from '../src/look/film/moods.ts';
import { MODS, resolveVehicle } from '../src/mods/index.ts';
import type { ModLoadout, ModSlot, VehicleModelId } from '../src/shared/contract.ts';
import { isRide, isRoller, LINEUP, stockConfig } from '../src/shared/vehicle-catalog.ts';
import { COURSES } from '../src/track/index.ts';
import { isCrashTest } from '../src/crash/index.ts';
import { Studio } from './key-art-stage.ts';
import type { CameraPlan, CarPlan, Fit, ShotPlan, Triple } from './key-art-stage.ts';
import { canvasOf } from './key-art-strokes.ts';

const studio = new Studio(document.getElementById('gl')!);
/** Straight road, and how far it runs downhill there, in degrees. */
const ANCHOR = 200;
const ROAD_SLOPE = 5.5;

interface Portrait {
  plan: ShotPlan;
  width: number;
  height: number;
  /** Keep only this much of the picture, from the left. */
  keep?: number;
  /** No empty paper around it. */
  isTight?: boolean;
}

const FRONT_LEFT: Triple = [-0.62, 0.24, 0.78];
/** Further round to the side: whoever is in a wheel sits behind its rim. */
const INTO_WHEEL: Triple = [0.8, 0.2, 0.56];

function vehicle(model: VehicleModelId, mods?: ModLoadout, from: Triple = isRoller(model) ? INTO_WHEEL : FRONT_LEFT, only?: readonly string[], more: Fit = {}): ShotPlan {
  const isStraight = only || more.close || isRide(model) || isRoller(model);
  return {
    anchor: ANCHOR,
    cars: [{ model, mods, at: [0, 0, 0], turn: [0, 0, 0], steer: isStraight ? 0 : 14, grounded: true, lead: 0.1, ride: isRoller(model) ? 0 : undefined }],
    camera: { from, to: [0, 0, 0], fov: 24 },
    sun: [-0.35, 0.8, 0.5],
    fit: { only, ...more },
  };
}

/** Pieces a mod adds to a car, by mesh name. */
function pieces(model: VehicleModelId, slot: ModSlot, id: string): string[] {
  const fitted = resolveVehicle({ ...stockConfig(model), mods: { [slot]: id } });
  return fitted.parts.filter((part) => part.slot === slot).map((part) => part.id);
}

/** On pale paper: cool light for a car that only carries the part or gets written on, and enough of it for black rubber. */
const COOL: Partial<Mood> = { sunlight: [0xa4c4ec, 4.2], exposure: 0.42 };
const BRIGHT: Partial<Mood> = { exposure: 1.05 };

function part(slot: ModSlot, id: string | null): ShotPlan {
  const mods: ModLoadout = id ? { [slot]: id } : {};
  const own = (model: VehicleModelId): string[] => pieces(model, slot, id!);
  /** The part in its own colours on a grey car, seen from close by. */
  const onCar = (from: Triple, to: Triple, metres: number, stress = ['wheels', ...(id ? own('muscle_gt') : [])]): ShotPlan => ({ ...vehicle('muscle_gt', mods, from, undefined, { stress, close: { to, metres } }), mood: COOL });
  switch (slot) {
    case 'tires':
      return { ...vehicle('86_coupe', mods, [-0.8, 0.14, 0.6], ['wheels']), mood: BRIGHT };
    case 'suspension':
      // The same spot every time: only the body goes up and down.
      return onCar([-1, 0.02, 0.42], [-0.7, 0.78, 1.05], 1.72, ['wheels', 'struts', 'drop-frame']);
    case 'body':
      return onCar([-0.62, 0.16, 0.76], [-0.35, 0.58, 1.75], 1.75);
    case 'aero':
      if (!id) return onCar([-0.6, 0.3, -0.75], [-0.1, 0.72, -1.7], 1.7);
      // On its own it is a strip of tin.
      if (id === 'ducktail') return onCar([-0.62, 0.5, -0.7], [-0.05, 0.86, -1.95], 1.35);
      return vehicle('86_coupe', mods, [-0.6, 0.3, -0.75], own('86_coupe'));
    case 'exhaust':
      if (!id) return onCar([-0.45, 0.1, -0.9], [-0.3, 0.42, -2.2], 1.1);
      // One of the two, almost from its end: from the side it is a line.
      if (id === 'side_pipes') return vehicle('muscle_gt', mods, [-0.4, 0.22, -0.89], own('muscle_gt').slice(0, 1));
      return vehicle('muscle_gt', mods, id === 'stacks' ? [-1, 0.12, -0.32] : [-0.75, 0.35, -0.65], own('muscle_gt'));
    case 'nitrous':
      if (!id) return onCar([-0.7, 0.35, -0.6], [0, 0.8, -0.9], 2);
      return vehicle('86_coupe', mods, [-0.8, 0.3, -0.6], own('86_coupe'));
  }
}

type Evening = readonly [high: number, middle: number, low: number];

/** One poster per place: who is in trouble there, seen from where they are about to land. */
interface Poster {
  /** Metres down a course. Jumps are measured from their own lip. */
  anchor?: number;
  car: CarPlan;
  camera: CameraPlan;
  /** Every jump has an evening in its own colour: overhead, halfway, and where the sun is going. Courses keep the sky they have, because the weather is the news. */
  sky?: Evening;
  /** Changes to the air of a course: from the road the weather may hide what a poster has to show. */
  mood?: Partial<Mood>;
  sun?: Triple;
  shadows?: number;
  loose?: number;
}

/** Metres right, up and forward of the lip. */
const POSTERS: Record<string, Poster> = {
  downhill: {
    anchor: 2508,
    car: {
      model: '86_coupe', mods: { suspension: 'lift' }, at: [0.3, 3.2, 17], turn: [-30, 24, 24], velocity: [0, 0, 12], droop: 0.12, lead: 0.7,
      hits: [{ ago: 0.6, zone: 'front', points: 16, at: [-0.4, 0, -1] }, { ago: 0.4, zone: 'roof', points: 8, at: [-0.2, 1, 0] }],
      lost: [[1, 0.35]],
    },
    camera: { from: [1.7, 1.5, 23.6], to: [-0.5, 2.7, 14], fov: 58, roll: 5 },
    shadows: 40,
  },
  cold_shoulder: {
    anchor: 1108,
    car: { model: 'ice_cream_truck', at: [0.1, 2.5, 30.4], turn: [-11, 18, 13], velocity: [0, 1, 26], droop: 0.08, lead: 0.6 },
    camera: { from: [2.5, 0.8, 38.6], to: [-0.6, 3.3, 26], fov: 52, roll: 4 },
    // With the front of the slide right across the road.
    shadows: 70, loose: 4.44,
  },
  // Gone round backwards, over a family that has right of way.
  rainbows_end: {
    anchor: 1352,
    car: { model: 'school_bus', at: [-1.2, 3.5, 12], turn: [-14, 150, 18], velocity: [0, 1, 20], droop: 0.1, lead: 0.6 },
    camera: { from: [4.4, 1.2, -7], to: [0.1, 2.7, 9], fov: 43, roll: -4 },
    shadows: 70,
  },
  // Prom night, by river. The face it came out of looks on.
  monsoon_gorge: {
    anchor: 2110,
    car: { model: 'stretch_limo', at: [-0.3, 2.5, 28], turn: [9, 212, -9], velocity: [0, 0, 24], droop: 0.12, lead: 0.6 },
    camera: { from: [3.6, 2.7, 43], to: [-0.6, 2.8, 24], fov: 48, roll: 4 },
    // From this side a black car has a bright flank.
    sun: [-0.4, 0.55, 0.75],
    shadows: 70, loose: 4,
  },
  // Three pairs of headlights. One of them is a car.
  pea_soup_pass: {
    anchor: 1916,
    car: { model: 'family_suv', at: [1.7, 2.4, 8], turn: [-7, 168, 13], velocity: [0, 1, 20], droop: 0.1, lead: 0.6 },
    camera: { from: [-0.6, 1.3, -24], to: [-2.2, 1.8, 6], fov: 18, roll: -3 },
    shadows: 50,
    mood: { haze: { toSun: [0xa2aea6, 1], away: [0x95a39e, 0.95], density: 0.012, thins: 400 }, saturation: 1.3 },
  },
  // Over the hole where the bridge was, going the way the wind is going.
  gale_force: {
    anchor: 1370,
    car: { model: 'motorhome', at: [1.4, 4.5, 18], turn: [8, 62, -22], velocity: [4, 0, 20], droop: 0.14, lead: 0.6 },
    camera: { from: [-3, 1, 33], to: [0.9, 3.9, 15], fov: 50, roll: 5 },
    shadows: 70, loose: 6,
  },
  // Answering a call, a little early. The sign has just been hit and is letting go.
  lightning_alley: {
    anchor: 880,
    car: { model: 'fire_engine', at: [4.6, 3, -52], turn: [10, 130, -10], velocity: [0, 1, 22], droop: 0.12, lead: 0.6 },
    camera: { from: [-3, 1.2, -73], to: [2.8, 13, -15], fov: 38, roll: -3 },
    shadows: 80, loose: 1.92,
  },
  // On purpose.
  fair_wear: {
    anchor: 200,
    car: {
      model: '86_coupe', at: [0.5, 3.5, 8.2], turn: [-22, 34, -52], velocity: [0, 0, 12], droop: 0.12, lead: 0.6,
      hits: [{ ago: 0.6, zone: 'front', points: 16, at: [0.4, 0, -1] }, { ago: 0.4, zone: 'roof', points: 8, at: [-0.2, 1, 0] }],
      lost: [[1, 0.35]],
    },
    camera: { from: [-1.5, 1.1, 14.6], to: [0.4, 3, 3], fov: 56, roll: -5 },
    shadows: 60,
  },
  forty_cars: {
    car: { model: 'muscle_gt', at: [0.1, -5.4, 45], turn: [-16, 14, 16], velocity: [0, -4, 26], droop: 0.12, lead: 0.6 },
    camera: { from: [1.5, -10.6, 54.4], to: [0.1, -7.5, 41], fov: 64, roll: 5 },
    sky: [0xf7a21e, 0xffcb30, 0xfff2bc],
  },
  twenty_containers: {
    car: { model: 'hyper_halo', at: [0, 5, 88.6], turn: [-20, -16, -14], velocity: [0, -3, 30], droop: 0.1, boost: true, lead: 0.6 },
    camera: { from: [-1.5, 1.6, 98], to: [0, 2.2, 84], fov: 66, roll: -5 },
    sky: [0x9c1f3e, 0xef4a3a, 0xffc48c],
  },
  low_tide: {
    car: { model: 'micro_van', mods: { aero: 'picnic_table', tires: 'balloons' }, at: [0, -21.6, 64], turn: [-22, 18, 10], velocity: [0, -14, 24], droop: 0.14, lead: 0.6 },
    camera: { from: [1.7, -27, 74], to: [0, -23.6, 60], fov: 66, roll: 4 },
    sky: [0x0b7c96, 0x36c2be, 0xf2f3c4],
  },
  fourteen_buses: {
    car: { model: 'sport_bike', at: [0, -31.8, 63], turn: [-14, -20, -16], velocity: [0, -12, 24], lead: 0.6 },
    camera: { from: [-0.7, -35.4, 68.4], to: [0, -33, 58], fov: 68, roll: -4 },
    sky: [0x2f4cb4, 0x5a7be0, 0xffc08e],
  },
  caravan_park: {
    car: { model: 'moped', at: [0, -9.4, 68.6], turn: [-10, 22, 14], velocity: [0, -9, 20], lead: 0.6 },
    camera: { from: [0.9, -12.4, 74.4], to: [0, -10.8, 64], fov: 66, roll: 5 },
    sky: [0xe071a6, 0xff9ec0, 0xfff0cc],
  },
  broken_bridge: {
    car: { model: 'quad', at: [0, -0.4, 63.6], turn: [-12, -20, -16], velocity: [0, -5, 26], droop: 0.1, lead: 0.6 },
    camera: { from: [-1.1, -4.2, 70.4], to: [0, -2.4, 58], fov: 66, roll: -5 },
    sky: [0x57a4e0, 0xa2d6f6, 0xfff8e2],
  },
  claims_backlog: {
    car: { model: 'tricycle', at: [0, 24.4, 63.4], turn: [-8, 20, 14], velocity: [0, 2, 20], lead: 0.6 },
    camera: { from: [0.8, 25, 69], to: [0, 21.6, 58], fov: 66, roll: 5 },
    sky: [0xc2521a, 0xff8c2c, 0xffe2a0],
  },
  freight_train: {
    car: { model: 'baja_hauler', at: [0, 2.6, 75], turn: [-18, 18, 16], velocity: [0, -5, 28], droop: 0.16, lead: 0.6 },
    camera: { from: [1.7, -2.4, 85], to: [0, 0, 71], fov: 66, roll: 5 },
    sky: [0x4b2c98, 0x9560d6, 0xffb6c6],
  },
};

/** The coast is `downhill` in the menu; the others go by their own names. */
const COURSE_OF = new Map(COURSES.map(({ id }, i) => [i ? id : 'downhill', id]));
const studios = new Map<string, Studio>();

/** That evening as light: a low sun from the right, and shade that takes on the colour of the sky. */
function skyOf([high, middle, low]: Evening): Partial<Mood> {
  const mix = (one: number, other: number, share: number): number => new THREE.Color(one).lerp(new THREE.Color(other), share).getHex();
  return {
    sunlight: [mix(0xffd9a8, low, 0.3), 7.6],
    fill: { above: [mix(0xbccfe9, middle, 0.35), 2.1], sunward: [mix(0xffe2c4, low, 0.5), 1.7], away: [mix(0xb0c2e2, high, 0.4), 1.5], ground: [mix(0xb08a68, low, 0.3), 1.5], cliff: [0xe08a52, 0.6] },
    sky: {
      zenith: [high, 1], middle: [middle, 1.05], low: [low, 1.15], glow: [mix(low, 0xffc27a, 0.4), 1.6],
      cloudLit: [mix(low, 0xffffff, 0.45), 1.8], cloudShade: [mix(middle, high, 0.5), 1.05], land: [mix(middle, 0x3a3f66, 0.5), 0.85], landLit: [mix(middle, low, 0.6), 0.9],
    },
    haze: { toSun: [low, 1.05], away: [mix(middle, low, 0.5), 0.95], density: 1 / 2400, thins: 140 },
    clouds: 1.1,
    cirrus: 0.6,
  };
}

function poster(id: string, scale: number): HTMLCanvasElement {
  const course = COURSE_OF.get(id);
  const isTest = isCrashTest(id);
  // Jumps hang upright, everything else sideways.
  const [width, height] = course || isTest ? [1000 * scale, 700 * scale] : [620 * scale, 1000 * scale];
  const { anchor, car, camera, sky, sun = sky && [0.78, 0.42, 0.46], shadows = 70, loose, mood } = POSTERS[id]!;
  const own = studios.get(id) ?? new Studio(document.getElementById('gl')!, course ? { course } : isTest ? { crash: id } : { stage: id });
  studios.set(id, own);
  const { lipMeters } = own.layout as unknown as { lipMeters: number };
  return own.shoot({ anchor: anchor ?? lipMeters, cars: [car], camera, sun, shadows, loose, lens: course || isTest ? 0 : 0.016, mood: sky ? skyOf(sky) : mood }, width, height);
}

const SETS: Record<string, () => Record<string, Portrait>> = {
  // Something round fills its picture from top to bottom, and all those bars and see-through sides weigh a lot.
  vehicles: () => Object.fromEntries(LINEUP.map((id) => [id, { plan: vehicle(id), width: isRoller(id) ? 320 : 420, height: isRoller(id) ? 200 : 260 }])),
  // Side on, nose to the right, with nothing around it: the damage claim measures from the edges.
  plans: () => Object.fromEntries(LINEUP.map((id) => [id, { plan: { ...vehicle(id, undefined, [1, 0.02, 0], undefined, { stress: [] }), camera: { from: [1, 0.02, 0], to: [0, 0, 0], fov: 6, roll: ROAD_SLOPE }, sun: [0.5, 0.9, 0.35], mood: COOL }, width: 420, height: isRoller(id) ? 200 : 240, isTight: true }])),
  parts: () =>
    Object.fromEntries(
      (['tires', 'suspension', 'aero', 'body', 'exhaust', 'nitrous'] as const).flatMap((slot) =>
        [null, ...MODS.filter((mod) => mod.slot === slot).map((mod) => mod.id)].map((id) => [`${slot}-${id ?? 'factory'}`, { plan: part(slot, id), width: 240, height: 160, keep: id === 'sport' ? 0.5 : 1 }]),
      ),
    ),
};

/** Cuts away the empty paper and fits what is left into the frame. */
function trim(from: HTMLCanvasElement, width: number, height: number, keep = 1, isWhole = false, isTight = false): HTMLCanvasElement {
  if (isWhole) {
    const [out, ctx] = canvasOf(width, height);
    ctx.drawImage(from, 0, 0, width, height);
    return out;
  }
  const { data } = from.getContext('2d')!.getImageData(0, 0, from.width, from.height);
  let [left, top, right, bottom] = [from.width, from.height, 0, 0];
  for (let y = 0; y < from.height; y++)
    for (let x = 0; x < from.width * keep; x++)
      if (data[(y * from.width + x) * 4 + 3]! > 24) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
  const [w, h] = [right - left, bottom - top];
  const scale = Math.min(width / w, height / h);
  const [out, ctx] = isTight ? canvasOf(Math.round(w * scale), Math.round(h * scale)) : canvasOf(width, height);
  ctx.imageSmoothingQuality = 'high';
  if (isTight) {
    // Pale, for writing on.
    ctx.filter = 'saturate(0.55) brightness(1.25)';
    ctx.drawImage(from, left, top, w, h, 0, 0, out.width, out.height);
    return out;
  }
  // Everything stands on the same line.
  ctx.drawImage(from, left, top, w, h, (width - w * scale) / 2, height - h * scale, w * scale, h * scale);
  return out;
}

const cut = ({ plan, width, height, keep, isTight }: Portrait): HTMLCanvasElement => trim(studio.shoot(plan, width * 2, height * 2, 'cars'), width, height, keep, plan.fit?.close !== undefined, isTight);

/** A course only gets its poster once it is on the menu. */
const isOpen = (id: string): boolean => POSTERS[id]!.anchor === undefined || COURSE_OF.has(id) || isCrashTest(id);
const names = (set: string): string[] => (set === 'stages' ? Object.keys(POSTERS).filter(isOpen) : Object.keys(SETS[set]!()));
const shoot = (set: string, name: string, scale = 1): HTMLCanvasElement => (set === 'stages' ? poster(name, scale) : cut(SETS[set]!()[name]!));

Object.assign(window, {
  __names: names,
  __poster: poster,
  __posters: POSTERS,
  __cutout: (set: string, name: string, quality: number) => {
    const url = shoot(set, name).toDataURL('image/webp', quality);
    return url.slice(url.indexOf(',') + 1);
  },
});

const params = new URLSearchParams(location.search);
const set = params.get('set');
if (set) {
  const out = document.getElementById('out')!;
  if (set === 'stages') out.style.setProperty('--cell', '380px');
  for (const name of params.get('only')?.split(',') ?? names(set)) {
    const figure = document.createElement('figure');
    figure.append(shoot(set, name, Number(params.get('scale') ?? 1)), name);
    out.append(figure);
  }
}
Object.assign(window, { __ready: true });
