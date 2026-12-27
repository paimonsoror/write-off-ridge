import RAPIER from '@dimforge/rapier3d-compat';
import { BOOST, boostPitch, NitrousSystem, resolveVehicle, runningLoads } from '../mods/index.ts';
import type { ResolvedVehicle, RunningLoads } from '../mods/index.ts';
import type { DriverInput, RoadConditions, SurfaceKind, Vec3, Quat, VehicleConfig } from '../shared/contract.ts';
import { isRide, restHubY, specOf } from '../shared/vehicle-catalog.ts';
import type { TrailerSpec, VehicleSpec } from '../shared/vehicle-catalog.ts';
import { TRAILER_DRAG } from './towing/tuning.ts';
import * as T from './tuning.ts';
import { Floats } from './floating.ts';
import { clamp, lerp, moveToward, smoothstep } from './math.ts';

const G = T.GRAVITY;
/** Share of a contact's velocity that friction may cancel per step; below 1 for stability. */
const STICTION_RELAX = 0.5;
const RAY_HEADROOM_SHARE = 0.8;

/** Everything about a car that follows from its config. Only losing bolt-on parts changes it during a run. */
export interface VehicleParams {
  config: VehicleConfig;
  spec: VehicleSpec;
  mass: number;
  stockMass: number;
  /** Local axes: x = pitch, y = yaw, z = roll. */
  inertia: Vec3;
  /** Share of static load per wheel, front then rear. */
  axleLoad: readonly [number, number];
  spring: number;
  damper: number;
  bumpTravel: number;
  /** Share of the helper spring's and bump stop's push that comes back. */
  rebound: number;
  helperForce: number;
  restY: number;
  rollCenter: number;
  /** The same for forces along the car: how far up from the ground they act. */
  pitchCenter: number;
  mu: number;
  peakSlip: number;
  /** Friction of the rear tyres beside the front ones. */
  rearGrip: number;
  rolling: number;
  downforce: number;
  drag: number;
  gearTop: number[];
  wheelMass: number;
  hopSpeed: number;
  mods: ResolvedVehicle;
  /** What the bolt-on parts still attached add up to. */
  loads: RunningLoads;
  partDownforce: number;
  /** Share of the engine's and brakes' force left after spinning heavier wheels. */
  wheelShare: number;
  /** Cold brake capacity in g of the stock mass. */
  brakeG: number;
  /** All 1 for anything the size of a car. How fast its brakes heat up... */
  brakeToil: number;
  /** ...how quickly it answers the controls, on the ground and in the air... */
  agility: number;
  /** ...how much slower it rolls in a tumble, and how much longer. */
  tumbleSize: number;
  tumbleSpan: number;
  /** Extra push from nitrous. */
  heft: number;
}

/** What it weighs beside the heaviest ordinary car, at least 1. A trailer is weighed by itself. */
export function heftOf(spec: VehicleSpec): number {
  return Math.max(1, (spec.trailer?.tractorKg ?? spec.stock.massKg) / T.HEFT_FROM_KG);
}

export function effectiveMass(config: VehicleConfig, heft = 1): number {
  return Math.max(500, config.massKg + (config.chassisDurability - 1) * T.PLATING_KG_PER_DURABILITY * heft);
}

/** What `heft` and size change. */
export function burdenOf(heft: number, halfExtents: Vec3): Pick<VehicleParams, 'heft' | 'brakeG' | 'brakeToil' | 'agility' | 'tumbleSize' | 'tumbleSpan'> {
  return {
    heft,
    brakeG: T.BRAKE_G * Math.pow(heft, -T.HEFT_BRAKES),
    brakeToil: Math.pow(heft, T.HEFT_BRAKE_HEAT),
    agility: Math.pow(heft, -T.HEFT_AGILITY),
    tumbleSize: Math.max(1, Math.hypot(halfExtents.x, halfExtents.y) / T.TUMBLE_CAR_RADIUS),
    tumbleSpan: Math.pow(heft, T.HEFT_TUMBLE_SECONDS),
  };
}

export function deriveParams(raw: VehicleConfig): VehicleParams {
  const mods = resolveVehicle(raw);
  // `config` and `spec` are the car as built; `base` is what the sliders say and `factory` what it left the works as.
  const { spec, config, base } = mods;
  const loads = runningLoads(mods, 0);
  const factory = specOf(config.modelId);
  const stock = factory.stock;
  const { trailer, axleOffset = 0 } = spec;
  const heft = heftOf(factory);
  // Cargo rides behind. The tractor only feels what rests on its hitch.
  const mass = effectiveMass(config, heft) - (trailer ? base.massKg - trailer.tractorKg : 0);
  const stockCargo = trailer ? stock.massKg - trailer.tractorKg : 0;
  const stockMass = effectiveMass(stock, heft) - stockCargo;
  const { x: hx, y: hy, z: hz } = spec.halfExtents;
  const front = 0.5 - (spec.centerOfMass.z - axleOffset) / spec.wheelbase;
  const rate = T.SPRING_BASE + T.SPRING_PER_UNIT * config.suspensionStiffness;
  const spring = rate * heft;
  const stiff01 = (config.suspensionStiffness - 10) / 90;
  const grip01 = (config.tireGrip - 0.5) / 2.5;
  const stockComHeight = stock.rideHeight + hy + factory.centerOfMass.y;
  const mu = T.MU_BASE + T.MU_PER_GRIP * config.tireGrip;
  const nearAxle = spec.wheelbase / 2 - Math.abs(spec.centerOfMass.z - axleOffset);
  const comHeight = config.rideHeight + hy + spec.centerOfMass.y;
  const rollCenter = T.ROLL_CENTER_SHARE * stockComHeight + T.ROLL_CENTER_RISE * mods.rollSupport * Math.max(0, comHeight - stockComHeight);

  // Body drag is calibrated so the stock car just reaches its catalogue top speed on the flat.
  const vTop = spec.topSpeedKmh / 3.6;
  const rollingOf = (grip: number): number => T.ROLLING_BASE + T.ROLLING_PER_GRIP * grip;
  const netDownforce = (df: number): number => T.DOWNFORCE_COEFF * (df - T.BODY_LIFT);
  const thrust = (factory.enginePowerKw * 1000 * T.DRIVETRAIN_EFFICIENCY) / vTop;
  const stockLoad = (stockMass + stockCargo) * G + netDownforce(stock.downforce) * vTop * vTop;
  const extraDrag = (c: VehicleConfig): number =>
    T.DOWNFORCE_DRAG_COEFF * c.downforce + T.DURABILITY_DRAG_COEFF * (c.chassisDurability - 1);
  const bodyDrag = Math.max(
    T.BODY_DRAG_MIN,
    (thrust - rollingOf(stock.tireGrip) * stockLoad) / (vTop * vTop) - extraDrag(stock) - (trailer ? TRAILER_DRAG : 0),
  );

  const n = spec.gearCount;
  const redline = vTop * T.TOP_GEAR_REDLINE_SHARE;
  const ratio = Math.pow(T.FIRST_GEAR_REDLINE_SHARE / T.TOP_GEAR_REDLINE_SHARE, 1 / (n - 1));
  const gearTop = Array.from({ length: n }, (_, i) => redline * mods.tires.gearing * Math.pow(ratio, n - 1 - i));

  return {
    config,
    spec,
    mass,
    stockMass,
    inertia: {
      x: (mass / 3) * (hy * hy + hz * hz) * T.PITCH_INERTIA_SCALE,
      y: (mass / 3) * (hx * hx + hz * hz) * T.YAW_INERTIA_SCALE,
      z: (mass / 3) * (hx * hx + hy * hy) * T.ROLL_INERTIA_SCALE,
    },
    axleLoad: trailer ? hitchedLoad(spec, trailer, front, stock.massKg, stockMass) : [front / 2, (1 - front) / 2],
    spring,
    damper: T.DAMPER_PER_UNIT * config.suspensionDamping * heft,
    bumpTravel: T.BUMP_TRAVEL_BASE + T.BUMP_TRAVEL_PER_RIDE * config.rideHeight,
    rebound: lerp(
      T.LANDING_REBOUND[0],
      T.LANDING_REBOUND[1],
      smoothstep(T.REBOUND_DAMPING_LOOSE, T.REBOUND_DAMPING_TIGHT, config.suspensionDamping),
    ),
    helperForce:
      T.HELPER_G * G * stockMass * Math.sqrt(rate / (T.SPRING_BASE + T.SPRING_PER_UNIT * 40)),
    restY: restHubY(spec, config.rideHeight),
    rollCenter,
    pitchCenter: Math.max(rollCenter, comHeight - (T.PITCH_SHIFT_MAX * nearAxle) / mu),
    mu,
    peakSlip: mods.tires.slipAngle * lerp(T.PEAK_SLIP_ANGLE_LOW_GRIP, T.PEAK_SLIP_ANGLE_HIGH_GRIP, grip01),
    rearGrip: T.REAR_GRIP_BONUS * (spec.rearGrip ?? 1),
    rolling: mods.tires.rolling * rollingOf(config.tireGrip),
    downforce: netDownforce(base.downforce),
    drag: bodyDrag + extraDrag(base) + loads.drag,
    gearTop,
    wheelMass: T.UNSPRUNG_SHARE * stockMass + mods.tires.extraWheelKg,
    hopSpeed: lerp(T.HOP_SPEED_SOFT, T.HOP_SPEED_STIFF, stiff01),
    mods,
    loads,
    partDownforce: T.DOWNFORCE_COEFF * loads.downforce,
    wheelShare: mass / (mass + mods.tires.spinMassKg),
    ...burdenOf(heft, spec.halfExtents),
    ...(trailer && { brakeToil: Math.pow(heft, T.HEFT_BRAKE_HEAT) * (base.massKg / stock.massKg) }),
  };
}

