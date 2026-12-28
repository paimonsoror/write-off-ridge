import type RAPIER from '@dimforge/rapier3d-compat';
import type { DriverInput, Pose, Quat, RideModelId, RiderState, Vec3 } from '../../shared/contract.ts';
import { clamp, lerp, smoothstep } from '../math.ts';
import * as T from '../tuning.ts';
import type { Vehicle } from '../vehicle.ts';
import { seatedPose } from './pose.ts';
import { Ragdoll } from './ragdoll.ts';
import * as R from './tuning.ts';

const NOBODY: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

/**
 * Somebody on top of a `Vehicle`: keeps a two-wheeler up and leans it, decides when the rider comes
 * off, and runs the two of them separately from then on.
 */
export class Ride {
  readonly state: RiderState;
  readonly doll = new Ragdoll();
  private sim: Vehicle | null = null;
  private body!: RAPIER.RigidBody;
  private world!: RAPIER.World;
  private plan: R.RidePlan = R.RIDES.sport_bike;
  private seat: readonly Pose[] = [];
  /** Where the rider's weight is, chassis space. */
  private readonly saddle: Vec3 = { x: 0, y: 0, z: 0 };
  /** Speed the machine lost or gained lately and the rider hasn't, world space. */
  private readonly shock: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly v: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly seatBefore: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly seatNow: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spinBefore: Vec3 = { x: 0, y: 0, z: 0 };
  /** Angle to the right of upright, against gravity, and how fast it grows. */
  private lean = 0;
  private leanRate = 0;
  /** 0..1: how firmly it has been standing on its wheels. */
  private planted = 1;
  private slowFor = 0;

  constructor() {
    this.state = { isThrown: false, isSettled: false, parts: this.doll.parts };
  }

  get isActive(): boolean {
    return this.sim !== null;
  }

  /** `sim` has just been put on its wheels in a new world. */
  attach(world: RAPIER.World, sim: Vehicle, body: RAPIER.RigidBody): void {
    const modelId = sim.params.spec.modelId as RideModelId;
    this.sim = sim;
    this.world = world;
    this.body = body;
    this.plan = R.RIDES[modelId];
    this.seat = seatedPose(modelId);
    Object.assign(this.saddle, this.seat[0]!.position);
    if (modelId === 'tricycle') sim.wheels[0].x = sim.wheels[1].x = 0;
    this.doll.reset();
    this.shock.x = this.shock.y = this.shock.z = 0;
    this.lean = this.leanRate = this.slowFor = 0;
    this.planted = 1;
    this.state.isThrown = this.state.isSettled = false;
    sim.steering = this.steering;
    sim.trickRate = this.plan.flips;
    sim.tumbleTilt = this.plan.maxLean > 0 ? R.FALL_TILT : T.TUMBLE_START_TILT;
  }

  /** A car took its place. */
  detach(): void {
    if (!this.sim) return;
    this.sim.steering = null;
    this.sim.trickRate = 1;
    this.sim.tumbleTilt = T.TUMBLE_START_TILT;
    this.sim = null;
    this.doll.reset();
    this.state.isThrown = this.state.isSettled = false;
  }

  /** What reaches the controls: nothing, once there is nobody to press them. */
  filter(input: DriverInput): DriverInput {
    return this.state.isThrown ? NOBODY : input;
  }

  /** Most sideways acceleration to ask of the machine, m/s^2. */
  private cornering(speed: number): number {
    const { params, wheels, conditions } = this.sim!;
    const rear = wheels[2];
    const weather = conditions?.gripAt(rear.surface, rear.contact, speed) ?? 1;
    const grip = params.mu * T.SURFACE_GRIP[rear.surface] * weather * R.LEAN_GRIP_SHARE;
    const most = this.plan.maxLean > 0 ? Math.min(Math.tan(this.plan.maxLean), grip) : Math.min(this.plan.corner, grip);
    return Math.min(most * T.GRAVITY, (speed * speed * Math.tan(T.STEER_MAX)) / params.spec.wheelbase);
  }

