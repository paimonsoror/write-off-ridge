/**
 * Shared data contract. Every module (physics, vehicles, track, ui) builds against this file.
 *
 * World conventions
 *  - Units: metres, kilograms, seconds, radians, newtons.
 *  - Right-handed, Y up. The course starts near the origin and runs broadly toward -Z, dropping in Y.
 *  - Chassis space: origin = centre of the chassis box, +X = car's right, +Y = up, -Z = forward.
 *  - Wheel order everywhere: [front-left, front-right, rear-left, rear-right].
 *  - Steering input: +1 = right. Angles about an axis follow the right-hand rule.
 *
 * This file must stay free of runtime imports from three, Rapier or the DOM.
 */

import type { RollerModelId, RollerMotion } from './roller-catalog.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Pose {
  position: Vec3;
  rotation: Quat;
}

// ---------------------------------------------------------------- blueprint contract

export type CarModelId =
  | '86_coupe'
  | 'v12_wedge'
  | 'muscle_gt'
  | 'hyper_halo'
  | 'baja_hauler'
  | 'micro_van'
  | 'family_suv'
  | 'crew_cab'
  | 'semi'
  | 'school_bus'
  | 'motorhome'
  | 'stretch_limo'
  | 'fire_engine'
  | 'ice_cream_truck';

/** Machines with somebody on top. */
export type RideModelId = 'sport_bike' | 'dirt_bike' | 'quad' | 'moped' | 'kick_scooter' | 'tricycle';

export type VehicleModelId = CarModelId | RideModelId | RollerModelId;

/**
 * How the car behaves off the ground.
 *  - assist: levels itself and points where it's going. Holding handbrake unlocks tricks.
 *  - manual: no levelling. Throttle/brake pitch and steer rolls; handbrake makes it full rate.
 *  - off: flies exactly as it left the ramp. Inputs do nothing until it lands.
 */
export type AirControl = 'assist' | 'manual' | 'off';

export const AIR_CONTROLS: readonly AirControl[] = ['assist', 'manual', 'off'];

/** Where a modification bolts on. One choice per slot; see src/mods for the parts themselves. */
export type ModSlot = 'tires' | 'suspension' | 'aero' | 'body' | 'exhaust' | 'nitrous';

export const MOD_SLOTS: readonly ModSlot[] = ['tires', 'suspension', 'aero', 'body', 'exhaust', 'nitrous'];

/** Mod id per slot. A missing slot is the factory part. */
export type ModLoadout = Partial<Record<ModSlot, string>>;

/** What a lifted throttle sets off in the pipes. */
export type Overrun = 'none' | 'pops' | 'gunfire' | 'bangs' | 'hiss' | 'brake';

/** The pipes: what makes one exhaust recognisable with your eyes closed, on any engine. */
export interface ExhaustVoice {
  /** Everything above this is muffled at full throttle, Hz. */
  openHz: number;
  /** Where the pipes ring (or, below 0 dB, swallow sound). */
  tones: readonly { hz: number; q: number; db: number }[];
  /** 0 - 1. Clean to torn. */
  grit: number;
  /** 0 - 1. Hiss of gas leaving with every firing stroke, centred on `breathHz`. */
  breath: number;
  breathHz: number;
  /** 0 - 1. A second beat an octave under the firing rate, like a truck. */
  sub: number;
  /** 0 - 1. Uneven beat that stays at any speed. The car's own burble fades as it revs. */
  lope: number;
  /** -1 left to 1 right: where the outlet is. */
  pan: number;
  overrun: Overrun;
}

