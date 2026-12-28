import type { CarModelId, DynamicPropSpec, SurfaceKind } from '../shared/contract.ts';

/**
 * Every balance number in the physics module. Units are SI unless a name says otherwise.
 * "Points" are Totaled-% points. The constants most worth touching are marked BALANCE.
 */

// ---------------------------------------------------------------- simulation

export const FIXED_DT = 1 / 120;
/** Longest frame that is simulated; anything beyond is dropped so a tab switch can't stall. */
export const MAX_FRAME_DT = 0.1;
export const GRAVITY = 9.81;
/** Below this the car covers so little per step that it can't pass through anything. */
export const CCD_MIN_SPEED = 6;
export const CCD_PROP_SPEED = 14;

// ---------------------------------------------------------------- mass

/** BALANCE. Dead weight added per +1.0 chassisDurability (removed below 1.0). */
export const PLATING_KG_PER_DURABILITY = 200;
/** Scales a solid box's roll inertia; real cars carry their mass further out. */
export const ROLL_INERTIA_SCALE = 1.6;
export const PITCH_INERTIA_SCALE = 1.05;
export const YAW_INERTIA_SCALE = 1.0;

/**
 * Vehicles heavier than this (kg, stock) get springs, dampers and plating in proportion, so a slider
 * setting feels the same in a bus. "Heft" is how many times this they weigh, never less than 1.
 */
export const HEFT_FROM_KG = 2200;
/** BALANCE. What heft takes away: factors of heft ^ -this. Brake force per kg... */
export const HEFT_BRAKES = 0.33;
/** ...and how fast it answers: steering rate, yaw stabiliser, tricks and self-levelling in the air. */
export const HEFT_AGILITY = 0.3;
/** What heft adds: factors of heft ^ this. Heat in the brakes, and how long a tumble goes on. */
export const HEFT_BRAKE_HEAT = 0.25;
export const HEFT_TUMBLE_SECONDS = 0.25;
/** Bodies with a larger half-diagonal across than this, m, roll slower in proportion. */
export const TUMBLE_CAR_RADIUS = 1.25;

// ---------------------------------------------------------------- suspension

/** Wheel rate in N/m = BASE + PER_UNIT * suspensionStiffness. */
export const SPRING_BASE = 3000;
export const SPRING_PER_UNIT = 950;
/** Damper rate in N per m/s = PER_UNIT * suspensionDamping. */
export const DAMPER_PER_UNIT = 390;
/** Compression (bump) and extension (rebound) shares of the damper rate. */
export const DAMPER_BUMP_SHARE = 0.75;
export const DAMPER_REBOUND_SHARE = 1.25;
/** Dampers blow off above this speed; beyond it only this share of the rate applies, compressing... */
export const DAMPER_KNEE_SPEED = 0.9;
export const DAMPER_KNEE_SHARE = 0.2;
/** ...and extending. BALANCE: this is what keeps a landing from bouncing the car back up. */
export const DAMPER_KNEE_SHARE_REBOUND = 0.6;
/** Fastest wheel motion the damper reacts to, m/s. Caps the kick from square edges. */
export const DAMPER_MAX_SPEED = 8;
/** Upward wheel travel from rest to the bump stop = BASE + PER_RIDE * rideHeight. */
export const BUMP_TRAVEL_BASE = 0.06;
export const BUMP_TRAVEL_PER_RIDE = 0.5;
/** Downward travel limit = BASE + PER_RIDE * rideHeight. */
export const DROOP_TRAVEL_MIN = 0.05;
export const DROOP_TRAVEL_BASE = 0.1;
export const DROOP_TRAVEL_PER_RIDE = 0.4;
/** Progressive helper spring: starts at this share of bump travel... */
export const HELPER_START = 0.35;
/** ...and pushes with this many g of the stock corner mass at the bump stop (stiffness 40). */
export const HELPER_G = 9;
/** Bump stop stiffness as an angular frequency, and its damping ratio. */
export const BUMP_STOP_OMEGA = 40;
export const BUMP_STOP_DAMPING = 0.45;
/**
 * BALANCE. Share of the helper spring's and bump stop's push left while the chassis moves away
 * again, at suspensionDamping LOOSE and below, and at TIGHT and above. High values pogo.
 */