  /** Front wheel angle, + = right, for a steering input of -1..1. A leaning machine turns as much as it leans. */
  private readonly steering = (steer: number): number => {
    const { forwardSpeed, params } = this.sim!;
    const speed = Math.max(1.5, Math.abs(forwardSpeed));
    const asked = steer * this.cornering(speed);
    const leaning = this.plan.maxLean > 0 ? (1 - R.DIRECT_STEER) * smoothstep(R.LEAN_STEER_SPEED[0], R.LEAN_STEER_SPEED[1], speed) : 0;
    const turn = lerp(asked, T.GRAVITY * Math.tan(clamp(this.lean, -1.2, 1.2)), leaning) * this.planted;
    const angle = Math.atan((turn * params.spec.wheelbase) / (speed * speed));
    if (this.plan.maxLean > 0) return angle;
    const tip = -this.lean * Math.sign(steer);
    return (angle + (turn / (params.mu * T.GRAVITY)) * params.peakSlip * R.STEER_SLIP_SHARE) * (1 - smoothstep(R.TIP_EASE[0], R.TIP_EASE[1], tip));
  };

  /** Right after `sim.update`, whose axes are still those of this step. */
  balance(dt: number): void {
    const sim = this.sim!;
    const { body, plan, v, w } = this;
    body.linvel(v);
    body.angvel(w);
    seatVelocity(sim, this.saddle, v, w, this.seatBefore);
    Object.assign(this.spinBefore, w);

    const { back: b, up: u, params } = sim;
    const flat = Math.hypot(b.x, b.z);
    if (flat < 0.2) return;
    // Level heading, and level right of it.
    const fx = -b.x / flat, fz = -b.z / flat;
    this.lean = Math.atan2(-u.x * fz + u.z * fx, u.y);
    this.leanRate = w.x * fx + w.z * fz;
    let load = 0;
    for (const wheel of sim.wheels) load += wheel.load;
    const planted = Math.min(1, load / (R.PLANTED_LOAD * params.mass * T.GRAVITY));
    this.planted += (planted - this.planted) * Math.min(1, dt * R.PLANTED_RATE[planted < this.planted ? 0 : 1]);
    if (sim.isTumbling) return;
    if (sim.groundedCount === 0) {
      if (sim.isAirborne && !sim.handbrake && !this.state.isThrown && params.config.airControl === 'assist') this.poise(dt, flat);
      return;
    }

    const comHeight = params.config.rideHeight + params.spec.halfExtents.y + params.spec.centerOfMass.y;
    const speed = Math.abs(sim.forwardSpeed);
    const weight = params.mass * T.GRAVITY;
    let torque = 0;
    if (plan.maxLean > 0) {
      const want = this.state.isThrown ? 0 : Math.atan((sim.steer * this.cornering(speed) * this.planted) / T.GRAVITY);
      const inertia = params.inertia.z + params.mass * comHeight * comHeight;
      const k = plan.leanSpeed * plan.leanSpeed;
      // The share of gravity's pull that the tyres' push, applied above the ground, doesn't make up for.
      const pull = weight * comHeight * Math.sin(this.lean) * plan.rollCenter * this.planted;
      torque = inertia * (k * (want - this.lean) - 2 * R.LEAN_DAMPING_RATIO * plan.leanSpeed * this.leanRate) - pull;
      const share = this.state.isThrown
        ? plan.balance * R.RIDERLESS_BALANCE * smoothstep(R.RIDERLESS_SPEED[0], R.RIDERLESS_SPEED[1], speed) *
          (1 - smoothstep(R.RIDERLESS_SECONDS[0], R.RIDERLESS_SECONDS[1], this.doll.time))
        : lerp(R.FOOT_DOWN_BALANCE, plan.balance, smoothstep(0, R.FOOT_DOWN_SPEED, speed));
      const most = share * weight * comHeight;
      torque = clamp(torque, -most, most) * (1 - smoothstep(R.LOST_LEAN[0], R.LOST_LEAN[1], Math.abs(this.lean))) - this.bumpRoll(fx, fz, weight) * R.BUMP_POISE;
    } else if (!this.state.isThrown) {
      const reach = plan.hang * sim.steer - this.lean * R.HANG_PER_TILT - this.leanRate * R.HANG_PER_TILT_RATE;
      torque = R.RIDER_KG * T.GRAVITY * clamp(reach, -R.HANG_MAX, R.HANG_MAX) * smoothstep(1, 6, speed);
    }
    body.applyTorqueImpulse({ x: fx * torque * dt, y: 0, z: fz * torque * dt }, true);
  }

  /** How hard wheel loads beyond the machine's own weight are rolling it over to the right, N m. */
  private bumpRoll(fx: number, fz: number, weight: number): number {
    const { wheels, com } = this.sim!;
    let load = 0, roll = 0;
    for (const { isGrounded, load: n, normal, contact } of wheels) {
      if (!isGrounded) continue;
      const x = contact.x - com.x, y = contact.y - com.y, z = contact.z - com.z;
      load += n;
      roll += n * ((y * normal.z - z * normal.y) * fx + (x * normal.y - y * normal.x) * fz);
    }
    return load > weight ? roll * (1 - weight / load) : 0;
  }

