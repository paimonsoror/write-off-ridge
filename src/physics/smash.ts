import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../shared/contract.ts';
import { isObstacle } from './damage.ts';
import type { ShellHit } from './damage.ts';
import { clamp, lerp, smoothstep } from './math.ts';
import { kineticEnergy } from './tumble.ts';
import * as T from './tuning.ts';
import type { Vehicle } from './vehicle.ts';

/** A level direction. */
interface Heading {
  x: number;
  z: number;
}

/**
 * Hits on pillars, walls and barriers at speed. The solver alone brings the car to a dead stop; this
 * gives part of the lost energy back, once, as spin, a hop and speed past the obstacle, by
 * crashBounce, speed and how far off centre the hit was. From there on speed is only ever turned or
 * lost: along the face until the car is clear, then back down the road.
 */
export class Smash {
  isActive = false;
  private obstacle = -1;
  private time = 0;
  /** The way the car was going, and the way round the obstacle. */
  private readonly travel: Heading = { x: 0, z: -1 };
  private readonly aside: Heading = { x: 1, z: 0 };
  /** How far the obstacle reaches along `aside`, world coordinates. */
  private edge = 0;
  private readonly v: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };

  reset(): void {
    this.isActive = false;
  }

  /** After a fixed step. `before*` are the velocities going into it. True when a new smash begins. */
  update(
    dt: number, sim: Vehicle, world: RAPIER.World, body: RAPIER.RigidBody, before: Vec3, spinBefore: Vec3,
    hits: readonly ShellHit[], hitCount: number,
  ): boolean {
    const hit = obstacleHit(hits, hitCount);
    if (this.isActive && (!hit || hit.other === this.obstacle)) {
      this.passObstacle(dt, sim, body, before, spinBefore, hit);
      return false;
    }
    this.isActive = false;
    return hit !== null && this.begin(sim, world, body, before, spinBefore, hit);
  }

  private begin(sim: Vehicle, world: RAPIER.World, body: RAPIER.RigidBody, before: Vec3, spinBefore: Vec3, hit: ShellHit): boolean {
    const speed = Math.hypot(before.x, before.z);
    const level = Math.hypot(hit.normal.x, hit.normal.z);
    const nx = hit.normal.x / level, nz = hit.normal.z / level;
    const closing = -(before.x * nx + before.z * nz);
    // The solver may take a step or two to absorb a hit; wait for the one that does.
    if (speed < T.SMASH_SPEED[0] || hit.dv < closing * 0.4) return false;
    const strength =
      Math.pow(sim.params.config.crashBounce, T.SMASH_CURVE) *
      smoothstep(T.SMASH_SPEED[0], T.SMASH_SPEED[1], speed) *
      smoothstep(T.SMASH_CLOSING[0], T.SMASH_CLOSING[1], closing);
    if (strength < 0.02) return false;

    this.travel.x = before.x / speed; this.travel.z = before.z / speed;
    const along = before.z * nx - before.x * nz;
    const collider = world.getCollider(hit.other);
    const gap = this.chooseWayRound(sim, collider, nx, nz, Math.abs(along) > speed * 0.3 ? Math.sign(along) : 0);
    const { aside, v, w } = this;
    const offset = clamp(((sim.com.x - hit.worldPoint.x) * aside.x + (sim.com.z - hit.worldPoint.z) * aside.z) / reach(sim, aside), 0, 1);
    /** 1 = square into it, 0 = glancing off a barrier. */
    const square = smoothstep(0.45, 0.75, closing / speed);
    const isPassing = gap < T.SMASH_MAX_GAP && square > 0;

    // What each part of the motion should be, then scaled to what the hit can pay for.
    let hop = strength * closing * lerp(T.SMASH_HOP_GLANCE, T.SMASH_HOP * lerp(1, 0.55, offset), square);
    let flip = strength * closing * T.SMASH_FLIP * square * (1 - smoothstep(0.25, 0.8, offset));
    let spin = strength * closing * T.SMASH_SPIN * square * smoothstep(0.1, 0.6, offset);
    let roll = strength * closing * T.SMASH_ROLL_GLANCE * (1 - square);
    const { inertia, mass } = sim.params;
    const cost =
      0.5 * hop * hop + (0.5 * (Math.max(inertia.x, inertia.z) * (flip * flip + roll * roll) + inertia.y * spin * spin)) / mass;
    const budget = strength * lerp(T.SMASH_KEEP[0], T.SMASH_KEEP[1], offset) * 0.5 * closing * closing;
    const k = Math.min(1, Math.sqrt((budget * 0.8) / cost));
    hop *= k; flip *= k; spin *= k; roll *= k;

    body.linvel(v);
    body.angvel(w);
    const carried = Math.max(0, v.x * aside.x + v.z * aside.z);
    const away = isPassing ? Math.sqrt(carried * carried + 2 * (budget - cost * k * k)) : carried;
    v.x += aside.x * (away - carried); v.z += aside.z * (away - carried);
    v.y = Math.max(v.y, 0) + hop;
    // Top over the obstacle, struck side back, or near side up the barrier.
    const twist = Math.sign((hit.worldPoint.z - sim.com.z) * nx - (hit.worldPoint.x - sim.com.x) * nz);
    const rest = 1 - strength;
    w.x = w.x * rest + this.travel.z * flip + nz * roll;
    w.y = w.y * rest + twist * spin;
    w.z = w.z * rest - this.travel.x * flip - nx * roll;

    const had = kineticEnergy(sim, before, spinBefore);
    const kept = Math.sqrt(kineticEnergy(sim, v, w) / had);
    if (kept > T.SMASH_MAX_KEPT) {
      const down = T.SMASH_MAX_KEPT / kept;
      v.x *= down; v.y *= down; v.z *= down;
      w.x *= down; w.y *= down; w.z *= down;
    }
    body.setLinvel(v, true);
    body.setAngvel(w, true);
    // Speed the car keeps is speed that didn't crumple it.
    hit.damageShare = 1 - Math.min(kept, T.SMASH_MAX_KEPT);
    this.obstacle = hit.other;
    this.isActive = isPassing;
    this.time = 0;
    return true;
  }

  /** Picks the side to pass on, unless `side` already says, and returns how far the car must move over. */
  private chooseWayRound(sim: Vehicle, collider: RAPIER.Collider, nx: number, nz: number, side: number): number {
    const { aside } = this;
    let best = Infinity;
    for (const way of side === 0 ? [1, -1] : [side]) {
      const heading = { x: -nz * way, z: nx * way };
      const edge = extent(collider, heading);
      const gap = edge + reach(sim, heading) - sim.com.x * heading.x - sim.com.z * heading.z;
      if (gap >= best && best < Infinity) continue;
      best = gap;
      this.edge = edge;
      aside.x = heading.x; aside.z = heading.z;
    }
    return best;
  }

  private passObstacle(dt: number, sim: Vehicle, body: RAPIER.RigidBody, before: Vec3, spinBefore: Vec3, hit: ShellHit | null): void {
    const { v, w, travel, aside } = this;
    this.time += dt;
    body.linvel(v);
    if (hit) {
      // Still brushing past: paid for already, so it neither stops nor hurts the car again.
      body.angvel(w);
      w.x = lerp(w.x, spinBefore.x, 0.9); w.y = lerp(w.y, spinBefore.y, 0.9); w.z = lerp(w.z, spinBefore.z, 0.9);
      body.setAngvel(w, true);
      v.y = Math.min(v.y, Math.max(0, before.y));
      hit.damageShare = 0;
    }
    const speed = hit ? Math.hypot(before.x, before.z) * T.SMASH_BRUSH : Math.hypot(v.x, v.z);
    const isClear = sim.com.x * aside.x + sim.com.z * aside.z > this.edge + reach(sim, aside);
    let dx = aside.x, dz = aside.z;
    if (isClear) {
      const turn = Math.min(1, T.SMASH_TURN * dt);
      dx = v.x / speed + travel.x * turn; dz = v.z / speed + travel.z * turn;
    } else if (hit) {
      dx += hit.normal.x * 0.12; dz += hit.normal.z * 0.12;
    }
    const length = Math.hypot(dx, dz);
    if (speed > 0.5 && length > 0.1) {
      v.x = (dx / length) * speed; v.z = (dz / length) * speed;
      body.setLinvel(v, true);
    }
    const isBackOnCourse = isClear && dx * travel.x + dz * travel.z > length * 0.94;
    if (isBackOnCourse || this.time > T.SMASH_SECONDS || speed < 2) this.isActive = false;
  }
}

