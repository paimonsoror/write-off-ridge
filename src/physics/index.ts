import RAPIER from '@dimforge/rapier3d-compat';
import { clampConfig } from '../shared/contract.ts';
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
  TrackLayout,
  Vec3,
  VehicleConfig,
  VehicleState,
  WheelState,
} from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { BoltOns } from './bolt-ons.ts';
import { DamageModel } from './damage.ts';
import type { ShellHit } from './damage.ts';
import { clamp, lerp } from './math.ts';
import { Smash } from './smash.ts';
import { shellFriction, Tumble } from './tumble.ts';
import { clampRideConfig, createRideBody, deriveRideParams, isRide } from './rides/machine.ts';
import { Ride } from './rides/ride.ts';
import * as T from './tuning.ts';
import { deriveParams, Vehicle } from './vehicle.ts';
import { buildCourse, createCarBody, mix, mixRotation, OBSTACLES_ONLY } from './world.ts';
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

const MAX_HITS = 12;
/** Contact points still this far apart after the step's motion are not touching. */
const TOUCH_SLOP = T.CONTACT_SKIN + 0.004;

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
  private readonly snapshot: Uint8Array;
  private readonly surfaces: Course['surfaces'];
  private readonly props: Prop[];
  private readonly propByCollider: Course['propByCollider'];
  private world: RAPIER.World | null = null;
  private readonly sim: Vehicle;
  private readonly damageModel = new DamageModel();
  private readonly smash = new Smash();
  private readonly tumble = new Tumble();
  private readonly ride = new Ride();
  private readonly boltOns = new BoltOns((handle) => this.surfaces.get(handle) ?? 'asphalt');
  /** Something solid was close enough for this step to look out for it. */
  private isNearSolid = false;
  private friction = T.CHASSIS_FRICTION;
  private car: CarBody | null = null;
  private accumulator = 0;
  private isDisposed = false;
  private hasFastProp = false;
  private readonly ccdProbe = new RAPIER.Cuboid(1, 1, 1);

  private readonly prevPosition: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly prevRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly rotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly prevWheels: WheelSnapshot[] = [0, 1, 2, 3].map(() => ({ travel: 0, steer: 0, spin: 0 }));

  // Scratch for the contact pass, filled by the bound callbacks below.
  private readonly hits: ShellHit[] = Array.from({ length: MAX_HITS }, createHit);
  private readonly hitWeights = new Float64Array(MAX_HITS);
  private hitCount = 0;
  private readonly velocityBefore: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spinBefore: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly velocityAfter: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spinAfter: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly normal: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly point: Vec3 = { x: 0, y: 0, z: 0 };
  private carColliderIndex = 0;
  private otherCollider: RAPIER.Collider | null = null;

  constructor(track: TrackLayout) {
    this.track = track;
    const { snapshot, surfaces, props, propByCollider } = buildCourse(track);
    this.snapshot = snapshot;
    this.surfaces = surfaces;
    this.props = props;
    this.propByCollider = propByCollider;
    this.sim = new Vehicle((collider) => surfaces.get(collider.handle) ?? 'asphalt');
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
    const hasRider = isRide(config.modelId);
    const params = hasRider ? deriveRideParams(clampRideConfig(config)) : deriveParams(clampConfig(config));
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
    this.damageModel.reset(params);
    this.smash.reset();
    this.tumble.reset();
    this.boltOns.reset(world, this.sim);
    this.friction = T.CHASSIS_FRICTION;
    this.accumulator = 0;
    this.hasFastProp = false;
    copy(this.sim.position, this.position);
    copyQuat(this.sim.rotation, this.rotation);
    this.savePrevious();
    this.publish(1);
  }

  step(dtSeconds: number, input: DriverInput): void {
    if (this.isDisposed) return;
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
    return this.damageModel.drain();
  }

  drainLostParts(): LostPartEvent[] {
    return this.boltOns.drain();
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.car = null;
    this.movedProps.length = 0;
    this.world?.free();
    this.world = null;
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
    this.savePrevious();
    this.publish(1);
  }

  // -------------------------------------------------------------- stepping

  private fixedStep(input: DriverInput): void {
    const { sim, ride } = this;
    const body = this.car!.body;
    this.savePrevious();
    sim.update(T.FIXED_DT, ride.filter(input), this.damage);
    if (ride.isActive) ride.balance(T.FIXED_DT);
    body.linvel(this.velocityBefore);
    body.angvel(this.spinBefore);
    this.stepWorld();
    body.translation(this.position);
    body.rotation(this.rotation);
    this.readContacts(body);
    const isThrown = this.smash.update(T.FIXED_DT, sim, this.world!, body, this.velocityBefore, this.spinBefore, this.hits, this.hitCount);
    // A tumble already under way keeps its clock, so hitting more things can't prolong it.
    if (isThrown && !this.tumble.isActive) {
      this.tumble.start(sim, body.linvel(this.velocityAfter), body.angvel(this.spinAfter));
    }
    this.tumble.update(T.FIXED_DT, sim, body, this.velocityBefore, this.spinBefore, this.hits, this.hitCount);
    sim.isTumbling = this.tumble.isActive;
    this.updateFriction();
    this.damageModel.update(T.FIXED_DT, sim, this.hits, this.hitCount);
    this.boltOns.update(
      T.FIXED_DT, sim, body,
      {
        prevPosition: this.prevPosition, prevRotation: this.prevRotation, position: this.position, rotation: this.rotation,
        velocity: this.velocityBefore, spin: this.spinBefore,
      },
      this.hits, this.hitCount, this.isNearSolid, this.damageModel, this.tumble,
    );
    this.dropLostGuards();
    if (ride.isActive) ride.update(T.FIXED_DT);
    this.hasFastProp = false;
    for (const prop of this.props) {
      prop.sync();
      const v = prop.velocity;
      if (v.x * v.x + v.y * v.y + v.z * v.z > T.CCD_PROP_SPEED * T.CCD_PROP_SPEED) this.hasFastProp = true;
    }
  }

  /**
   * `World.step` also re-scans every body and collider for new soft bodies, which on the real
   * course costs ten times as much as the physics. There are none here, so drive the pipeline
   * directly.
   */
  private stepWorld(): void {
    const w = this.world!;
    w.maxCcdSubsteps = this.needsCcd() ? 1 : 0;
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
    const margin = speed * T.FIXED_DT * 1.5 + 0.3;
    const h = sim.params.spec.halfExtents;
    const reach = this.ccdProbe.halfExtents;
    reach.x = h.x + margin;
    reach.y = h.y + margin + sim.params.config.rideHeight * 0.5;
    reach.z = h.z + margin;
    this.isNearSolid =
      this.world!.intersectionWithShape(
        sim.position, sim.rotation, this.ccdProbe, undefined, OBSTACLES_ONLY, undefined, this.car!.body,
      ) !== null;
    return this.isNearSolid;
  }

  private updateFriction(): void {
    const friction = shellFriction(this.tumble, this.sim);
    if (friction === this.friction) return;
    this.friction = friction;
    for (const collider of this.car!.colliders) collider.setFriction(friction);
  }

  /** A lost wheel must stop shielding its corner. */
  private dropLostGuards(): void {
    const { colliders, wheelOf } = this.car!;
    for (let i = 0; i < colliders.length; i++) {
      const wheel = wheelOf[i]!;
      if (wheel === null || !this.sim.wheels[wheel]!.isDetached) continue;
      colliders[i]!.setEnabled(false);
      wheelOf[i] = null;
    }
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

  // -------------------------------------------------------------- contacts

  /**
   * What the solver did to the car this step is measured from its velocity, then split over the
   * surfaces it touched. Rapier's own per-contact impulses can't be used: they read zero against
   * trimeshes and go stale on hulls (0.21).
   */
  private readContacts(body: RAPIER.RigidBody): void {
    this.hitCount = 0;
    this.sim.isShellTouching = false;
    const after = body.linvel(this.velocityAfter);
    const before = this.velocityBefore;
    let rx = after.x - before.x;
    let ry = after.y - before.y;
    let rz = after.z - before.z;
    if (rx * rx + ry * ry + rz * rz < 1e-5) return;

    const car = this.car!;
    for (let i = 0; i < car.colliders.length; i++) {
      this.carColliderIndex = i;
      this.world!.contactPairsWith(car.colliders[i]!, this.onPair);
    }
    // Hand the velocity change to the most violently struck surface first.
    for (let done = 0; done < this.hitCount; done++) {
      let best = done;
      for (let i = done + 1; i < this.hitCount; i++) if (this.hitWeights[i]! > this.hitWeights[best]!) best = i;
      this.swapHits(done, best);
      const hit = this.hits[done]!;
      const n = hit.normal;
      hit.dv = Math.max(0, rx * n.x + ry * n.y + rz * n.z);
      rx -= n.x * hit.dv; ry -= n.y * hit.dv; rz -= n.z * hit.dv;
      this.finishHit(hit, 1 / this.hitWeights[done]!);
      if (!hit.isProp && hit.dv > 0) this.sim.isShellTouching = true;
    }
  }

  private readonly onPair = (other: RAPIER.Collider): void => {
    if (this.ride.doll.owns(other)) return;
    this.otherCollider = other;
    this.world!.contactPair(this.car!.colliders[this.carColliderIndex]!, other, this.onManifold);
  };

  private readonly onManifold = (manifold: RAPIER.TempContactManifold, flipped: boolean): void => {
    const count = manifold.numContacts();
    if (count === 0) return;
    const { sim, normal: n, point } = this;
    const other = this.otherCollider!;
    const offset = this.car!.offsets[this.carColliderIndex]!;
    const wheelIndex = this.car!.wheelOf[this.carColliderIndex]!;
    // Manifold normals point from shape 1 to shape 2; we want obstacle to car.
    manifold.normal(n);
    if (!flipped) {
      n.x = -n.x; n.y = -n.y; n.z = -n.z;
    }
    const prop = this.propByCollider.get(other.handle);
    const push = prop ? prop.velocity : null;
    const v = this.velocityBefore, w = this.spinBefore;
    const { right: r, up: u, back: b, com, position: p } = sim;

    let hit: ShellHit | null = null;
    let index = -1;
    for (let i = 0; i < count; i++) {
      const local = flipped ? manifold.localContactPoint2(i, point) : manifold.localContactPoint1(i, point);
      if (!local) continue;
      const lx = local.x + offset.x, ly = local.y + offset.y, lz = local.z + offset.z;
      const px = p.x + r.x * lx + u.x * ly + b.x * lz;
      const py = p.y + r.y * lx + u.y * ly + b.y * lz;
      const pz = p.z + r.z * lx + u.z * ly + b.z * lz;
      const ax = px - com.x, ay = py - com.y, az = pz - com.z;
      const vx = v.x + w.y * az - w.z * ay - (push ? push.x : 0);
      const vy = v.y + w.z * ax - w.x * az - (push ? push.y : 0);
      const vz = v.z + w.x * ay - w.y * ax - (push ? push.z : 0);
      const closing = -(vx * n.x + vy * n.y + vz * n.z);
      if (manifold.contactDist(i) - closing * T.FIXED_DT > TOUCH_SLOP) continue;

      if (!hit) {
        index = this.findHit(n, prop !== undefined, wheelIndex);
        if (index < 0) return;
        hit = this.hits[index]!;
        if (this.hitWeights[index] === 0) {
          copy(n, hit.normal);
          hit.isProp = prop !== undefined;
          hit.other = other.handle;
          hit.damageShare = 1;
          hit.wheelIndex = wheelIndex;
          hit.surface = prop ? 'prop' : (this.surfaces.get(other.handle) ?? 'asphalt');
        }
      }
      const weight = Math.max(0, closing) + 0.05;
      this.hitWeights[index]! += weight;
      hit.min.x = Math.min(hit.min.x, lx); hit.min.z = Math.min(hit.min.z, lz);
      hit.max.x = Math.max(hit.max.x, lx); hit.max.z = Math.max(hit.max.z, lz);
      hit.localPoint.x += lx * weight; hit.localPoint.y += ly * weight; hit.localPoint.z += lz * weight;
      hit.worldPoint.x += px * weight; hit.worldPoint.y += py * weight; hit.worldPoint.z += pz * weight;
      const sx = vx + n.x * closing, sy = vy + n.y * closing, sz = vz + n.z * closing;
      hit.slideSpeed += Math.sqrt(sx * sx + sy * sy + sz * sz) * weight;
    }
  };

  /** Existing hit with nearly this normal, or a fresh one. Mesh triangles would otherwise split a hit. */
  private findHit(n: Vec3, isProp: boolean, wheelIndex: number | null): number {
    for (let i = 0; i < this.hitCount; i++) {
      const hit = this.hits[i]!;
      if (hit.isProp !== isProp || hit.wheelIndex !== wheelIndex) continue;
      if (hit.normal.x * n.x + hit.normal.y * n.y + hit.normal.z * n.z > 0.96) return i;
    }
    if (this.hitCount === MAX_HITS) return -1;
    const index = this.hitCount++;
    const hit = this.hits[index]!;
    this.hitWeights[index] = 0;
    hit.slideSpeed = 0;
    hit.dv = 0;
    hit.min.x = hit.min.z = Infinity;
    hit.max.x = hit.max.z = -Infinity;
    hit.localPoint.x = hit.localPoint.y = hit.localPoint.z = 0;
    hit.worldPoint.x = hit.worldPoint.y = hit.worldPoint.z = 0;
    return index;
  }

  private swapHits(a: number, b: number): void {
    if (a === b) return;
    const hit = this.hits[a]!;
    this.hits[a] = this.hits[b]!;
    this.hits[b] = hit;
    const weight = this.hitWeights[a]!;
    this.hitWeights[a] = this.hitWeights[b]!;
    this.hitWeights[b] = weight;
  }

  /** Turn weighted sums into averages and fill in the chassis-space normal. */
  private finishHit(hit: ShellHit, k: number): void {
    const { right: r, up: u, back: b } = this.sim;
    const n = hit.normal;
    hit.localPoint.x *= k; hit.localPoint.y *= k; hit.localPoint.z *= k;
    hit.worldPoint.x *= k; hit.worldPoint.y *= k; hit.worldPoint.z *= k;
    hit.slideSpeed *= k;
    hit.localNormal.x = n.x * r.x + n.y * r.y + n.z * r.z;
    hit.localNormal.y = n.x * u.x + n.y * u.y + n.z * u.z;
    hit.localNormal.z = n.x * b.x + n.y * b.y + n.z * b.z;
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
    out.airTimeSeconds = sim.airTime;
    out.nitrous01 = sim.nitrous.isFitted ? sim.nitrous.gas01 : undefined;
    out.isBoosting = sim.nitrous.isBoosting;
    out.isUpsideDown = 1 - 2 * (q.x * q.x + q.z * q.z) < 0;

    this.ride.publish(alpha);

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

function createHit(): ShellHit {
  return {
    normal: { x: 0, y: 1, z: 0 },
    localNormal: { x: 0, y: 1, z: 0 },
    worldPoint: { x: 0, y: 0, z: 0 },
    localPoint: { x: 0, y: 0, z: 0 },
    min: { x: 0, z: 0 },
    max: { x: 0, z: 0 },
    dv: 0,
    slideSpeed: 0,
    surface: 'asphalt',
    isProp: false,
    other: 0,
    damageShare: 1,
    wheelIndex: null,
  };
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