  /** Bring the nose round to where it is flying, and the wheels under it. */
  private poise(dt: number, flat: number): void {
    const { v, w } = this;
    const { back: b, right: r, up: u, throttle, brake, params, forwardSpeed } = this.sim!;
    const path = clamp(Math.atan2(v.y, Math.hypot(v.x, v.z)) * R.POISE.path, -R.POISE.max, R.POISE.max);
    const pitch = Math.atan2(-b.y, flat * Math.sign(u.y || 1));
    const nose = push(R.POISE, path + (throttle - brake) * R.POISE.pedal - pitch, w.x * r.x + w.y * r.y + w.z * r.z) * params.inertia.x;
    // Rolling right is negative about `back`.
    const level = push(R.POISE, Math.atan2(-r.y, u.y), w.x * b.x + w.y * b.y + w.z * b.z) * params.inertia.z;
    const drift = Math.atan2(v.x * r.x + v.y * r.y + v.z * r.z, Math.max(3, forwardSpeed));
    const turn = push(R.POISE_YAW, -drift, w.x * u.x + w.y * u.y + w.z * u.z) * params.inertia.y;
    const k = dt * smoothstep(R.POISE_TILT[0], R.POISE_TILT[1], u.y);
    this.body.applyTorqueImpulse(
      {
        x: (r.x * nose + u.x * turn + b.x * level) * k,
        y: (r.y * nose + u.y * turn + b.y * level) * k,
        z: (r.z * nose + u.z * turn + b.z * level) * k,
      },
      true,
    );
  }

  /** Off the ground again, if they have come off. */
  toss(gain: Vec3): void {
    if (!this.state.isThrown) return;
    this.doll.toss(gain);
    this.state.isSettled = false;
    this.slowFor = 0;
  }

  /** At the end of a fixed step: is the rider still on, and if not, where are they now? */
  update(dt: number): void {
    const sim = this.sim!;
    const { body, v, w, shock, seatBefore } = this;
    sim.readBody();
    body.linvel(v);
    body.angvel(w);
    if (!this.state.isThrown) {
      const fade = Math.exp(-dt / R.GRIP_SECONDS);
      const now = seatVelocity(sim, this.saddle, v, w, this.seatNow);
      // Springs are kind to a rider. Running out of them isn't.
      const { up: u, bumpStopDv } = sim;
      shock.x = shock.x * fade + now.x - seatBefore.x + u.x * bumpStopDv;
      shock.y = shock.y * fade + now.y - seatBefore.y + u.y * bumpStopDv;
      shock.z = shock.z * fade + now.z - seatBefore.z + u.z * bumpStopDv;
      if (this.strain() >= 1) this.throwRider();
      return;
    }
    this.doll.update(dt, sim.conditions, this.isNear);
    const speed = Math.hypot(v.x, v.y, v.z);
    this.slowFor = speed < R.SETTLED_SPEED && this.doll.speed < R.SETTLED_SPEED ? this.slowFor + dt : 0;
    const { stillFor, time } = this.doll;
    this.state.isSettled ||= this.slowFor > R.SETTLED_SECONDS || stillFor > R.SETTLED_RIDER_SECONDS || time > R.SETTLED_LIMIT;
  }

  /** How close the rider is to coming off: 1 is off. */
  private strain(): number {
    const { sim, shock: s, plan } = this;
    const { right: r, up: u, back: b, isShellTouching, isTumbling } = sim!;
    if (isTumbling || (isShellTouching && u.y < R.FALL_TILT)) return 1;
    const side = Math.abs(s.x * r.x + s.y * r.y + s.z * r.z) / R.GRIP.side;
    const rise = s.x * u.x + s.y * u.y + s.z * u.z;
    const stop = s.x * b.x + s.y * b.y + s.z * b.z;
    const height = rise > 0 ? rise / R.GRIP.slam : -rise / R.GRIP.drop;
    const length = stop > 0 ? stop / R.GRIP.stop : -stop / R.GRIP.shove;
    return Math.hypot(side, height, length) / plan.grasp;
  }