export const LANDING_REBOUND = [1, 0.12] as const;
export const REBOUND_DAMPING_LOOSE = 1;
export const REBOUND_DAMPING_TIGHT = 5;
/** Wheels ignore surfaces steeper than this (world normal Y) or this far off the chassis up axis. */
export const WHEEL_MIN_GROUND_NORMAL = 0.35;
export const WHEEL_MIN_FACING = 0.55;
/** Wheels that meet the ground at less than this (cosine) take up load only as fast as RECOVERY, m/s. */
export const WHEEL_SQUARE_FACING = 0.88;
export const WHEEL_SLACK_RECOVERY = 0.25;
/** How far a wheel may be pushed past the bump stop before the chassis has to take the hit. */
export const BUMP_STOP_OVERTRAVEL = 0.12;
/** Wheel + hub mass as a share of stock car mass. Heavier wheels hop longer. */
export const UNSPRUNG_SHARE = 0.03;
/** Share of rebound damping that slows a hopping wheel's return to the road. */
export const HOP_RETURN_DAMPING = 0.55;
/** Upward speed a wheel keeps after cresting a bump: soft springs absorb it, stiff ones hop. */
export const HOP_SPEED_SOFT = 0.1;
export const HOP_SPEED_STIFF = 1.6;
/** Anti-roll bar rate as a share of the axle's spring rate. */
export const ANTI_ROLL_SHARE = 0.55;

// ---------------------------------------------------------------- tyres

/** Peak friction = BASE + PER_UNIT * tireGrip. */
export const MU_BASE = 0.42;
export const MU_PER_GRIP = 0.4;
/** Friction once fully sliding, as a share of peak. */
export const MU_SLIDE_SHARE = 0.8;
/** Slip angle of peak grip, from lowest to highest tireGrip. Smaller = sharper response. */
export const PEAK_SLIP_ANGLE_LOW_GRIP = 0.185;
export const PEAK_SLIP_ANGLE_HIGH_GRIP = 0.1;
/** Friction lost per +100% load over the stock static corner load, and its limits. */
export const LOAD_SENSITIVITY = 0.16;
export const LOAD_FACTOR_MIN = 0.68;
export const LOAD_FACTOR_MAX = 1.08;
/** Extra rear friction; keeps stock cars on the understeer side. */
export const REAR_GRIP_BONUS = 1.08;
/** Rolling resistance = BASE + PER_GRIP * tireGrip. Sticky tyres scrub speed. */
export const ROLLING_BASE = 0.006;
export const ROLLING_PER_GRIP = 0.009;
/**
 * Tyre forces act this far up from the ground, as a share of the stock centre-of-mass height.
 * Larger = flatter cornering. Raising the mass by 1 m moves this point up by only RISE.
 */
export const ROLL_CENTER_SHARE = 0.38;
/** BALANCE. Lower = tall cars tip over sooner. */
export const ROLL_CENTER_RISE = 0.5;
/**
 * Full throttle or brakes may shift at most this share of the weight it would take to lift an axle,
 * so no build flips on the straight. Cornering has no such limit: tall and grippy still trips.
 */
export const PITCH_SHIFT_MAX = 0.6;
/** With an axle in the air, throttle or brakes ease off between these angles from the road (sine). */
export const WHEELIE_EASE = [0.1, 0.24] as const;
export const SURFACE_GRIP: Readonly<Record<SurfaceKind, number>> = {
  asphalt: 1,
  ramp: 0.95,
  bump: 0.95,
  grass: 0.55,
  rock: 1,
  concrete: 0.92,
  metal: 0.8,
  prop: 0.7,
};
/** Extra rolling resistance per surface. */
export const SURFACE_DRAG: Readonly<Record<SurfaceKind, number>> = {
  asphalt: 0,
  ramp: 0,
  bump: 0,
  grass: 0.07,
  rock: 0.02,
  concrete: 0,
  metal: 0,
  prop: 0,
};
/** Grip of a wheel at zero health, just before it comes off. */
export const DEAD_WHEEL_GRIP = 0.6;
/** Friction (about 0.1 g of drag per lost wheel) and effective radius of a corner that has lost its wheel. */
export const STUMP_FRICTION = 0.32;
export const STUMP_RADIUS_SHARE = 0.55;

// ---------------------------------------------------------------- steering