/** What the engine sounds like. The car sets a base and the exhaust mod reshapes it. */
export interface EngineSound {
  /**
   * How hard each cylinder is heard over one full cycle, in firing order. The length is the number of
   * cylinders. An even row hums; an uneven one rumbles, because the pattern repeats more slowly.
   */
  firing: readonly number[];
  /** 0 - 1. How much every stroke differs from the last. At 0 it is an organ pipe, not an engine. */
  rough: number;
  idleRpm: number;
  redlineRpm: number;
  /** Seconds the revs lag behind the throttle. Heavy old engines swell, racing engines snap. */
  flywheel: number;
  /** 0 - 3, 1 = a normal road car. */
  loudness: number;
  /** 0 - 1. Soft puffs to sharp cracks. */
  rasp: number;
  /** 0 - 1. Uneven, lumpy beat at low rpm. */
  burble: number;
  /** 0 - 1. How much of the exhaust's overrun you get when lifting off the throttle. */
  crackle: number;
  /** 0 - 1. Turbo or supercharger whistle that climbs with rpm. */
  whine: number;
  /** Something loose that clatters along over bumps. `hz`: a low ladder or high teacups. */
  rattle?: { amount: number; hz: number };
  /** Plays a tune from the roof, which goes sour as the vehicle falls apart. */
  hasChime?: boolean;
  /** Has no engine: all there is to hear is this, rolling. Nothing else in here matters then. */
  rolls?: RollerModelId;
  voice: ExhaustVoice;
}

/** A nitrous system. Absent when none is fitted. */
export interface NitrousSpec {
  /** Seconds of boost in a full bottle. */
  seconds: number;
  /** Extra push, newtons. */
  thrust: number;
  /** Chance-free rupture rule: a hit at least this hard (m/s) with gas left sets the bottle off. */
  ruptureSpeed: number;
  /** Velocity change of a full-bottle blast, m/s. Scales with the gas left. */
  blastSpeed: number;
}

/** A bolt-on piece that physics can knock off. */
export interface ModPartSpec {
  /** Unique on the car, e.g. "front_splitter". */
  id: string;
  /** A fixture came with the vehicle: roof boxes, ladders, a giant cone. */
  slot: ModSlot | 'fixture';
  /** Box around the piece, in chassis space. */
  position: Vec3;
  halfExtents: Vec3;
  /** Contact speed (m/s) that tears it off. Low for a splitter scraping a bump, higher for a wing. */
  breakSpeed: number;
  /** Added while attached, in slider units; gone once the piece is lost. */
  downforce: number;
  /** Added drag while attached, in newtons per (m/s)^2. */
  drag: number;
  massKg: number;
}

export interface LostPartEvent {
  partId: string;
  worldPoint: Vec3;
  /** Velocity of the piece as it leaves the car. */
  velocity: Vec3;
  /** Set when a nitrous bottle bursts: how big the blast is, 0..1. */
  blast01?: number;
}

export interface VehicleConfig {
  modelId: VehicleModelId;
  /** 800 - 3000 */
  massKg: number;
  /** 10 - 100 */
  suspensionStiffness: number;
  /** 1 - 20 */
  suspensionDamping: number;
  /** 0.1 - 1.0. Ground clearance under the chassis box at rest, metres. */
  rideHeight: number;
  /** 0.5 - 3.0 */
  tireGrip: number;
  /** 0 - 500 */
  downforce: number;
  /** 0.5 - 2.0 */
  chassisDurability: number;
  /**
   * 0 - 1. How much crash energy becomes bounce and spin instead of crumple. High: each hit costs
   * less, but one bad landing turns into a long, violent tumble. Low: hits hurt more and stop you.
   */
  crashBounce: number;
  airControl: AirControl;
  /** Absent means factory parts everywhere. */
  mods?: ModLoadout;
}

export interface RunTelemetry {
  speedKmh: number;
  /** 1..n forward, 0 neutral, -1 reverse. Null for whatever has no gears. */
  gear: number | null;
  distanceMeters: number;
  trackLengthMeters: number;
  currentZone: string;
  /** 0.0 - 100.0 */
  totaledPercent: number;
  isFinished: boolean;
  isWrecked: boolean;
}

export type TunableKey = Exclude<keyof VehicleConfig, 'modelId' | 'airControl' | 'mods'>;

export interface TunableLimit {
  min: number;
  max: number;
  step: number;
}

