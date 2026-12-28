import RAPIER from '@dimforge/rapier3d-compat';
import type {
  DamageState, DriverInput, ImpactEvent, LostPartEvent, PhysicsEngine, PropState, Quat, RoadConditions, RollingStart, SurfaceKind, TrackLayout, Vec3,
  VehicleState, WheelState,
} from '../../shared/contract.ts';
import { ROLLER_STOCK } from '../../shared/roller-catalog.ts';
import type { RollerConfig, RollerCounts, RollerMotion } from '../../shared/roller-catalog.ts';
import { blastFrom, NitrousSystem } from '../../mods/index.ts';
import { clamp, lerp, moveToward, smoothstep } from '../math.ts';
import { AFLOAT_SHARE, FIXED_DT, FLOAT_CARRY_SECONDS, FLOAT_DAMPING, FLOAT_MOST_LIFT, GRAVITY, MAX_FRAME_DT, PROP_WATER_CHECK_STEPS } from '../tuning.ts';
import { buildCourse, mix, mixRotation } from '../world.ts';
import type { Course } from '../world.ts';
import { RollerBody } from './body.ts';
import { createDamage, Harm } from './harm.ts';
import type { RollerDamage } from './harm.ts';
import { LooseRider } from './loose.ts';
import { Runner } from './runner.ts';
import { clampRollerConfig, deriveRollerParams } from './setup.ts';
import type { RollerParams } from './setup.ts';
import { Touches } from './touch.ts';
import type { Touch } from './touch.ts';
import * as T from './tuning.ts';
import { add, copy, copyQuat, cross, dot, length, quat, set, toLocal, vec } from './vectors.ts';

export { clampRollerConfig } from './setup.ts';
export { ROLLER_LIMITS, ROLLER_SLIDERS, ROLLER_STOCK } from '../../shared/roller-catalog.ts';
export type { RollerConfig } from '../../shared/roller-catalog.ts';

/** What a roller publishes: a vehicle whose body is the carriage, and how its shell moves on top of that. */
export type RollerState = VehicleState & { roller: RollerMotion & { counts: RollerCounts } };

export interface RollerPhysics extends Omit<PhysicsEngine, 'vehicle' | 'reset' | 'airbag'> {
  readonly vehicle: RollerState;
  reset(config: RollerConfig, start?: RollingStart): void;
}

/** What to put it in motion with, for tests: m/s and rad/s in its own directions, m, rad. */
export interface RollerLaunch {
  speed?: number;
  side?: number;
  up?: number;
  lift?: number;
  /** Rim speed; the speed over the ground when left out. */
  rim?: number;
  lean?: number;
  leanRate?: number;
  turnRate?: number;
}

let ready: Promise<void> | null = null;

export async function createRollerPhysics(track: TrackLayout): Promise<RollerSim> {
  ready ??= RAPIER.init();
  await ready;
  return new RollerSim(track, buildCourse(track));
}

const DRY = { gripAt: (): number => 1, dragAt: (): number => 0, wind: vec() } satisfies RoadConditions;
const ORIGIN = vec();
/** The Rapier body stands for the carriage; the round shape along its axle needs turning from Y to X. */
const ALONG_AXLE: Quat = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 };

/**
 * A machine that is nothing but a wheel. Rapier holds the shell off the scenery without friction; the
 * spin, the bounce and all of the grip are worked out here from how hard it was pushed, so a shell
 * keeps its spin in the air and hands it over to the road when it comes down.
 */
export class RollerSim implements RollerPhysics {
  readonly vehicle: RollerState;
  readonly damage: DamageState;
  readonly movedProps: PropState[];
  readonly body = new RollerBody();
  readonly runner = new Runner();
  private readonly track: TrackLayout;
  private readonly course: Course;
  private readonly conditions: RoadConditions;
  private readonly motion: RollerState['roller'];
  private readonly touches: Touches;
  readonly harm: Harm;
  private readonly loose = new LooseRider();
  private readonly nitrous = new NitrousSystem();
  private readonly counts: RollerCounts = { windups: 0, lastKick: 0, loops: 0, ownLoops: 0, cartwheels: 0, wobbles: 0, bounces: 0, topples: 0, recoveries: 0 };
  private readonly input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private params!: RollerParams;
  private world: RAPIER.World | null = null;
  private hull!: RAPIER.RigidBody;
  private collider!: RAPIER.Collider;
  private accumulator = 0;
  private isDisposed = false;
  private waterStep = 0;
  private lostParts: LostPartEvent[] = [];

  /** Seconds since it touched anything, in the air so far, and since it was tripped, righted or stopped. */
  private offFor = 0;
  private airTime = 0;
  private trippedFor = 0;
  private rightedFor = 0;
  private backwardsFor = 0;
  private stoppedFor = 0;
  /** Hasn't been up to speed yet: somebody is still holding it upright. */
  private isFresh = true;
  private isReversing = false;
  private isRighting = false;
  /** Just up again, with left or right still held for it. */
  private isLettingGo = false;
  private wasDown = false;
  private hold = 1;
  private toppled = 0;
  private afloat = 0;
  private clock = 0;
  private slip = 0;
  private takeoffRim = 0;
  private windup = 0;
  /** Going down like a coin: seconds so far (-1: not), how long it takes, from which angle, and how fast the low side goes round. */
  private coinFor = -1;
  private coinSeconds = 0;
  private coinFrom = 0;
  private coinRate = 0;
  private wobbleTurn = 0;
  private cartwheelTurn = 0;
  private readonly ground = vec(0, 1, 0);
  /** The last road under it that wasn't a bump. */
  private readonly road = vec(0, 1, 0);
  private readonly contact = vec();
  /** The way it will go once it is up again. */
  private readonly facing = vec();
  /** Down the road from here, level, and how far along here is. */
  private readonly downRoad = vec(0, 0, -1);
  private along = 0;
  private lookIn = 0;
  private surface: SurfaceKind = 'asphalt';

  private readonly before = vec();
  private readonly turningBefore = vec();
  private readonly previous = vec();
  private readonly previousTurn: Quat = quat();
  private readonly previousShell: Quat = quat();
  private readonly push = vec();
  private readonly axis = vec();
  private readonly arm = vec();

