import { AIR_CONTROLS, CONFIG_LIMITS } from './contract.ts';
import type { CarModelId, RideModelId, TunableKey, TunableLimit, VehicleConfig, VehicleModelId, Vec3 } from './contract.ts';
import { FLEET_CATALOG } from './fleet-catalog.ts';
import { RIDE_CATALOG, RIDE_ORDER } from './ride-catalog.ts';
import { ROLLER_CATALOG, ROLLER_LIMITS, ROLLER_STOCK } from './roller-catalog.ts';
import type { RollerModelId } from './roller-catalog.ts';

/**
 * Per-model facts shared by physics (collision box, wheel placement, drivetrain), the car
 * meshes (which must fit these dimensions) and the garage (names, stats, stock tune).
 * All names are fictional; silhouettes are generic to their era and body style.
 */
export interface VehicleSpec {
  modelId: VehicleModelId;
  /** Garage tab. */
  group: VehicleGroupId;
  name: string;
  /** What to call it in a sentence. Missing means "car". */
  noun?: string;
  /** Body style, shown under the name. */
  style: string;
  blurb: string;
  /** Collision box around the bodywork, excluding wheels. x = half width, y = half height, z = half length. */
  halfExtents: Vec3;
  /** Height of the bonnet/waistline as a fraction of body height, for the upper-cabin collider. */
  beltline: number;
  wheelRadius: number;
  wheelWidth: number;
  /** Distance between front and rear axles. Wheels sit at z = axleOffset -/+ wheelbase / 2. */
  wheelbase: number;
  /** How far the middle of the wheelbase is behind the middle of the body. Missing means 0. */
  axleOffset?: number;
  /** Distance between left and right wheel centres. Wheels sit at x = -/+ trackWidth / 2. */
  trackWidth: number;
  /** Centre of mass relative to the chassis-box centre, metres. */
  centerOfMass: Vec3;
  enginePowerKw: number;
  topSpeedKmh: number;
  gearCount: number;
  /** Share of drive torque at the front axle: 0 = RWD, 1 = FWD. */
  frontDriveShare: number;
  /** Grip of the rear tires beside the usual. Below 1 the tail steps out, above it pushes on. Missing means 1. */
  rearGrip?: number;
  /** Default paint, sRGB hex. */
  paint: number;
  trailer?: TrailerSpec;
  /** Slider ranges that differ from `CONFIG_LIMITS`. */
  limits?: Readonly<Partial<Record<TunableKey, readonly [min: number, max: number]>>>;
  stock: VehicleConfig;
}

/** A box on wheels behind a tractor. `massKg` in the config is the two together. */
export interface TrailerSpec {
  halfExtents: Vec3;
  /** Where they couple: on the tractor in chassis space, on the trailer in its own. */
  hitch: Vec3;
  pin: Vec3;
  /** Middle of its axles, trailer space. */
  axleZ: number;
  wheelRadius: number;
  wheelWidth: number;
  trackWidth: number;
  centerOfMass: Vec3;
  /** The tractor's part of `massKg`. The rest is trailer and cargo. */
  tractorKg: number;
}

export type VehicleGroupId = 'cars' | 'heavies' | 'rides' | 'rollers';