export const STEER_MAX = 0.6;
/** Full lock asks for this multiple of the cornering the tyres can hold, plus a slip allowance. */
export const STEER_GRIP_SHARE = 0.9;
export const STEER_SLIP_SHARE = 0.75;
/** Full-lock changes per second when turning in / letting go, at rest and at 60 m/s. */
export const STEER_RATE_IN_SLOW = 5;
export const STEER_RATE_IN_FAST = 3;
export const STEER_RATE_OUT = 7;
/** Automatic countersteer once the car is sliding: share of the slide angle, and its dead band. */
export const COUNTERSTEER_SHARE = 0.65;
export const COUNTERSTEER_DEADBAND = 0.04;
/** Yaw stabiliser: rad/s^2 per rad/s of error, and its limit. Off under handbrake. */
export const YAW_ASSIST = 3.2;
export const YAW_ASSIST_MAX = 2.2;
export const YAW_ASSIST_HANDBRAKE_SHARE = 0.15;

// ---------------------------------------------------------------- drivetrain

export const DRIVETRAIN_EFFICIENCY = 0.9;
/** Redline speed in top gear and first gear, as shares of the catalogue top speed. */
export const TOP_GEAR_REDLINE_SHARE = 1.12;
export const FIRST_GEAR_REDLINE_SHARE = 0.26;
export const SHIFT_UP_RPM = 0.96;
export const SHIFT_DOWN_RPM = 0.68;
export const SHIFT_SECONDS = 0.16;
export const IDLE_RPM = 0.14;
/** Drive force above what the tyres can take is cut to this share (gentle traction control). */
export const TRACTION_LIMIT = 0.92;
/** Cornering grip lost at the driven wheels when the engine badly overpowers them. */
export const POWER_SLIDE_LOSS = 0.22;
/** Off-throttle drag in g at redline. */
export const ENGINE_BRAKE_G = 0.012;
export const REVERSE_FORCE_G = 0.5;
export const REVERSE_MAX_SPEED = 11;
export const THROTTLE_RATE = 7;
export const BRAKE_RATE = 9;

// ---------------------------------------------------------------- brakes

/** Cold brake capacity in g of the stock mass. Heavier builds get no bigger brakes. */
export const BRAKE_G = 1.25;
export const BRAKE_FRONT_SHARE = 0.62;
/** Share of tyre grip the anti-lock allows. */
export const ABS_SHARE = 0.92;
/** BALANCE. Heat per second at full pedal and high speed (1 = fully faded). */
export const BRAKE_HEAT_RATE = 0.21;
/**
 * BALANCE. Extra pedal share counted as heat for as long as the brakes haven't been let go for
 * COOL_DELAY_FROM. Negligible in one hard stop; it is what cooks brakes that are dragged or tapped
 * all the way down.
 */
export const BRAKE_DRAG_SHARE = 0.02;
/** Heating never drops below this share of the full rate, however faded the brakes are. */
export const BRAKE_HEAT_FADED_SHARE = 0.12;
/** Speed at which heating reaches half its high-speed rate; times heft, or a truck's brakes would give out at walking pace. */
export const BRAKE_HEAT_HALF_SPEED = 3;
/** BALANCE. Share of the heat lost per second with the brakes released: BASE + PER_SPEED * v. */
export const BRAKE_COOL_BASE = 0.0015;
export const BRAKE_COOL_PER_SPEED = 0.00095;
/**
 * Brakes cool only once let go: airflow builds up from FROM to FULL seconds after release.
 * Dragging or stabbing them all the way down the hill therefore always cooks them.
 */
export const BRAKE_COOL_DELAY_FROM = 0.5;
export const BRAKE_COOL_DELAY_FULL = 2.5;
/** Brakes hold full force up to START heat, then fade to MIN at 1.0 (too little to hold a 9% grade). */
export const BRAKE_FADE_START = 0.5;
export const BRAKE_FADE_MIN = 0.012;
/** Handbrake: share of tyre grip left at the locked rear wheels. */
export const HANDBRAKE_GRIP_SHARE = 0.7;

// ---------------------------------------------------------------- aero

/** Newtons per (m/s)^2 per unit of the downforce slider. */
export const DOWNFORCE_COEFF = 0.0105;
/** Bodies make this much lift, in slider units, so zero downforce floats at speed. */
export const BODY_LIFT = 35;
/** Drag newtons per (m/s)^2 per unit of the downforce slider. */
export const DOWNFORCE_DRAG_COEFF = 0.00125;
/** Bolt-on wings push where they are, but only this share of that leverage, or one lifts the nose off the road. */
export const PART_LEVER = 0.35;
/** Drag newtons per (m/s)^2 per +1.0 chassisDurability (plating in the airflow). */
export const DURABILITY_DRAG_COEFF = 0.09;
/** Floor for the calibrated body drag. */
export const BODY_DRAG_MIN = 0.12;

// ---------------------------------------------------------------- air control

