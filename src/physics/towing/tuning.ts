/** Every balance number of the trailer and its hitch. SI units; see ../tuning.ts for the rest. */

// ---------------------------------------------------------------- hitch

/** Radians the trailer can nod, swing and tilt against the tractor, either way, before the plate stops it. */
export const HITCH_LIMITS = [0.42, 1.72, 0.12] as const;
/** Resistance to doing so, 1/s. Keeps the trailer from weaving on the straight, not from jackknifing. */
export const HITCH_DAMPING = [0.3, 0.5, 2] as const;
/**
 * BALANCE. How much it takes, over MERGE seconds, to pull the hitch apart: m/s taken from the truck
 * plus m/s taken from the trailer. Hard braking asks for 0.6, a square landing from 7 m for 9, a
 * wall at 30 km/h for 17.
 */
export const HITCH_STRENGTH = 20;
export const HITCH_MERGE_SECONDS = 0.06;
/** BALANCE. It also twists off when either one turns this fast (rad/s) against a limit: nod, swing, tilt. */
export const HITCH_TWIST = [2.6, 3.4, 1.9] as const;
/** Share of a limit that counts as being up against it, and the share at which nothing holds. */
export const HITCH_AT_LIMIT = 0.92;
export const HITCH_TORN = 1.6;

// ---------------------------------------------------------------- damage

/** BALANCE. The trailer is a car's worth of damage on its own; this share of it goes on the truck's bill. */
export const TRAILER_SHARE = 0.3;
/** BALANCE. Points for coming home without it. After that it is somebody else's problem. */
export const TRAILER_LOSS_POINTS = 10;

// ---------------------------------------------------------------- the trailer on the road

/**
 * BALANCE. Tyres push this far up from the ground, as a share of the centre of mass. Lower = tips
 * sooner. A quick swerve lifts its wheels; holding full lock for some seconds lays it down.
 */
export const TRAILER_ROLL_CENTER = 0.08;
/** Newtons per (m/s)^2: flat front, though mostly behind the cab. */
export const TRAILER_DRAG = 0.9;
/** Distance between the two axles physics runs, m. */
export const TRAILER_AXLE_GAP = 1.1;
/** Loose, below this speed (m/s) for this long, it is parked and costs nothing more. */
export const PARKED_SPEED = 0.25;
export const PARKED_SECONDS = 1.5;
/** Parked, it is set loose again by water up to here: below its middle, as a share of half its height. */
export const SWEPT_DEPTH = 0.8;
/** Metres below the ground at which it is forgotten. */
export const LOST_DEPTH = 60;