/** Static load per wheel, front then rear, as shares of the tractor's own weight, with a stock trailer resting on it. */
function hitchedLoad(spec: VehicleSpec, trailer: TrailerSpec, front: number, rigKg: number, tractorKg: number): [number, number] {
  const { pin, axleZ, centerOfMass: c, hitch } = trailer;
  const onPin = ((rigKg - trailer.tractorKg) * (axleZ - c.z)) / (axleZ - pin.z) / tractorKg;
  const rear = 0.5 + (hitch.z - (spec.axleOffset ?? 0)) / spec.wheelbase;
  return [(front + onPin * (1 - rear)) / 2, (1 - front + onPin * rear) / 2];
}

export class Wheel {
  readonly index: number;
  readonly isFront: boolean;
  /** -1 left, +1 right. */
  readonly side: number;
  x = 0;
  z = 0;
  radius = 0.3;
  /** Share of the car's static weight. */
  share = 0.25;
  preload = 0;
  spring = 0;
  damper = 0;
  droop = 0.1;
  helper = 0;
  stopStiffness = 0;
  stopDamping = 0;

  /** Hub displacement from its rest height, + = compressed. */
  travel = 0;
  hubSpeed = 0;
  steerAngle = 0;
  spin = 0;
  spinSpeed = 0;
  isGrounded = false;
  load = 0;
  slip = 0;
  health = 1;
  isDetached = false;
  surface: SurfaceKind = 'asphalt';
  readonly contact: Vec3 = { x: 0, y: 0, z: 0 };
  readonly normal: Vec3 = { x: 0, y: 1, z: 0 };
  /** Upward share of the last probe: how squarely the wheel faces the ground. */
  facing = 1;
  /** Compression that carries no load: a car slumping off its side meets the ground wheel-first and deep. */
  slack = 0;
  /** Force the bump stop put into the chassis this step. */
  stopForce = 0;

  constructor(index: number) {
    this.index = index;
    this.isFront = index < 2;
    this.side = index % 2 === 0 ? -1 : 1;
  }

  /** Spring force at a hub displacement, without damping or bump stop. `helperShare` scales the helper. */
  springForce(travel: number, bumpTravel: number, helperShare = 1): number {
    if (travel <= -this.droop) return 0;
    if (travel < 0) return this.preload * (1 + travel / this.droop);
    const start = T.HELPER_START * bumpTravel;
    const helper = travel > start ? (this.helper * (travel - start)) / (bumpTravel - start) : 0;
    return this.preload + this.spring * travel + helper * helperShare;
  }
}

/** What the tyres and driver see of the damage model. */
export interface VehicleDamage {
  steeringPull: number;
  enginePowerFactor: number;
  isWrecked: boolean;
}

/**
 * Raycast vehicle on one rigid body. `update` reads the body, works out every force for the
 * coming fixed step and applies them as impulses.
 */
const STILL_AIR: Readonly<Vec3> = { x: 0, y: 0, z: 0 };

export class Vehicle {
  readonly wheels: readonly [Wheel, Wheel, Wheel, Wheel] = [new Wheel(0), new Wheel(1), new Wheel(2), new Wheel(3)];
  params!: VehicleParams;

  readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  readonly rotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  readonly linvel: Vec3 = { x: 0, y: 0, z: 0 };
  readonly angvel: Vec3 = { x: 0, y: 0, z: 0 };
  /** Chassis axes in world space. */
  readonly right: Vec3 = { x: 1, y: 0, z: 0 };
  readonly up: Vec3 = { x: 0, y: 1, z: 0 };
  readonly back: Vec3 = { x: 0, y: 0, z: 1 };

  forwardSpeed = 0;
  gear = 1;
  rpm = T.IDLE_RPM;
  throttle = 0;
  brake = 0;
  steer = 0;
  handbrake = false;
  brakeHeat = 0;
  airTime = 0;
  isAirborne = false;
  groundedCount = 0;
  /** Set by the engine when the shell touched something in the previous step. */
  isShellTouching = false;
  /** Set by the engine while a crash is throwing the car around: no assists, no engine. */
  isTumbling = false;
  /** A wheel is digging in sideways hard enough to flip the car. */
  isTripping = false;
  /** Speed into the ground on the step a flight ended, else 0. */
  touchdownSpeed = 0;
  touchdownAirTime = 0;
  /** Seconds left in which hitting the bump stops or the belly is part of a landing. */
  landingTimer = 0;
  /** Chassis velocity change caused by the bump stops this step, m/s. */
  bumpStopDv = 0;

  readonly nitrous = new NitrousSystem();
  private readonly floats = new Floats();
  /** Share of `RoadConditions.push` it catches. */
  private pushShare = 1;

  /** Set for machines with a rider: front wheel angle, + = right, for a steering input. */
  steering: ((steer: number) => number) | null = null;
  /** How fast it can be flipped in the air compared with a car. */
  trickRate = 1;
  /** Bodywork touching the ground at speed starts a tumble when tilted beyond this (cosine). */
  tumbleTilt = T.TUMBLE_START_TILT;
  /** Follows something: brakes, but no engine, steering or driver's aids. */
  isTowed = false;