export const VEHICLE_CATALOG: Readonly<Record<CarModelId, VehicleSpec>> = {
  '86_coupe': {
    modelId: '86_coupe',
    group: 'cars',
    name: 'Kestrel 1600',
    style: '80s boxy coupe',
    blurb: 'Light, honest and easy to place. Folds like a lawn chair.',
    halfExtents: { x: 0.82, y: 0.56, z: 2.08 },
    beltline: 0.56,
    wheelRadius: 0.3,
    wheelWidth: 0.2,
    wheelbase: 2.4,
    trackWidth: 1.42,
    centerOfMass: { x: 0, y: -0.24, z: -0.08 },
    enginePowerKw: 118,
    topSpeedKmh: 205,
    gearCount: 5,
    frontDriveShare: 0,
    paint: 0xf2f0e6,
    stock: {
      modelId: '86_coupe',
      massKg: 980,
      suspensionStiffness: 38,
      suspensionDamping: 7,
      rideHeight: 0.24,
      tireGrip: 1.45,
      downforce: 60,
      chassisDurability: 0.85,
      crashBounce: 0.4,
      airControl: 'assist',
    },
  },
  v12_wedge: {
    modelId: 'v12_wedge',
    group: 'cars',
    name: 'Stiletto V12',
    style: '70s wedge supercar',
    blurb: 'Knee-high and very fast. The nose finds every bump first.',
    halfExtents: { x: 0.98, y: 0.44, z: 2.12 },
    beltline: 0.52,
    wheelRadius: 0.33,
    wheelWidth: 0.3,
    wheelbase: 2.5,
    trackWidth: 1.62,
    centerOfMass: { x: 0, y: -0.2, z: 0.18 },
    enginePowerKw: 335,
    topSpeedKmh: 295,
    gearCount: 5,
    frontDriveShare: 0,
    paint: 0xf5b700,
    stock: {
      modelId: 'v12_wedge',
      massKg: 1490,
      suspensionStiffness: 62,
      suspensionDamping: 10,
      rideHeight: 0.17,
      tireGrip: 1.9,
      downforce: 190,
      chassisDurability: 0.9,
      crashBounce: 0.4,
      airControl: 'assist',
    },
  },
  muscle_gt: {
    modelId: 'muscle_gt',
    group: 'cars',
    name: 'Bulwark 427',
    style: 'Heavy muscle car',
    blurb: 'All torque and front bumper. Shrugs off hits, argues with corners.',
    halfExtents: { x: 0.98, y: 0.58, z: 2.42 },
    beltline: 0.58,
    wheelRadius: 0.35,
    wheelWidth: 0.27,
    wheelbase: 2.78,
    trackWidth: 1.6,
    centerOfMass: { x: 0, y: -0.24, z: -0.16 },
    enginePowerKw: 320,
    topSpeedKmh: 250,
    gearCount: 4,
    frontDriveShare: 0,
    paint: 0xc8281e,
    stock: {
      modelId: 'muscle_gt',
      massKg: 1780,
      suspensionStiffness: 40,
      suspensionDamping: 6.5,
      rideHeight: 0.26,
      tireGrip: 1.4,
      downforce: 70,
      chassisDurability: 1.3,
      crashBounce: 0.35,
      airControl: 'assist',
    },
  },
  hyper_halo: {
    modelId: 'hyper_halo',
    group: 'cars',
    name: 'Halo RS-1',
    style: 'Modern hypercar',
    blurb: 'Glued down and absurdly quick. One wrong ramp costs a fortune.',
    halfExtents: { x: 1.0, y: 0.47, z: 2.28 },
    beltline: 0.54,
    wheelRadius: 0.35,
    wheelWidth: 0.32,
    wheelbase: 2.7,
    trackWidth: 1.68,
    centerOfMass: { x: 0, y: -0.23, z: 0.14 },
    enginePowerKw: 760,
    topSpeedKmh: 350,
    gearCount: 7,
    frontDriveShare: 0.35,
    paint: 0x1f8fff,
    stock: {
      modelId: 'hyper_halo',
      massKg: 1420,
      suspensionStiffness: 74,
      suspensionDamping: 13,
      rideHeight: 0.16,
      tireGrip: 2.35,
      downforce: 340,
      chassisDurability: 0.75,
      crashBounce: 0.45,
      airControl: 'assist',
    },
  },
  baja_hauler: {
    modelId: 'baja_hauler',
    group: 'cars',
    name: 'Dune Hauler',
    style: 'Long-travel desert truck',
    blurb: 'Built to land. Leans like a ferry and stops like one too.',
    halfExtents: { x: 1.0, y: 0.72, z: 2.5 },
    beltline: 0.52,
    wheelRadius: 0.47,
    wheelWidth: 0.34,
    wheelbase: 3.05,
    trackWidth: 1.78,
    centerOfMass: { x: 0, y: -0.36, z: -0.05 },
    enginePowerKw: 340,
    topSpeedKmh: 205,
    gearCount: 5,
    frontDriveShare: 0.4,
    paint: 0xff6a13,
    stock: {
      modelId: 'baja_hauler',
      massKg: 2150,
      suspensionStiffness: 26,
      suspensionDamping: 5.5,
      rideHeight: 0.58,
      tireGrip: 1.35,
      downforce: 20,
      chassisDurability: 1.55,
      crashBounce: 0.5,
      airControl: 'assist',
    },
  },
  micro_van: {
    modelId: 'micro_van',
    group: 'cars',
    name: 'Breadbox 660',
    style: 'Micro delivery van',
    blurb: 'Tall, narrow and slow to start. You are the crumple zone.',
    halfExtents: { x: 0.72, y: 0.82, z: 1.62 },
    beltline: 0.5,
    wheelRadius: 0.27,
    wheelWidth: 0.17,
    wheelbase: 1.95,
    trackWidth: 1.28,
    centerOfMass: { x: 0, y: -0.46, z: -0.06 },
    enginePowerKw: 62,
    topSpeedKmh: 165,
    gearCount: 5,
    frontDriveShare: 0,
    paint: 0x7fd1c0,
    stock: {
      modelId: 'micro_van',
      massKg: 860,
      suspensionStiffness: 32,
      suspensionDamping: 6,
      rideHeight: 0.25,
      tireGrip: 1.3,
      downforce: 10,
      chassisDurability: 0.7,
      crashBounce: 0.6,
      airControl: 'assist',
    },
  },
  family_suv: FLEET_CATALOG.family_suv,
  crew_cab: FLEET_CATALOG.crew_cab,
  semi: FLEET_CATALOG.semi,
  school_bus: FLEET_CATALOG.school_bus,
  motorhome: FLEET_CATALOG.motorhome,
  stretch_limo: FLEET_CATALOG.stretch_limo,
  fire_engine: FLEET_CATALOG.fire_engine,
  ice_cream_truck: FLEET_CATALOG.ice_cream_truck,
};

