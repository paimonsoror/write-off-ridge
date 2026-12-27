import type { SurfaceKind } from '../../shared/contract.ts';
import type { RollerModelId } from '../../shared/roller-catalog.ts';

/**
 * Every balance number of the rolling machines. SI units unless a name says otherwise. Speeds of the
 * shell are given at its rim, in m/s, so that they compare with the speed over the ground.
 */

/** What a runner's legs can take. */
export interface RunnerTuning {
  /** rad/s^2 along the inside of the shell. Gas pushes them up the front, brakes carry them up the back. */
  gas: number;
  brake: number;
  /** How far up the shell they still keep their feet, rad. Past it they go over the top. */
  footing: number;
  /** m/s: a jolt to the shell's speed that takes their feet away at once. */
  stumble: number;
  /** They are back up once the shell is slower than FROM + PER_SECOND * the seconds they have been over, m/s. */
  upFrom: number;
  upPerSecond: number;
  /** What the controls still do while they are thrown about, 0..1. */
  controlLeft: number;
}

export interface RollerTuning {
  /** Rounding of the edges of the tread, m. The model should have the same. */
  shoulder: number;
  /** Turning weight about the axle and across it, as a share of m r^2. */
  spinInertia: number;
  tiltInertia: number;
  /** BALANCE. Speed gained on the flat, m/s^2, up to FULL_UNTIL m/s; above that it fades as 1/v. */
  pull: number;
  fullUntil: number;
  /** m/s^2 the brakes take off, grip allowing. */
  brake: number;
  /** Air drag, 1/m, and rolling drag, m/s^2. */
  drag: number;
  roll: number;
  /** Fastest the rim may be wound up in the air, m/s. */
  mostWind: number;
  /** BALANCE. Share of a knock given back, at the two ends of the bounce slider. */
  bounce: readonly [number, number];
  /** BALANCE. Hardest cornering, m/s^2, and the fastest it turns, rad/s. */
  corner: number;
  turnRate: number;
  /** 1/s: how quickly it takes a turn. */
  agility: number;
  /** rad/s per rad: how quickly it leans into one. */
  leanRate: number;
  /** Rim speed, m/s: below the first it can't hold itself up, above the second it stands firm. */
  steady: readonly [number, number];
  /** Share of that hold it still has when hardly moving. */
  slowHold: number;
  /** How long the last of the fall takes, from COIN_FROM to flat on its side, s. */
  coinSeconds: number;
  /** m/s sideways at touchdown that trips it. */
  trip: number;
  /** Wobble at low speed: rad, and Hz. */
  wobble: number;
  wobbleHz: number;
  /** Turning in the air, rad/s: end over end with the handbrake or in manual, and round. */
  airRoll: number;
  airYaw: number;
  /** BALANCE. Damage: points = scale * (dv - free)^1.5 / strength. For the tread, the sides, and scenery run into. */
  treadFree: number;
  sideFree: number;
  wallFree: number;
  scale: number;
  /** Counts as this many times its weight against loose things. */
  plough: number;
  /** m of water that floats it, and what spinning the shell does in the water, m/s. */
  draft: number;
  paddle: number;
  /** Null for somebody wedged in, who goes round with it. */
  runner: RunnerTuning | null;
}