/** Slider ranges for cars. `limitsOf` in the vehicle catalog has them for any vehicle. */
export const CONFIG_LIMITS: Readonly<Record<TunableKey, TunableLimit>> = {
  massKg: { min: 800, max: 3000, step: 10 },
  suspensionStiffness: { min: 10, max: 100, step: 1 },
  suspensionDamping: { min: 1, max: 20, step: 0.5 },
  rideHeight: { min: 0.1, max: 1.0, step: 0.01 },
  tireGrip: { min: 0.5, max: 3.0, step: 0.05 },
  downforce: { min: 0, max: 500, step: 5 },
  chassisDurability: { min: 0.5, max: 2.0, step: 0.05 },
  crashBounce: { min: 0, max: 1, step: 0.05 },
};

// ---------------------------------------------------------------- damage

export type DamageZone = 'front' | 'rear' | 'left' | 'right' | 'roof' | 'wheels';

export const DAMAGE_ZONES: readonly DamageZone[] = ['front', 'rear', 'left', 'right', 'roof', 'wheels'];

export interface DamageState {
  /** 0 - 100. Always equals the sum of `zones`. */
  totaledPercent: number;
  /** Totaled-% points contributed by each zone. Underbody hits count as `wheels`. */
  zones: Readonly<Record<DamageZone, number>>;
  isWrecked: boolean;
  /** -1..1 steering bias caused by damage (0 below 50% totaled). */
  steeringPull: number;
  /** 0..1 engine output multiplier (1 below 80% totaled). */
  enginePowerFactor: number;
}

export type SurfaceKind =
  | 'asphalt'
  | 'ramp'
  | 'bump'
  | 'grass'
  | 'rock'
  | 'concrete'
  | 'metal'
  | 'prop';

export interface ImpactEvent {
  kind: 'crash' | 'scrape' | 'landing';
  zone: DamageZone;
  /** Set when a specific wheel took the hit. */
  wheelIndex: number | null;
  /** 0..1, for scaling visuals, camera shake and sound. */
  severity: number;
  /** Totaled-% points this event added (0 is allowed for harmless scrapes). */
  damagePoints: number;
  worldPoint: Vec3;
  /** Unit normal pointing away from the obstacle, toward the car. */
  worldNormal: Vec3;
  /** Contact point in chassis space. */
  localPoint: Vec3;
  surface: SurfaceKind;
  /** The trailer took the hit: `localPoint` is in its space and `zone` is a side of it. The points count as `rear`. */
  body?: 'trailer';
}

// ---------------------------------------------------------------- physics

export interface DriverInput {
  /** 0..1 */
  throttle: number;
  /** 0..1. Acts as reverse once the car is nearly stopped. */
  brake: number;
  /** -1 (left) .. +1 (right) */
  steer: number;
  /** On the ground: handbrake. In the air: full-rate flips and rolls, unless `airControl` is off. */
  handbrake: boolean;
  /** Boost while held, if nitrous is fitted and there is gas left. */
  nitrous?: boolean;
}

export interface WheelState {
  /** Wheel hub centre in chassis space, including current suspension travel. */
  localPosition: Vec3;
  /** Radians about chassis +Y (positive = wheel points left). */
  steerAngle: number;
  /** Accumulated radians about chassis +X. Assign to `mesh.rotation.x`; rolling forward decreases it. */
  spinAngle: number;
  isGrounded: boolean;
  /** 0 = fully extended, 1 = bump stop. */
  compression: number;
  /** 0 = rolling cleanly, >= 1 = fully sliding. */
  slip: number;
  /** 1 = fine, 0 = destroyed. */
  health: number;
  /** True once the wheel has come off. The view hides it and throws a loose one. */
  isDetached: boolean;
  /** World-space contact point; only meaningful while grounded. */
  contactPoint: Vec3;
  surface: SurfaceKind;
}

/** A rider's body, limb by limb, in the order `RiderState.parts` uses. */
export const RIDER_PARTS = [
  'pelvis', 'torso', 'head',
  'upper_arm_l', 'upper_arm_r', 'forearm_l', 'forearm_r',
  'thigh_l', 'thigh_r', 'shin_l', 'shin_r',
] as const;
export type RiderPart = (typeof RIDER_PARTS)[number];