  isReversing = false;
  private shiftTimer = 0;
  /** Seconds since the brakes were last on. */
  private brakeRest = 0;
  private digTimer = 0;
  private shellTimer = 0;
  /** A trick has been started and its spin not yet caught. */
  private isTricking = false;
  private body!: RAPIER.RigidBody;
  private world!: RAPIER.World;
  private readonly surfaceOf: (collider: RAPIER.Collider) => SurfaceKind;
  /** Null in fine weather. */
  readonly conditions: RoadConditions | null;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  readonly com: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly hub: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly force: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly torque: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(surfaceOf: (collider: RAPIER.Collider) => SurfaceKind, conditions: RoadConditions | null = null) {
    this.surfaceOf = surfaceOf;
    this.conditions = conditions;
  }

  /** How far the car sits below its configured ride height under its own weight. */
  static restSag(params: VehicleParams): number {
    const wheel = new Wheel(0);
    configureWheel(wheel, params);
    const target = params.mass * G * wheel.share;
    let lo = -wheel.droop;
    let hi = params.bumpTravel + T.BUMP_STOP_OVERTRAVEL;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const force = wheel.springForce(mid, params.bumpTravel) + wheel.stopStiffness * Math.max(0, mid - params.bumpTravel);
      if (force < target) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  attach(world: RAPIER.World, body: RAPIER.RigidBody, params: VehicleParams, sag: number): void {
    this.world = world;
    this.body = body;
    this.params = params;
    for (const wheel of this.wheels) {
      configureWheel(wheel, params);
      wheel.travel = sag;
      wheel.hubSpeed = 0;
      wheel.steerAngle = 0;
      wheel.spin = 0;
      wheel.spinSpeed = 0;
      wheel.isGrounded = true;
      wheel.load = params.mass * G * wheel.share;
      wheel.slip = 0;
      wheel.health = 1;
      wheel.isDetached = false;
      wheel.surface = 'asphalt';
      wheel.stopForce = 0;
      wheel.slack = 0;
    }
    this.forwardSpeed = 0;
    this.gear = 1;
    this.rpm = T.IDLE_RPM;
    this.throttle = 0;
    this.brake = 0;
    this.steer = 0;
    this.handbrake = false;
    this.brakeHeat = 0;
    this.airTime = 0;
    this.isAirborne = false;
    this.groundedCount = 4;
    this.isShellTouching = false;
    this.isTumbling = false;
    this.isTripping = false;
    this.isTricking = false;
    this.nitrous.reset(params.mods.nitrous);
    this.floats.reset();
    this.pushShare = isRide(params.config.modelId)
      ? T.PUSH_RIDE_SHARE
      : Math.pow((params.config.rideHeight + 2 * params.spec.halfExtents.y) / T.PUSH_HEIGHT, T.PUSH_HEIGHT_POWER);
    this.digTimer = 0;
    this.shellTimer = 0;
    this.touchdownSpeed = 0;
    this.touchdownAirTime = 0;
    this.landingTimer = 0;
    this.bumpStopDv = 0;
    this.isReversing = false;
    this.shiftTimer = 0;
    this.brakeRest = T.BRAKE_COOL_DELAY_FULL;
    this.readBody();
    for (const wheel of this.wheels) this.hubToWorld(wheel, wheel.contact, wheel.radius);
  }

  /** Right after `attach`: already moving at this speed, wheels turning and in gear. */
  rollAt(speed: number): void {
    const { back: b, params } = this;
    this.body.setLinvel({ x: -b.x * speed, y: -b.y * speed, z: -b.z * speed }, true);
    this.readBody();
    while (this.gear < params.gearTop.length && speed > T.SHIFT_UP_RPM * params.gearTop[this.gear - 1]!) this.gear++;
    this.rpm = clamp(speed / params.gearTop[this.gear - 1]!, T.IDLE_RPM, 1);
    for (const wheel of this.wheels) wheel.spinSpeed = speed / wheel.radius;
  }

  /** Refresh pose, velocity and axes from the rigid body. */
  readBody(): void {
    const { body, position: p, rotation: q } = this;
    body.translation(p);
    body.rotation(q);
    body.linvel(this.linvel);
    body.angvel(this.angvel);
    const xx = q.x * q.x, yy = q.y * q.y, zz = q.z * q.z;
    const xy = q.x * q.y, xz = q.x * q.z, yz = q.y * q.z;
    const wx = q.w * q.x, wy = q.w * q.y, wz = q.w * q.z;
    set(this.right, 1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy));
    set(this.up, 2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx));
    set(this.back, 2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy));
    const v = this.linvel;
    this.forwardSpeed = -(v.x * this.back.x + v.y * this.back.y + v.z * this.back.z);
    const c = this.params.spec.centerOfMass;
    this.localToWorld(c.x, c.y, c.z, this.com);
  }

  localToWorld(x: number, y: number, z: number, out: Vec3): Vec3 {
    const { position: p, right: r, up: u, back: b } = this;
    return set(
      out,
      p.x + r.x * x + u.x * y + b.x * z,
      p.y + r.y * x + u.y * y + b.y * z,
      p.z + r.z * x + u.z * y + b.z * z,
    );
  }

  /** Deep water has it. */
  get isAfloat(): boolean {
    return this.floats.share > T.AFLOAT_SHARE;
  }

  hubY(wheel: Wheel): number {
    return this.params.restY + wheel.travel;
  }

  update(dt: number, input: Readonly<DriverInput>, damage: VehicleDamage): void {
    this.readBody();
    set(this.force, 0, -this.params.mass * G, 0);
    set(this.torque, 0, 0, 0);
    this.updateControls(dt, input, damage);
    this.updateSuspension(dt);
    const water = this.conditions?.water;
    if (water) this.floats.update(dt, this, water, !this.isTowed && !damage.isWrecked, this.force, this.torque);
    this.updateFlight(dt);
    this.updateTyres(dt, damage);
    this.updateAero();
    this.updateBoost(dt, input.nitrous === true, damage);
    if (this.groundedCount < 4 && !this.isShellTouching && !this.isAfloat) this.updateAir();
    if (this.shellTimer > 0 && this.groundedCount === 0 && !this.isTumbling) this.updateRest();
    if (!this.isAirborne && !this.isTumbling && !this.isTowed) this.updateYawAssist();
    if (this.groundedCount < 3 && !this.isTumbling && !damage.isWrecked) this.updateRighting(input.steer);

    const { force: f, torque: t } = this;
    scale(f, dt);
    scale(t, dt);
    this.body.applyImpulse(f, true);
    this.body.applyTorqueImpulse(t, true);
  }

  // -------------------------------------------------------------- controls

  private updateControls(dt: number, input: Readonly<DriverInput>, damage: VehicleDamage): void {
    const p = this.params;
    const speed = Math.abs(this.forwardSpeed);
    const dead = damage.isWrecked;
    const wantThrottle = dead ? 0 : clamp(input.throttle, 0, 1);
    const wantBrake = dead ? 1 : clamp(input.brake, 0, 1);
    this.handbrake = dead || input.handbrake;

    // Flying tail-first through a flip isn't reversing.
    if (dead || this.groundedCount === 0 || this.isTowed) this.isReversing = false;
    else if (!this.isReversing) {
      if (wantBrake > 0.1 && wantThrottle < 0.1 && this.forwardSpeed < 0.5) this.isReversing = true;
    } else if ((wantThrottle > 0.1 && this.forwardSpeed > -0.6) || (wantBrake < 0.05 && speed < 0.3)) {
      this.isReversing = false;
    }

    this.throttle = moveToward(this.throttle, wantThrottle, T.THROTTLE_RATE * dt);
    this.brake = moveToward(this.brake, wantBrake, T.BRAKE_RATE * dt);

    const wantSteer = clamp(Number.isFinite(input.steer) ? input.steer : 0, -1, 1);
    const isReturning = wantSteer === 0 || wantSteer * this.steer < 0;
    const rate = isReturning
      ? T.STEER_RATE_OUT
      : lerp(T.STEER_RATE_IN_SLOW, T.STEER_RATE_IN_FAST, Math.min(1, speed / 60));
    this.steer = moveToward(this.steer, wantSteer, rate * p.agility * dt);

    const pulled = clamp(this.steer + damage.steeringPull * T.PULL_STEER_SHARE, -1.2, 1.2);
    let angle = this.steering ? this.steering(pulled) : pulled * this.steerLimit(speed);
    if (this.forwardSpeed > 5 && this.groundedCount > 0) {
      const v = this.linvel;
      const side = v.x * this.right.x + v.y * this.right.y + v.z * this.right.z;
      const slide = Math.atan2(side, this.forwardSpeed);
      const excess = Math.abs(slide) - T.COUNTERSTEER_DEADBAND;
      if (excess > 0) angle += Math.sign(slide) * excess * T.COUNTERSTEER_SHARE;
    }
    // The contract measures wheel angle about +Y, so right is negative.
    angle = this.isTowed ? 0 : -clamp(angle, -T.STEER_MAX, T.STEER_MAX);
    this.wheels[0].steerAngle = angle;
    this.wheels[1].steerAngle = angle;

    // Gearbox.
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.isReversing) {
      this.gear = -1;
    } else {
      if (this.gear < 1) this.gear = 1;
      const v = Math.max(0, this.forwardSpeed);
      if (this.groundedCount > 0 && this.shiftTimer === 0) {
        if (this.gear < p.gearTop.length && v > T.SHIFT_UP_RPM * p.gearTop[this.gear - 1]!) {
          this.gear++;
          this.shiftTimer = T.SHIFT_SECONDS;
        } else if (this.gear > 1 && v < T.SHIFT_DOWN_RPM * p.gearTop[this.gear - 2]!) {
          this.gear--;
          this.shiftTimer = T.SHIFT_SECONDS * 0.5;
        }
      }
    }

    const ratioTop = this.isReversing ? T.REVERSE_MAX_SPEED * 1.2 : p.gearTop[this.gear - 1]!;
    const pedal = this.isReversing ? this.brake : this.throttle;
    let rpm = speed / ratioTop;
    if (this.groundedCount === 0) rpm = Math.max(rpm, pedal * 0.98);
    else rpm = Math.max(rpm, T.IDLE_RPM + pedal * 0.16);
    if (this.shiftTimer > 0) rpm *= 0.85;
    if (dead) rpm = 0;
    this.rpm += (clamp(rpm, 0, 1) - this.rpm) * Math.min(1, dt * 14);

    // Brakes.
    const isBraking = !this.isReversing && this.brake > 0.01;
    this.brakeRest = isBraking ? 0 : this.brakeRest + dt;
    const airflow = smoothstep(T.BRAKE_COOL_DELAY_FROM, T.BRAKE_COOL_DELAY_FULL, this.brakeRest);
    const cooling = (T.BRAKE_COOL_BASE + T.BRAKE_COOL_PER_SPEED * speed) * this.brakeHeat * airflow;
    // Faded brakes do less work and so heat more slowly: one hard stop from top speed survives.
    const work =
      (isBraking ? this.brake * Math.max(T.BRAKE_HEAT_FADED_SHARE, this.brakeFade()) : 0) +
      (this.brakeRest < T.BRAKE_COOL_DELAY_FROM && !this.isReversing ? T.BRAKE_DRAG_SHARE : 0);
    const heating =
      this.groundedCount > 0 && !dead
        ? work * T.BRAKE_HEAT_RATE * (speed / (speed + T.BRAKE_HEAT_HALF_SPEED * p.heft)) * (p.mass / p.stockMass) * p.brakeToil
        : 0;
    this.brakeHeat = clamp(this.brakeHeat + (heating - cooling) * dt, 0, 1);
  }

  /** Full-lock angle: what the tyres can use at this speed, so keyboard steering stays sane. */
  private steerLimit(speed: number): number {
    const p = this.params;
    const grip = p.mu * p.mods.tires.grip.asphalt * G * T.STEER_GRIP_SHARE;
    const cornering = Math.atan((p.spec.wheelbase * grip) / Math.max(1, speed * speed));
    return Math.min(T.STEER_MAX, cornering + p.peakSlip * T.STEER_SLIP_SHARE) * lerp(1, BOOST.steer, this.nitrous.push);
  }

  private brakeFade(): number {
    return lerp(1, T.BRAKE_FADE_MIN, smoothstep(T.BRAKE_FADE_START, 1, this.brakeHeat));
  }

  // -------------------------------------------------------------- suspension

  private updateSuspension(dt: number): void {
    const p = this.params;
    this.groundedCount = 0;
    let stopImpulse = 0;
    for (const wheel of this.wheels) {
      const ground = this.probeGround(wheel, dt);
      wheel.stopForce = 0;

      // Where the hub would go by itself: pushed down by the spring, slowed by the damper.
      const spring = wheel.springForce(wheel.travel, p.bumpTravel);
      const returnDamping = T.HOP_RETURN_DAMPING * T.DAMPER_REBOUND_SHARE * wheel.damper;
      const freeSpeed =
        (wheel.hubSpeed - (dt * (spring + p.wheelMass * G)) / p.wheelMass) / (1 + (dt * returnDamping) / p.wheelMass);
      const freeTravel = Math.max(-wheel.droop, wheel.travel + freeSpeed * dt);

      let load = 0;
      if (ground > -wheel.droop && ground >= freeTravel) {
        // Coming down tilted, the load builds from here on instead of springing out all at once.
        if (!wheel.isGrounded && wheel.facing < T.WHEEL_SQUARE_FACING) wheel.slack = Math.max(0, ground - wheel.travel);
        else if (wheel.slack > 0) wheel.slack = clamp(wheel.slack - T.WHEEL_SLACK_RECOVERY * dt, 0, ground + wheel.droop);
        const travel = Math.min(ground - wheel.slack, p.bumpTravel + T.BUMP_STOP_OVERTRAVEL);
        const rate = (travel - wheel.travel) / dt;
        wheel.travel = travel;
        wheel.hubSpeed = Math.min(rate, p.hopSpeed);
        const closing = travel > 0 ? clamp(this.speedInto(wheel), -1, T.DAMPER_MAX_SPEED) : 0;
        // Helper and bump stop give back only part of what they took, or landings would launch the car.
        const giveBack = closing < 0 ? lerp(1, p.rebound, smoothstep(0, 1, -closing)) : 1;
        load = wheel.springForce(travel, p.bumpTravel, giveBack) + damperForce(wheel.damper, rate);
        const over = travel - p.bumpTravel;
        if (over > 0) {
          const push = wheel.stopStiffness * over * giveBack;
          wheel.stopForce = push + wheel.stopDamping * Math.max(0, closing);
          stopImpulse += wheel.stopForce;
          load += wheel.stopForce;
        }
        load = Math.max(0, load);
        wheel.isGrounded = true;
        this.groundedCount++;
      } else {
        // The spring still pushes the chassis up while it throws the wheel back at the road.
        if (freeTravel > -wheel.droop) {
          const reaction = Math.max(0, spring + damperForce(wheel.damper, freeSpeed) * T.HOP_RETURN_DAMPING);
          this.addForceAt(this.hubToWorld(wheel, this.hub, 0), this.up, reaction);
        }
        wheel.slack = 0;
        wheel.travel = freeTravel;
        wheel.hubSpeed = freeTravel > -wheel.droop ? freeSpeed : 0;
        wheel.isGrounded = false;
      }
      wheel.load = load;
    }
    this.bumpStopDv = (stopImpulse * dt) / p.mass;

    for (let axle = 0; axle < 4; axle += 2) {
      const left = this.wheels[axle]!;
      const right = this.wheels[axle + 1]!;
      const bar = T.ANTI_ROLL_SHARE * p.mods.rollSupport * left.spring * (left.travel - right.travel);
      if (left.isGrounded) left.load = Math.max(0, left.load + bar);
      if (right.isGrounded) right.load = Math.max(0, right.load - bar);
    }
    for (const wheel of this.wheels) {
      if (wheel.isGrounded) this.addForceAt(wheel.contact, wheel.normal, wheel.load);
    }
  }

  /** Speed at which this corner of the chassis is closing on the ground. */
  private speedInto(wheel: Wheel): number {
    const { linvel: v, angvel: w, com } = this;
    const n = wheel.normal;
    const rx = wheel.contact.x - com.x, ry = wheel.contact.y - com.y, rz = wheel.contact.z - com.z;
    return -(
      (v.x + w.y * rz - w.z * ry) * n.x +
      (v.y + w.z * rx - w.x * rz) * n.y +
      (v.z + w.x * ry - w.y * rx) * n.z
    );
  }

  /**
   * Hub displacement the ground asks for, sampled along the path this wheel covers in the coming
   * step so short bumps can't fall between two steps. Returns -Infinity when nothing is in reach.
   */
  private probeGround(wheel: Wheel, dt: number): number {
    const p = this.params;
    const { up: u, linvel: v, ray } = this;
    const radius = wheel.isDetached ? wheel.radius * T.STUMP_RADIUS_SHARE : wheel.radius;
    const top = p.restY + p.bumpTravel + T.BUMP_STOP_OVERTRAVEL + wheel.radius * RAY_HEADROOM_SHARE;
    const reach = top - (p.restY - wheel.droop - radius);

    const lift = v.x * u.x + v.y * u.y + v.z * u.z;
    let dx = (v.x - u.x * lift) * dt, dy = (v.y - u.y * lift) * dt, dz = (v.z - u.z * lift) * dt;
    const span = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (span > 1e-4) {
      dx /= span; dy /= span; dz /= span;
    } else {
      dx = -this.back.x; dy = -this.back.y; dz = -this.back.z;
    }

    const count = span > 0.6 ? 4 : 3;
    const spacing = Math.max(span / count, wheel.radius * 0.5);
    const first = span / 2 - (spacing * (count - 1)) / 2;
    const origin = ray.origin as Vec3;
    set(ray.dir as Vec3, -u.x, -u.y, -u.z);

    let best = -Infinity;
    let bestOffset = 0;
    let bestToi = 0;
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < count; i++) {
      const offset = first + spacing * i;
      this.localToWorld(wheel.x, top, wheel.z, origin);
      origin.x += dx * offset; origin.y += dy * offset; origin.z += dz * offset;
      const hit = this.world.castRayAndGetNormal(ray, reach, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
      // A zero distance means the probe started inside something solid: nothing to stand on.
      if (!hit || hit.timeOfImpact <= 0) continue;
      // Rays also hit the underside of a mesh (normal flipped down), and a car on its side would
      // stand on its tyre walls: neither is ground.
      const facing = hit.normal.x * u.x + hit.normal.y * u.y + hit.normal.z * u.z;
      if (hit.normal.y < T.WHEEL_MIN_GROUND_NORMAL || facing < T.WHEEL_MIN_FACING) continue;
      // Beyond the path itself, the tyre's round profile sits above the ground.
      const outside = Math.min(radius * 0.9, Math.max(0, -offset, offset - span));
      const travel = top - hit.timeOfImpact + Math.sqrt(radius * radius - outside * outside) - p.restY;
      nx += hit.normal.x; ny += hit.normal.y; nz += hit.normal.z;
      if (travel > best) {
        best = travel;
        bestOffset = offset;
        bestToi = hit.timeOfImpact;
        wheel.surface = this.surfaceOf(hit.collider);
      }
    }
    if (best === -Infinity) return best;

    const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    set(wheel.normal, nx / length, ny / length, nz / length);
    wheel.facing = (nx * u.x + ny * u.y + nz * u.z) / length;
    const c = this.localToWorld(wheel.x, top - bestToi, wheel.z, wheel.contact);
    const shift = clamp(bestOffset, 0, span);
    c.x += dx * shift; c.y += dy * shift; c.z += dz * shift;
    return best;
  }

  private updateFlight(dt: number): void {
    this.touchdownSpeed = 0;
    // A car lying on its side skips a little; that isn't flying.
    this.shellTimer = this.isShellTouching ? T.SHELL_CONTACT_SECONDS : Math.max(0, this.shellTimer - dt);
    const isFlying = this.groundedCount === 0 && this.shellTimer === 0 && !this.isAfloat;
    if (isFlying) {
      this.airTime += dt;
    } else if (this.airTime > 0) {
      const wheel = this.wheels.find((w) => w.isGrounded);
      if (wheel) {
        const { linvel: v } = this;
        this.touchdownSpeed = Math.max(0, -(v.x * wheel.normal.x + v.y * wheel.normal.y + v.z * wheel.normal.z));
      }
      this.touchdownAirTime = this.airTime;
      if (this.airTime >= T.LANDING_MIN_AIR_SECONDS) this.landingTimer = T.LANDING_SECONDS;
      this.airTime = 0;
      this.isTricking = false;
      if (this.touchdownSpeed > T.DIG_TOUCHDOWN_SPEED) this.digTimer = T.DIG_SECONDS;
    }
    this.digTimer = Math.max(0, this.digTimer - dt);
    this.landingTimer = Math.max(0, this.landingTimer - dt);
    this.isAirborne = isFlying;
  }

  // -------------------------------------------------------------- tyres

  private updateTyres(dt: number, damage: VehicleDamage): void {
    const p = this.params;
    const { linvel: v, angvel: w, com, right: r, back: b } = this;
    const speed = Math.abs(this.forwardSpeed);
    const locked = damage.isWrecked;
    const cornerMass = p.mass / Math.max(1, this.groundedCount);
    const stiction = (cornerMass * STICTION_RELAX) / dt;
    const frontDrive = p.spec.frontDriveShare;
    const { tires } = p.mods;

    this.isTripping = false;
    const ease = 1 - smoothstep(T.WHEELIE_EASE[0], T.WHEELIE_EASE[1], this.standUp());
    const drive = this.isTumbling ? 0 : this.driveForce(damage) * ease * p.wheelShare;
    const brakeTotal = this.isReversing || locked ? 0 : this.brake * p.brakeG * G * p.stockMass * this.brakeFade() * ease * p.wheelShare;
    const engineBrake = this.isTowed ? 0 :
      (1 - this.throttle) * T.ENGINE_BRAKE_G * G * p.stockMass * Math.min(1, speed / p.gearTop[Math.max(0, this.gear - 1)]!);

    // A lost wheel's share of the torque goes to the driven wheels that are left.
    let driven = 0;
    for (const wheel of this.wheels) if (!wheel.isDetached) driven += wheel.isFront ? frontDrive / 2 : (1 - frontDrive) / 2;

    for (const wheel of this.wheels) {
      let spinTarget = this.forwardSpeed / wheel.radius;
      if (wheel.isGrounded && wheel.load > 0) {
        const n = wheel.normal;
        const sin = Math.sin(wheel.steerAngle), cos = Math.cos(wheel.steerAngle);
        // Wheel forward, flattened onto the contact plane.
        let fx = -sin * r.x - cos * b.x, fy = -sin * r.y - cos * b.y, fz = -sin * r.z - cos * b.z;
        const lean = fx * n.x + fy * n.y + fz * n.z;
        fx -= n.x * lean; fy -= n.y * lean; fz -= n.z * lean;
        const fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
        fx /= fl; fy /= fl; fz /= fl;
        const sx = fy * n.z - fz * n.y, sy = fz * n.x - fx * n.z, sz = fx * n.y - fy * n.x;

        const rx = wheel.contact.x - com.x, ry = wheel.contact.y - com.y, rz = wheel.contact.z - com.z;
        const px = v.x + w.y * rz - w.z * ry, py = v.y + w.z * rx - w.x * rz, pz = v.z + w.x * ry - w.y * rx;
        const vLong = px * fx + py * fy + pz * fz;
        const vSide = px * sx + py * sy + pz * sz;
        const vPlane = Math.sqrt(vLong * vLong + vSide * vSide);

        // Boost spins up the driven wheels and lifts weight off the front ones.
        const boosted = lerp(1, wheel.isFront ? BOOST.frontGrip : BOOST.drivenGrip, this.nitrous.push);
        const weather = this.conditions?.gripAt(wheel.surface, wheel.contact, vPlane) ?? 1;
        const surfaceGrip = T.SURFACE_GRIP[wheel.surface] * tires.grip[wheel.surface] * boosted * weather;
        const ratio = wheel.load / (p.stockMass * G * wheel.share);
        const loadFactor = clamp(1 - T.LOAD_SENSITIVITY * (ratio - 1), T.LOAD_FACTOR_MIN, T.LOAD_FACTOR_MAX);
        const mu = wheel.isDetached
          ? T.STUMP_FRICTION * weather
          : p.mu * surfaceGrip * loadFactor * lerp(T.DEAD_WHEEL_GRIP, 1, wheel.health) * (wheel.isFront ? 1 : p.rearGrip);
        const digSpeed = wheel.isDetached ? T.DIG_STUMP_SPEED : this.digTimer > 0 ? T.DIG_SPEED : Infinity;
        const isDigging = Math.abs(vSide) > digSpeed && Math.abs(vSide) > Math.abs(vLong) * 0.7;
        if (isDigging) this.isTripping = true;
        const cap = (isDigging ? T.DIG_FRICTION * weather : mu) * wheel.load;

        const isLocked = locked || isDigging || wheel.isDetached || (this.handbrake && !wheel.isFront);

        // Forces that would bring this contact to rest, holding against the slope. The handbrake
        // has only two wheels to hold the whole car with.
        const holdShare = this.handbrake && !locked ? 2 : 1;
        const stopLong = (cornerMass * G * fy - vLong * stiction) * holdShare;
        const stopSide = cornerMass * G * sy - vSide * stiction;

        let long = 0;
        let side = 0;
        if (isLocked) {
          const share = wheel.isDetached || isDigging ? 1 : locked ? T.MU_SLIDE_SHARE : T.HANDBRAKE_GRIP_SHARE;
          const want = Math.sqrt(stopLong * stopLong + stopSide * stopSide);
          const k = want > 0 ? Math.min(1, (cap * share) / want) : 0;
          long = stopLong * k;
          side = stopSide * k;
          wheel.slip = Math.min(1.5, vPlane / 2);
          spinTarget = wheel.isDetached ? spinTarget : 0;
        } else {
          const angle = Math.atan2(Math.abs(vSide), Math.max(Math.abs(vLong), 0.5));
          const s = angle / p.peakSlip;
          const curve = s < 1 ? s * (1.5 - 0.5 * s * s) : Math.max(T.MU_SLIDE_SHARE, 1 - 0.1 * (s - 1));
          const crawl = 1 - smoothstep(1.2, 4, vPlane);
          side = clamp(stopSide, -cap * lerp(curve, 1, crawl), cap * lerp(curve, 1, crawl));

          const share = wheel.isFront ? frontDrive / 2 : (1 - frontDrive) / 2;
          let push = driven > 0 ? (drive * share) / driven : 0;
          let overload = 0;
          if (push !== 0) {
            const room = T.TRACTION_LIMIT * Math.sqrt(Math.max(0, cap * cap - side * side * 0.8));
            if (Math.abs(push) > room) {
              overload = Math.min(1, (Math.abs(push) - room) / (cap + 1));
              push = Math.sign(push) * room;
              side *= 1 - T.POWER_SLIDE_LOSS * overload;
            }
          }
          const brakeShare = wheel.isFront ? T.BRAKE_FRONT_SHARE / 2 : (1 - T.BRAKE_FRONT_SHARE) / 2;
          const brake = Math.min(brakeTotal * brakeShare, cap * T.ABS_SHARE);
          const soft = T.SURFACE_DRAG[wheel.surface];
          const resist = (p.rolling + soft * tires.softDrag) * wheel.load + engineBrake * share;
          long = push;
          if (brake > 0) long += clamp(stopLong, -brake, brake);
          long -= Math.sign(vLong) * Math.min(resist, Math.abs(vLong) * stiction);

          const total = Math.sqrt(long * long + side * side);
          if (total > cap) {
            const k = cap / total;
            long *= k;
            side *= k;
          }
          const slide = vPlane > 1.5 ? angle / (p.peakSlip * 2) : 0;
          wheel.slip = Math.min(1.5, Math.max(slide, overload * 1.3, brake > cap * 0.9 && vPlane > 2 ? 0.75 : 0));
          spinTarget = (vLong / wheel.radius) * (1 + (long >= 0 ? overload * 1.2 : 0));
        }
        // Pushing through snow or water isn't friction, so it isn't limited by grip.
        const plough = (this.conditions?.dragAt(wheel.surface, wheel.contact) ?? 0) * tires.softDrag * wheel.load;
        if (plough > 0 && vPlane > 0) {
          const k = Math.min(plough / vPlane, stiction);
          long -= vLong * k;
          side -= vSide * k;
        }
        this.addTyreForce(wheel, isDigging ? 0 : p.pitchCenter, fx * long, fy * long, fz * long);
        this.addTyreForce(wheel, isDigging ? 0 : p.rollCenter, sx * side, sy * side, sz * side);
      } else {
        wheel.slip = 0;
        const isDriven = wheel.isFront ? frontDrive > 0 : frontDrive < 1;
        if (locked || (this.handbrake && !wheel.isFront)) spinTarget = 0;
        else if (isDriven && this.throttle > 0.1) spinTarget = (p.gearTop[Math.max(0, this.gear - 1)]! * this.rpm) / wheel.radius;
        else spinTarget = wheel.spinSpeed;
      }
      wheel.spinSpeed += (spinTarget - wheel.spinSpeed) * Math.min(1, dt * (wheel.isGrounded ? 40 : 6));
      wheel.spin -= wheel.spinSpeed * dt;
    }
  }

  /** Sine of the angle to the road while standing on one axle under throttle (nose up) or brakes (nose down). */
  private standUp(): number {
    const [fl, fr, rl, rr] = this.wheels;
    const isFrontUp = !fl.isGrounded && !fr.isGrounded, isRearUp = !rl.isGrounded && !rr.isGrounded;
    if (isFrontUp === isRearUp) return 0;
    const n = isFrontUp ? (rl.isGrounded ? rl.normal : rr.normal) : fl.isGrounded ? fl.normal : fr.normal;
    const { back: b } = this;
    const noseUp = -(b.x * n.x + b.y * n.y + b.z * n.z);
    return isFrontUp ? noseUp : -noseUp;
  }

  private driveForce(damage: VehicleDamage): number {
    const p = this.params;
    if (damage.isWrecked || this.shiftTimer > 0 || this.isTowed) return 0;
    if (this.isReversing) {
      const fade = clamp(1 - Math.max(0, -this.forwardSpeed) / T.REVERSE_MAX_SPEED, 0, 1);
      return -this.brake * T.REVERSE_FORCE_G * G * p.stockMass * Math.min(1, fade * 3) * damage.enginePowerFactor;
    }
    const top = p.gearTop[this.gear - 1]!;
    const x = Math.max(0, this.forwardSpeed) / top;
    if (x >= 1) return 0;
    const torque = torqueCurve(Math.max(x, 0.3)) / TORQUE_AT_PEAK_POWER;
    const peak = (p.spec.enginePowerKw * 1000 * T.DRIVETRAIN_EFFICIENCY) / top;
    // Fade the last few percent so the limiter doesn't chatter.
    return this.throttle * torque * peak * Math.min(1, (1 - x) * 25) * damage.enginePowerFactor;
  }

  // -------------------------------------------------------------- aero and assists

  private updateAero(): void {
    const p = this.params;
    const { linvel: v, force: f, up: u } = this;
    const wind = this.conditions?.wind ?? STILL_AIR;
    const ax = v.x - wind.x, ay = v.y - wind.y, az = v.z - wind.z;
    const drag = p.drag * Math.sqrt(ax * ax + ay * ay + az * az);
    f.x -= ax * drag; f.y -= ay * drag; f.z -= az * drag;
    const push = this.conditions?.push;
    if (push) {
      const k = p.mass * this.pushShare, lean = p.inertia.z * this.pushShare * T.PUSH_LEAN;
      f.x += push.x * k; f.y += push.y * k; f.z += push.z * k;
      this.torque.x += push.z * lean; this.torque.z -= push.x * lean;
    }
    // Wings only work with air over the bonnet.
    const flow = Math.max(0, this.forwardSpeed);
    const down = p.downforce * flow * flow;
    f.x -= u.x * down; f.y -= u.y * down; f.z -= u.z * down;
    const wing = p.partDownforce * flow * flow;
    if (wing === 0) return;
    f.x -= u.x * wing; f.y -= u.y * wing; f.z -= u.z * wing;
    this.addLocalTorque(wing * p.loads.downforceArm * T.PART_LEVER, 0, 0);
  }

  private updateBoost(dt: number, isHeld: boolean, damage: VehicleDamage): void {
    const isGrounded = this.groundedCount > 0;
    const push = this.nitrous.update(dt, isHeld, !damage.isWrecked && !this.isTumbling, isGrounded) * this.params.heft;
    if (push <= 0) return;
    const { force: f, back: b } = this;
    const { config, spec } = this.params;
    f.x -= b.x * push; f.y -= b.y * push; f.z -= b.z * push;
    this.addLocalTorque(boostPitch(push, isGrounded, config.rideHeight + spec.halfExtents.y + spec.centerOfMass.y), 0, 0);
  }

  /** Bit i of `mask` set: `mods.parts[i]` has come off, and takes its weight, downforce, drag and armour along. */
  loseParts(mask: number): void {
    const p = this.params;
    const before = p.loads;
    const loads = (p.loads = runningLoads(p.mods, mask));
    const k = (p.mass + loads.massKg - before.massKg) / p.mass;
    p.mass *= k;
    p.inertia.x *= k; p.inertia.y *= k; p.inertia.z *= k;
    p.drag += loads.drag - before.drag;
    p.partDownforce = T.DOWNFORCE_COEFF * loads.downforce;
    p.spec.centerOfMass = loads.centerOfMass;
    this.body.setAdditionalMassProperties(p.mass, loads.centerOfMass, p.inertia, { x: 0, y: 0, z: 0, w: 1 }, true);
  }

  private updateYawAssist(): void {
    if (this.groundedCount < 2) return;
    const p = this.params;
    const v = this.forwardSpeed;
    if (Math.abs(v) < 2 || this.up.y < 0.3) return;
    const limit = (p.mu * G) / Math.abs(v);
    const want = clamp((v * Math.tan(this.wheels[0].steerAngle)) / p.spec.wheelbase, -limit, limit);
    const w = this.angvel, u = this.up;
    const rate = w.x * u.x + w.y * u.y + w.z * u.z;
    let accel = clamp((want - rate) * T.YAW_ASSIST, -T.YAW_ASSIST_MAX, T.YAW_ASSIST_MAX) * (this.groundedCount / 4) * p.agility;
    if (this.handbrake) accel *= T.YAW_ASSIST_HANDBRAKE_SHARE;
    this.addLocalTorque(0, accel * p.inertia.y, 0);
  }

  private updateAir(): void {
    const { config: { airControl }, agility } = this.params;
    if (this.isTumbling || airControl === 'off') {
      if (this.isAirborne) this.dampSpin(T.AIR_DAMPING_LIGHT);
      return;
    }
    if (this.isAirborne) {
      const pitch = (this.throttle - this.brake) * this.trickRate * agility;
      const roll = -this.steer * this.trickRate * agility;
      if (this.handbrake) {
        this.isTricking = true;
        this.turnAt(pitch * T.TRICK_PITCH_RATE, roll * T.TRICK_ROLL_RATE, T.TRICK_ACCEL, T.TRICK_RELEASE_DAMPING);
        return;
      }
      if (airControl === 'manual') {
        const k = T.MANUAL_RATE_SHARE;
        this.turnAt(pitch * k * T.TRICK_PITCH_RATE, roll * k * T.TRICK_ROLL_RATE, T.MANUAL_ACCEL, T.MANUAL_RELEASE_DAMPING);
        return;
      }
      if (this.isTricking) {
        const w = this.angvel;
        if (Math.sqrt(w.x * w.x + w.y * w.y + w.z * w.z) > T.TRICK_DONE_SPIN) {
          this.dampSpin(T.TRICK_RELEASE_DAMPING);
          return;
        }
        this.isTricking = false;
      }
    }
    // Phases in as wheels lift, so a car tipping over its front axle is already being steadied.
    if (airControl === 'assist') this.updateAirAssist((1 - this.groundedCount / 4) * agility);
  }

  /** Turn at the given pitch and roll rates; an axis with no key held just winds down. */
  private turnAt(pitch: number, roll: number, accel: number, damping: number): void {
    const { angvel: w, right: r, up: u, back: b } = this;
    const { inertia } = this.params;
    const axis = (want: number, rate: number): number =>
      want === 0 ? -rate * damping : clamp((want - rate) / (2 * T.FIXED_DT), -accel, accel);
    this.addLocalTorque(
      axis(pitch, w.x * r.x + w.y * r.y + w.z * r.z) * inertia.x,
      -(w.x * u.x + w.y * u.y + w.z * u.z) * damping * inertia.y,
      axis(roll, w.x * b.x + w.y * b.y + w.z * b.z) * inertia.z,
    );
  }

  private dampSpin(damping: number): void {
    this.turnAt(0, 0, 0, damping);
  }

  /** Crumpled bodywork doesn't rock for long. */
  private updateRest(): void {
    const { linvel: v, force: f } = this;
    if (v.x * v.x + v.y * v.y + v.z * v.z > T.REST_SPEED * T.REST_SPEED) return;
    this.dampSpin(T.REST_DAMPING);
    const k = this.params.mass * T.REST_DAMPING;
    f.x -= v.x * k; f.z -= v.z * k;
  }

  /** On its roof, side or nose at walking pace: holding steer levers the car back onto its wheels. */
  private updateRighting(steer: number): void {
    const { linvel: v, up: u, right: r, back: b } = this;
    if (Math.abs(steer) < 0.3 || u.y > 0.9 || this.isAirborne) return;
    if (v.x * v.x + v.y * v.y + v.z * v.z > T.RIGHTING_MAX_SPEED * T.RIGHTING_MAX_SPEED) return;
    const ease = 1 - 0.7 * smoothstep(0.2, 0.9, u.y);
    const rate = T.RIGHTING_RATE * ease;
    this.force.y += this.params.mass * G * T.RIGHTING_LIFT * ease;
    // From the roof it goes the way it is steered, otherwise the short way up.
    if (u.y < -0.6) {
      this.turnAt(0, -Math.sign(steer) * rate, T.RIGHTING_ACCEL, 6);
    } else {
      const k = rate / Math.hypot(b.y, r.y);
      this.turnAt(b.y * k, -r.y * k, T.RIGHTING_ACCEL, 6);
    }
  }

  private updateAirAssist(share: number): void {
    const p = this.params;
    const { linvel: v, angvel: w, right: r, up: u, back: b } = this;
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    const wx = w.x * r.x + w.y * r.y + w.z * r.z;
    const wy = w.x * u.x + w.y * u.y + w.z * u.z;
    const wz = w.x * b.x + w.y * b.y + w.z * b.z;
    const rate = Math.sqrt(wx * wx + wy * wy + wz * wz);
    const damping = T.AIR_DAMPING * clamp(1 - rate / T.AIR_DAMPING_MAX_RATE, 0, 1);
    const flow = Math.min(1, speed / T.AIR_ALIGN_SPEED);
    const align = speed > 1 ? (T.AIR_ALIGN * flow * flow) / speed : 0;
    const side = (v.x * r.x + v.y * r.y + v.z * r.z) * align;
    const rise = (v.x * u.x + v.y * u.y + v.z * u.z) * align;
    const pedal = this.isAirborne && !this.isReversing ? this.throttle - this.brake : 0;
    const steer = this.isAirborne ? this.steer : 0;
    // Self-levelling, strongest at 45 degrees and gone when inverted, so wrecks aren't rescued.
    const level = u.y > 0 ? -2 * r.y * u.y * T.AIR_LEVEL : 0;
    this.addLocalTorque(
      (pedal * T.AIR_PITCH + rise - wx * damping) * p.inertia.x * share,
      (-steer * T.AIR_YAW - side - wy * damping) * p.inertia.y * share,
      (-steer * T.AIR_ROLL + level - wz * damping * T.AIR_ROLL_DAMPING_SCALE) * p.inertia.z * share,
    );
  }

  // -------------------------------------------------------------- force accumulation

  private addForceAt(point: Vec3, dir: Vec3, amount: number): void {
    const c = this.com;
    this.accumulate(dir.x * amount, dir.y * amount, dir.z * amount, point.x - c.x, point.y - c.y, point.z - c.z);
  }

  /** Coming down on its wheels, squarely enough for the suspension to do its job. */
  get isLandingSquare(): boolean {
    if (this.landingTimer === 0 || this.groundedCount < 3 || this.isTumbling) return false;
    return this.wheels.every((w) => !w.isGrounded || w.facing > T.LANDING_FACING);
  }

  private hubToWorld(wheel: Wheel, out: Vec3, below: number): Vec3 {
    return this.localToWorld(wheel.x, this.hubY(wheel) - below, wheel.z, out);
  }

  private addTyreForce(wheel: Wheel, raise: number, fx: number, fy: number, fz: number): void {
    const { com, up: u } = this;
    const c = wheel.contact;
    this.accumulate(fx, fy, fz, c.x + u.x * raise - com.x, c.y + u.y * raise - com.y, c.z + u.z * raise - com.z);
  }

  private accumulate(fx: number, fy: number, fz: number, rx: number, ry: number, rz: number): void {
    const { force: f, torque: t } = this;
    f.x += fx; f.y += fy; f.z += fz;
    t.x += ry * fz - rz * fy;
    t.y += rz * fx - rx * fz;
    t.z += rx * fy - ry * fx;
  }

  private addLocalTorque(x: number, y: number, z: number): void {
    const { torque: t, right: r, up: u, back: b } = this;
    t.x += r.x * x + u.x * y + b.x * z;
    t.y += r.y * x + u.y * y + b.y * z;
    t.z += r.z * x + u.z * y + b.z * z;
  }
}

