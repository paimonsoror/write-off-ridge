import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../shared/contract.ts';
import type { ShellHit } from './damage.ts';
import { clamp, lerp, smoothstep } from './math.ts';
import * as T from './tuning.ts';
import type { Vehicle } from './vehicle.ts';

/**
 * Crash tumbling. While it lasts, every touch of the ground turns some of the car's sliding speed
 * into spin and hops: how much, and for how long, is set by crashBounce. Each exchange loses energy,
 * so a tumble can only ever run down.
 */
export class Tumble {
  isActive = false;
  /** Seconds since this tumble began. */
  time = 0;
  /** Highest recent mechanical energy, J/kg: the ceiling for the next step. */
  private ceiling = 0;
  private uprightFor = 0;
  /** Upward speed an explosion gave the car, which may top the usual limit while it lasts. */
  private launch = 0;
  private readonly v: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };

  reset(): void {
    this.isActive = false;
    this.time = this.ceiling = this.uprightFor = this.launch = 0;
  }

  /** Begin a tumble with at most the energy of these velocities. */
  start(sim: Vehicle, v: Vec3, w: Vec3, isBlast = false): void {
    this.isActive = true;
    this.time = this.uprightFor = 0;
    this.launch = isBlast ? Math.max(0, v.y) : 0;
    this.ceiling = kineticEnergy(sim, v, w) + T.GRAVITY * sim.com.y;
  }

  /** After a fixed step: start, feed, limit or end the tumble. `before*` are the velocities going into it. */
  update(dt: number, sim: Vehicle, body: RAPIER.RigidBody, before: Vec3, spinBefore: Vec3, hits: readonly ShellHit[], hitCount: number): void {
    if (sim.isAfloat) {
      this.isActive = false;
      return;
    }
    const ground = groundHit(hits, hitCount);
    if (!this.isActive) {
      if (!this.shouldStart(sim, before, ground)) return;
      this.start(sim, before, spinBefore);
    }
    this.time += dt;

    const v = body.linvel(this.v), w = body.angvel(this.w);
    if (ground) this.throwAround(sim, ground.normal, ground.localPoint.x, v, w);
    else this.throwOffWheels(sim, v, w);
    this.limit(dt, sim, body, v, w);
    body.setLinvel(v, true);
    body.setAngvel(w, true);
    if (this.isOver(dt, sim, v, w)) this.isActive = false;
  }

  private shouldStart(sim: Vehicle, v: Vec3, ground: ShellHit | null): boolean {
    // Speed over the ground: just falling into a hole isn't a tumble.
    if (Math.hypot(v.x, v.z) < T.TUMBLE_START_SPEED) return false;
    if (sim.isTripping) return true;
    return ground !== null && ground.localNormal.y < sim.tumbleTilt;
  }

  /** Coming round onto its wheels ends a tumble only if the car is rolling the way they point. */
  private throwOffWheels(sim: Vehicle, v: Vec3, w: Vec3): void {
    const r = sim.right;
    if (Math.abs(v.x * r.x + v.y * r.y + v.z * r.z) < T.TUMBLE_WHEEL_SLIDE) return;
    for (const wheel of sim.wheels) {
      if (!wheel.isGrounded || wheel.load <= 0) continue;
      this.throwAround(sim, wheel.normal, wheel.x, v, w);
      return;
    }
  }

  /** `side` is where the car touched, left or right of its middle. */
  private throwAround(sim: Vehicle, n: Vec3, side: number, v: Vec3, w: Vec3): void {
    const bounce = Math.pow(sim.params.config.crashBounce, T.TUMBLE_CURVE);
    const scaled = (pair: readonly [number, number]): number => lerp(pair[0], pair[1], bounce);
    const rise = v.x * n.x + v.y * n.y + v.z * n.z;
    let tx = v.x - n.x * rise, ty = v.y - n.y * rise, tz = v.z - n.z * rise;
    const slide = Math.hypot(tx, ty, tz);
    // Fades with speed and with time, so every tumble comes to an end.
    const age = this.time / (scaled(T.TUMBLE_SECONDS) * sim.params.tumbleSpan);
    const life = smoothstep(T.TUMBLE_END_SPEED, T.TUMBLE_END_SPEED * 2.5, slide) * (1 - smoothstep(0.65, 1, age));
    if (life <= 0) return;

    // Roll over the ground the way it is moving, with a bias toward the car's long axis.
    let ax = n.y * tz - n.z * ty, ay = n.z * tx - n.x * tz, az = n.x * ty - n.y * tx;
    ax /= slide; ay /= slide; az /= slide;
    const { back: b, params } = sim;
    let along = ax * b.x + ay * b.y + az * b.z;
    if (Math.abs(along) < 0.05) along = side > 0 ? -1 : 1;
    const bias = Math.sign(along) * T.TUMBLE_ROLL_BIAS;
    ax += b.x * bias; ay += b.y * bias; az += b.z * bias;
    const length = Math.hypot(ax, ay, az);
    ax /= length; ay /= length; az /= length;

    // What is still in the slide pays for everything, at a loss.
    let budget = 0.5 * slide * slide * T.TUMBLE_EFFICIENCY;
    const spin = w.x * ax + w.y * ay + w.z * az;
    const wantSpin = (Math.min(T.TUMBLE_MAX_SPIN, scaled(T.TUMBLE_SPIN) * slide) / params.tumbleSize) * life;
    if (spin < wantSpin) {
      const cost = (0.5 * rollInertia(sim, ax, ay, az) * (wantSpin * wantSpin - Math.max(0, spin) ** 2)) / params.mass;
      const share = Math.min(1, (budget * 0.5) / cost);
      const gain = (wantSpin - spin) * share;
      w.x += ax * gain; w.y += ay * gain; w.z += az * gain;
      budget -= cost * share;
    }

    let up = rise;
    const wantRise = Math.min(T.TUMBLE_MAX_HOP, scaled(T.TUMBLE_HOP) * slide) * life;
    if (rise > -0.5 && rise < wantRise) {
      const from = Math.max(0, rise);
      up = Math.min(wantRise, Math.sqrt(from * from + budget));
      budget -= 0.5 * (up * up - from * from);
    }

    const left = Math.sqrt((2 * budget) / T.TUMBLE_EFFICIENCY) / slide;
    tx *= left; ty *= left; tz *= left;
    v.x = tx + n.x * up; v.y = ty + n.y * up; v.z = tz + n.z * up;
  }

  /** Cap the spin, and keep springs and contacts from ever adding energy to a tumble. */
  private limit(dt: number, sim: Vehicle, body: RAPIER.RigidBody, v: Vec3, w: Vec3): void {
    const spin = Math.hypot(w.x, w.y, w.z);
    if (spin > T.MAX_SPIN) {
      const k = T.MAX_SPIN / spin;
      w.x *= k; w.y *= k; w.z *= k;
    }
    // A nose or a corner that digs in can vault the car; keep that below the scenery.
    const { crashBounce } = sim.params.config;
    v.y = Math.min(v.y, Math.max(this.launch, lerp(T.TUMBLE_MAX_RISE[0], T.TUMBLE_MAX_RISE[1], crashBounce)));
    this.launch = Math.max(0, this.launch - T.GRAVITY * dt);
    const height = T.GRAVITY * body.worldCom().y;
    const motion = kineticEnergy(sim, v, w);
    const excess = motion + height - this.ceiling;
    if (excess > 0 && motion > 0) {
      const k = Math.sqrt(Math.max(0, 1 - excess / motion));
      v.x *= k; v.y *= k; v.z *= k;
      w.x *= k; w.y *= k; w.z *= k;
    } else {
      // Only springs give energy back later. Bodywork doesn't.
      this.ceiling += excess * (sim.groundedCount > 0 ? Math.min(1, dt / T.TUMBLE_CEILING_SECONDS) : 1);
    }
  }

  private isOver(dt: number, sim: Vehicle, v: Vec3, w: Vec3): boolean {
    const spin = Math.hypot(w.x, w.y, w.z);
    if (Math.hypot(v.x, v.y, v.z) < T.TUMBLE_END_SPEED * 0.6 && spin < 1) return true;
    const u = sim.up;
    const yaw = w.x * u.x + w.y * u.y + w.z * u.z;
    const isSettled = sim.groundedCount >= 3 && u.y > 0.85 && spin * spin - yaw * yaw < 2.5 * 2.5;
    this.uprightFor = isSettled ? this.uprightFor + dt : 0;
    return this.uprightFor > 0.2;
  }
}