export interface RiderState {
  /** False: seated, and the view poses them on the machine. True: off it, and `parts` says where they are. */
  isThrown: boolean;
  /** Thrown, and both rider and machine have come to rest. */
  isSettled: boolean;
  /** World pose of each limb's centre, long axis along local Y. Only meaningful while thrown. */
  parts: readonly Pose[];
}

/** Something towed, with a mind of its own. Its space is centred on its box, with the front at -Z. */
export interface TrailerState {
  position: Vec3;
  rotation: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  /** False once the hitch has let go. It carries on down the mountain by itself. */
  isHitched: boolean;
  /** Left and right, in trailer space. Each stands for every wheel on its side. */
  wheels: readonly [WheelState, WheelState];
}

export interface VehicleState {
  /** Chassis-centre pose, interpolated for rendering. */
  position: Vec3;
  rotation: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  /** m/s along the car's forward axis; negative when reversing. */
  forwardSpeed: number;
  speedKmh: number;
  gear: number;
  /** 0 = idle, 1 = redline. */
  rpm01: number;
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  /** 0 = cold, 1 = fully faded. Brakes lose force as this climbs. */
  brakeHeat01: number;
  isAirborne: boolean;
  airTimeSeconds: number;
  /** Carried by deep water. Only on courses that have some. */
  isAfloat?: boolean;
  /** Gas left, 0..1. Absent when no nitrous is fitted. */
  nitrous01?: number;
  isBoosting?: boolean;
  /** True when the roof points more down than up; for a roller, when it has fallen flat and needs help. */
  isUpsideDown: boolean;
  /**
   * Always four. A bike's left and right wheel sit almost together and are drawn as one; so is a
   * tricycle's front pair.
   */
  wheels: readonly [WheelState, WheelState, WheelState, WheelState];
  /** Absent in cars. A roller's is there from the start, and thrown once whoever was inside is out. */
  rider?: RiderState;
  /** Only for machines that are nothing but a wheel. Their pose is the carriage's: no spin in it. */
  roller?: RollerMotion;
  /** Only for vehicles that tow one. */
  trailer?: TrailerState;
}

export interface PropState {
  id: number;
  position: Vec3;
  rotation: Quat;
}

/** Start partway down the course, already moving. */
export interface RollingStart {
  distanceMeters: number;
  lateral: number;
  speedKmh: number;
}