/** rad/s^2 from full throttle (nose up) or brake (nose down), and from full steer. */
export const AIR_PITCH = 1.5;
export const AIR_ROLL = 0.9;
export const AIR_YAW = 0.5;
/** Cars weathervane into the airflow: rad/s^2 at 90 degrees off, at AIR_ALIGN_SPEED and above. */
export const AIR_ALIGN = 6;
export const AIR_ALIGN_SPEED = 35;
/**
 * Rate the car turns at with a key held in the air, rad/s, and how fast it gets there, rad/s^2.
 * TRICK is `handbrake` held (assist and manual); MANUAL is airControl 'manual' without it.
 */
export const TRICK_PITCH_RATE = 6.2;
export const TRICK_ROLL_RATE = 6.4;
export const TRICK_ACCEL = 26;
export const MANUAL_RATE_SHARE = 0.42;
export const MANUAL_ACCEL = 8;
/** 1/s: how quickly a trick stops once the key is let go in assist, and spin in manual with no keys. */
export const TRICK_RELEASE_DAMPING = 7;
export const MANUAL_RELEASE_DAMPING = 2.5;
/** Below this spin (rad/s) a released trick is over and assist takes back control. */
export const TRICK_DONE_SPIN = 1.2;
/** 1/s: airflow alone, for airControl 'off' and for tumbles. */
export const AIR_DAMPING_LIGHT = 0.06;
/** rad/s^2 pulling the car's roll back toward level at 45 degrees of roll. */
export const AIR_LEVEL = 11;
/** Extra damping for roll over pitch and yaw. */
export const AIR_ROLL_DAMPING_SCALE = 2.2;
/** 1/s angular damping while flying; vanishes for fast tumbles so wrecks still tumble. */
export const AIR_DAMPING = 1.3;
export const AIR_DAMPING_MAX_RATE = 7;

// ---------------------------------------------------------------- tumbling

/** What an airbag adds, m/s and rad/s: enough to clear a car, not the fence. */
export const AIRBAG = { rise: 7.5, ahead: 5, aside: 5.2, spin: 4 } as const;
/** m/s over the ground below which a bad landing is just a bad landing. */
export const TUMBLE_START_SPEED = 11;
/** Ground contact starts a tumble when the chassis up axis is this far off the ground's (cosine). */
export const TUMBLE_START_TILT = 0.76;
/** Bends the slider: above 1 keeps the stock settings tamer than halfway. */
export const TUMBLE_CURVE = 1.4;
/** All pairs below are for crashBounce 0 and 1. BALANCE. Longest a tumble keeps being fed, s. */
export const TUMBLE_SECONDS = [1.6, 9.5] as const;
/** Share of the sliding energy spent that ends up as spin or hop. */
export const TUMBLE_EFFICIENCY = 0.82;
/** BALANCE. Spin a contact winds the car up to, rad/s per m/s of sliding speed: how many rolls. */
export const TUMBLE_SPIN = [0.12, 0.6] as const;
/** BALANCE. Hop a contact throws the car into, m/s up per m/s of sliding speed: how high. */
export const TUMBLE_HOP = [0, 0.27] as const;
export const TUMBLE_MAX_SPIN = 14;
export const TUMBLE_MAX_HOP = 7.5;
/** Fastest a tumbling car may rise, m/s, whatever threw it. */
export const TUMBLE_MAX_RISE = [4, 8] as const;
/** Pull toward rolling sideways rather than end over end. */
export const TUMBLE_ROLL_BIAS = 0.5;
/** Sideways speed, m/s, that keeps a tumble going when it comes round onto its wheels. */
export const TUMBLE_WHEEL_SLIDE = 6;
/** Tumbles die away below this speed, m/s. */
export const TUMBLE_END_SPEED = 3;
/** How long a compressed spring may take to hand its energy back. */
export const TUMBLE_CEILING_SECONDS = 0.25;
/** Bodywork friction while tumbling, or sliding on its side or roof. */
export const TUMBLE_FRICTION = 0.65;
/** A bursting nitrous bottle that throws the car harder than this (m/s) starts a tumble. */
export const BLAST_TUMBLE_SPEED = 3.5;
/** 1/s: damping of a wreck rocking on its side or roof, below REST_SPEED m/s. */
export const REST_DAMPING = 1.5;
export const REST_SPEED = 1.5;
/** Hard limit on the car's rotation, rad/s. */
export const MAX_SPIN = 20;
/** A wheel digs in when it lands, or has lost its rim, while sliding sideways faster than this. */
export const DIG_SPEED = 9;
export const DIG_STUMP_SPEED = 6;
export const DIG_TOUCHDOWN_SPEED = 2.5;
export const DIG_SECONDS = 0.35;
/** Friction of a digging wheel: more than any stock car's stance can take. */
export const DIG_FRICTION = 2.4;