export const ROLLER_TUNING: Readonly<Record<RollerModelId, RollerTuning>> = {
  hamster_wheel: {
    shoulder: 0.1,
    spinInertia: 0.48,
    tiltInertia: 0.34,
    pull: 5.6,
    fullUntil: 9,
    brake: 8,
    drag: 9.8e-4,
    roll: 0.1,
    mostWind: 62,
    bounce: [0.1, 0.5],
    corner: 8.6,
    turnRate: 2.4,
    agility: 9,
    leanRate: 7,
    steady: [1.5, 9],
    slowHold: 0.4,
    coinSeconds: 1.3,
    trip: 7.5,
    wobble: 0.2,
    wobbleHz: 1.1,
    airRoll: 6,
    airYaw: 2,
    treadFree: 6,
    sideFree: 3,
    wallFree: 4,
    scale: 0.42,
    plough: 1.5,
    draft: 1.0,
    paddle: 7,
    runner: { gas: 5, brake: 16, footing: 1.75, stumble: 12, upFrom: 7, upPerSecond: 13, controlLeft: 0 },
  },
  hamster_ball: {
    shoulder: 1.05,
    spinInertia: 0.44,
    tiltInertia: 0.44,
    pull: 5,
    fullUntil: 10,
    brake: 2.6,
    drag: 6.4e-4,
    roll: 0.08,
    mostWind: 70,
    bounce: [0.4, 0.85],
    corner: 6,
    turnRate: 1.6,
    agility: 3,
    leanRate: 0,
    steady: [0, 0],
    slowHold: 1,
    coinSeconds: 0,
    trip: Infinity,
    wobble: 0,
    wobbleHz: 0,
    airRoll: 0,
    airYaw: 1.6,
    treadFree: 6.5,
    sideFree: 6.5,
    wallFree: 4.5,
    scale: 0.36,
    plough: 1,
    draft: 0.45,
    paddle: 3,
    runner: { gas: 5, brake: 7, footing: 2.1, stumble: 13, upFrom: 14, upPerSecond: 25, controlLeft: 0.4 },
  },
  giant_tire: {
    shoulder: 0.26,
    spinInertia: 0.6,
    tiltInertia: 0.38,
    pull: 3.6,
    fullUntil: 14,
    brake: 4.5,
    drag: 4.6e-4,
    roll: 0.12,
    mostWind: 75,
    bounce: [0.5, 0.9],
    corner: 6,
    turnRate: 1.1,
    agility: 2.6,
    leanRate: 3,
    steady: [4.5, 9],
    slowHold: 0,
    coinSeconds: 3.2,
    trip: 8,
    wobble: 0.05,
    wobbleHz: 0.6,
    airRoll: 4,
    airYaw: 1.3,
    treadFree: 9,
    sideFree: 5,
    wallFree: 7,
    scale: 0.3,
    plough: 6,
    draft: 0.9,
    paddle: 2.5,
    runner: null,
  },
};

// ---------------------------------------------------------------- tread on the ground
/** Peak friction = BASE + PER_GRIP * tireGrip, as for cars. */
export const MU_BASE = 0.42;
export const MU_PER_GRIP = 0.4;
/** BALANCE. Cornering goes with this power of the grip, and so does how easily landing sideways trips it. */
export const GRIP_CORNER_POWER = 0.65;
export const GRIP_TRIP_POWER = 0.5;
/** What is left of it on each surface, before the weather. */
export const SURFACE_GRIP: Readonly<Record<SurfaceKind, number>> = {
  asphalt: 1, ramp: 0.95, bump: 0.95, grass: 0.6, rock: 0.95, concrete: 0.9, metal: 0.7, prop: 0.6,
};
/** m/s^2 of extra drag. */
export const SURFACE_DRAG: Readonly<Record<SurfaceKind, number>> = {
  asphalt: 0, ramp: 0, bump: 0, grass: 0.45, rock: 0.2, concrete: 0, metal: 0, prop: 0,
};
/** Knocks between these, m/s, go from no bounce at all to the full share, so it rolls quietly over seams. */
export const BOUNCE_FROM = [1.8, 4.5] as const;
/** The hardest knocks give back less: this much less, over this range, m/s. */
export const BOUNCE_FADE = 0.35;
export const BOUNCE_FADE_FROM = [9, 30] as const;
/** Share of the bounce left on things that are meant to be rolled over. */
export const BUMP_BOUNCE = 0;
/** Speed bumps and washboard: the tread gives way, so they throw it off the road no faster than this, m/s. */
export const BUMP_KICK = 2.4;
/** m/s: the most that a tread running up something steep may throw it upward. */
export const MOST_CLIMB = 8;
/** Touching nothing for this long is flying, s. */
export const FLYING_AFTER = 0.05;
/** Air time after which touching down is a landing, s. */
export const LANDING_AFTER = 0.28;