  private throwRider(): void {
    const sim = this.sim!;
    const { shock: s, v, body } = this;
    const { up: u, right: r } = sim;
    this.state.isThrown = true;
    sim.tumbleTilt = T.TUMBLE_START_TILT;
    // The rider still has the speed the machine had before the blow, and goes over whatever stopped it.
    // Thrown by a slide that suddenly grips, it is the springs that let go: a high-side.
    const size = Math.hypot(s.x, s.y, s.z);
    const slide = sim.isTripping && u.y > 0.3 ? v.x * r.x + v.y * r.y + v.z * r.z : 0;
    const lift = Math.min(R.THROW_LIFT_MAX, Math.abs(slide) * R.HIGH_SIDE_LIFT + size * lerp(R.THROW_LIFT[0], R.THROW_LIFT[1], sim.params.config.crashBounce));
    const velocity = { x: v.x - s.x + u.x * lift * 0.4, y: (slide === 0 ? v.y - s.y : Math.max(0, v.y)) + lift * (0.6 + 0.4 * u.y), z: v.z - s.z + u.z * lift * 0.4 };
    // Feet and hands are held back while the head goes on.
    const level = Math.hypot(s.x, s.z);
    const tip = Math.min(R.THROW_SPIN_MAX, level * R.THROW_SPIN) / Math.max(level, 0.1);
    const over = Math.min(R.THROW_SPIN_MAX, Math.abs(slide) * R.THROW_SPIN) * Math.sign(slide);
    const { spinBefore: w } = this;
    // Rolling the way it slides is about the machine's nose: right-hand rule along -back.
    const spin = { x: w.x * 0.6 - s.z * tip - sim.back.x * over, y: w.y * 0.6 - sim.back.y * over, z: w.z * 0.6 + s.x * tip - sim.back.z * over };
    const { position, rotation } = sim;
    this.doll.launch(
      this.world, this.seat, { position, rotation }, velocity, spin,
      sim.localToWorld(this.saddle.x, this.saddle.y, this.saddle.z, { x: 0, y: 0, z: 0 }), sim.params.config.crashBounce,
    );
    this.lighten(body, sim);
  }

  /** The machine without the rider's weight on top. */
  private lighten(body: RAPIER.RigidBody, sim: Vehicle): void {
    const { params } = sim;
    const { centerOfMass: c } = params.spec;
    const left = Math.max(R.MACHINE_MIN_KG, params.mass - R.RIDER_KG);
    const k = left / params.mass;
    const share = (params.mass - left) / left;
    c.y = Math.max(-params.spec.halfExtents.y * 0.6, c.y - (this.saddle.y + 0.1 - c.y) * share * 0.6);
    c.z -= (this.saddle.z - c.z) * share * 0.5;
    params.mass = left;
    params.inertia.x *= k * 0.8; params.inertia.y *= k; params.inertia.z *= k * 0.7;
    body.setAdditionalMassProperties(params.mass, c, params.inertia, UPRIGHT, true);
  }

  private readonly isNear = (point: Vec3, reach: number): boolean => {
    const { position: p, right: r, up: u, back: b, params } = this.sim!;
    const h = params.spec.halfExtents;
    const x = point.x - p.x, y = point.y - p.y, z = point.z - p.z;
    return (
      Math.abs(x * r.x + y * r.y + z * r.z) < h.x + reach &&
      Math.abs(x * u.x + y * u.y + z * u.z) < h.y + reach &&
      Math.abs(x * b.x + y * b.y + z * b.z) < h.z + 0.1 + reach
    );
  };

  publish(alpha: number): void {
    this.doll.publish(alpha);
  }
}

const UPRIGHT: Quat = { x: 0, y: 0, z: 0, w: 1 };

/** Angular acceleration a rider's body English gives toward closing the angle `off`. */
function push({ pull, damping, limit }: { pull: number; damping: number; limit: number }, off: number, rate: number): number {
  return clamp(off * pull - rate * damping, -limit, limit);
}

/** Velocity of a point fixed to the chassis. */
function seatVelocity(sim: Vehicle, local: Vec3, v: Vec3, w: Vec3, out: Vec3): Vec3 {
  const { right: r, up: u, back: b, com, position: p } = sim;
  const x = p.x - com.x + r.x * local.x + u.x * local.y + b.x * local.z;
  const y = p.y - com.y + r.y * local.x + u.y * local.y + b.y * local.z;
  const z = p.z - com.z + r.z * local.x + u.z * local.y + b.z * local.z;
  out.x = v.x + w.y * z - w.z * y;
  out.y = v.y + w.z * x - w.x * z;
  out.z = v.z + w.x * y - w.y * x;
  return out;
}