export interface PhysicsEngine {
  /** Interpolated state; the object is reused between frames, so copy anything you keep. */
  readonly vehicle: VehicleState;
  readonly damage: DamageState;
  /** Props that moved during the last `step`. */
  readonly movedProps: readonly PropState[];
  /** Respawn the car with zero damage and props back in place, at `track.spawn` unless `start` is given. */
  reset(config: VehicleConfig, start?: RollingStart): void;
  /** Advance by a render-frame delta. Internally fixed-step with an accumulator. */
  step(dtSeconds: number, input: DriverInput): void;
  /** Impacts since the last call. Clears the queue. */
  drainImpacts(): ImpactEvent[];
  /** Bolt-on parts torn off since the last call. */
  drainLostParts(): LostPartEvent[];
  /** Takes all the speed out of the vehicle, right where it is. */
  halt(): void;
  /** One blast of air under whatever is left of it: up, further down the course, and to the side `steer` says, -1 to 1. */
  airbag(steer: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- track

export type ColliderShape =
  | { type: 'box'; halfExtents: Vec3 }
  /** Axis along local Y. */
  | { type: 'cylinder'; halfHeight: number; radius: number }
  /** Convex hull of xyz triples in local space. */
  | { type: 'hull'; points: Float32Array }
  /** Static triangle mesh, counter-clockwise front faces. */
  | { type: 'trimesh'; vertices: Float32Array; indices: Uint32Array };

export interface ColliderSpec {
  shape: ColliderShape;
  position: Vec3;
  rotation: Quat;
  surface: SurfaceKind;
  friction?: number;
  restitution?: number;
}

/** A knock-about object. Starts asleep. The course uses the first three, survival stages the rest. */
export interface DynamicPropSpec {
  id: number;
  kind: 'barrel' | 'cone' | 'crate' | 'sheep' | 'car' | 'container' | 'bus' | 'caravan' | 'boat' | 'cabinet' | 'ball';
  shape: Exclude<ColliderShape, { type: 'trimesh' }>;
  massKg: number;
  position: Vec3;
  rotation: Quat;
}

export interface TrackZone {
  id: 'run_in' | 'bumps' | 'launch_ramps' | 'pillar_gauntlet' | 'meat_grinder' | 'run_out';
  /** Callout text, e.g. "Bumps". Becomes `RunTelemetry.currentZone`. */
  name: string;
  startM: number;
  endM: number;
}

/** Road-surface frame at a distance along the centreline. All vectors are unit length. */
export interface TrackFrame {
  position: Vec3;
  /** Direction of travel. */
  tangent: Vec3;
  /** Toward the right-hand road edge. */
  right: Vec3;
  /** Road surface normal. */
  up: Vec3;
}

/** Flat description of a hazard, for the test driver and balance tools. */
export interface ObstacleInfo {
  kind: 'speed_bump' | 'washboard' | 'ramp' | 'gap' | 'pillar' | 'barrier' | 'drop' | 'narrows' | 'prop' | 'ice' | 'water' | 'drift';
  /** Metres along the centreline to the obstacle's start. */
  distance: number;
  length: number;
  /** Signed metres from the centreline (+ = right). */
  lateral: number;
  halfWidth: number;
  /** True when a clean run must steer around it (solid pillars, barriers). */
  isSolid: boolean;
}

/**
 * What the weather has done to a course. Asked about every wheel 120 times a second, so keep the
 * functions cheap and free of allocation.
 */
export interface RoadConditions {
  /** Grip left, as a share of dry: 1 is dry, 0.1 sheet ice. `speed` in m/s, as deep water only floats a fast tire. */
  gripAt(surface: SurfaceKind, position: Vec3, speed: number): number;
  /** Extra rolling drag as a share of the load on the wheel: 0 is dry, 0.15 deep snow. Only asked for wheels on the ground. */
  dragAt(surface: SurfaceKind, position: Vec3): number;
  /** World velocity of the air, m/s. Pushes on everything, most of all on what is off the ground. */
  readonly wind: Vec3;
  /**
   * Called before every physics step, for weather that moves: gusts, slides, things coming down the
   * mountain. `car` is the chassis centre; `throwProp` wakes a prop and gives it a velocity.
   */
  advance?(dtSeconds: number, car: Vec3, throwProp: (id: number, velocity: Vec3) => void): void;
  /** Called on every respawn, so each run gets the same weather. */
  reset?(): void;
  /** How hard it is blowing right now, 0 between gusts to 1 at the height of one. */
  readonly gust01?: number;
  /**
   * m/s^2, world axes: a side wind that moves a tall vehicle most, whatever it weighs. This much for
   * an ordinary car, up to about twice as much for a bus or a truck. On top of `wind`.
   */
  readonly push?: Vec3;
  /** Water deep enough to float a car: a flood, or a river at the bottom of a pit. */
  readonly water?: DeepWater;
}

export interface DeepWater {
  /** World height of the surface here, or -Infinity where there is none. Moves with `advance`; cars ride any swell in it. */
  surfaceAt(position: Vec3): number;
  /** Which way and how fast it is running here, m/s, written into `out`. */
  currentAt(position: Vec3, out: Vec3): void;
}

/** What the weather on a course sounds like. All 0 - 1. */
export interface WeatherSound {
  /** 0.3 patters, 1 drowns out a small engine. */
  rain: number;
  wind: number;
  /** How far snow or water quiets the tires: 0 squeals like dry asphalt, 1 only crunches. */
  hush: number;
}

export interface TrackLayout {
  /** Absent in fine weather. */
  conditions?: RoadConditions;
  lengthMeters: number;
  /** Drivable asphalt width, edge to edge. */
  roadWidth: number;
  /** On the road surface at the start line; -Z of the rotation faces down the course. */
  spawn: Pose;
  zones: readonly TrackZone[];
  colliders: readonly ColliderSpec[];
  props: readonly DynamicPropSpec[];
  obstacles: readonly ObstacleInfo[];
  /** Clamped to [-50, lengthMeters + run-out]. */
  frameAt(distance: number): TrackFrame;
  /** Project a world position onto the course. `hint` (last known distance) keeps this O(1). */
  locate(position: Vec3, hint?: number): { distance: number; lateral: number; height: number };
  zoneAt(distance: number): TrackZone;
  /** True when the car has left the course for good (over the edge, fallen through). */
  isOutOfBounds(position: Vec3, hint?: number): boolean;
  /** Height of the land under a point: the road, or the mountainside below it. Ignores obstacles. */
  groundHeight(position: Vec3, hint?: number): number;
}

// ---------------------------------------------------------------- survival stages

/** One enormous jump over something it would be a shame to land on. */
export interface StageSpec {
  /** Stable, for saves: "forty_cars". */
  id: string;
  /** "Forty Cars" */
  name: string;
  /** One dry line for the stage picker. */
  brief: string;
  /** What is being jumped, for "cleared 31 of 40 cars". */
  unit: { one: string; many: string };
  count: number;
}

/** A stage is a very short course: run-in, lip, targets, landing, run-out. */
export interface StageLayout extends TrackLayout {
  stage: StageSpec;
  /** Distance at which the ramp ends. */
  lipMeters: number;
  /** Far edge of each target along the course, in order. */
  targetMeters: readonly number[];
  /** Where the landing area begins. */
  landingMeters: number;
}

export interface StageResult {
  stage: StageSpec;
  cleared: number;
  /** Lip to first touchdown, metres. */
  jumpMeters: number;
  /** Came to rest or rolled out under its own power, right way up and under 100% totaled. */
  hasSurvived: boolean;
  points: number;
}

export type StagePhase = 'in_run' | 'flight' | 'aftermath' | 'over';

export interface ScoreLine {
  label: string;
  points: number;
}

export interface StageReport extends StageResult {
  /** What the points were for, biggest first. */
  lines: readonly ScoreLine[];
  isCleanSweep: boolean;
  /** Speed leaving the ramp, or 0 if it never did. */
  lipKmh: number;
  hasLandedOnWheels: boolean;
  /** Full flips and rolls before touching down. */
  turns: number;
  /** Targets skipped over after touching down. */
  bounced: number;
  /** Bystanders knocked about. */
  propsHit: number;
}

/** How an attempt is going, for the dashboard. */
export interface StageProgress {
  phase: StagePhase;
  /** Metres of ramp left; negative once in the air. */
  toLipMeters: number;
  /** Targets behind the car so far. Final from `aftermath` on. */
  cleared: number;
  jumpMeters: number;
}

// ---------------------------------------------------------------- crash tests

/** How a crash test is going. */
export interface CrashProgress {
  /** On the way to an accident, having one, or done with it. */
  phase: 'drive' | 'crash' | 'over';
  /** 1 for the first. */
  round: number;
  rounds: number;
  /** What this round's accidents are multiplied by: one more for every form. */
  times: number;
  forms: number;
  formCount: number;
  hasAirbag: boolean;
  /** For everything hit in this round. Comes on top of `stuntPoints`. */
  thingPoints: number;
  /** Points of the rounds before this one. */
  banked: number;
}

export interface CrashReport {
  spec: import('../crash/plan.ts').CrashSpec;
  /** How many forms there are to collect in a round. */
  formCount: number;
  rounds: readonly import('../crash/score.ts').CrashRound[];
}

/** The best crash test somewhere, all rounds together. */
export interface CrashRecord {
  points: number;
  modelId: VehicleModelId;
}

/** The highest-scoring attempt at a stage, in any vehicle. */
export interface StageRecord {
  points: number;
  cleared: number;
  jumpMeters: number;
  modelId: VehicleModelId;
}

export interface StageChoice {
  /** The stage or course picked last, or null for the first downhill run. */
  selected: string | null;
  /** By stage id. Missing means never attempted. */
  records: Readonly<Partial<Record<string, StageRecord>>>;
  /** Likewise for the crash tests. */
  crashes?: Readonly<Partial<Record<string, CrashRecord>>>;
  /** The downhill run, with its bests over all vehicles. */
  downhill: DownhillBest;
  /** The other downhill courses, by id. */
  courses?: Readonly<Partial<Record<string, DownhillBest>>>;
  /** The ten best at a course or stage, best first. The first course goes by its own id, "coast". */
  board?(placeId: string): readonly import('../core/leaderboard.ts').BoardEntry[];
}

export interface DownhillBest {
  lengthMeters: number;
  bestMeters: number | null;
  bestTotaled: number | null;
}

// ---------------------------------------------------------------- run outcome + UI

export type RunOutcome =
  /** Crossed the line. */
  | 'finished'
  /** Hit 100% totaled. */
  | 'wrecked'
  /** Stopped or flipped with no way to continue. */
  | 'stranded'
  /** Left the road over the edge of the mountain. */
  | 'overboard'
  /** The rider came off and stayed off. */
  | 'thrown'
  /** Player pressed Finish. */
  | 'retired';

/** One flip, roll or crash worth talking about. */
export interface StuntEvent {
  kind: 'trick' | 'crash';
  /** Ready to display, e.g. "Double barrel roll" or "Tumbled 4 times". */
  label: string;
  points: number;
  /** Trick landed on its wheels. Always false for crashes. */
  isLanded: boolean;
  /** Seconds into the run when it began and ended. */
  startS: number;
  endS: number;
  distanceMeters: number;
}

export interface HudFrame extends RunTelemetry {
  /** 0..1 */
  rpm01: number;
  elapsedSeconds: number;
  isAirborne: boolean;
  airTimeSeconds: number;
  /** 0 = cold, 1 = fully faded. */
  brakeHeat01: number;
  damage: DamageState;
  /** Gas left, 0..1, or absent when no nitrous is fitted. */
  nitrous01?: number;
  isBoosting?: boolean;
  /** Label of the trick or tumble in progress, updated live, or null. */
  liveStunt: string | null;
  /** The most recent scored stunt. A new object identity means a new stunt. */
  lastStunt: StuntEvent | null;
  /** Points for tricks and accidents so far. */
  stuntPoints: number;
  /** What the disaster going on right now is multiplied by; 1 when there is none. */
  disasterTimes?: number;
  /** Only in survival mode. */
  stage?: StageProgress;
  /** Only in a crash test. */
  crash?: CrashProgress;
}

export interface RunSummary {
  outcome: RunOutcome;
  /** The downhill course it was on; absent at a jump. */
  courseId?: string;
  config: VehicleConfig;
  telemetry: RunTelemetry;
  damage: DamageState;
  elapsedSeconds: number;
  topSpeedKmh: number;
  longestAirSeconds: number;
  /** Time spent on the roof, all told. */
  upsideDownSeconds?: number;
  /** The hottest the brakes got: 0 cold, 1 fully faded. */
  peakBrakeHeat01?: number;
  /** Best distance for this car before this run, or null on the first run. */
  previousBestMeters: number | null;
  /** Lowest totaled % over finished runs before this one, or null if never finished. */
  previousBestTotaled: number | null;
  /** Best first. */
  stunts: readonly StuntEvent[];
  stuntPoints: number;
  previousBestStuntPoints: number | null;
  /** True when there is a stunt or crash to watch again. */
  canReplay: boolean;
  /** The one number for the run, and every line it is the sum of. */
  score?: import('../core/score.ts').ScoreReport;
  /** The ten best here, and this run's way in. */
  board?: import('../core/leaderboard.ts').BoardOffer;
  /** Photographs of the best moments, in the order they happened. */
  evidence?: readonly import('../look/evidence.ts').Evidence[];
  /** Only in survival mode, where these are the results that count. */
  stage?: { report: StageReport; previousBest: StageRecord | null };
  /** Only after a crash test. */
  crash?: { report: CrashReport; previousBest: CrashRecord | null };
}

export type CameraMode = 'chase' | 'far' | 'hood' | 'cockpit' | 'trackside';

/** Cycle order for the C key. */
export const CAMERA_MODES: readonly { mode: CameraMode; label: string }[] = [
  { mode: 'chase', label: 'Chase' },
  { mode: 'far', label: 'Far chase' },
  { mode: 'hood', label: 'Hood' },
  { mode: 'cockpit', label: 'Cockpit' },
  { mode: 'trackside', label: 'Trackside' },
];

export interface UiCallbacks {
  /** Garage edits; the game previews the car live. */
  onConfigChange(config: VehicleConfig): void;
  onLaunch(config: VehicleConfig): void;
  /** Choose where the next launch goes: a survival stage, or null for the downhill run. */
  onStageChange(stageId: string | null): void;
  /** Words to stand behind the car in the garage, or null for none. */
  onHeadline(headline: Headline | null): void;
  /**
   * Where a point on the car is on the screen, as fractions from the top left. `spot` is in fractions
   * of the body's half size: x right, y up, z back. Cheap enough to call every frame.
   */
  locateOnCar(spot: readonly [x: number, y: number, z: number]): { x: number; y: number };
  /** Restart the run with the same config. */
  onRestart(): void;
  /** Set off the airbag of a crash test. */
  onAirbag(): void;
  /** End the run now and show the summary. */
  onFinishRun(): void;
  /** Stop the clock, or start it again; the game then calls `setPaused`. */
  onPause(isPaused: boolean): void;
  /** Back to the garage, keeping the current config. */
  onTweak(): void;
  onToggleMute(muted: boolean): void;
  /** Switch to the next camera; the game then calls `setCamera`. */
  onCycleCamera(): void;
  /** Play the run's best moment; the game then calls `showReplay`. */
  onWatchReplay(): void;
  /** Leave the replay; the game then calls `showPostRun` again with the same summary object. */
  onExitReplay(): void;
}

/** A part of the screen, as fractions of its size from the top left. */
export interface ScreenArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Words in letters the size of a billboard, standing behind the car. */
export interface Headline {
  text: string;
  color: string;
  /** Where on the screen. The letters fill it. */
  area: ScreenArea;
}

/** The part of the screen left for the car, and where to look at it from. */
export interface CarArea extends ScreenArea {
  /** Metres away, for a car; the game stands closer to small things and further from big ones. */
  distance?: number;
  /** Metres above the car. */
  height?: number;
}

export interface GameUi {
  showGarage(config: VehicleConfig, stages: StageChoice): void;
  /** What the open garage or claim leaves clear for the car. Measures the page, so not for every frame. */
  carArea(): CarArea;
  /** With a stage, the dashboard is about the jump, and with a crash test about that; otherwise about the way down. */
  showHud(zones: readonly TrackZone[], trackLengthMeters: number, stage?: StageLayout, crash?: CrashProgress): void;
  /** Called every frame while racing; must not allocate heavily or force layout. */
  updateHud(frame: HudFrame): void;
  showPostRun(summary: RunSummary): void;
  /** Clear the screen for a replay, apart from a small label and a way out. */
  showReplay(label: string): void;
  /** Reflect the mute state (saved preference at start-up, or the M key). Must not call back. */
  setMuted(muted: boolean): void;
  /** Reflect the current camera (saved preference at start-up, C key, or button). Must not call back. */
  setCamera(mode: CameraMode): void;
  /** The run stands still, with ways on from there over the dashboard. */
  setPaused(isPaused: boolean): void;
  /** Short centre-screen message, e.g. a countdown or "FINISH". */
  flash(message: string, durationMs?: number): void;
  dispose(): void;
}