// ---------------------------------------------------------------- balance
/** Lean from upright, rad: held in full up to the first, lost by the second. */
export const HOLD_LEAN = [0.95, 1.25] as const;
/** 1/s: how firmly a full hold keeps the lean it wants. */
export const HOLD_FIRMNESS = 45;
/** Share of the hold there is at any speed while somebody pushes on: gas, or left or right. Let go and it falls. */
export const PUSHING_HOLD = 0.65;
/** Knocks between these, m/s, get past whoever is balancing it and twist it. */
export const TWIST_FROM = [2.5, 8] as const;
/** s without hold after being tripped. */
export const TRIP_SECONDS = 0.7;
/** rad/s^2: what it takes to unsettle a wheel that nothing keeps up, and to tip a slow one off its flat tread. */
export const UNSETTLE = 0.5;
export const TIP_OVER = 9;
/**
 * The last of the fall is a dropped coin's: from this tilt, rad, and below this speed, m/s, the low side
 * runs round the rim, faster and faster as it flattens (rad/s at most), while it slides to a stop (1/s).
 */
export const COIN_FROM = 0.72;
export const COIN_SPEED = 5;
export const COIN_FASTEST = 24;
export const COIN_STOP = 1.6;
/** 1/s: how soon the low side goes round as fast as that. */
export const COIN_ANSWER = 5;
/** Share of a real coin's rate at the start of that and at the end: more of a show. */
export const COIN_RATE = [0.55, 1.5] as const;
/** It may hop off the ground for this long without starting again, s. */
export const COIN_HOP = 0.3;
/** Too fast to be heaved up while sliding on its side, m/s. */
export const RIGHTING_SPEED = 12;
/**
 * Rolling backwards this fast, m/s, for this long, s, the back becomes the front. Never when it was
 * thrown back up the road, or gas would mean uphill.
 */
export const TURN_ABOUT_SPEED = 2;
export const TURN_ABOUT_SECONDS = 0.25;
/** A ball that hardly moves, m/s, turns to face down the road, rad/s. */
export const BALL_IDLE_SPEED = 2.5;
export const BALL_IDLE_TURN = 1.6;
/** How often it looks where the road goes, s. */
export const LOOK_SECONDS = 0.5;
/** Backing up, m/s at most. */
export const REVERSE_SPEED = 4;
/** Still holding left or right once it is up doesn't turn it yet, for this long, s. */
export const LET_GO_SECONDS = 1;
/** Reported as fallen over from here on, 0 upright to 1 flat. */
export const DOWN_FROM = 0.6;
/** Righting with left or right held: rad/s, and s of full hold afterwards. */
export const RIGHTING_RATE = 2.4;
export const RIGHTED_SECONDS = 2.4;

// ---------------------------------------------------------------- air
/** 1/s: levelling and turning into the airflow with `assist`. */
export const AIR_LEVEL = 2.6;
export const AIR_ALIGN = 1.4;
/** 1/s: how soon it answers left and right in the air, and lets go. */
export const AIR_ANSWER = 5;
/** BALANCE. With nothing to push against, gas and brakes change the spin this many times faster. */
export const AIR_WIND = 1.9;
/** A ball given sidespin in the air is kicked that way on landing, by this share of what it would have steered on the ground. */
export const AIR_SIDE = 0.65;
/** Brakes held in the air go on past a standstill: the most backspin, m/s at the rim. */
export const MOST_BACKSPIN = 28;
/** 1/s: how a spinning shell slows in the air by itself. */
export const AIR_SPIN_DRAG = 0.02;
/** How much of a side wind (`RoadConditions.push`) it catches comes from its height, as for cars. */
export const PUSH_HEIGHT = 1.4;
export const PUSH_HEIGHT_POWER = 0.75;
/** BALANCE. Round things let more of it past, and these are off the ground a lot. */
export const PUSH_SHARE = 0.55;