// ---------------------------------------------------------------- hits on pillars, walls and barriers

/** m/s: below the first a hit is a dead stop, above the second it throws the car around fully. */
export const SMASH_SPEED = [14, 31] as const;
/** The same for the speed straight into the obstacle, so leaning on a barrier stays a scrape. */
export const SMASH_CLOSING = [8, 14] as const;
/** Effect = crashBounce ^ this. Below 1 gives the stock settings more than their share. */
export const SMASH_CURVE = 0.5;
/** BALANCE. Share of the hit's energy the car keeps, dead centre and with only a corner caught. */
export const SMASH_KEEP = [0.32, 0.7] as const;
/** Never more than this share of its speed. */
export const SMASH_MAX_KEPT = 0.92;
/** BALANCE. Per m/s of speed into the obstacle: m/s up, and rad/s tail over nose or round it. */
export const SMASH_HOP = 0.21;
export const SMASH_FLIP = 0.25;
export const SMASH_SPIN = 0.27;
/** The same for climbing a barrier hit at an angle. */
export const SMASH_HOP_GLANCE = 0.34;
export const SMASH_ROLL_GLANCE = 0.38;
/** Obstacles that would take a wider detour than this, m, can't be passed. */
export const SMASH_MAX_GAP = 3.6;
/** Speed kept per step of brushing past. */
export const SMASH_BRUSH = 0.985;
/** rad/s: how fast the car's path bends back down the road once it is clear. */
export const SMASH_TURN = 9;
/** Longest the way round may take. */
export const SMASH_SECONDS = 0.6;

/** Righting: steer held while lying on the roof or side, slower than this. */
export const RIGHTING_MAX_SPEED = 3;
export const RIGHTING_RATE = 3.9;
export const RIGHTING_ACCEL = 45;
/** Share of the weight carried while it is levered over. */
export const RIGHTING_LIFT = 0.55;

// ---------------------------------------------------------------- damage: crashes

/** BALANCE. Cost of every hit at crashBounce 0 and 1. */
export const BOUNCE_DAMAGE = [1.2, 0.65] as const;
/** Walls and pillars never cost more than at this factor, so the CRASH bands below hold from crashBounce 0. */
export const WALL_BOUNCE_DAMAGE = 0.98;
/**
 * BALANCE. Bodywork hitting the ground in a tumble: same formula as CRASH below, but flatter, so
 * the bill comes from how long it goes on rather than from the one worst landing.
 */
export const TUMBLE_SCALE = 0.9;
export const TUMBLE_EXPONENT = 1.1;
/** How much harder tumbling is on the wheels than an ordinary crash. */
export const TUMBLE_WHEEL_HURT = 3;
/**
 * BALANCE. A rolling car mostly meets the ground roof first too softly to cost anything, or on an
 * edge that another zone pays for, yet it should show. Every m/s of such a knock moves this many
 * points there from the zones that have paid, until the roof has at most this share of the damage.
 * Decides where damage shows, never how much.
 */
export const ROOF_CLAIM = 1.2;
export const ROOF_CLAIM_MOST = 0.3;
/** Share of the blow that must come down through the roof for it to be all the roof's. */
export const ROOF_FACING = 0.7;

/**
 * BALANCE. points = SCALE * max(0, dv - DEADZONE) ^ EXPONENT, dv = m/s lost along the contact
 * normal. Divided by chassisDurability.
 */
export const CRASH_SCALE = 0.148;
export const CRASH_DEADZONE = 1.0;
export const CRASH_EXPONENT = 1.75;
/** Damage scales with (mass / stock mass) ^ this. */
export const DAMAGE_MASS_EXPONENT = 0.3;
/** BALANCE. Belly hits and bottomed-out suspension; same formula, booked to `wheels`. */
export const UNDERBODY_SCALE = 0.55;
export const UNDERBODY_DEADZONE = 1.1;
export const UNDERBODY_EXPONENT = 1.45;
/**
 * BALANCE. The same for a landing on three or four wheels, within LANDING_SECONDS of touching down:
 * suspension is there to be used, so only a big drop costs anything.
 */