export const VEHICLE_ORDER: readonly CarModelId[] = [
  '86_coupe',
  'v12_wedge',
  'muscle_gt',
  'hyper_halo',
  'baja_hauler',
  'micro_van',
  'family_suv',
  'crew_cab',
  'semi',
  'school_bus',
  'motorhome',
  'stretch_limo',
  'fire_engine',
  'ice_cream_truck',
];

/** Everything in the garage, in the order it is shown. */
export const LINEUP: readonly VehicleModelId[] = [...VEHICLE_ORDER, ...RIDE_ORDER, 'hamster_wheel', 'hamster_ball', 'giant_tire'];

export const isRoller = (modelId: string): modelId is RollerModelId => Object.hasOwn(ROLLER_CATALOG, modelId);

/** What legs, or gravity's little helper, come to in kW. */
const ROLLER_KW: Readonly<Record<RollerModelId, number>> = { hamster_wheel: 10, hamster_ball: 8, giant_tire: 21 };
const ROLLER_PAINT: Readonly<Record<RollerModelId, number>> = { hamster_wheel: 0xf2b632, hamster_ball: 0xe0337f, giant_tire: 0x2b2b2e };

/** A roller as everything else sees a vehicle: a box, with wheels as big as it is. */
const ROLLER_SPECS = Object.fromEntries(Object.values(ROLLER_CATALOG).map(({ modelId, name, noun, style, blurb, radius, width, topSpeedKmh }): [string, VehicleSpec] => [modelId, {
  modelId, group: 'rollers', name, noun, style, blurb, topSpeedKmh,
  halfExtents: { x: width / 2, y: radius, z: radius }, beltline: 1, wheelRadius: radius, wheelWidth: width, wheelbase: 0, trackWidth: 0,
  centerOfMass: { x: 0, y: 0, z: 0 }, enginePowerKw: ROLLER_KW[modelId], gearCount: 1, frontDriveShare: 0.5, paint: ROLLER_PAINT[modelId],
  limits: ROLLER_LIMITS[modelId], stock: ROLLER_STOCK[modelId],
}]));