// ---------------------------------------------------------------- damage
export const DAMAGE_EXPONENT = 1.5;
/** Cost of a knock at both ends of the bounce slider. */
export const BOUNCE_DAMAGE = [1.2, 0.7] as const;
/** Weight above stock costs this power of itself. */
export const MASS_DAMAGE_POWER = 0.3;
export const PROP_POINTS = 0.5;
export const PROP_FREE = 0.6;
/** Points a second for sliding along on the side at FULL_SPEED, m/s, or more. */
export const SCRAPE_POINTS = 0.8;
export const SCRAPE_FULL_SPEED = 30;
/** Knocks closer together than this are one, s. */
export const MERGE_SECONDS = 0.06;
export const ROCK_DAMAGE = 1.4;
/** Things meant to be rolled over cost this share. */
export const BUMP_DAMAGE = 0.5;
export const FULL_SEVERITY = 22;
export const LANDING_FULL_SEVERITY = 14;
export const MOST_EVENTS = 64;
/** Damage from which it pulls to one side, and from which it loses power. */
export const PULL_FROM = 50;
export const PULL_MOST = 0.35;
export const POWER_FROM = 80;
export const POWER_LEAST = 0.45;

// ---------------------------------------------------------------- nitrous
/** Bottles are rated in newtons for a car. These get what a car of this weight would, kg. */
export const NITROUS_CAR_KG = 1250;

// ---------------------------------------------------------------- whoever has come out
export interface LooseBody {
  radius: number;
  massKg: number;
  bounce: number;
  friction: number;
  /** 1/s, sliding and turning. A hamster rolls on; office workers don't. */
  drag: number;
  spinDrag: number;
  /** On the ground and slower than this, m/s, they dig their heels in and lose this much a second, m/s^2. */
  digsInBelow: number;
  digsIn: number;
  /** m/s they come out with: upward, and out of the open side of the shell. */
  popsUp: number;
  popsOut: number;
}
export const LOOSE_BODY: Readonly<Record<RollerModelId, LooseBody>> = {
  hamster_wheel: { radius: 0.34, massKg: 78, bounce: 0.35, friction: 0.7, drag: 0.12, spinDrag: 1.6, digsInBelow: 2.5, digsIn: 4, popsUp: 3.2, popsOut: 0 },
  hamster_ball: { radius: 0.42, massKg: 45, bounce: 0.55, friction: 0.9, drag: 0.04, spinDrag: 0.35, digsInBelow: 4, digsIn: 3, popsUp: 3.2, popsOut: 0 },
  // Through the hole, not through the rubber.
  giant_tire: { radius: 0.36, massKg: 85, bounce: 0.4, friction: 0.7, drag: 0.12, spinDrag: 1.6, digsInBelow: 2.5, digsIn: 4, popsUp: 1.5, popsOut: 3.5 },
};
/** Rapier's collision groups: the shell and whoever has left it pass through each other. */
export const SHELL_GROUPS = (0b0100 << 16) | 0xfff7;
export const LOOSE_GROUPS = (0b1000 << 16) | 0xfffb;
/** After this long, s, they have had enough, and dig in from higher speeds: this much more every second, m/s. */
export const LOOSE_PATIENCE = 7;
export const LOOSE_ENOUGH = 1.8;
/**
 * Slower than this, m/s, for this long, s, they have come to rest: long enough to sit up and for whatever
 * lands on their head. It is over after MOST_SECONDS anyway.
 */
export const LOOSE_REST_SPEED = 0.4;
export const LOOSE_REST_SECONDS = 2;
export const LOOSE_MOST_SECONDS = 17;