export const LANDING_DEADZONE = 4.5;
export const LANDING_SECONDS = 0.5;
/** Chassis up against the ground's normal (cosine) that still counts as a square landing. */
export const LANDING_FACING = 0.94;
/** BALANCE. Hits on bare rock from above cost this much more: the floor of a pit is no landing zone. */
export const ROCK_DAMAGE = 1.7;
/** BALANCE. Least a drop onto rock costs, over the square root of durability: about 8 to 12 across the cars. */
export const ROCK_FALL_POINTS = 10;
/** m below the last wheel contact with the road that makes it a drop, and s without touching rock before it. */
export const ROCK_FALL_HEIGHT = 0.8;
export const ROCK_FALL_SECONDS = 1.5;
/** BALANCE. Loose props: points = SCALE * max(0, dv - DEADZONE). */
export const PROP_SCALE = 1.35;
export const PROP_DEADZONE = 0.1;
/** Hits closer together than this (time constant, s) merge into one crash. */
export const CRASH_MERGE_SECONDS = 0.06;
/** Per-step velocity change below which a contact is just resting or scraping. */
export const CONTACT_NOISE_DV = 0.02;

// ---------------------------------------------------------------- damage: scrapes

/** BALANCE. Points per second sliding hard at SCRAPE_FULL_SPEED. */
export const SCRAPE_RATE = 1.5;
export const SCRAPE_FULL_SPEED = 45;
export const SCRAPE_MIN_SPEED = 2.5;
/** Share of the rate that applies to a feather touch; the rest scales up to full pressure. */
export const SCRAPE_LIGHT_SHARE = 0.3;
/** Contact pressure (m/s^2) counted as full. */
export const SCRAPE_FULL_PRESSURE = 14;
export const SCRAPE_EVENTS_PER_SECOND = 15;

// ---------------------------------------------------------------- damage: wheels

/** Health lost per m/s above DEADZONE when a crash lands on that corner. */
export const WHEEL_HIT_SCALE = 0.09;
export const WHEEL_HIT_DEADZONE = 4;
/** Contacts further than this from a hub (m, chassis plan view) don't touch the wheel. */
export const WHEEL_HIT_REACH = 1.25;
/** Contacts wider than this spread their force and hurt a wheel proportionally less. */
export const WHEEL_HIT_WIDTH = 0.6;
/** Health lost per m/s of bump-stop impact above DEADZONE. */
export const WHEEL_BOTTOM_SCALE = 0.022;
export const WHEEL_BOTTOM_DEADZONE = 1.2;
/** Points added to `wheels` when a wheel comes off. */
export const WHEEL_LOSS_POINTS = 2;

// ---------------------------------------------------------------- failure states

export const PULL_START_PERCENT = 50;
/** Steering pull as a share of full lock at 100% totaled, and right after it starts. */
export const PULL_STEER_SHARE = 0.55;
export const PULL_ONSET = 0.15;
export const POWER_LOSS_START_PERCENT = 80;
export const POWER_FACTOR_AT_100 = 0.35;

// ---------------------------------------------------------------- events

/** Impact speed that maps to severity 1. */
export const CRASH_FULL_SEVERITY_DV = 25;
export const LANDING_FULL_SEVERITY_DV = 9;
/** Bodywork counts as touching for this long after it last did. */
export const SHELL_CONTACT_SECONDS = 0.1;
/** Air time after which touching down emits a landing event. */
export const LANDING_MIN_AIR_SECONDS = 0.28;
export const MAX_QUEUED_IMPACTS = 64;

// ---------------------------------------------------------------- chassis collider

export const CHASSIS_FRICTION = 0.32;
export const CHASSIS_RESTITUTION = 0.12;
/** Bottom edges are chamfered so the shell rides up and over instead of catching. */
export const CHAMFER_FRONT = { length: 0.55, height: 0.17 };
export const CHAMFER_REAR = { length: 0.6, height: 0.2 };
export const CHAMFER_SIDE = { width: 0.12, height: 0.08 };
/** Nose and tail corners cut off in plan view, so they glance off walls and barrier joints. */
export const CHAMFER_CORNER = { width: 0.15, length: 0.3 };
/**
 * Gap the solver keeps around the shell (which is built smaller by the same amount). Without it a
 * shell pressed flat against a long wall sinks in slightly and Rapier invents head-on contacts.
 */
export const CONTACT_SKIN = 0.02;
/** Extra radius share kept clear between a fully compressed wheel and its guard collider. */
export const WHEEL_GUARD_SHARE = 0.9;