export const isRide = (modelId: string): modelId is RideModelId => Object.hasOwn(RIDE_CATALOG, modelId);

/** For ids that come from storage or an address bar. */
export const isVehicle = (id: unknown): id is VehicleModelId => (LINEUP as readonly unknown[]).includes(id);

const ALL = { ...VEHICLE_CATALOG, ...FLEET_CATALOG, ...RIDE_CATALOG, ...ROLLER_SPECS } as unknown as Readonly<Record<string, VehicleSpec>>;

export const specOf = (modelId: VehicleModelId): VehicleSpec => ALL[modelId]!;

/** What to call it in a sentence. */
export const nounOf = (modelId: VehicleModelId): string => specOf(modelId).noun ?? 'car';

export const stockConfig = (modelId: VehicleModelId): VehicleConfig => ({ ...specOf(modelId).stock });

const TUNABLE_KEYS = Object.keys(CONFIG_LIMITS) as TunableKey[];
/** A bike's sliders cover a fraction of a car's range, so they move in smaller steps. */
const RIDE_STEPS: Readonly<Partial<Record<TunableKey, number>>> = { massKg: 5, suspensionStiffness: 0.5, suspensionDamping: 0.1, downforce: 2 };

/** Nobody weighs a bus to the nearest ten kilos. */
const HEAVY_MASS = { from: 5000, step: 50 };

function stepFor(modelId: string, key: TunableKey, max: number): number {
  const { step } = CONFIG_LIMITS[key];
  if (isRide(modelId) || isRoller(modelId)) return RIDE_STEPS[key] ?? step;
  return key === 'massKg' && max > HEAVY_MASS.from ? HEAVY_MASS.step : step;
}

const limitsById = new Map(
  Object.values(ALL).map(({ modelId, limits }) => {
    const own = TUNABLE_KEYS.map((key) => {
      const [min, max] = limits?.[key] ?? [CONFIG_LIMITS[key].min, CONFIG_LIMITS[key].max];
      return [key, { min, max, step: stepFor(modelId, key, max) }] as const;
    });
    return [modelId as string, Object.fromEntries(own) as Record<TunableKey, TunableLimit>];
  }),
);

export const limitsOf = (modelId: VehicleModelId): Readonly<Record<TunableKey, TunableLimit>> => limitsById.get(modelId)!;

/** Inside the vehicle's own slider ranges, with factory values for anything unreadable. */
export function clampConfig(config: VehicleConfig): VehicleConfig {
  const limits = limitsOf(config.modelId);
  const { stock } = specOf(config.modelId);
  const out = { ...config };
  for (const key of TUNABLE_KEYS) {
    const { min, max } = limits[key];
    const value = Number(out[key]);
    out[key] = Math.min(max, Math.max(min, Number.isFinite(value) ? value : stock[key]));
  }
  if (!AIR_CONTROLS.includes(out.airControl)) out.airControl = 'assist';
  return out;
}

/** Metres from end to end with any trailer straight behind, and how far the middle of that is behind the chassis centre. */
export function reachOf({ halfExtents, trailer }: VehicleSpec): { length: number; middle: number } {
  const tail = trailer ? trailer.hitch.z - trailer.pin.z + trailer.halfExtents.z : halfExtents.z;
  return { length: halfExtents.z + tail, middle: (tail - halfExtents.z) / 2 };
}

/**
 * Hub height in chassis space when the car sits level at its configured ride height.
 * Physics settles here; the garage and mesh code can use it before physics runs.
 */
export function restHubY(spec: VehicleSpec, rideHeight: number): number {
  return -(spec.halfExtents.y + rideHeight) + spec.wheelRadius;
}