  /** `out`: write into these instead of making its own, for a caller that hands out a car's or a roller's alike. */
  constructor(track: TrackLayout, course: Course, out?: { vehicle: VehicleState; damage: RollerDamage; movedProps: PropState[] }) {
    this.track = track;
    this.course = course;
    this.conditions = track.conditions ?? DRY;
    this.touches = new Touches(course.surfaces, course.propByCollider);
    this.damage = out?.damage ?? createDamage();
    this.movedProps = out?.movedProps ?? [];
    this.harm = new Harm(this.damage as RollerDamage);
    this.motion = {
      shell: { position: vec(), rotation: quat() }, carriage: { position: vec(), rotation: quat() },
      roll: 0, spin: 0, passengerAngle: 0, passenger: 'running', toppled01: 0, counts: this.counts,
    };
    this.vehicle = Object.assign(out?.vehicle ?? createVehicleState(), { roller: this.motion, rider: this.loose.state });
    if (!out) this.reset(ROLLER_STOCK.hamster_wheel);
  }

  reset(config: RollerConfig, start?: RollingStart): void {
    if (this.isDisposed) return;
    const { course, body, track } = this;
    const params = (this.params = deriveRollerParams(clampRollerConfig(config)));
    this.world?.free();
    const world = (this.world = RAPIER.World.restoreSnapshot(course.snapshot));
    for (const prop of course.props) prop.bind(world);
    this.movedProps.length = 0;

    const frame = start ? track.frameAt(start.distanceMeters) : null;
    const at = frame && start ? { x: frame.position.x + frame.right.x * start.lateral, y: frame.position.y + frame.right.y * start.lateral, z: frame.position.z + frame.right.z * start.lateral } : track.spawn.position;
    const { x, y, z, w } = track.spawn.rotation;
    const ahead = frame ? frame.tangent : { x: -2 * (x * z + w * y), y: 0, z: -(1 - 2 * (x * x + y * y)) };
    const up = frame ? frame.up : { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) };
    const heading = Math.atan2(-ahead.x, -ahead.z) / 2;
    const rotation = { x: 0, y: Math.sin(heading), z: 0, w: Math.cos(heading) };
    // It stands upright whatever the road does, so it touches a little ahead of or behind its middle.
    const height = params.radius + 0.004;
    body.reset(params, { x: at.x + up.x * height, y: at.y + up.y * height, z: at.z + up.z * height }, rotation);
    if (start) {
      const speed = clamp(start.speedKmh, 0, 500) / 3.6;
      body.rollAt(speed);
      // Along the road, also where that goes down. It would hop otherwise.
      set(body.velocity, ahead.x * speed, ahead.y * speed, ahead.z * speed);
    }

    this.createHull(world);
    this.harm.reset(params);
    this.runner.reset(params.tune.runner);
    this.loose.reset();
    this.nitrous.reset(params.nitrous);
    track.conditions?.reset?.();
    this.along = start?.distanceMeters ?? 0;
    this.lookIn = 0;
    this.accumulator = this.offFor = this.airTime = this.trippedFor = this.rightedFor = this.backwardsFor = this.stoppedFor = 0;
    this.toppled = this.afloat = this.clock = this.slip = this.takeoffRim = this.windup = this.wobbleTurn = this.cartwheelTurn = this.waterStep = 0;
    this.isFresh = !start;
    this.coinFor = -1;
    this.isReversing = this.isRighting = this.isLettingGo = this.wasDown = false;
    this.hold = 1;
    set(this.ground, up.x, up.y, up.z);
    copy(this.ground, this.road);
    copy(at, this.contact);
    this.surface = 'asphalt';
    this.lostParts = [];
    Object.assign(this.input, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    Object.assign(this.counts, { windups: 0, lastKick: 0, loops: 0, ownLoops: 0, cartwheels: 0, wobbles: 0, bounces: 0, topples: 0, recoveries: 0 });
    // Something else may have been driving since.
    Object.assign(this.vehicle, { roller: this.motion, rider: this.loose.state, trailer: undefined, nitrous01: undefined, isAfloat: undefined });
    this.savePrevious();
    this.publish(1);
  }