export interface CabinShape {
  /** Cabin footprint at the beltline and at the roof, as shares of the body's half extents. */
  baseX: number;
  roofX: number;
  baseFront: number;
  roofFront: number;
  roofRear: number;
  baseRear: number;
  /** A bonnet higher than the beltline: how high, as a share of body height, and where it ends. */
  bonnet?: { top: number; rear: number };
}

/** z shares run from -1 (nose) to +1 (tail). */
export const CABIN_SHAPES: Readonly<Record<CarModelId, CabinShape>> = {
  '86_coupe': { baseX: 0.92, roofX: 0.74, baseFront: -0.34, roofFront: -0.02, roofRear: 0.4, baseRear: 0.72 },
  v12_wedge: { baseX: 0.86, roofX: 0.62, baseFront: -0.42, roofFront: 0.05, roofRear: 0.35, baseRear: 0.7 },
  muscle_gt: { baseX: 0.9, roofX: 0.72, baseFront: -0.22, roofFront: 0.05, roofRear: 0.4, baseRear: 0.74 },
  hyper_halo: { baseX: 0.82, roofX: 0.58, baseFront: -0.5, roofFront: -0.08, roofRear: 0.25, baseRear: 0.75 },
  baja_hauler: { baseX: 0.92, roofX: 0.78, baseFront: -0.4, roofFront: -0.2, roofRear: 0.2, baseRear: 0.35 },
  micro_van: { baseX: 0.98, roofX: 0.88, baseFront: -0.92, roofFront: -0.62, roofRear: 0.94, baseRear: 0.99 },
  family_suv: { baseX: 0.97, roofX: 0.82, baseFront: -0.475, roofFront: -0.2, roofRear: 0.9, baseRear: 0.98, bonnet: { top: 0.63, rear: -0.46 } },
  crew_cab: { baseX: 0.95, roofX: 0.82, baseFront: -0.48, roofFront: -0.26, roofRear: 0.19, baseRear: 0.22, bonnet: { top: 0.66, rear: -0.47 } },
  semi: { baseX: 0.95, roofX: 0.9, baseFront: -0.484, roofFront: -0.42, roofRear: 0.08, baseRear: 0.08, bonnet: { top: 0.556, rear: -0.48 } },
  school_bus: { baseX: 0.98, roofX: 0.86, baseFront: -0.685, roofFront: -0.6, roofRear: 0.97, baseRear: 1, bonnet: { top: 0.6, rear: -0.68 } },
  motorhome: { baseX: 0.98, roofX: 0.92, baseFront: -1, roofFront: -0.86, roofRear: 0.98, baseRear: 1 },
  stretch_limo: { baseX: 0.9, roofX: 0.7, baseFront: -0.64, roofFront: -0.47, roofRear: 0.55, baseRear: 0.7 },
  fire_engine: { baseX: 1, roofX: 0.94, baseFront: -1, roofFront: -0.93, roofRear: 1, baseRear: 1 },
  ice_cream_truck: { baseX: 0.97, roofX: 0.9, baseFront: -0.74, roofFront: -0.6, roofRear: 0.98, baseRear: 1, bonnet: { top: 0.51, rear: -0.73 } },
};

// ---------------------------------------------------------------- deep water and side wind

/** BALANCE. m of water, from the bottom of the tires up, that floats a vehicle: up to half its body, within these. */
export const FLOAT_DRAFT = [0.6, 0.9] as const;
/** The first of it, m, only wets the wheels, and a flooded road drives as `gripAt` and `dragAt` say. */
export const FLOAT_WADE = 0.25;
/** The floats sit this far out, as a share of half the width and length, and never closer than this to the middle, m: a rider's legs. */
export const FLOAT_SPREAD = 0.85;
export const FLOAT_LENGTH = 0.8;
export const FLOAT_LEAST_SPREAD = 0.5;
/** Pushed right under, water lifts with this many times the weight. */
export const FLOAT_MOST_LIFT = 1.8;
/** BALANCE. Resistance to going up and down in it: 1/s, and 1/m for a hard slap. Low values bob, high ones wallow. */
export const FLOAT_DAMPING = 2.6;
export const FLOAT_SLAP = 0.6;
/** Coming out of it fast, it holds on with this share of the weight. */
export const FLOAT_HOLD = 0.5;
/** m/s: a surface that jumps moves the car no faster than this. */
export const FLOAT_MOST_RISE = 4;
/** With more than this share afloat it is off its tires for good: no flight, no tumble, no driver's aids. */
export const AFLOAT_SHARE = 0.3;
/** The current takes hold between these shares, so a flooded road still drives like a road. */
export const FLOAT_GRIP = [0.25, 0.85] as const;
/** BALANCE. How soon it moves with the current, s, and the hardest that may pull, m/s^2. */
export const FLOAT_CARRY_SECONDS = 0.8;
export const FLOAT_MOST_PULL = 18;
/** m/s: slower than this isn't a current worth pointing along. */
export const FLOAT_RUNNING = 4;
/** BALANCE. What steering and pedals still do, m/s^2, and how far off downstream full steering turns the nose, rad. */
export const FLOAT_NUDGE = 3;
export const FLOAT_STEER_ANGLE = 0.45;
/** Turning downstream: rad/s per rad off, at most, rad/s, and how firmly, 1/s. */
export const FLOAT_TURN = 1.2;
export const FLOAT_TURN_RATE = 1.2;
export const FLOAT_TURN_DAMPING = 2.5;
/** 1/s, on top of what the floats do. */
export const FLOAT_ROCK_DAMPING = 1;

