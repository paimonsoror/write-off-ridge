import { CONFIG_LIMITS } from '../shared/contract.ts';
import type { AirControl, TunableKey, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { resolveVehicle, runningLoads } from '../mods/index.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { group } from './format.ts';

export type PresetId = 'stock' | 'stiff_track' | 'bouncy_baja' | 'tumbleweed';

export const PRESETS: readonly { id: PresetId; label: string }[] = [
  { id: 'stock', label: 'Stock' },
  { id: 'stiff_track', label: 'Stiff Track' },
  { id: 'bouncy_baja', label: 'Bouncy Baja' },
  { id: 'tumbleweed', label: 'Tumbleweed' },
];

type PresetTune = Omit<VehicleConfig, 'modelId' | 'massKg' | 'airControl'>;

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

/**
 * Every preset uses the car's own factory weight, so editing any slider at all makes it custom.
 * `airControl` comes back as the factory choice; callers keep the player's own.
 */
export function presetConfig(id: PresetId, modelId: VehicleModelId): VehicleConfig {
  const stock = stockConfig(modelId);
  return id === 'stock' ? stock : { ...stock, ...TUNES[id] };
}

export const TUNABLE_KEYS = Object.keys(CONFIG_LIMITS) as TunableKey[];

/** -1, 0 or +1: which way `value` sits from `reference`, ignoring float noise. */
export function direction(key: TunableKey, value: number, reference: number): -1 | 0 | 1 {
  const gap = value - reference;
  if (Math.abs(gap) < CONFIG_LIMITS[key].step / 2) return 0;
  return gap > 0 ? 1 : -1;
}

export function matchPreset(config: VehicleConfig): PresetId | null {
  for (const { id } of PRESETS) {
    const target = presetConfig(id, config.modelId);
    if (TUNABLE_KEYS.every((key) => direction(key, config[key], target[key]) === 0)) return id;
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
    format: whole,
    notes: {
      higher: 'Flatter and harder to bottom out, but skips over washboard.',
      stock: 'Factory springs. Stiffer stays flat, softer soaks up bumps.',
      lower: 'Soaks up bumps, but wallows and bottoms out sooner.',
    },
  },
  suspensionDamping: {
    label: 'Damping',
    unit: 'clicks',
    format: (value) => String(Math.round(value * 10) / 10),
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

export function effectNote(key: TunableKey, value: number, stock: number): string {
  const { notes } = TUNABLES[key];
  const moved = direction(key, value, stock);
  return moved === 0 ? notes.stock : moved > 0 ? notes.higher : notes.lower;
}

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

const unit = (value: number) => Math.min(1, Math.max(0, value));
const between = (value: number, low: number, high: number) => unit((value - low) / (high - low));

/**
 * Rough 0..1 estimates for comparing setups before a run. They follow the same trade-offs as the
 * physics (weight, roll-over geometry, aero) but are not measured from it.
 */
export function estimateHandling(config: VehicleConfig): Record<HandlingId, number> {
  const vehicle = resolveVehicle(config);
  const { spec, config: car, nitrous } = vehicle;
  const { drag, armor } = runningLoads(vehicle, 0);
  const aero = car.downforce / CONFIG_LIMITS.downforce.max;
  const plating = between(car.chassisDurability, 0.5, 2);
  const tires = between(car.tireGrip * vehicle.tires.grip.asphalt, 0.5, 3);
  const mass = car.massKg * (1 + 0.12 * plating);
  const guard = 1 - (armor.front + armor.wheels + armor.left) / 3;
  const shove = nitrous ? (nitrous.thrust / mass) * 0.02 : 0;

  // Half the track over the centre-of-mass height: how hard the car is to tip over.
  const comHeight = car.rideHeight + spec.halfExtents.y + spec.centerOfMass.y;
  const tipResistance = between(spec.trackWidth / 2 / comHeight, 0.55, 2.3) * (0.7 + 0.3 * vehicle.rollSupport);
  const wattsPerKg = (spec.enginePowerKw * 1000) / mass;
  const pace = unit(Math.log(wattsPerKg / 45) / Math.log(600 / 45) - 0.12 * aero - 0.25 * drag + shove);

  const stability = unit(0.6 * tipResistance + 0.2 * between(car.suspensionDamping, 1, 14) + 0.2 * aero);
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
    carnage: unit(0.62 * car.crashBounce + 0.38 * (1 - stability) + 0.012 * vehicle.parts.length + 0.012 * (nitrous?.blastSpeed ?? 0)),
  };
}
