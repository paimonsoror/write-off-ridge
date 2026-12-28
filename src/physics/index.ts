import RAPIER from '@dimforge/rapier3d-compat';
import type {
  DamageState,
  DriverInput,
  ImpactEvent,
  LostPartEvent,
  PhysicsEngine,
  Pose,
  PropState,
  Quat,
  RollingStart,
  SurfaceKind,
  TrackLayout,
  Vec3,
  VehicleConfig,
  VehicleState,
  WheelState,
} from '../shared/contract.ts';
import { clampConfig, isRide, isRoller, stockConfig } from '../shared/vehicle-catalog.ts';
import { BoltOns } from './bolt-ons.ts';
import { DamageModel } from './damage.ts';
import { clamp, lerp } from './math.ts';
import { Smash } from './smash.ts';
import { dropLostGuards, ShellContacts, updateShellFriction } from './shell.ts';
import { Trailer } from './towing/trailer.ts';
import { Tumble } from './tumble.ts';
import { createRideBody, deriveRideParams } from './rides/machine.ts';
import { Ride } from './rides/ride.ts';
import { RollerSim } from './rollers/index.ts';
import type { RollerConfig } from './rollers/index.ts';
import * as T from './tuning.ts';
import { deriveParams, Vehicle } from './vehicle.ts';
import { buildCourse, createCarBody, isNearObstacle, mix, mixRotation } from './world.ts';
import type { CarBody, Course, Prop } from './world.ts';

/** Extra read-outs for tests and balance tools; the game only needs `PhysicsEngine`. */
export interface PhysicsDebug {
  counts(): { bodies: number; colliders: number };
  /** Test helper: put the car in motion at once. Omitted values are zero; angles turn it from where it stands. */
  launch(motion: LaunchMotion): void;
}

export interface LaunchMotion {
  /** m/s along the car's nose before it is turned, and straight up. */
  speed?: number;
  up?: number;
  /** Metres to raise it by. */
  lift?: number;
  /** Radians about the car's own axes, applied in this order: + is left, nose up, right side up. */
  yaw?: number;
  pitch?: number;
  roll?: number;
  /** rad/s, same signs. */
  pitchRate?: number;
  rollRate?: number;
}

let ready: Promise<void> | null = null;

export async function createPhysics(track: TrackLayout): Promise<PhysicsEngine & PhysicsDebug> {
  ready ??= RAPIER.init();
  await ready;
  return new Simulation(track);
}

interface WheelSnapshot {
  travel: number;
  steer: number;
  spin: number;
}

class Simulation implements PhysicsEngine, PhysicsDebug {
  readonly vehicle: VehicleState;
  readonly damage: DamageState;
  readonly movedProps: PropState[] = [];

  private readonly track: TrackLayout;
  private readonly course: Course;
  /** Drives instead of all this while the machine is nothing but a wheel. Made when first needed. */
  private roller: RollerSim | null = null;
  private isRolling = false;
  private readonly snapshot: Uint8Array;
  private readonly surfaces: Course['surfaces'];
  private readonly props: Prop[];
  private waterStep = 0;
  private readonly propById: ReadonlyMap<number, Prop>;
  private world: RAPIER.World | null = null;
  private readonly sim: Vehicle;
  private readonly damageModel = new DamageModel();
  private readonly smash = new Smash();
  private readonly tumble = new Tumble();
  private readonly ride = new Ride();
  private readonly trailer: Trailer;
  private readonly contacts: ShellContacts;
  private readonly boltOns = new BoltOns((handle) => this.surfaces.get(handle) ?? 'asphalt');
  /** Something solid was close enough for this step to look out for it. */
  private isNearSolid = false;
  private car: CarBody | null = null;
  private accumulator = 0;
  private isDisposed = false;
  private hasFastProp = false;

  private readonly prevPosition: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly prevRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly rotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly prevWheels: WheelSnapshot[] = [0, 1, 2, 3].map(() => ({ travel: 0, steer: 0, spin: 0 }));