  step(dtSeconds: number, input: DriverInput): void {
    if (this.isDisposed) return;
    this.movedProps.length = 0;
    this.accumulator += clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, MAX_FRAME_DT);
    while (this.accumulator >= FIXED_DT - 1e-9) {
      this.accumulator -= FIXED_DT;
      this.fixedStep(FIXED_DT, input);
    }
    this.accumulator = Math.max(0, this.accumulator);
    const alpha = this.accumulator / FIXED_DT;
    this.publish(alpha);
    for (const prop of this.course.props) if (prop.publish(alpha)) this.movedProps.push(prop.state);
  }

  drainImpacts(): ImpactEvent[] {
    return this.harm.drain();
  }

  drainLostParts(): LostPartEvent[] {
    const out = this.lostParts;
    this.lostParts = [];
    return out;
  }

  /** Stop simulating and give the memory back, but stay ready for another `reset`. */
  rest(): void {
    this.world?.free();
    this.world = null;
    this.movedProps.length = 0;
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.rest();
  }

  halt(): void {
    if (this.world) this.launch({});
  }

  /** Adds this to however it is moving, and stops it falling first. */
  blow(gain: Vec3): void {
    if (!this.world) return;
    const { velocity } = this.body;
    set(velocity, velocity.x + gain.x, Math.max(0, velocity.y) + gain.y, velocity.z + gain.z);
    this.hull.setLinvel(velocity, true);
    this.offFor = 1;
    this.loose.toss(gain);
  }

  launch({ speed = 0, side = 0, up = 0, lift = 0, rim = speed, lean = 0, leanRate = 0, turnRate = 0 }: RollerLaunch): void {
    const { body: b, hull, params } = this;
    b.position.y += lift;
    const half = lean / 2, { x, y, z, w } = b.rotation;
    const s = Math.sin(half), c = Math.cos(half);
    // About the way it goes, which is its own -Z.
    Object.assign(b.rotation, { x: x * c - y * s, y: y * c + x * s, z: z * c - w * s, w: w * c + z * s });
    if (!params.isBall) Object.assign(b.shell, b.rotation);
    b.readAxes();
    b.rollAt(rim);
    const { ahead: f, right: r } = b;
    set(b.velocity, f.x * speed + r.x * side, up + r.y * side, f.z * speed + r.z * side);
    set(b.turning, f.x * leanRate, -turnRate, f.z * leanRate);
    hull.setTranslation(b.position, true);
    hull.setRotation(b.rotation, true);
    this.isFresh = false;
    if (lift > 0.1) this.offFor = 1;
    this.takeoffRim = rim;
    this.savePrevious();
    this.publish(1);
  }

  // -------------------------------------------------------------- stepping

  private fixedStep(dt: number, input: DriverInput): void {
    const { body, hull, track, runner, harm } = this;
    this.savePrevious();
    this.clock += dt;
    this.lookIn -= dt;
    if (this.lookIn <= 0) this.lookDownRoad();
    track.conditions?.advance?.(dt, body.position, this.throwProp);
    const water = this.conditions.water;
    if (water) {
      const { props } = this.course;
      this.waterStep = (this.waterStep + 1) % PROP_WATER_CHECK_STEPS;
      for (let i = 0; i < props.length; i++) props[i]!.float(dt, water, i % PROP_WATER_CHECK_STEPS === this.waterStep);
    }
    const isShellGone = this.loose.isOut && this.params.isBall;
    if (!isShellGone) {
      this.readControls(dt, input);
      this.pushAlong(dt);
      this.float(dt);
      this.turnShell(dt);
      this.balance(dt);
      hull.setLinvel(body.velocity, true);
      hull.setAngvel(body.turning, true);
      copy(body.velocity, this.before);
      copy(body.turning, this.turningBefore);
    }
    this.stepWorld();
    this.loose.sync(dt);
    if (!isShellGone) {
      hull.translation(body.position);
      hull.linvel(body.velocity);
      if (!this.params.isBall) {
        hull.rotation(body.rotation);
        hull.angvel(body.turning);
        body.readAxes();
      }
      const rimBefore = body.rim;
      this.touches.read(this.world!, this.collider, body, this.before);
      this.settle(dt);
      runner.shake(body.rim - rimBefore);
      this.updateEnds(dt);
      body.advanceShell(dt);
      body.alignShell();
      const { throttle, brake, handbrake } = this.input;
      const isRolling = Math.abs(body.rim) > 3;
      runner.update(dt, body.rim, body.spinRate, throttle, brake, handbrake && isRolling, this.airTime === 0 && this.afloat < AFLOAT_SHARE, this.toppled > 0.5);
      this.count(dt);
      if (this.damage.isWrecked && !this.loose.isOut) this.giveUp();
    } else harm.update(dt, body, this.touches.list, 0, 0);
    for (const prop of this.course.props) prop.sync();
  }

  private readonly throwProp = (id: number, velocity: Vec3): void => {
    this.course.props.find((prop) => prop.spec.id === id)?.throwAt(velocity);
  };

  /** As in the car's: `World.step` also looks for soft bodies, which costs far more than the physics. */
  private stepWorld(): void {
    const w = this.world!;
    w.maxCcdSubsteps = 0;
    w.physicsPipeline.step(
      w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders,
      w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver,
    );
  }

  private createHull(world: RAPIER.World): void {
    const { params: p, body } = this;
    const { x, y, z } = body.position;
    // All forces are applied as changes of speed, so its weight only matters to the loose things it hits.
    const kg = p.config.massKg * p.tune.plough;
    const across = kg * p.tiltK;
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation(body.rotation)
      .setAdditionalMassProperties(kg, vec(), { x: across, y: across, z: across }, quat())
      .setCanSleep(false)
      .setGravityScale(0);
    if (p.isBall) desc.lockRotations();
    this.hull = world.createRigidBody(desc);
    const { shoulder } = p.tune;
    const shape = p.isBall
      ? RAPIER.ColliderDesc.ball(p.radius)
      : RAPIER.ColliderDesc.roundCylinder(p.halfWidth - shoulder, p.radius - shoulder, shoulder).setRotation(ALONG_AXLE);
    this.collider = world.createCollider(
      shape
        .setDensity(0)
        .setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setCollisionGroups(T.SHELL_GROUPS),
      this.hull,
    );
  }

  // -------------------------------------------------------------- driving

  private readControls(dt: number, input: DriverInput): void {
    const { input: own, runner, damage, airTime } = this;
    const say = damage.isWrecked || (airTime > 0 && this.params.config.airControl === 'off') ? 0 : runner.say;
    const pull = airTime > 0 ? 0 : damage.steeringPull;
    // Getting it up again takes hands, not feet.
    const isLifting = !damage.isWrecked && (this.isRighting || this.toppled > 0.5);
    own.throttle = moveToward(own.throttle, clamp(input.throttle, 0, 1) * say, dt * 7);
    own.brake = moveToward(own.brake, clamp(input.brake, 0, 1) * say, dt * 9);
    own.steer = moveToward(own.steer, clamp(input.steer + pull, -1, 1) * (runner.isHangingOn ? 0.5 : isLifting ? 1 : say), dt * 8);
    own.handbrake = input.handbrake && !damage.isWrecked && (say > 0 || runner.isHangingOn);
    const { body } = this;
    const isStill = Math.abs(body.rim) < 1.2 && length(body.velocity) < 1.2;
    this.stoppedFor = isStill && airTime === 0 ? this.stoppedFor + dt : 0;
    if (own.brake < 0.3 || own.handbrake) this.isReversing = false;
    else if (this.stoppedFor > 0.2) this.isReversing = true;
    // Whatever nitrous does, it does whether or not anybody is on their feet.
    const { nitrous } = this;
    if (nitrous.isFitted) {
      const push = nitrous.update(dt, input.nitrous === true, !damage.isWrecked, airTime === 0) / T.NITROUS_CAR_KG;
      add(body.velocity, body.ahead, push * dt);
      this.addRim(push * dt);
    }
  }

  /** Speeds the tread up without anything holding it back. */
  private addRim(change: number): void {
    const { body, params: { isBall, radius } } = this;
    if (!isBall) body.spin += change / radius;
    else set(body.rolling, body.rolling.x + (body.ahead.z * change) / radius, body.rolling.y, body.rolling.z - (body.ahead.x * change) / radius);
  }

  /** Gravity, air and rolling drag. */
  private pushAlong(dt: number): void {
    const { body: { velocity: v }, conditions, params: { tune, config, spec, radius } } = this;
    v.y -= GRAVITY * dt;
    const { wind, push } = conditions;
    const rx = v.x - wind.x, ry = v.y - wind.y, rz = v.z - wind.z;
    const air = tune.drag * Math.sqrt(rx * rx + ry * ry + rz * rz) * (spec.massKg / config.massKg) * dt;
    v.x -= rx * air; v.y -= ry * air; v.z -= rz * air;
    if (push) {
      const caught = T.PUSH_SHARE * Math.pow((radius * 2) / T.PUSH_HEIGHT, T.PUSH_HEIGHT_POWER) * dt;
      add(v, push, caught);
    }
    if (this.airTime > 0 || this.afloat > AFLOAT_SHARE) return;
    const speed = length(v);
    if (speed < 0.01) return;
    const drag = tune.roll + T.SURFACE_DRAG[this.surface] + conditions.dragAt(this.surface, this.contact) * GRAVITY;
    const slower = Math.min(speed, drag * dt) / speed;
    add(v, v, -slower);
    const { body } = this;
    if (this.params.isBall) add(body.rolling, body.rolling, -slower);
    else body.spin -= body.spin * slower;
  }

  /** The most the legs, or whatever turns it, can add at this rim speed, m/s^2 over the ground. */
  private pull(rim: number): number {
    const { params: { tune, effort } } = this;
    return tune.pull * effort * Math.min(1, tune.fullUntil / Math.max(1, Math.abs(rim))) * this.damage.enginePowerFactor;
  }

  private turnShell(dt: number): void {
    const { body, input: { throttle, brake, handbrake }, params } = this;
    if (params.isBall) return this.turnBall(dt);
    const { tune, effort, radius } = params;
    // On the ground the road takes most of what the spin gains, in the air it keeps all of it.
    const isFlying = this.airTime > 0;
    const geared = ((1 + tune.spinInertia) / tune.spinInertia) * (isFlying ? T.AIR_WIND : 1);
    let rim = body.spin * radius;
    if (throttle > 0 && rim < tune.mostWind) rim += throttle * this.pull(rim) * geared * dt;
    if (this.isReversing) rim = Math.max(-T.REVERSE_SPEED, rim - brake * this.pull(rim) * geared * dt);
    else {
      const isParking = handbrake && Math.abs(rim) < 3;
      const locks = isParking || (handbrake && !tune.runner && this.airTime === 0);
      const slower = (brake * tune.brake * effort + (locks ? 3 * tune.brake : 0)) * geared * dt;
      rim = isFlying && brake > 0.3 ? Math.max(Math.min(rim, -T.MOST_BACKSPIN), rim - slower) : moveToward(rim, 0, slower);
    }
    if (isFlying) rim -= rim * T.AIR_SPIN_DRAG * dt;
    body.spin = rim / radius;
  }

  /** A ball goes wherever it is pushed, sideways as well as ahead; in the air the pushes only spin it. */
  private turnBall(dt: number): void {
    const { body, ground: n, input: { throttle, brake, steer, handbrake }, params: { tune, effort, radius, corner }, axis, push } = this;
    const { rolling: w, ahead: f, right: r } = body;
    const isFlying = this.airTime > 0;
    const perRim = (1 + tune.spinInertia) / tune.spinInertia / radius;
    const geared = perRim * (isFlying ? T.AIR_WIND : 1), across = (steer * corner * effort * perRim * (isFlying ? T.AIR_SIDE : 1)) / geared;
    const rim = body.rim;
    const along = this.isReversing ? (rim > -T.REVERSE_SPEED ? -brake * this.pull(rim) : 0) : rim < tune.mostWind ? throttle * this.pull(rim) : 0;
    let ax = r.x * across, az = r.z * across;
    // Pushed sideways it only turns. Facing down the road while it rolls back up, that could be a push from behind.
    const { x: vx, z: vz } = body.velocity, speed = Math.hypot(vx, vz), gain = ax * vx + az * vz;
    if (!isFlying && gain > 0) {
      const less = (gain / (speed * speed)) * smoothstep(T.BALL_IDLE_SPEED, T.BALL_IDLE_SPEED * 2, speed);
      ax -= vx * less;
      az -= vz * less;
    }
    set(push, f.x * along + ax, 0, f.z * along + az);
    if (isFlying) set(axis, push.z, 0, -push.x);
    else cross(n, push, axis);
    add(w, axis, geared * dt);
    const stop = this.isReversing ? 0 : (brake * tune.brake * effort + (handbrake && Math.abs(rim) < 3 ? 3 * tune.brake : 0)) * geared * dt;
    const rate = Math.hypot(w.x, w.z);
    if (isFlying && brake > 0.3) {
      // Backspin, about the axle it would have if it had one.
      if (rim > -T.MOST_BACKSPIN) add(w, r, stop);
    } else if (stop > 0 && rate > 0) {
      const k = Math.max(0, rate - stop) / rate;
      w.x *= k; w.z *= k;
    }
    w.y *= 1 - Math.min(1, dt);
    const most = tune.mostWind / radius;
    if (rate > most) add(w, w, most / rate - 1);
    if (isFlying) add(w, w, -T.AIR_SPIN_DRAG * dt);
  }

  // -------------------------------------------------------------- balance

  /** Keeps a wheel up while it can, leans it into turns, and lets it go over when it can't. */
  private balance(dt: number): void {
    const { body, params, input } = this;
    if (params.isBall) return this.turnHeading(dt);
    const { tune } = params;
    const { turning: w, ahead: f, velocity: v } = body;
    if (Math.abs(input.steer) < 0.3 || this.rightedFor < T.RIGHTED_SECONDS - T.LET_GO_SECONDS) this.isLettingGo = false;
    const steer = this.isLettingGo ? 0 : input.steer;
    this.trippedFor = Math.max(0, this.trippedFor - dt);
    this.rightedFor = Math.max(0, this.rightedFor - dt);
    const lean = body.lean;
    const rim = Math.abs(body.rim);
    if (rim > tune.steady[1]) this.isFresh = false;
    const isPushing = (input.throttle > 0.5 || Math.abs(steer) > 0.3) && body.tilt < T.COIN_FROM;
    const least = isPushing ? Math.max(T.PUSHING_HOLD, tune.slowHold) : tune.slowHold;
    const steadiness = this.isFresh || this.rightedFor > 0 ? 1 : lerp(least, 1, smoothstep(tune.steady[0], tune.steady[1], rim));
    const upright = 1 - smoothstep(T.HOLD_LEAN[0], T.HOLD_LEAN[1], Math.abs(lean));
    this.hold = this.trippedFor > 0 || this.damage.isWrecked ? 0 : steadiness * upright;
    if (this.afloat > AFLOAT_SHARE) return this.balanceAfloat(dt, lean);
    if (this.airTime > (this.coinFor < 0 ? 0 : T.COIN_HOP)) return this.fly(dt, lean);
    if (this.isRighting || this.toppled > 0.5) this.rightItself(dt, steer);
    if (this.isRighting || this.settleLikeACoin(dt)) return;

    const { hold } = this;
    if (hold < 1) {
      body.precess(dt * (1 - hold));
      const sway = Math.sin(this.clock * 1.9);
      const tip = T.TIP_OVER * (1 - smoothstep(tune.steady[0] * 0.7, tune.steady[0] * 1.1, rim)) * (Math.abs(lean) > 0.02 ? Math.sign(lean) : Math.sign(sway));
      add(w, f, (T.UNSETTLE * sway + tip) * (1 - hold) * dt);
    }
    const speed = dot(v, f);
    const grip = Math.min(params.corner, params.grip * GRAVITY * 0.9 * this.gripHere());
    const turn = steer * Math.min(tune.turnRate, grip / Math.max(1, Math.abs(speed))) * (speed < -0.5 ? -1 : 1);
    const answer = 1 - Math.exp(-tune.agility * hold * dt);
    w.y += (-turn - w.y) * answer;

    const wobble = tune.wobble * (1 - smoothstep(tune.steady[0], tune.steady[1] * 1.3, rim)) * (this.isFresh ? 0.3 : 1) * smoothstep(0.3, 1.5, rim);
    const want = clamp(Math.atan2(-speed * w.y, GRAVITY), -0.85, 0.85) + wobble * Math.sin(this.clock * Math.PI * 2 * tune.wobbleHz);
    const rate = clamp((want - lean) * tune.leanRate, -4, 4);
    this.leanAt(rate, 1 - Math.exp(-T.HOLD_FIRMNESS * hold * hold * dt));
    this.levelFront();
  }

  /** The end of a fall. Returns whether that is what is happening. */
  private settleLikeACoin(dt: number): boolean {
    const { body, ground: n, axis: high, arm: out, push: next } = this;
    const { turning: w, right: a, velocity: v } = body;
    const speed = length(v);
    if (this.coinFor < 0) {
      if (this.hold > 0.35 || body.tilt < T.COIN_FROM || speed > T.COIN_SPEED) return false;
      this.coinFor = 0;
      this.coinFrom = Math.acos(clamp(Math.abs(dot(a, n)), 0, 1));
      this.coinSeconds = this.params.tune.coinSeconds * (this.coinFrom / (Math.PI / 2 - T.COIN_FROM));
      // It goes on turning the way it was.
      this.coinRate = Math.abs(w.y) > 0.05 ? w.y : a.y > 0 ? 0.05 : -0.05;
    }
    this.coinFor += dt;
    const left = Math.max(0, 1 - this.coinFor / Math.max(0.05, this.coinSeconds));
    const angle = this.coinFrom * Math.sqrt(left);
    const fastest = left === 0 ? 0 : Math.min(T.COIN_FASTEST, lerp(T.COIN_RATE[1], T.COIN_RATE[0], left) * Math.sqrt((4 * GRAVITY) / (body.params.radius * Math.max(0.02, Math.sin(angle)))));
    this.coinRate += (Math.sign(this.coinRate) * fastest - this.coinRate) * (1 - Math.exp(-T.COIN_ANSWER * dt));
    // The end of the axle that points up goes round the upright, closer and closer to it.
    const up = dot(a, n) < 0 ? -1 : 1;
    set(high, a.x * up, a.y * up, a.z * up);
    const along = dot(high, n);
    set(out, high.x - n.x * along, high.y - n.y * along, high.z - n.z * along);
    const size = length(out);
    if (size > 1e-5) {
      cross(n, out, next);
      const turn = this.coinRate * dt, cos = (Math.cos(turn) * Math.sin(angle)) / size, sin = (Math.sin(turn) * Math.sin(angle)) / size, stand = Math.cos(angle);
      set(next, n.x * stand + out.x * cos + next.x * sin, n.y * stand + out.y * cos + next.y * sin, n.z * stand + out.z * cos + next.z * sin);
      cross(high, next, w);
      const rate = Math.min(1 / dt, 30 / Math.max(1e-6, length(w)));
      set(w, w.x * rate, w.y * rate, w.z * rate);
    } else set(w, 0, 0, 0);
    this.wobbleTurn += Math.abs(this.coinRate) * dt;
    const keep = Math.exp(-T.COIN_STOP * dt);
    v.x *= keep; v.z *= keep;
    body.spin *= Math.exp(-2.5 * dt);
    return true;
  }

  /** Steers the rate of leaning toward `rate`, rad/s, right positive. */
  private leanAt(rate: number, share: number): void {
    const { turning: w, ahead: f } = this.body;
    add(w, f, (rate - dot(w, f)) * share);
  }

  /** The carriage doesn't roll with the shell: its nose stays level, as far as there is one. */
  private levelFront(): void {
    const { turning: w, ahead: f, right: a, up } = this.body;
    add(w, a, -dot(w, a));
    const rising = w.z * f.x - w.x * f.z;
    const want = (-8 * f.y - rising) / Math.max(0.15, up.y);
    add(w, a, clamp(want, -12, 12) * (1 - smoothstep(0.9, 0.98, Math.abs(a.y))));
  }

  private fly(dt: number, lean: number): void {
    const { body, params: { tune, config }, input: { steer, handbrake } } = this;
    const { turning: w, velocity: v, ahead: f } = body;
    if (config.airControl !== 'off') {
      const answer = 1 - Math.exp(-T.AIR_ANSWER * dt);
      const isTricking = handbrake || config.airControl === 'manual';
      if (isTricking) {
        // One hand on it in manual, both with the handbrake.
        this.leanAt(steer * tune.airRoll * (handbrake ? 1 : 0.5), steer === 0 && config.airControl === 'manual' ? answer * 0.2 : answer);
      } else if (this.trippedFor === 0 && Math.abs(dot(w, f)) < tune.airRoll * 0.9) {
        this.leanAt(clamp(-lean * T.AIR_LEVEL, -3, 3), answer);
        const flat = Math.hypot(v.x, v.z);
        const off = flat > 5 ? Math.atan2(f.x * v.z - f.z * v.x, f.x * v.x + f.z * v.z) : 0;
        // Backwards is as good a way to fly as any.
        const turn = Math.abs(off) > Math.PI / 2 ? 0 : off * T.AIR_ALIGN * (1 - Math.abs(steer));
        w.y += (-turn - steer * tune.airYaw - w.y) * answer;
      }
    }
    this.levelFront();
  }

  private lookDownRoad(): void {
    const { track, downRoad } = this;
    this.lookIn = T.LOOK_SECONDS;
    this.along = track.locate(this.body.position, this.along).distance;
    const { x, z } = track.frameAt(this.along).tangent;
    const flat = Math.hypot(x, z) || 1;
    set(downRoad, x / flat, 0, z / flat);
  }

  private turnHeading(dt: number): void {
    const { body, downRoad: road } = this;
    const { velocity: v, ahead: f, turning: w, rotation: q } = body;
    const speed = Math.hypot(v.x, v.z);
    let rate = 0;
    if (speed > T.BALL_IDLE_SPEED && !this.isReversing) {
      // It faces the way it goes, or where that would lead with the road's help: thrown back, still down the road.
      const back = Math.max(0, -2 * (v.x * road.x + v.z * road.z));
      const x = v.x + road.x * back, z = v.z + road.z * back;
      rate = clamp(-5 * Math.atan2(f.x * z - f.z * x, f.x * x + f.z * z), -4, 4) * smoothstep(T.BALL_IDLE_SPEED, T.BALL_IDLE_SPEED * 2, speed);
    } else {
      rate = clamp(-3 * Math.atan2(f.x * road.z - f.z * road.x, f.x * road.x + f.z * road.z), -T.BALL_IDLE_TURN, T.BALL_IDLE_TURN);
    }
    set(w, 0, rate, 0);
    const half = Math.atan2(-f.x, -f.z) / 2 + (rate * dt) / 2;
    q.y = Math.sin(half);
    q.w = Math.cos(half);
    body.readAxes();
  }

  /** Left or right held while it lies there: it is heaved up on its edge, facing down the road. */
  private rightItself(dt: number, steer: number): void {
    const { body, axis, facing } = this;
    const { velocity: v, right: a, turning: w } = body;
    // Past halfway they finish the job: by then nothing says any more that it is lying down.
    const isNearlyUp = this.isRighting && this.toppled < T.DOWN_FROM;
    if (Math.abs(steer) < 0.3 && this.rightedFor === 0 && !isNearlyUp) {
      this.isRighting = false;
      return;
    }
    if (length(v) > T.RIGHTING_SPEED) return;
    if (!this.isRighting) copy(this.downRoad, facing);
    // The axle has to end up level and across that.
    set(axis, -facing.z, 0, facing.x);
    if (dot(axis, a) < 0) set(axis, facing.z, 0, -facing.x);
    cross(a, axis, axis);
    const off = Math.asin(clamp(length(axis), 0, 1));
    if (off < 0.12) {
      if (this.wasDown) this.counts.recoveries++;
      this.isRighting = this.wasDown = false;
      this.isLettingGo = true;
      set(w, 0, 0, 0);
      // It gets up whichever way is nearer, but it faces down the road.
      if (dot(body.ahead, facing) < 0) {
        this.turnAbout();
        this.hull.setRotation(body.rotation, true);
      }
      this.trippedFor = 0;
      this.rightedFor = T.RIGHTED_SECONDS;
      this.toppled = 0;
      return;
    }
    this.isRighting = true;
    this.coinFor = -1;
    const k = T.RIGHTING_RATE / Math.max(1e-6, length(axis));
    const share = 1 - Math.exp(-14 * dt);
    add(w, w, -share);
    add(w, axis, k * share);
  }

  // -------------------------------------------------------------- water

  /** Deep water lifts it from the middle. The current takes it along, and turning the shell paddles. */
  private float(dt: number): void {
    const { water } = this.conditions;
    const wasAfloat = this.afloat > AFLOAT_SHARE;
    this.afloat = 0;
    if (!water) return;
    const { body, params: { tune, radius, isBall, halfWidth }, input: { steer }, push: c } = this;
    const { position: p, velocity: v, ahead: f, right: r } = body;
    const level = water.surfaceAt(p);
    if (level === -Infinity) return;
    // On its side a tire is only as deep as it is wide.
    const half = isBall ? radius : lerp(radius, halfWidth, Math.abs(r.y));
    const depth = level - (p.y - half);
    if (depth <= 0) return this.leaveWater(wasAfloat);
    const under = depth / Math.min(tune.draft, half * 1.6), wet = Math.min(1, under);
    v.y += dt * (GRAVITY * Math.min(under, FLOAT_MOST_LIFT) - v.y * wet * FLOAT_DAMPING);
    this.afloat = wet;
    const held = smoothstep(0.25, 0.85, wet);
    water.currentAt(p, c);
    const along = clamp(body.rim * 0.25, -tune.paddle, tune.paddle), across = steer * tune.paddle * 0.6;
    const share = (dt * held) / FLOAT_CARRY_SECONDS;
    v.x += (c.x + f.x * along + r.x * across - v.x) * share;
    v.z += (c.z + f.z * along + r.z * across - v.z) * share;
    this.addRim(-body.rim * held * 0.6 * dt);
    if (wet < AFLOAT_SHARE) this.leaveWater(wasAfloat);
  }

  private leaveWater(wasAfloat: boolean): void {
    // Whoever has come down the river lying flat gets up as it runs aground.
    if (wasAfloat && !this.params.isBall) this.rightedFor = T.RIGHTED_SECONDS * 1.5;
  }

  /** A hamster wheel paddles upright. A tire does what a tire does in a river: it lies down. */
  private balanceAfloat(dt: number, lean: number): void {
    const { body, params: { tune }, input: { steer } } = this;
    const isTube = tune.runner === null;
    const want = isTube ? (lean < 0 ? -1.45 : 1.45) : 0.12 * Math.sin(this.clock * 2.6);
    const share = 1 - Math.exp(-5 * dt);
    this.leanAt(clamp((want - lean) * 2.2, -2, 2), share);
    const { turning: w, velocity: v, ahead: f } = body;
    const off = isTube ? 0 : Math.atan2(f.x * v.z - f.z * v.x, f.x * v.x + f.z * v.z);
    w.y += ((isTube ? 0.7 : -clamp(off, -1, 1) * 0.8) - steer * 0.8 - w.y) * share;
    this.levelFront();
  }

  // -------------------------------------------------------------- touching things

  private gripHere(): number {
    return T.SURFACE_GRIP[this.surface] * this.conditions.gripAt(this.surface, this.contact, length(this.body.velocity));
  }

  /** What each surface does to it: bounce, grip and harm. */
  private settle(dt: number): void {
    const { touches, body, params, conditions, before, turningBefore, arm, runner } = this;
    const { velocity: v, turning: w, position: p } = body;
    const { list, count } = touches;
    const airTime = this.airTime;
    let isTouching = false;
    let mostGround = 0;
    // The solver's own twist, which the bounce has a share in.
    const tx = w.x - turningBefore.x, ty = w.y - turningBefore.y, tz = w.z - turningBefore.z;
    let hardest = 0, bounced = 0;
    for (let i = 0; i < count; i++) hardest = Math.max(hardest, list[i]!.dv);
    if (!params.isBall) {
      const held = this.hold * (1 - smoothstep(T.TWIST_FROM[0], T.TWIST_FROM[1], hardest));
      w.x -= tx * held; w.y -= ty * held; w.z -= tz * held;
    }
    const rimBefore = body.rim, alongBefore = dot(v, body.ahead);
    for (let i = 0; i < count; i++) {
      const touch = list[i]!;
      if (touch.dv < 1e-5) continue;
      const { normal: n, surface } = touch;
      body.armTo(n, arm);
      const at = this.push;
      set(at, p.x + arm.x, p.y + arm.y, p.z + arm.z);
      if (!touch.prop) {
        isTouching = true;
        if (n.y > 0.5 && touch.dv > mostGround) {
          mostGround = touch.dv;
          copy(n, this.ground);
          if (surface !== 'bump') copy(n, this.road);
          copy(at, this.contact);
          this.surface = surface;
        }
      }
      const back = touch.prop ? 0 : this.bounceOf(touch);
      add(v, n, touch.dv * back);
      if (touch.dv === hardest) bounced = back;
      if (surface === 'bump') {
        const off = dot(v, this.road) - Math.max(T.BUMP_KICK, dot(before, this.road));
        if (off > 0) add(v, this.road, -off);
      }

      const grip = params.grip * T.SURFACE_GRIP[surface] * conditions.gripAt(surface, at, length(v));
      const side = Math.abs(dot(v, body.right));
      if (!params.isBall && airTime > T.FLYING_AFTER && side > params.trip) this.trip();
      const slip = body.grab(n, grip * touch.dv * (1 + back), touch.prop?.velocity ?? null, this.coinFor < 0 ? this.hold : 1, n.y > 0.6 ? Infinity : Math.max(0, T.MOST_CLIMB - v.y));
      if (!touch.prop && n.y > 0.5) this.slip = Math.min(3, slip / 4);
    }
    if (!params.isBall && bounced > 0) {
      const free = bounced * (1 - this.hold);
      w.x += tx * free; w.y += ty * free; w.z += tz * free;
    }
    // Something that hits a wheel from the side hard enough takes its balance.
    if (!params.isBall && hardest > params.trip * 0.6) for (let i = 0; i < count; i++) if (Math.abs(dot(list[i]!.normal, body.right)) * list[i]!.dv > params.trip * 0.6) this.trip();
    if (hardest > 16) runner.trip();

    this.harm.update(dt, body, list, count, airTime);
    if (this.nitrous.isFitted) this.checkBottle(dt, hardest);
    this.offFor = isTouching ? 0 : this.offFor + dt;
    if (isTouching) {
      if (airTime > T.LANDING_AFTER) {
        this.counts.bounces++;
        if (Math.abs(this.windup) > 2) this.counts.lastKick = dot(v, body.ahead) - alongBefore;
      }
      this.airTime = 0;
    } else if (this.offFor > T.FLYING_AFTER && this.afloat < AFLOAT_SHARE) {
      if (airTime === 0) this.takeoffRim = rimBefore;
      this.airTime = this.offFor;
    }
    if (this.afloat >= AFLOAT_SHARE) this.airTime = this.offFor = 0;
  }

  private trip(): void {
    if (this.rightedFor > 0) return;
    this.trippedFor = T.TRIP_SECONDS;
    this.hold = 0;
    this.runner.trip();
  }

  private bounceOf({ dv, surface, normal }: Touch): number {
    const { bounce } = this.params;
    const share = smoothstep(T.BOUNCE_FROM[0], T.BOUNCE_FROM[1], dv) * (1 - T.BOUNCE_FADE * smoothstep(T.BOUNCE_FADE_FROM[0], T.BOUNCE_FADE_FROM[1], dv));
    const onSide = this.params.isBall ? 0 : smoothstep(0.7, 0.95, Math.abs(dot(normal, this.body.right)));
    return bounce * share * (surface === 'bump' ? T.BUMP_BOUNCE : 1) * (1 - 0.6 * onSide);
  }

  private checkBottle(dt: number, jolt: number): void {
    const gas = this.nitrous.hit(dt, jolt);
    if (gas === 0) return;
    const { body, params } = this;
    const { right, up, ahead, position, velocity } = body;
    const kg = params.config.massKg, across = kg * params.tiltK;
    const bottle = params.isBall ? vec(0.3, -0.3, 0) : vec(params.halfWidth * 0.9, -0.2, 0);
    const blast = blastFrom(params.nitrous!, gas, bottle, {
      massKg: kg, inertia: { x: kg * params.spinK, y: across, z: across }, centerOfMass: vec(), right, up, back: { x: -ahead.x, y: -ahead.y, z: -ahead.z },
    });
    add(velocity, blast.velocity, 1);
    const { localSpin: s } = blast;
    if (!params.isBall) {
      add(body.turning, up, s.y);
      add(body.turning, ahead, -s.z);
      this.trip();
    }
    this.runner.trip();
    this.harm.explode(blast.points, body);
    this.lostParts.push({ partId: 'nitrous_bottle', worldPoint: { ...position }, velocity: { ...velocity }, blast01: gas });
  }

  // -------------------------------------------------------------- which way is front, who is down, and the count

  /** The back becomes the front. Nothing moves. */
  private turnAbout(): void {
    this.body.turnAbout(this.previousTurn);
    this.runner.changeEnds(false);
    this.takeoffRim = -this.takeoffRim;
    this.backwardsFor = 0;
  }

  private updateEnds(dt: number): void {
    const { body, hull, params } = this;
    if (params.isBall) {
      this.setHull(false);
      return;
    }
    if (this.airTime > T.COIN_HOP || body.tilt < T.COIN_FROM * 0.7) this.coinFor = -1;
    let isTurned = this.coinFor < 0 && body.keepTopUp(this.previousTurn);
    if (isTurned) this.runner.changeEnds(true);
    const speed = dot(body.velocity, body.ahead);
    const isWrongWay = speed < -T.TURN_ABOUT_SPEED && dot(body.velocity, this.downRoad) > 0 && !this.isReversing && this.toppled < 0.3 && this.input.brake < 0.1;
    this.backwardsFor = isWrongWay ? this.backwardsFor + dt : 0;
    if (this.backwardsFor > T.TURN_ABOUT_SECONDS) {
      this.turnAbout();
      isTurned = true;
    }
    if (isTurned) hull.setRotation(body.rotation, true);
    this.setHull(true);

    // Down once it leans over for good; up again only when it stands.
    const { tilt } = body;
    const isDown = this.airTime === 0 && this.afloat < AFLOAT_SHARE && tilt > T.COIN_FROM && this.hold < 0.5;
    this.toppled = moveToward(this.toppled, isDown ? smoothstep(0.6, 1.45, tilt) : 0, dt * 4);
    if (this.toppled > 0.9 && !this.wasDown) {
      this.wasDown = true;
      this.counts.topples++;
      this.runner.trip();
    } else if (this.wasDown && this.toppled === 0 && tilt < 0.6) {
      this.wasDown = false;
      this.counts.recoveries++;
    }
  }

  private setHull(withTurning: boolean): void {
    this.hull.setLinvel(this.body.velocity, true);
    if (withTurning) this.hull.setAngvel(this.body.turning, true);
  }

  private count(dt: number): void {
    const { counts, body, runner, airTime, params } = this;
    counts.loops = runner.loops;
    counts.ownLoops = runner.ownLoops;
    if (airTime > 0) {
      const extra = ((body.rim - this.takeoffRim) / params.radius) * dt;
      this.windup += extra;
      counts.windups += Math.abs(extra) / (Math.PI * 2);
    } else this.windup = 0;
    if (params.isBall) return;
    const over = dot(body.turning, body.ahead) * dt;
    this.cartwheelTurn = airTime > 0 || this.hold === 0 ? this.cartwheelTurn + over : 0;
    while (Math.abs(this.cartwheelTurn) > Math.PI * 2) {
      this.cartwheelTurn -= Math.sign(this.cartwheelTurn) * Math.PI * 2;
      counts.cartwheels++;
    }
    if (this.wobbleTurn > Math.PI * 2) {
      this.wobbleTurn -= Math.PI * 2;
      counts.wobbles++;
    }
  }

  /** 100%. A ball bursts; a wheel or a tire rolls on without anybody. Whoever was inside is out on the road. */
  private giveUp(): void {
    const { body, runner, loose, params, world, hull } = this;
    runner.state = 'out';
    if (params.isBall) hull.setEnabled(false);
    loose.leave(world!, params.spec.modelId, body.position, body.rotation, body.shell, body.velocity);
    this.airTime = 0;
  }

  // -------------------------------------------------------------- publishing

  /** Where the place in the shell that started at the bottom is now, seen from the carriage. */
  private wedgedAngle(shell: Quat, carriage: Quat): number {
    const { x, y, z, w } = shell;
    set(this.axis, -2 * (x * y - w * z), -(1 - 2 * (x * x + z * z)), -2 * (y * z + w * x));
    toLocal(ORIGIN, carriage, this.axis, this.axis);
    return Math.atan2(-this.axis.z, -this.axis.y);
  }

  private savePrevious(): void {
    copy(this.body.position, this.previous);
    copyQuat(this.body.rotation, this.previousTurn);
    copyQuat(this.body.shell, this.previousShell);
  }

  private publish(alpha: number): void {
    const { body, vehicle: out, params, input, runner, loose } = this;
    const { roller } = out;
    mix(this.previous, body.position, alpha, out.position);
    mixRotation(this.previousTurn, body.rotation, alpha, out.rotation);
    Object.assign(roller.carriage.position, out.position);
    Object.assign(roller.carriage.rotation, out.rotation);
    Object.assign(roller.shell.position, out.position);
    mixRotation(this.previousShell, body.shell, alpha, roller.shell.rotation);
    const rim = body.rim;
    roller.roll = body.roll;
    roller.spin = rim / params.radius;
    roller.passenger = runner.state;
    roller.passengerAngle = params.tune.runner ? runner.angle : this.wedgedAngle(roller.shell.rotation, out.rotation);
    roller.toppled01 = this.toppled;
    loose.publish(alpha);
    roller.outside = loose.isOut ? loose.pose : undefined;

    copy(body.velocity, out.linearVelocity);
    copy(body.turning, out.angularVelocity);
    out.forwardSpeed = dot(body.velocity, body.ahead);
    out.speedKmh = length(body.velocity) * 3.6;
    out.gear = this.isReversing ? -1 : 1;
    out.rpm01 = clamp(Math.abs(rim) / ((params.spec.topSpeedKmh / 3.6) * 1.15), 0, 1);
    out.throttle = input.throttle;
    out.brake = input.brake;
    out.steer = input.steer;
    out.handbrake = input.handbrake;
    out.brakeHeat01 = 0;
    out.isAirborne = this.airTime > 0;
    out.airTimeSeconds = this.airTime;
    if (this.conditions.water) out.isAfloat = this.afloat > AFLOAT_SHARE;
    out.nitrous01 = this.nitrous.isFitted ? this.nitrous.gas01 : undefined;
    out.isBoosting = this.nitrous.isBoosting;
    // There is no roof; what this has always meant is that somebody has to help it up.
    out.isUpsideDown = this.toppled > T.DOWN_FROM;

    const isGrounded = this.airTime === 0 && this.offFor < T.FLYING_AFTER && this.afloat < AFLOAT_SHARE && !(loose.isOut && params.isBall);
    const { right: a } = body;
    for (let i = 0; i < 4; i++) {
      const wheel = out.wheels[i] as WheelState;
      const side = (i % 2 === 0 ? -1 : 1) * (params.isBall ? 0.1 : params.halfWidth * 0.6);
      set(wheel.localPosition, side, 0, 0);
      wheel.steerAngle = 0;
      wheel.spinAngle = -body.roll;
      wheel.isGrounded = isGrounded;
      wheel.compression = isGrounded ? 0.5 : 0;
      wheel.slip = this.slip;
      wheel.health = 1 - this.damage.totaledPercent / 100;
      wheel.isDetached = false;
      set(wheel.contactPoint, this.contact.x + a.x * side, this.contact.y + a.y * side, this.contact.z + a.z * side);
      wheel.surface = this.surface;
    }
  }
}

function createVehicleState(): VehicleState {
  const wheel = (): WheelState => ({
    localPosition: vec(), steerAngle: 0, spinAngle: 0, isGrounded: true, compression: 0, slip: 0, health: 1, isDetached: false, contactPoint: vec(), surface: 'asphalt',
  });
  return {
    position: vec(), rotation: quat(), linearVelocity: vec(), angularVelocity: vec(), forwardSpeed: 0, speedKmh: 0, gear: 1, rpm01: 0, throttle: 0, brake: 0, steer: 0,
    handbrake: false, brakeHeat01: 0, isAirborne: false, airTimeSeconds: 0, isUpsideDown: false, wheels: [wheel(), wheel(), wheel(), wheel()],
  };
}
