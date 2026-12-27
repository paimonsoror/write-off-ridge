import { CONFIG_LIMITS } from '../shared/contract.ts';
import type { AirControl, RideModelId, TunableKey, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { resolveVehicle, runningLoads } from '../mods/index.ts';
import { RIDE_CATALOG } from '../shared/ride-catalog.ts';
import { ROLLER_CATALOG, ROLLER_SLIDERS } from '../shared/roller-catalog.ts';
import type { RollerModelId } from '../shared/roller-catalog.ts';
import { isRide, isRoller, limitsOf, stockConfig } from '../shared/vehicle-catalog.ts';
import { group } from './format.ts';

export type PresetId = 'stock' | 'stiff_track' | 'bouncy_baja' | 'tumbleweed';

export interface Preset {
  id: PresetId;
  label: string;
  gist: string;
}

export const PRESETS: readonly Preset[] = [
  { id: 'stock', label: 'Stock', gist: 'As it was sold' },
  { id: 'stiff_track', label: 'Stiff Track', gist: 'Low, flat, no nonsense' },
  { id: 'bouncy_baja', label: 'Bouncy Baja', gist: 'Soft, tall, forgiving' },
  { id: 'tumbleweed', label: 'Tumbleweed', gist: 'Trips over its own shadow' },
];

/** Without springs, ride height or wings those would all be the same, so rollers have their own under the same ids. */
const ROLLER_PRESETS: readonly Preset[] = [
  { id: 'stock', label: 'Stock', gist: 'As it was found' },
  { id: 'stiff_track', label: 'Wrecking Ball', gist: 'Heavy. Things move out of its way' },
  { id: 'bouncy_baja', label: 'Chewing Gum', gist: 'Sticks to every bend' },
  { id: 'tumbleweed', label: 'Rubber Ball', gist: 'Light, and it never stays down' },
];

export const presetsFor = (modelId: VehicleModelId): readonly Preset[] => (isRoller(modelId) ? ROLLER_PRESETS : PRESETS);

type PresetKey = Exclude<TunableKey, 'massKg'>;
type PresetTune = Record<PresetKey, number>;

const TUNES: Readonly<Record<Exclude<PresetId, 'stock'>, PresetTune>> = {
  stiff_track: {
    suspensionStiffness: 80,
    suspensionDamping: 13,
    rideHeight: 0.14,
    tireGrip: 2.2,
    downforce: 300,
    chassisDurability: 1,
    crashBounce: 0.2,
  },
  bouncy_baja: {
    suspensionStiffness: 24,
    suspensionDamping: 5,
    rideHeight: 0.55,
    tireGrip: 1.3,
    downforce: 20,
    chassisDurability: 1.5,
    crashBounce: 0.6,
  },
  // Everything that makes a car trip, tip and keep going, on purpose.
  tumbleweed: {
    suspensionStiffness: 16,
    suspensionDamping: 1.5,
    rideHeight: 0.8,
    tireGrip: 2.6,
    downforce: 0,
    chassisDurability: 1.6,
    crashBounce: 1,
  },
};

/** The same three ideas for rides, whose ranges all differ: how far along each slider to go, 0..1. */
const RIDE_TUNES: Readonly<Record<keyof typeof TUNES, Readonly<PresetTune>>> = {
  stiff_track: { suspensionStiffness: 0.75, suspensionDamping: 0.65, rideHeight: 0.05, tireGrip: 0.65, downforce: 1, chassisDurability: 0.35, crashBounce: 0.2 },
  bouncy_baja: { suspensionStiffness: 0.2, suspensionDamping: 0.25, rideHeight: 0.6, tireGrip: 0.35, downforce: 0, chassisDurability: 0.65, crashBounce: 0.6 },
  tumbleweed: { suspensionStiffness: 0.1, suspensionDamping: 0.05, rideHeight: 0.9, tireGrip: 0.85, downforce: 0, chassisDurability: 0.7, crashBounce: 1 },
};

/** How far along each of a roller's four sliders to go. */
const ROLLER_TUNES: Readonly<Record<keyof typeof TUNES, Readonly<Record<(typeof ROLLER_SLIDERS)[number], number>>>> = {
  stiff_track: { massKg: 0.9, crashBounce: 0.1, tireGrip: 0.45, chassisDurability: 0.85 },
  bouncy_baja: { massKg: 0.4, crashBounce: 0.25, tireGrip: 1, chassisDurability: 0.4 },
  tumbleweed: { massKg: 0.05, crashBounce: 1, tireGrip: 0.35, chassisDurability: 0.55 },
};

/** One tune fits all cars, except where a slider stops short of it: a semi doesn't go down to 0.14 m. */
function carTune(id: keyof typeof TUNES, modelId: VehicleModelId): PresetTune {
  const limits = limitsOf(modelId);
  const values = Object.entries(TUNES[id]) as [PresetKey, number][];
  return Object.fromEntries(values.map(([key, value]) => [key, Math.min(limits[key].max, Math.max(limits[key].min, value))])) as PresetTune;
}

/** Settings from how far along its slider each of them is. */
function along<Key extends TunableKey>(shares: Readonly<Record<Key, number>>, modelId: RideModelId | RollerModelId): Record<Key, number> {
  const limits = limitsOf(modelId);
  return Object.fromEntries(
    (Object.entries(shares) as [Key, number][]).map(([key, share]) => {
      const { min, max, step } = limits[key];
      return [key, Number((min + Math.round(((max - min) * share) / step) * step).toFixed(3))];
    }),
  ) as Record<Key, number>;
}

/**
 * A preset uses the vehicle's own factory weight, except for rollers, so editing any slider at all makes it custom.
 * `airControl` comes back as the factory choice; callers keep the player's own.
 */
export function presetConfig(id: PresetId, modelId: VehicleModelId): VehicleConfig {
  const stock = stockConfig(modelId);
  if (id === 'stock') return stock;
  if (isRoller(modelId)) return { ...stock, ...along(ROLLER_TUNES[id], modelId) };
  return { ...stock, ...(isRide(modelId) ? along(RIDE_TUNES[id], modelId) : carTune(id, modelId)) };
}

export const TUNABLE_KEYS = Object.keys(CONFIG_LIMITS) as TunableKey[];

/** The settings that do anything for this vehicle, in the order of their sliders. */
export const tunablesFor = (modelId: VehicleModelId): readonly TunableKey[] => (isRoller(modelId) ? ROLLER_SLIDERS : TUNABLE_KEYS);

/** Smallest change any vehicle's slider can make, with a margin for float noise. */
const NUDGE: Readonly<Record<TunableKey, number>> = {
  massKg: 2,
  suspensionStiffness: 0.2,
  suspensionDamping: 0.05,
  rideHeight: 0.005,
  tireGrip: 0.02,
  downforce: 1,
  chassisDurability: 0.02,
  crashBounce: 0.02,
};

/** -1, 0 or +1: which way `value` sits from `reference`, ignoring float noise. */
export function direction(key: TunableKey, value: number, reference: number): -1 | 0 | 1 {
  const gap = value - reference;
  if (Math.abs(gap) < NUDGE[key]) return 0;
  return gap > 0 ? 1 : -1;
}

/** How far along its slider a setting is, 0..1, whatever the vehicle. */
export function sliderShare(config: VehicleConfig, key: TunableKey): number {
  const { min, max } = limitsOf(config.modelId)[key];
  return (config[key] - min) / (max - min);
}

export function matchPreset(config: VehicleConfig): PresetId | null {
  for (const { id } of PRESETS) {
    const target = presetConfig(id, config.modelId);
    if (tunablesFor(config.modelId).every((key) => direction(key, config[key], target[key]) === 0)) return id;
  }
  return null;
}

export interface Tunable {
  label: string;
  unit: string;
  format(value: number): string;
  notes: { higher: string; stock: string; lower: string };
}

const whole = (value: number) => String(Math.round(value));
const tenth = (value: number) => String(Math.round(value * 10) / 10);

/**
 * Units match what the physics does with each number: springs are close to 1 kN/m per unit, downforce
 * close to 1 kg per unit at 110 km/h. Damping and grip are settings rather than measurements.
 * Notes give the gain first, then the cost, for the direction the slider has moved.
 */
export const TUNABLES: Readonly<Record<TunableKey, Tunable>> = {
  massKg: {
    label: 'Weight',
    unit: 'kg',
    format: (value) => group(Math.round(value)),
    notes: {
      higher: 'Plows through props, but slower to stop and hits harder.',
      stock: 'Factory weight. More plows through, less stops sooner.',
      lower: 'Quicker to start and stop, but props knock it off line.',
    },
  },
  suspensionStiffness: {
    label: 'Spring stiffness',
    unit: 'kN/m',
    format: tenth,
    notes: {
      higher: 'Flatter and harder to bottom out, but skips over washboard.',
      stock: 'Factory springs. Stiffer stays flat, softer soaks up bumps.',
      lower: 'Soaks up bumps, but wallows and bottoms out sooner.',
    },
  },
  suspensionDamping: {
    label: 'Damping',
    unit: 'clicks',
    format: tenth,
    notes: {
      higher: 'Settles sooner, but passes harsh hits into the chassis.',
      stock: 'Factory dampers. More settles sooner, less rides softer.',
      lower: 'Gentler on sharp hits, but bounces for longer after them.',
    },
  },
  rideHeight: {
    label: 'Ride height',
    unit: 'cm',
    format: (value) => whole(value * 100),
    notes: {
      higher: 'Clears more bumps, but top-heavy and easier to roll.',
      stock: 'Factory height. Higher clears bumps, lower corners flat.',
      lower: 'Flatter in corners, but scrapes its belly more.',
    },
  },
  tireGrip: {
    label: 'Tire grip',
    unit: '×',
    format: (value) => value.toFixed(2),
    notes: {
      higher: 'Sharper turns and stops, but scrubs speed and rolls easier.',
      stock: 'Factory tires. Grippier turns harder, slicker slides.',
      lower: 'Slides before it rolls, but slower to turn and stop.',
    },
  },
  downforce: {
    label: 'Downforce',
    unit: 'kg',
    format: whole,
    notes: {
      higher: 'Sticks to the road better, but slower with shorter jumps.',
      stock: 'Factory aero. More sticks to the road, less flies further.',
      lower: 'Flies further and runs faster, but floats more at speed.',
    },
  },
  chassisDurability: {
    label: 'Chassis strength',
    unit: '×',
    format: (value) => value.toFixed(2),
    notes: {
      higher: 'Hits cost less, but the plating adds weight and drag.',
      stock: 'Factory shell. Plating makes hits cost less but adds weight.',
      lower: 'Lighter and quicker, but every hit costs more.',
    },
  },
  crashBounce: {
    label: 'Crash bounce',
    unit: '%',
    format: (value) => whole(value * 100),
    notes: {
      higher: 'Each hit costs less, but a bad landing becomes a long tumble.',
      stock: 'Factory crumple zones. More tumbles further, less stops dead.',
      lower: 'Stops sooner after a crash, but every hit hurts more.',
    },
  },
};

/** What a setting does to something that is all wheel. */
const ROLLER_NOTES: Readonly<Partial<Record<TunableKey, Tunable['notes']>>> = {
  massKg: {
    higher: 'Rolls right through things, but slow to get going and to stop.',
    stock: 'Weighed with whoever is inside. More rolls through things.',
    lower: 'Off like a shot and stops sooner, but gets knocked about.',
  },
  tireGrip: {
    higher: 'Takes tighter bends, but trips when it lands sideways.',
    stock: 'As much as it came with. More corners tighter, less slides.',
    lower: 'Lands sideways without tripping, but bends take all the road.',
  },
  chassisDurability: {
    higher: 'Hits cost less. The passenger has not been reinforced.',
    stock: 'As strong as it looks. More makes every hit cost less.',
    lower: 'Every hit costs more. Mind the curb.',
  },
  crashBounce: {
    higher: 'Comes down, goes up again. Each hit costs less, too.',
    stock: 'Bounces a bit. More goes on for longer, less stays put.',
    lower: 'Stays where it lands, but every hit hurts more.',
  },
};

export function effectNote(key: TunableKey, value: number, stock: number, modelId?: VehicleModelId): string {
  const notes = (modelId && isRoller(modelId) && ROLLER_NOTES[key]) || TUNABLES[key].notes;
  const moved = direction(key, value, stock);
  return moved === 0 ? notes.stock : moved > 0 ? notes.higher : notes.lower;
}

/** A ball has no tires and no chassis. */
const ROLLER_NAMES: Readonly<Partial<Record<TunableKey, string>>> = { tireGrip: 'Grip', chassisDurability: 'Strength' };

/** What a setting is called on this vehicle. */
export const settingName = (key: TunableKey, modelId: VehicleModelId): string => (isRoller(modelId) && ROLLER_NAMES[key]) || TUNABLES[key].label;

/** How the car behaves off the ground. A driving preference, so presets and car changes leave it alone. */
export const AIR_MODES: Readonly<Record<AirControl, { label: string; note: string }>> = {
  assist: { label: 'Self-leveling', note: 'Evens itself out in the air. Hold Space to do tricks.' },
  manual: { label: 'Manual', note: 'No help. Your keys pitch and roll it, faster with Space.' },
  off: { label: 'Hands off', note: 'Flies however it left the ramp. No control until it lands.' },
};

export type HandlingId = 'grip' | 'stability' | 'toughness' | 'pace' | 'jump' | 'carnage';

export const HANDLING_LABELS: Readonly<Record<HandlingId, string>> = {
  grip: 'Grip',
  pace: 'Pace',
  stability: 'Stability',
  jump: 'Jump distance',
  toughness: 'Toughness',
  carnage: 'Carnage',
};

/** Half a car's worth of stance, metres, for something that balances. */
const BALANCED_STANCE = 0.5;
/** Somebody to throw makes any crash a bigger show. */
const RIDER_CARNAGE = 0.06;
/** A kick scooter with a heavy rider. */
const SLOWEST_W_PER_KG = 20;

const unit = (value: number) => Math.min(1, Math.max(0, value));
const between = (value: number, low: number, high: number) => unit((value - low) / (high - low));

/** How each of them keeps its balance, holds the road and takes a knock before anybody has touched a setting. */
const ROLLER_NATURE: Readonly<Record<RollerModelId, Readonly<Pick<Record<HandlingId, number>, 'grip' | 'stability' | 'toughness'>>>> = {
  hamster_wheel: { grip: 0.62, stability: 0.42, toughness: 0.36 },
  // It can't fall over: there is no side for it to lie on.
  hamster_ball: { grip: 0.32, stability: 0.8, toughness: 0.44 },
  giant_tire: { grip: 0.42, stability: 0.3, toughness: 0.66 },
};

/** The same for a wheel with somebody inside: all of it is about how it rolls and what a knock does. */
function estimateRolling(config: VehicleConfig, modelId: RollerModelId): Record<HandlingId, number> {
  const stock = stockConfig(modelId);
  const nature = ROLLER_NATURE[modelId];
  const more = (key: TunableKey): number => config[key] - stock[key];
  const heavier = Math.log2(config.massKg / stock.massKg);
  const pace = unit(between(ROLLER_CATALOG[modelId].topSpeedKmh, 60, 260) - 0.16 * heavier - 0.03 * more('chassisDurability'));
  const stability = unit(nature.stability + 0.1 * heavier - 0.08 * more('tireGrip') - 0.25 * more('crashBounce'));
  return {
    grip: unit(nature.grip + 0.17 * more('tireGrip')),
    pace,
    stability,
    jump: unit(0.2 + 0.55 * pace + 0.25 * config.crashBounce),
    toughness: unit(nature.toughness + 0.24 * more('chassisDurability') + 0.18 * more('crashBounce') - 0.05 * heavier),
    carnage: unit(RIDER_CARNAGE + 0.2 + 0.56 * config.crashBounce + 0.2 * (1 - stability) - 0.05 * heavier),
  };
}

/**
 * Rough 0..1 estimates for comparing setups before a run. They follow the same trade-offs as the
 * physics (weight, roll-over geometry, aero) but are not measured from it.
 */
export function estimateHandling(config: VehicleConfig): Record<HandlingId, number> {
  if (isRoller(config.modelId)) return estimateRolling(config, config.modelId);
  const vehicle = resolveVehicle(config);
  const { spec, config: car, nitrous } = vehicle;
  const { drag, armor } = runningLoads(vehicle, 0);
  const { modelId } = config;
  const limits = limitsOf(modelId);
  const aero = car.downforce / limits.downforce.max;
  const plating = between(car.chassisDurability, 0.5, 2);
  const tires = between(car.tireGrip * vehicle.tires.grip.asphalt, 0.5, 3);
  const mass = car.massKg * (1 + 0.12 * plating);
  const guard = 1 - (armor.front + armor.wheels + armor.left) / 3;
  const shove = nitrous ? (nitrous.thrust / mass) * 0.02 : 0;

  // Half the track over the centre-of-mass height: how hard the car is to tip over.
  const comHeight = car.rideHeight + spec.halfExtents.y + spec.centerOfMass.y;
  // Two wheels in line have no track to speak of: the rider's balance stands in for it.
  const rider = isRide(modelId) ? RIDER_CARNAGE : 0;
  const isBalanced = isRide(modelId) && RIDE_CATALOG[modelId].wheelCount === 2;
  const stance = isBalanced ? BALANCED_STANCE : spec.trackWidth / 2;
  const tipResistance = between(stance / comHeight, 0.55, 2.3) * (0.7 + 0.3 * vehicle.rollSupport);
  const wattsPerKg = (spec.enginePowerKw * 1000) / mass;
  const pace = unit(Math.log(wattsPerKg / SLOWEST_W_PER_KG) / Math.log(600 / SLOWEST_W_PER_KG) - 0.12 * aero - 0.25 * drag + shove);

  const stability = unit(0.6 * tipResistance + 0.2 * between(car.suspensionDamping, limits.suspensionDamping.min, limits.suspensionDamping.max * 0.7) + 0.2 * aero);
  return {
    grip: unit(0.05 + 0.75 * tires + 0.2 * aero),
    stability,
    toughness: unit(
      0.05 +
        0.65 * plating +
        0.15 * between(car.rideHeight, 0.1, 0.6) +
        0.15 * car.crashBounce +
        0.4 * guard -
        0.1 * between(mass, 1500, 3200),
    ),
    pace,
    jump: unit(0.25 + 0.5 * pace + 0.25 * (1 - aero) - 0.25 * aero + 0.6 * shove),
    // How big a show a bad landing makes: energy kept through each hit, how easily it starts to roll,
    // and what there is to come off or go up.
    carnage: unit(rider + (1 - rider) * (0.62 * car.crashBounce + 0.38 * (1 - stability)) + 0.012 * vehicle.parts.length + 0.012 * (nitrous?.blastSpeed ?? 0)),
  };
}