/** m from the ground to the roof that catches `RoadConditions.push` in full; more catches more, by this power. */
export const PUSH_HEIGHT = 1.4;
export const PUSH_HEIGHT_POWER = 0.75;
/** What a machine with its rider on top catches. */
export const PUSH_RIDE_SHARE = 0.9;
/** It leans a vehicle over with this much, rad/s^2 per m/s^2. */
export const PUSH_LEAN = 0.07;

// ---------------------------------------------------------------- props

export const PROP_FRICTION = 0.6;
export const PROP_RESTITUTION = 0.25;
export const PROP_LINEAR_DAMPING = 0.15;
export const PROP_ANGULAR_DAMPING = 0.4;
/** What it is like to run into one. */
export interface PropNature {
  restitution: number;
  /** Air drag, and drag on turning, 1/s. */
  damping: number;
  spinDamping: number;
  /** Centre of mass below the middle, as a share of half the height. */
  ballast: number;
  /** Hops back onto its feet when it has come to rest. */
  getsUp: boolean;
  /** Share of a prop's damage that hitting it does. */
  harm: number;
}
export const PLAIN_PROP: PropNature = { restitution: PROP_RESTITUTION, damping: PROP_LINEAR_DAMPING, spinDamping: PROP_ANGULAR_DAMPING, ballast: 0, getsUp: false, harm: 1 };
/** BALANCE. A sheep bounces off like a cushion, rolls to a stop, and gets up. */
export const PROP_NATURES: Partial<Record<DynamicPropSpec['kind'], PropNature>> = {
  sheep: { restitution: 0.75, damping: 0.8, spinDamping: 0.8, ballast: 0.6, getsUp: true, harm: 0 },
  // Full of air.
  ball: { restitution: 0.7, damping: 0.12, spinDamping: 0.2, ballast: 0, getsUp: false, harm: 0.2 },
};
/** BALANCE. Getting up. */
export const GET_UP = {
  /** m/s: slower than this it has come to rest. */
  speed: 1.5,
  /** s it lies there first; everyone takes their own time. */
  wait: [0.4, 1.1],
  /** m/s upward, for one on its side a little and one on its back. It turns over in the air. */
  hop: [1.3, 2.8],
  /** Cosine of its tilt: a hop turns it as far as this, and this will do for standing. */
  upright: 0.995,
  standing: 0.93,
  /** Standing, it stops rocking at this rate, 1/s, and after this long, s, it sleeps. */
  steady: 10,
  settle: 0.8,
  /** After this many hops in one place it stays as it is: on a steep bank, or under a truck. */
  tries: 4,
} as const;
/** Of a ball the weather has thrown, 1/s: it should run away down the mountain, not settle like a barrel. */
export const BALL_DAMPING = 0.02;
/** Depth that floats a prop, as a share of its height, and its drag up and down in the water, 1/s. */
export const PROP_DRAFT = 0.6;
export const PROP_WATER_DAMPING = 3;
/** Whether water has reached a sleeping prop is looked up every this many steps. */
export const PROP_WATER_CHECK_STEPS = 12;
/** Props that fall this far below their start are parked for good. */
export const PROP_MAX_FALL = 120;

export const DEFAULT_SURFACE_FRICTION: Readonly<Record<SurfaceKind, number>> = {
  asphalt: 0.9,
  ramp: 0.7,
  bump: 0.7,
  grass: 0.7,
  rock: 0.8,
  concrete: 0.7,
  metal: 0.45,
  prop: 0.6,
};