  private readonly velocityBefore: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spinBefore: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly velocityAfter: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spinAfter: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(track: TrackLayout) {
    this.track = track;
    this.course = buildCourse(track);
    const { snapshot, surfaces, props, propByCollider } = this.course;
    this.snapshot = snapshot;
    this.surfaces = surfaces;
    this.props = props;
    this.propById = new Map(props.map((prop) => [prop.spec.id, prop]));
    this.sim = new Vehicle((collider) => surfaces.get(collider.handle) ?? 'asphalt', track.conditions);
    const surfaceOf = (handle: number): SurfaceKind => surfaces.get(handle) ?? 'asphalt';
    const harmOf = (handle: number): number => propByCollider.get(handle)?.nature.harm ?? 1;
    this.contacts = new ShellContacts({
      surfaceOf,
      harmOf,
      velocityOf: (other) => propByCollider.get(other.handle)?.velocity ?? this.trailer.velocityOf(other),
      ignores: (other) => this.ride.doll.owns(other),
    });
    this.trailer = new Trailer(track, {
      surfaceOf,
      harmOf,
      velocityOf: (other) => propByCollider.get(other.handle)?.velocity ?? this.ownVelocity(other),
      ignores: () => false,
    });
    this.damage = this.damageModel.state;
    this.vehicle = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: { x: 0, y: 0, z: 0 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      forwardSpeed: 0,
      speedKmh: 0,
      gear: 1,
      rpm01: 0,
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      brakeHeat01: 0,
      isAirborne: false,
      airTimeSeconds: 0,
      isUpsideDown: false,
      wheels: [createWheelState(), createWheelState(), createWheelState(), createWheelState()],
    };
    this.reset(stockConfig('86_coupe'));
  }

  reset(config: VehicleConfig, start?: RollingStart): void {
    if (this.isDisposed) return;
    this.isRolling = isRoller(config.modelId);
    if (this.isRolling) {
      this.world?.free();
      this.world = this.car = null;
      this.ride.detach();
      this.vehicle.trailer = undefined;
      this.roller ??= new RollerSim(this.track, this.course, { vehicle: this.vehicle, damage: this.damageModel.state, movedProps: this.movedProps });
      this.roller.reset(config as RollerConfig, start);
      return;
    }
    this.roller?.rest();
    this.vehicle.roller = undefined;
    const hasRider = isRide(config.modelId);
    const params = (hasRider ? deriveRideParams : deriveParams)(clampConfig(config));
    this.world?.free();
    const world = RAPIER.World.restoreSnapshot(this.snapshot);
    this.world = world;
    for (const prop of this.props) prop.bind(world);
    this.movedProps.length = 0;

    const sag = Vehicle.restSag(params);
    const { position: at, rotation } = start ? roadPose(this.track, start) : this.track.spawn;
    const height = params.spec.halfExtents.y + params.config.rideHeight - sag;
    const { x, y, z, w } = rotation;
    this.car = (hasRider ? createRideBody : createCarBody)(
      world,
      params,
      {
        x: at.x + 2 * (x * y - w * z) * height,
        y: at.y + (1 - 2 * (x * x + z * z)) * height,
        z: at.z + 2 * (y * z + w * x) * height,
      },
      rotation,
    );
    this.sim.attach(world, this.car.body, params, sag);
    if (hasRider) this.ride.attach(world, this.sim, this.car.body);
    else this.ride.detach();
    this.vehicle.rider = hasRider ? this.ride.state : undefined;
    if (start) this.sim.rollAt(clamp(start.speedKmh, 0, 500) / 3.6);
    this.trailer.attach(world, this.sim, this.car.body);
    this.vehicle.trailer = this.trailer.published;
    this.track.conditions?.reset?.();
    this.waterStep = 0;
    this.damageModel.reset(params);
    this.smash.reset();
    this.tumble.reset();
    this.boltOns.reset(world, this.sim);
    this.accumulator = 0;
    this.hasFastProp = false;
    copy(this.sim.position, this.position);
    copyQuat(this.sim.rotation, this.rotation);
    this.savePrevious();
    this.publish(1);
  }