/** The hardest touch on something that can be stood on. */
function groundHit(hits: readonly ShellHit[], hitCount: number): ShellHit | null {
  let best: ShellHit | null = null;
  for (let i = 0; i < hitCount; i++) {
    const hit = hits[i]!;
    if (!hit.isProp && hit.dv > T.CONTACT_NOISE_DV && hit.normal.y > 0.5 && (!best || hit.dv > best.dv)) best = hit;
  }
  return best;
}

function rollInertia(sim: Vehicle, x: number, y: number, z: number): number {
  const { right: r, up: u, back: b, params } = sim;
  const lx = x * r.x + y * r.y + z * r.z, ly = x * u.x + y * u.y + z * u.z, lz = x * b.x + y * b.y + z * b.z;
  const i = params.inertia;
  return i.x * lx * lx + i.y * ly * ly + i.z * lz * lz;
}

/** Per kg. */
export function kineticEnergy(sim: Vehicle, v: Vec3, w: Vec3): number {
  return 0.5 * (v.x * v.x + v.y * v.y + v.z * v.z + rollInertia(sim, w.x, w.y, w.z) / sim.params.mass);
}

/** Friction and bounce of the bodywork: slippery along barriers, grabby once it is grinding on its side or roof. */
export function shellFriction(tumble: Tumble, sim: Vehicle): number {
  return tumble.isActive || sim.up.y < 0.6 ? T.TUMBLE_FRICTION : T.CHASSIS_FRICTION;
}

export const bounceDamageScale = (crashBounce: number): number =>
  clamp(lerp(T.BOUNCE_DAMAGE[0], T.BOUNCE_DAMAGE[1], crashBounce), 0, 2);
