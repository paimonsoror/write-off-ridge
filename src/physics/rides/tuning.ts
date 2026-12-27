import type { RideModelId, RiderPart } from '../../shared/contract.ts';
import type { Link } from './pose.ts';

/** Balance numbers for the machines with riders. SI units unless a name says otherwise. */

// ---------------------------------------------------------------- the machines

export interface RidePlan {
  /** Furthest it leans into a corner by itself, radians. 0 = it has the wheels to stand up without. */
  maxLean: number;
  /** How briskly it gets there, rad/s. */
  leanSpeed: number;
  /** BALANCE. The torque holding it up, as a share of its weight lying flat on its side. A hit has to beat this. */
  balance: number;
  /** Cornering a machine that can't lean asks for at full lock, g. */
  corner: number;
  /** m the rider's weight moves to the inside at full lock... */
  hang: number;
  /** Height at which tyres push sideways, as a share of the centre of mass. 0 = all of it goes into rolling the machine. */
  rollCenter: number;
  /** Weight full throttle or brakes may shift, as a share of what lifts an axle. Above 1 it wheelies. */
  pitchShift: number;
  /** Radii of gyration for pitch, yaw and roll, rider included, m. */
  gyration: readonly [pitch: number, yaw: number, roll: number];
  /** How fast it flips and rolls in the air compared with a car. */
  flips: number;
  /** BALANCE. Sudden change of speed that throws the rider, as a share of GRIP. */
  grasp: number;
}

export const RIDES: Readonly<Record<RideModelId, RidePlan>> = {
  sport_bike: { maxLean: 0.78, leanSpeed: 7.5, balance: 1.1, corner: 0, hang: 0, rollCenter: 0.4, pitchShift: 1.05, gyration: [0.52, 0.46, 0.3], flips: 1.15, grasp: 0.95 },
  dirt_bike: { maxLean: 0.72, leanSpeed: 6.8, balance: 1.2, corner: 0, hang: 0, rollCenter: 0.4, pitchShift: 1.05, gyration: [0.54, 0.46, 0.32], flips: 1.3, grasp: 1.35 },
  quad: { maxLean: 0, leanSpeed: 0, balance: 0, corner: 0.82, hang: 0.2, rollCenter: 0.12, pitchShift: 0.85, gyration: [0.5, 0.52, 0.42], flips: 1.15, grasp: 1.05 },
  moped: { maxLean: 0.64, leanSpeed: 6, balance: 1.1, corner: 0, hang: 0, rollCenter: 0.4, pitchShift: 0.75, gyration: [0.48, 0.42, 0.3], flips: 1.25, grasp: 1 },
  kick_scooter: { maxLean: 0.56, leanSpeed: 7, balance: 0.9, corner: 0, hang: 0, rollCenter: 0.4, pitchShift: 0.85, gyration: [0.48, 0.32, 0.42], flips: 1.4, grasp: 1 },
  tricycle: { maxLean: 0, leanSpeed: 0, balance: 0, corner: 0.58, hang: 0.08, rollCenter: 0.12, pitchShift: 0.8, gyration: [0.46, 0.42, 0.38], flips: 1.3, grasp: 0.95 },
};

export const MIN_KG = 95;
export const RIDER_KG = 80;
/** Lightest a machine gets once its rider is gone. */
export const MACHINE_MIN_KG = 22;
/** Weight of +1.0 chassisDurability. */
export const PLATING_KG = 20;
export const MIN_DRAG = 0.05;
/** suspensionDamping between which landings go from springy to dead. */
export const REBOUND_DAMPING = [0.3, 2.6] as const;
/** Distance between wheels that are drawn as one, m. */
export const BIKE_TRACK = 0.02;
/** Half width a leaning machine may have per metre above the ground: clear of the road to 59 degrees. */
export const LEAN_CLEARANCE = 0.6;
/** m: how far ahead of itself a machine looks for things to hit. */
export const MACHINE_LOOKAHEAD = 0.4;

// ---------------------------------------------------------------- balance