/** The hardest hit on something upright. */
function obstacleHit(hits: readonly ShellHit[], hitCount: number): ShellHit | null {
  let best: ShellHit | null = null;
  for (let i = 0; i < hitCount; i++) {
    const hit = hits[i]!;
    if (isObstacle(hit) && hit.dv > T.CONTACT_NOISE_DV && (!best || hit.dv > best.dv)) best = hit;
  }
  return best;
}

/** Half the car's size along a level direction, as it is turned now. */
function reach(sim: Vehicle, d: Heading): number {
  const { right: r, up: u, back: b } = sim;
  const h = sim.params.spec.halfExtents;
  return h.x * Math.abs(r.x * d.x + r.z * d.z) + h.y * Math.abs(u.x * d.x + u.z * d.z) + h.z * Math.abs(b.x * d.x + b.z * d.z);
}

/** Furthest point of a collider along a level direction. Meshes (cliffs) have no end. */
function extent(collider: RAPIER.Collider, d: Heading): number {
  const { shape } = collider;
  const p = collider.translation();
  const q = collider.rotation();
  // The direction in the collider's own axes.
  const x = (1 - 2 * (q.y * q.y + q.z * q.z)) * d.x + 2 * (q.x * q.z - q.w * q.y) * d.z;
  const y = 2 * (q.x * q.y - q.w * q.z) * d.x + 2 * (q.y * q.z + q.w * q.x) * d.z;
  const z = 2 * (q.x * q.z + q.w * q.y) * d.x + (1 - 2 * (q.x * q.x + q.y * q.y)) * d.z;
  let size = Infinity;
  if (shape instanceof RAPIER.Cuboid) {
    const h = shape.halfExtents;
    size = h.x * Math.abs(x) + h.y * Math.abs(y) + h.z * Math.abs(z);
  } else if (shape instanceof RAPIER.Cylinder) {
    size = shape.halfHeight * Math.abs(y) + shape.radius * Math.sqrt(Math.max(0, 1 - y * y));
  } else if (shape instanceof RAPIER.ConvexPolyhedron) {
    size = -Infinity;
    const { vertices: c } = shape;
    for (let i = 0; i < c.length; i += 3) size = Math.max(size, c[i]! * x + c[i + 1]! * y + c[i + 2]! * z);
  }
  return p.x * d.x + p.z * d.z + size;
}