function configureWheel(wheel: Wheel, p: VehicleParams): void {
  const { spec } = p;
  const share = p.axleLoad[wheel.isFront ? 0 : 1];
  // Spring and damper rates follow the static load so the car heaves level.
  const bias = share * 4;
  const cornerMass = p.stockMass * share;
  wheel.x = (wheel.side * spec.trackWidth) / 2;
  wheel.z = ((wheel.isFront ? -1 : 1) * spec.wheelbase) / 2 + (spec.axleOffset ?? 0);
  wheel.radius = spec.wheelRadius;
  wheel.share = share;
  wheel.preload = cornerMass * G;
  wheel.spring = p.spring * bias;
  wheel.damper = p.damper * bias;
  wheel.droop = clamp(
    wheel.preload / wheel.spring,
    T.DROOP_TRAVEL_MIN,
    T.DROOP_TRAVEL_BASE + T.DROOP_TRAVEL_PER_RIDE * p.config.rideHeight,
  );
  wheel.helper = p.helperForce * share;
  wheel.stopStiffness = cornerMass * T.BUMP_STOP_OMEGA * T.BUMP_STOP_OMEGA;
  wheel.stopDamping = 2 * T.BUMP_STOP_DAMPING * cornerMass * T.BUMP_STOP_OMEGA;
}

/** Positive while compressing. */
function damperForce(coefficient: number, speed: number): number {
  const v = clamp(speed, -T.DAMPER_MAX_SPEED, T.DAMPER_MAX_SPEED);
  const c = coefficient * (v > 0 ? T.DAMPER_BUMP_SHARE : T.DAMPER_REBOUND_SHARE);
  const knee = T.DAMPER_KNEE_SPEED;
  if (v > knee) return c * (knee + (v - knee) * T.DAMPER_KNEE_SHARE);
  if (v < -knee) return c * (-knee + (v + knee) * T.DAMPER_KNEE_SHARE_REBOUND);
  return c * v;
}

const TORQUE_AT_PEAK_POWER = 0.9;
/** Normalised so torque * rpm peaks at 1.0 near the redline, with a fat middle. */
function torqueCurve(rpm01: number): number {
  return 0.72 + rpm01 * (0.93 - 0.75 * rpm01);
}

function set(v: Vec3, x: number, y: number, z: number): Vec3 {
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
}

function scale(v: Vec3, k: number): void {
  v.x *= k;
  v.y *= k;
  v.z *= k;
}