/** Share of the tyres' grip the lean is planned with. */
export const LEAN_GRIP_SHARE = 0.9;
/** m/s: below the first it is steered by the bars, above the second by leaning. */
export const LEAN_STEER_SPEED = [3, 7] as const;
export const LEAN_DAMPING_RATIO = 0.9;
/** Share of the steering that reaches the front wheel at once; the rest follows the lean. */
export const DIRECT_STEER = 0.4;
/** Share of the tyres' best slip angle a wide machine's front wheels are turned by on top of the corner's radius. */
export const STEER_SLIP_SHARE = 0.4;
/**
 * Nobody turns or leans on wheels that carry no weight. Share of the weight that counts as all of
 * it, and 1/s at which trust in the tyres goes and comes back.
 */
export const PLANTED_LOAD = 0.8;
export const PLANTED_RATE = [40, 9] as const;
/** Share of a bump's push that a leaning rider keeps from rolling the machine. */
export const BUMP_POISE = 0.85;
/**
 * In the air with airControl "assist", body weight brings the machine round to its flight path:
 * share of that path's angle and the most of it, radians, extra angle per pedal, pull (1/s^2), damping (1/s) and its limit, rad/s^2.
 */
export const POISE = { path: 0.6, max: 0.45, pedal: 0.3, pull: 22, damping: 7, limit: 26 } as const;
/** Chassis up (cosine) between which body weight can still right it: nobody pulls it back from upside down. */
export const POISE_TILT = [0.15, 0.65] as const;
/** The same for turning the nose into the direction of flight. */
export const POISE_YAW = { pull: 9, damping: 5, limit: 12 } as const;
/** Lean, radians, over which balance gives up: past this it is going down. */
export const LOST_LEAN = [0.95, 1.15] as const;
/** At walking pace there is a foot down. */
export const FOOT_DOWN_SPEED = 2.5;
export const FOOT_DOWN_BALANCE = 1.4;
/** Nobody aboard: what spinning wheels still do, as a share of `balance`, between these speeds, m/s. */
export const RIDERLESS_BALANCE = 0.3;
export const RIDERLESS_SPEED = [4, 13] as const;
/** s over which even that wears off. */
export const RIDERLESS_SECONDS = [2.5, 7] as const;

/** ...plus this much against a tip-over, per radian and per rad/s. */
export const HANG_PER_TILT = 1.1;
export const HANG_PER_TILT_RATE = 0.25;
/** Radians of tipping over which its rider straightens the bars, so an inside wheel can stay up through a corner. */
export const TIP_EASE = [0.06, 0.42] as const;
/** m: all the leaning out a body can do. */
export const HANG_MAX = 0.32;

// ---------------------------------------------------------------- staying on

/**
 * BALANCE. Velocity changes, m/s, a rider can hold on through, within GRIP_SECONDS: the machine
 * stopping, being shoved from behind, being knocked sideways, dropping away, and coming up from below.
 */
export const GRIP = { stop: 6, shove: 10, side: 5.5, drop: 4.6, slam: 9.5 } as const;
export const GRIP_SECONDS = 0.1;
/** Lying further over than this (cosine) with the bodywork on the ground, there is no staying on. */
export const FALL_TILT = 0.45;
/** Extra for the show, per m/s of the shock: m/s up at crashBounce 0 and 1, and rad/s forward over the bars. */
export const THROW_LIFT = [0.2, 0.42] as const;
export const THROW_SPIN = 0.32;
/** High-side: a sliding machine that suddenly grips flings its rider up by this share of its sideways speed. */
export const HIGH_SIDE_LIFT = 0.32;
export const THROW_LIFT_MAX = 10;
export const THROW_SPIN_MAX = 7;
/** Both the rider and the machine are done once they have been this slow, m/s, for this long, s... */
export const SETTLED_SPEED = 0.6;
export const SETTLED_SECONDS = 0.7;
/** ...or this long after the rider alone came to rest, or this long after the throw. */
export const SETTLED_RIDER_SECONDS = 4;
export const SETTLED_LIMIT = 16;