  step(dtSeconds: number, input: DriverInput): void {
    if (this.isDisposed) return;
    if (this.isRolling) return this.roller!.step(dtSeconds, input);
    this.movedProps.length = 0;
    this.accumulator += clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, T.MAX_FRAME_DT);
    // The epsilon keeps 1/60 s frames at exactly two steps despite rounding.
    while (this.accumulator >= T.FIXED_DT - 1e-9) {
      this.accumulator -= T.FIXED_DT;
      this.fixedStep(input);
    }
    this.accumulator = Math.max(0, this.accumulator);
    const alpha = this.accumulator / T.FIXED_DT;
    this.publish(alpha);
    for (const prop of this.props) if (prop.publish(alpha)) this.movedProps.push(prop.state);
  }

  drainImpacts(): ImpactEvent[] {
    return this.isRolling ? this.roller!.drainImpacts() : this.damageModel.drain();
  }

  drainLostParts(): LostPartEvent[] {
    return this.isRolling ? this.roller!.drainLostParts() : this.boltOns.drain();
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.roller?.dispose();
    this.car = null;
    this.movedProps.length = 0;
    this.world?.free();
    this.world = null;
  }

  halt(): void {
    if (this.isRolling) this.roller!.halt();
    else if (this.car) this.launch({});
  }

  airbag(steer: number): void {
    const side = clamp(steer, -1, 1);
    const { frameAt, locate } = this.track;
    const { up, tangent, right } = frameAt(locate(this.vehicle.position).distance);
    const { rise, ahead, aside, spin } = T.AIRBAG;
    const gain = {
      x: up.x * rise + tangent.x * ahead + right.x * side * aside,
      y: up.y * rise + tangent.y * ahead + right.y * side * aside,
      z: up.z * rise + tangent.z * ahead + right.z * side * aside,
    };
    if (this.isRolling) return this.roller!.blow(gain);
    if (!this.car) return;
    const { body } = this.car;
    const v = body.linvel(this.velocityAfter), w = body.angvel(this.spinAfter);
    v.x += gain.x;
    v.y = Math.max(0, v.y) + gain.y;
    v.z += gain.z;
    // Over its nose, or over the side it is sent to.
    const over = spin * (1 - Math.abs(side) * 0.6);
    w.x += -right.x * over + tangent.x * spin * side;
    w.y += -right.y * over + tangent.y * spin * side;
    w.z += -right.z * over + tangent.z * spin * side;
    body.setLinvel(v, true);
    body.setAngvel(w, true);
    this.sim.readBody();
    this.tumble.start(this.sim, v, w, true);
    this.sim.isTumbling = true;
    if (this.vehicle.rider) this.ride.toss(gain);
  }

  counts(): { bodies: number; colliders: number } {
    return { bodies: this.world?.bodies.len() ?? 0, colliders: this.world?.colliders.len() ?? 0 };
  }

  launch(motion: LaunchMotion): void {
    const { speed = 0, up = 0, lift = 0, yaw = 0, pitch = 0, roll = 0, pitchRate = 0, rollRate = 0 } = motion;
    const { body } = this.car!;
    const { sim } = this;
    sim.readBody();
    const { x, y, z } = sim.back;
    body.setTranslation({ x: sim.position.x, y: sim.position.y + lift, z: sim.position.z }, true);
    body.setLinvel({ x: -x * speed, y: -y * speed + up, z: -z * speed }, true);
    const q = { ...sim.rotation };
    turn(q, 'y', yaw);
    turn(q, 'x', pitch);
    turn(q, 'z', roll);
    body.setRotation(q, true);
    sim.readBody();
    const { right: r, back: b } = sim;
    body.setAngvel({ x: r.x * pitchRate + b.x * rollRate, y: r.y * pitchRate + b.y * rollRate, z: r.z * pitchRate + b.z * rollRate }, true);
    body.translation(this.position);
    body.rotation(this.rotation);
    sim.readBody();
    this.trailer.follow();
    this.savePrevious();
    this.publish(1);
  }

  // -------------------------------------------------------------- stepping

  private fixedStep(input: DriverInput): void {
    const { sim, ride, trailer, contacts } = this;
    const { hits } = contacts;
    const car = this.car!;
    const { body } = car;
    this.savePrevious();
    this.track.conditions?.advance?.(T.FIXED_DT, sim.position, this.throwProp);
    sim.update(T.FIXED_DT, ride.filter(input), this.damage);
    if (ride.isActive) ride.balance(T.FIXED_DT);
    if (trailer.isActive) trailer.drive(T.FIXED_DT);
    body.linvel(this.velocityBefore);
    body.angvel(this.spinBefore);
    const water = sim.conditions?.water;
    if (water) {
      this.waterStep = (this.waterStep + 1) % T.PROP_WATER_CHECK_STEPS;
      for (let i = 0; i < this.props.length; i++) this.props[i]!.float(T.FIXED_DT, water, i % T.PROP_WATER_CHECK_STEPS === this.waterStep);
    }
    this.stepWorld();
    body.translation(this.position);
    body.rotation(this.rotation);
    contacts.read(this.world!, car, sim, this.velocityBefore, this.spinBefore);
    const isThrown = this.smash.update(T.FIXED_DT, sim, this.world!, body, this.velocityBefore, this.spinBefore, hits, contacts.count);
    // A tumble already under way keeps its clock, so hitting more things can't prolong it.
    if (isThrown && !this.tumble.isActive) {
      this.tumble.start(sim, body.linvel(this.velocityAfter), body.angvel(this.spinAfter));
    }
    this.tumble.update(T.FIXED_DT, sim, body, this.velocityBefore, this.spinBefore, hits, contacts.count);
    sim.isTumbling = this.tumble.isActive;
    updateShellFriction(car, this.tumble, sim, sim.conditions);
    this.damageModel.update(T.FIXED_DT, sim, hits, contacts.count);
    if (trailer.isActive) trailer.settle(T.FIXED_DT, this.damageModel);
    this.boltOns.update(
      T.FIXED_DT, sim, body,
      {
        prevPosition: this.prevPosition, prevRotation: this.prevRotation, position: this.position, rotation: this.rotation,
        velocity: this.velocityBefore, spin: this.spinBefore,
      },
      hits, contacts.count, this.isNearSolid, this.damageModel, this.tumble,
    );
    dropLostGuards(car, sim);
    if (ride.isActive) ride.update(T.FIXED_DT);
    this.hasFastProp = false;
    for (const prop of this.props) {
      prop.sync();
      const v = prop.velocity;
      if (v.x * v.x + v.y * v.y + v.z * v.z > T.CCD_PROP_SPEED * T.CCD_PROP_SPEED) this.hasFastProp = true;
    }
  }

  private readonly throwProp = (id: number, velocity: Vec3): void => {
    this.propById.get(id)?.throwAt(velocity);
  };

  /** Seen from a trailer that has come loose, the truck is one more thing to run into. */
  private ownVelocity(other: RAPIER.Collider): Vec3 | null {
    return this.car!.colliders.some((own) => own.handle === other.handle) ? this.velocityBefore : null;
  }

  /**
   * `World.step` also re-scans every body and collider for new soft bodies, which on the real
   * course costs ten times as much as the physics. There are none here, so drive the pipeline
   * directly.
   */
  private stepWorld(): void {
    const w = this.world!;
    w.maxCcdSubsteps = this.needsCcd() || this.trailer.needsCcd() ? 1 : 0;
    w.physicsPipeline.step(
      w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders,
      w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver,
    );
  }

  /**
   * Continuous collision detection sweeps every fast collider against the road mesh and costs more
   * than the rest of the step. (Rapier 0.21 does so for all bodies, whatever their CCD flag says.)
   * It only matters when something solid is within reach, or the car isn't riding on its wheels.
   */
  private needsCcd(): boolean {
    const { sim } = this;
    const v = this.velocityBefore;
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    this.isNearSolid = true;
    if (this.hasFastProp) return true;
    if (speed < T.CCD_MIN_SPEED) return false;
    if (sim.groundedCount < 3 || sim.isShellTouching) return true;
    this.isNearSolid = isNearObstacle(this.world!, sim, speed, this.car!.body);
    return this.isNearSolid;
  }

  private savePrevious(): void {
    copy(this.position, this.prevPosition);
    copyQuat(this.rotation, this.prevRotation);
    for (let i = 0; i < 4; i++) {
      const wheel = this.sim.wheels[i]!;
      const snap = this.prevWheels[i]!;
      snap.travel = wheel.travel;
      snap.steer = wheel.steerAngle;
      snap.spin = wheel.spin;
    }
  }

  // -------------------------------------------------------------- publishing

  private publish(alpha: number): void {
    const { sim, vehicle: out } = this;
    mix(this.prevPosition, this.position, alpha, out.position);
    mixRotation(this.prevRotation, this.rotation, alpha, out.rotation);
    const body = this.car!.body;
    body.linvel(out.linearVelocity);
    body.angvel(out.angularVelocity);
    const v = out.linearVelocity;
    const q = out.rotation;
    out.forwardSpeed = -(
      v.x * 2 * (q.x * q.z + q.w * q.y) +
      v.y * 2 * (q.y * q.z - q.w * q.x) +
      v.z * (1 - 2 * (q.x * q.x + q.y * q.y))
    );
    out.speedKmh = Math.hypot(v.x, v.y, v.z) * 3.6;
    out.gear = sim.gear;
    out.rpm01 = sim.rpm;
    out.throttle = sim.throttle;
    out.brake = sim.brake;
    out.steer = sim.steer;
    out.handbrake = sim.handbrake;
    out.brakeHeat01 = sim.brakeHeat;
    out.isAirborne = sim.isAirborne;
    if (sim.conditions?.water) out.isAfloat = sim.isAfloat;
    out.airTimeSeconds = sim.airTime;
    out.nitrous01 = sim.nitrous.isFitted ? sim.nitrous.gas01 : undefined;
    out.isBoosting = sim.nitrous.isBoosting;
    out.isUpsideDown = 1 - 2 * (q.x * q.x + q.z * q.z) < 0;

    this.ride.publish(alpha);
    this.trailer.publish(alpha);

    const { restY, bumpTravel } = sim.params;
    for (let i = 0; i < 4; i++) {
      const wheel = sim.wheels[i]!;
      const prev = this.prevWheels[i]!;
      const state = out.wheels[i]!;
      const travel = lerp(prev.travel, wheel.travel, alpha);
      state.localPosition.x = wheel.x;
      state.localPosition.y = restY + travel;
      state.localPosition.z = wheel.z;
      state.steerAngle = lerp(prev.steer, wheel.steerAngle, alpha);
      state.spinAngle = lerp(prev.spin, wheel.spin, alpha);
      state.isGrounded = wheel.isGrounded;
      state.compression = clamp((travel + wheel.droop) / (bumpTravel + wheel.droop), 0, 1);
      state.slip = wheel.slip;
      state.health = wheel.health;
      state.isDetached = wheel.isDetached;
      copy(wheel.contact, state.contactPoint);
      state.surface = wheel.surface;
    }
  }
}

