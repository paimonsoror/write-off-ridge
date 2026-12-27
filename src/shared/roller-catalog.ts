import type { Pose, Quat, TunableKey, Vec3, VehicleConfig } from './contract.ts';

/** Machines that are nothing but a wheel, with somebody inside. They have no right way up. */
export type RollerModelId = 'hamster_wheel' | 'hamster_ball' | 'giant_tire';

export interface RollerSpec {
  modelId: RollerModelId;
  name: string;
  /** What to call it in a sentence. */
  noun: string;
  style: string;
  blurb: string;
  /** Who is in it, by name and at a glance. */
  riderName: string;
  rider: string;
  /** Metres. A ball is as wide as it is high. */
  radius: number;
  width: number;
  /** Everything together, with whoever is inside. */
  massKg: number;
  /**
   * How the passenger goes along. `runs`: stays at the bottom and runs, as long as their legs keep up.
   * `turns`: wedged in, and goes round with it.
   */
  passenger: 'runs' | 'turns';
  /** Flat out on level road. */
  topSpeedKmh: number;
}

export const ROLLER_CATALOG: Readonly<Record<RollerModelId, RollerSpec>> = {
  hamster_wheel: {
    modelId: 'hamster_wheel',
    name: 'Rat Race',
    noun: 'wheel',
    style: 'Hamster wheel, office size',
    blurb: 'Runs on one employee. Stopping was never in the job description.',
    riderName: 'Colin from Accounts',
    rider: 'Office worker in shirt, tie and lanyard, still holding a full cup of coffee',
    radius: 1.15,
    width: 0.95,
    massKg: 190,
    passenger: 'runs',
    topSpeedKmh: 150,
  },
  hamster_ball: {
    modelId: 'hamster_ball',
    name: 'Crystal Ball',
    noun: 'ball',
    style: 'Hamster ball, hamster included',
    blurb: 'No brakes, no corners, no right way up. The hamster saw it coming.',
    riderName: 'Professor Nibbles',
    rider: 'A very large hamster with a very blank look',
    radius: 1.05,
    width: 2.1,
    massKg: 150,
    passenger: 'runs',
    topSpeedKmh: 170,
  },
  giant_tire: {
    modelId: 'giant_tire',
    name: 'Big Spare',
    noun: 'tire',
    style: 'Dump truck tire, occupied',
    blurb: 'The rest of the truck never turned up.',
    riderName: 'Walt Rounds',
    rider: 'Mechanic in overalls, folded into the hole with knees by the ears',
    radius: 1.1,
    width: 0.8,
    massKg: 420,
    passenger: 'turns',
    topSpeedKmh: 185,
  },
};

/** The same settings as any vehicle's; only `ROLLER_SLIDERS` make a difference. */
export type RollerConfig = Omit<VehicleConfig, 'modelId'> & { modelId: RollerModelId };

/** Weight, bounce, grip and strength. There is no suspension, no ground clearance and nowhere to put a wing. */
export const ROLLER_SLIDERS = ['massKg', 'crashBounce', 'tireGrip', 'chassisDurability'] as const satisfies readonly TunableKey[];

export const ROLLER_LIMITS: Readonly<Record<RollerModelId, Readonly<Record<(typeof ROLLER_SLIDERS)[number], readonly [min: number, max: number]>>>> = {
  hamster_wheel: { massKg: [120, 340], crashBounce: [0, 1], tireGrip: [0.5, 3], chassisDurability: [0.5, 2] },
  hamster_ball: { massKg: [80, 320], crashBounce: [0, 1], tireGrip: [0.5, 3], chassisDurability: [0.5, 2] },
  giant_tire: { massKg: [250, 900], crashBounce: [0, 1], tireGrip: [0.5, 3], chassisDurability: [0.5, 2] },
};

/** What the other settings are, for as long as every config has them. */
export const ROLLER_UNUSED = { suspensionStiffness: 40, suspensionDamping: 8, rideHeight: 0.25, downforce: 0 };

const stock = (modelId: RollerModelId, tireGrip: number, crashBounce: number): RollerConfig => ({
  modelId, massKg: ROLLER_CATALOG[modelId].massKg, tireGrip, crashBounce, chassisDurability: 1, airControl: 'assist', ...ROLLER_UNUSED,
});
export const ROLLER_STOCK: Readonly<Record<RollerModelId, RollerConfig>> = {
  hamster_wheel: stock('hamster_wheel', 1.6, 0.4),
  hamster_ball: stock('hamster_ball', 1, 0.6),
  giant_tire: stock('giant_tire', 1.9, 0.6),
};

/** How a roller moves, for whoever draws or films it. */
export interface RollerMotion {
  /** The shell as it is, spin and all. Its axle is its local X. */
  shell: Pose;
  /** The shell without its spin: level with its lean, facing the way it goes. The camera and a running passenger hold on to this. */
  carriage: { position: Vec3; rotation: Quat };
  /** Radians the shell has turned about its axle since the start; forward is positive. For a ball, along the way it goes. */
  roll: number;
  /** Radians per second of the same. */
  spin: number;
  /** Radians from the bottom, forward is positive. A runner who brakes too hard is carried up the back and over the top. */
  passengerAngle: number;
  /** `running`, thrown about inside, wedged in, or out on the road. */
  passenger: 'running' | 'tumbling' | 'wedged' | 'out';
  /** 0 upright and rolling, 1 flat on its side like a dropped coin. Always 0 for a ball. */
  toppled01: number;
  /** Where whoever was inside is now, once `passenger` is `out`. */
  outside?: Pose;
  counts?: RollerCounts;
}

/** Running totals since the start, for whoever keeps score. Ordinary rolling adds nothing to any of them. */
export interface RollerCounts {
  /** Turns of the shell wound up (or braked away) in the air: those it would have made anyway don't count. */
  windups: number;
  /** m/s that the last wound-up touchdown turned into speed. */
  lastKick: number;
  /** Times the runner went over the top, and how many of those by hanging on. */
  loops: number;
  ownLoops: number;
  /** Turns end over end: the axle going round like a baton. */
  cartwheels: number;
  /** Turns of the wobble on the way down, like a dropped coin. */
  wobbles: number;
  /** Touchdowns after at least 0.28 s in the air. */
  bounces: number;
  /** Times it fell flat, and times it got up again. */
  topples: number;
  recoveries: number;
}