// ---------------------------------------------------------------- the rider's body

/** Adds up to the 80 kg in the catalogue masses. Limbs are a little heavy for their size: joints like it. */
export const LIMB_KG: Readonly<Record<RiderPart, number>> = {
  pelvis: 14, torso: 26, head: 5.6,
  upper_arm_l: 2.6, upper_arm_r: 2.6, forearm_l: 2, forearm_r: 2,
  thigh_l: 8, thigh_r: 8, shin_l: 4.6, shin_r: 4.6,
};

type Range = readonly [min: number, max: number];
type Kind = Link['kind'];

/**
 * How far joints go, radians. Elbows and knees: about X. The others: either way from JOINT_MIDDLE
 * about X (forward and back), Y (twist) and Z (sideways).
 */
export const JOINT_LIMITS: Readonly<Record<Kind, readonly [Range] | readonly [Range, Range, Range]>> = {
  waist: [[-0.7, 0.7], [-0.45, 0.45], [-0.45, 0.45]],
  neck: [[-0.82, 0.82], [-0.8, 0.8], [-0.45, 0.45]],
  shoulder: [[-1.5, 1.5], [-0.6, 0.6], [-0.9, 0.9]],
  elbow: [[0.05, 2.4]],
  hip: [[-1.15, 1.15], [-0.52, 0.52], [-0.6, 0.6]],
  knee: [[-2.3, -0.05]],
};
/** For a right limb; the left one mirrors it. */
export const JOINT_MIDDLE: Readonly<Record<Kind, readonly [x: number, y: number, z: number]>> = {
  waist: [-0.3, 0, 0],
  neck: [-0.05, 0, 0],
  shoulder: [0.9, 0, 0.6],
  elbow: [0, 0, 0],
  hip: [0.75, 0, 0.25],
  knee: [0, 0, 0],
};
/** Where a slack elbow or knee hangs. */
export const JOINT_REST: Readonly<Record<Kind, readonly [number]>> = { waist: [0], neck: [0], shoulder: [0], elbow: [0.5], hip: [0], knee: [-0.5] };
/** Muscle tone: pull toward rest (1/s^2) and resistance to moving (1/s). */
export const JOINT_TONE: Readonly<Record<Kind, readonly [stiffness: number, damping: number]>> = {
  waist: [60, 9], neck: [60, 9], shoulder: [6, 3], elbow: [8, 3], hip: [8, 4], knee: [8, 3],
};

export const DOLL_FRICTION = 0.7;
/** At crashBounce 0 and 1. */
export const DOLL_BOUNCE = [0.05, 0.45] as const;
export const DOLL_AIR_DRAG = 0.02;
export const DOLL_SPIN_DRAG = 0.3;
/** m: how far ahead of itself a limb looks for things to hit. */
export const DOLL_LOOKAHEAD = 0.35;
export const DOLL_ITERATIONS = 4;
/** m/s a limb may run ahead of the hips, and rad/s it may turn. */
export const DOLL_MAX_LEAD = 14;
export const DOLL_MAX_SPIN = 30;
/** m a joint may be pulled apart, by a limb caught behind something, before the limb is put back. */
export const DOLL_MAX_GAP = 0.1;
/** s before the machine can hit its own rider, once they are apart. */
export const DOLL_CLEAR_SECONDS = 0.15;
/** Below this, m/s, a body stops sliding and rolling at DAMPING, 1/s. */
export const DOLL_REST_SPEED = 1.2;
export const DOLL_REST_DAMPING = 3;
export const DOLL_STILL_SPEED = 0.35;
/** In deep water: m that puts a limb right under, how hard that lifts it (times its weight), drag up and down (1/s) and how soon the current has it (s). */
export const SWIM_DEPTH = 0.3;
export const SWIM_LIFT = 1.6;
export const SWIM_DAMPING = 3;
export const SWIM_SECONDS = 0.6;
/** m from the hips to the furthest a foot hangs. */
export const SWIM_REACH = 1.1;