function createWheelState(): WheelState {
  return {
    localPosition: { x: 0, y: 0, z: 0 },
    steerAngle: 0,
    spinAngle: 0,
    isGrounded: true,
    compression: 0,
    slip: 0,
    health: 1,
    isDetached: false,
    contactPoint: { x: 0, y: 0, z: 0 },
    surface: 'asphalt',
  };
}

/** On the road surface at a place on the course, facing down it. */
function roadPose(track: TrackLayout, start: RollingStart): Pose {
  const frame = track.frameAt(start.distanceMeters);
  const { position: p, right: r } = frame;
  const k = start.lateral;
  return { position: { x: p.x + r.x * k, y: p.y + r.y * k, z: p.z + r.z * k }, rotation: basisToQuat(r, frame.up, frame.tangent) };
}

/** Rotation of a chassis with these axes. */
function basisToQuat(right: Vec3, up: Vec3, ahead: Vec3): Quat {
  const m00 = right.x, m10 = right.y, m20 = right.z;
  const m01 = up.x, m11 = up.y, m21 = up.z;
  const m02 = -ahead.x, m12 = -ahead.y, m22 = -ahead.z;
  const w = Math.sqrt(Math.max(0, 1 + m00 + m11 + m22)) / 2;
  const x = Math.sqrt(Math.max(0, 1 + m00 - m11 - m22)) / 2;
  const y = Math.sqrt(Math.max(0, 1 - m00 + m11 - m22)) / 2;
  const z = Math.sqrt(Math.max(0, 1 - m00 - m11 + m22)) / 2;
  return { x: x * sign(m21 - m12), y: y * sign(m02 - m20), z: z * sign(m10 - m01), w };
}

const sign = (x: number): number => (x < 0 ? -1 : 1);

/** Rotate `q` about one of its own axes. */
function turn(q: Quat, axis: 'x' | 'y' | 'z', angle: number): void {
  const { x, y, z, w } = q;
  const s = Math.sin(angle / 2), c = Math.cos(angle / 2);
  const ax = axis === 'x' ? s : 0, ay = axis === 'y' ? s : 0, az = axis === 'z' ? s : 0;
  q.x = w * ax + x * c + y * az - z * ay;
  q.y = w * ay - x * az + y * c + z * ax;
  q.z = w * az + x * ay - y * ax + z * c;
  q.w = w * c - x * ax - y * ay - z * az;
}

function copy(from: Vec3, to: Vec3): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}

function copyQuat(from: Quat, to: Quat): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.w = from.w;
}
