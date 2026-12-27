import type RAPIER from '@dimforge/rapier3d-compat';
import type { RoadConditions, SurfaceKind, Vec3 } from '../shared/contract.ts';
import type { ShellHit } from './damage.ts';
import { shellFriction } from './tumble.ts';
import type { Tumble } from './tumble.ts';
import * as T from './tuning.ts';
import type { Vehicle } from './vehicle.ts';
import type { CarBody } from './world.ts';

const MAX_HITS = 12;
/** Contact points still this far apart after the step's motion are not touching. */
const TOUCH_SLOP = T.CONTACT_SKIN + 0.004;

/** What a shell can touch besides the scenery. */
export interface Surroundings {
  surfaceOf(handle: number): SurfaceKind;
  /** Velocity of a loose object, or null for something that doesn't move. */
  velocityOf(other: RAPIER.Collider): Vec3 | null;
  /** How much of the usual damage hitting it does. */
  harmOf(handle: number): number;
  ignores(other: RAPIER.Collider): boolean;
}

/**
 * What the solver did to a body in one fixed step is measured from its velocity, then split over the
 * surfaces it touched. Rapier's own per-contact impulses can't be used: they read zero against
 * trimeshes and go stale on hulls (0.21).
 */
export class ShellContacts {
  readonly hits: ShellHit[] = Array.from({ length: MAX_HITS }, createHit);
  count = 0;
  private readonly weights = new Float64Array(MAX_HITS);
  private readonly around: Surroundings;
  private world!: RAPIER.World;
  private shell!: CarBody;
  private sim!: Vehicle;
  private velocity!: Vec3;
  private spin!: Vec3;
  private readonly after: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly normal: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly point: Vec3 = { x: 0, y: 0, z: 0 };
  private colliderIndex = 0;
  private other: RAPIER.Collider | null = null;

  constructor(around: Surroundings) {
    this.around = around;
  }

  /** `velocity` and `spin` are those going into the step. Also tells `sim` whether its shell is touching anything. */
  read(world: RAPIER.World, shell: CarBody, sim: Vehicle, velocity: Vec3, spin: Vec3): void {
    this.world = world;
    this.shell = shell;
    this.sim = sim;
    this.velocity = velocity;
    this.spin = spin;
    this.count = 0;
    sim.isShellTouching = false;
    const after = shell.body.linvel(this.after);
    let rx = after.x - velocity.x;
    let ry = after.y - velocity.y;
    let rz = after.z - velocity.z;
    if (rx * rx + ry * ry + rz * rz < 1e-5) return;

    for (let i = 0; i < shell.colliders.length; i++) {
      this.colliderIndex = i;
      world.contactPairsWith(shell.colliders[i]!, this.onPair);
    }
    // Hand the velocity change to the most violently struck surface first.
    for (let done = 0; done < this.count; done++) {
      let best = done;
      for (let i = done + 1; i < this.count; i++) if (this.weights[i]! > this.weights[best]!) best = i;
      this.swap(done, best);
      const hit = this.hits[done]!;
      const n = hit.normal;
      hit.dv = Math.max(0, rx * n.x + ry * n.y + rz * n.z);
      rx -= n.x * hit.dv; ry -= n.y * hit.dv; rz -= n.z * hit.dv;
      this.finish(hit, 1 / this.weights[done]!);
      if (!hit.isProp && hit.dv > 0) sim.isShellTouching = true;
    }
  }

  private readonly onPair = (other: RAPIER.Collider): void => {
    if (this.around.ignores(other)) return;
    this.other = other;
    this.world.contactPair(this.shell.colliders[this.colliderIndex]!, other, this.onManifold);
  };

  private readonly onManifold = (manifold: RAPIER.TempContactManifold, flipped: boolean): void => {
    const count = manifold.numContacts();
    if (count === 0) return;
    const { sim, normal: n, point } = this;
    const other = this.other!;
    const offset = this.shell.offsets[this.colliderIndex]!;
    const wheelIndex = this.shell.wheelOf[this.colliderIndex]!;
    // Manifold normals point from shape 1 to shape 2; we want obstacle to car.
    manifold.normal(n);
    if (!flipped) {
      n.x = -n.x; n.y = -n.y; n.z = -n.z;
    }
    const push = this.around.velocityOf(other);
    const isProp = push !== null;
    const v = this.velocity, w = this.spin;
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
        index = this.find(n, isProp, wheelIndex);
        if (index < 0) return;
        hit = this.hits[index]!;
        if (this.weights[index] === 0) {
          hit.normal.x = n.x; hit.normal.y = n.y; hit.normal.z = n.z;
          hit.isProp = isProp;
          hit.other = other.handle;
          hit.damageShare = isProp ? this.around.harmOf(other.handle) : 1;
          hit.wheelIndex = wheelIndex;
          hit.surface = isProp ? 'prop' : this.around.surfaceOf(other.handle);
        }
      }
      const weight = Math.max(0, closing) + 0.05;
      this.weights[index]! += weight;
      hit.min.x = Math.min(hit.min.x, lx); hit.min.z = Math.min(hit.min.z, lz);
      hit.max.x = Math.max(hit.max.x, lx); hit.max.z = Math.max(hit.max.z, lz);
      hit.localPoint.x += lx * weight; hit.localPoint.y += ly * weight; hit.localPoint.z += lz * weight;
      hit.worldPoint.x += px * weight; hit.worldPoint.y += py * weight; hit.worldPoint.z += pz * weight;
      const sx = vx + n.x * closing, sy = vy + n.y * closing, sz = vz + n.z * closing;
      hit.slideSpeed += Math.sqrt(sx * sx + sy * sy + sz * sz) * weight;
    }
  };

  /** Existing hit with nearly this normal, or a fresh one. Mesh triangles would otherwise split a hit. */
  private find(n: Vec3, isProp: boolean, wheelIndex: number | null): number {
    for (let i = 0; i < this.count; i++) {
      const hit = this.hits[i]!;
      if (hit.isProp !== isProp || hit.wheelIndex !== wheelIndex) continue;
      if (hit.normal.x * n.x + hit.normal.y * n.y + hit.normal.z * n.z > 0.96) return i;
    }
    if (this.count === MAX_HITS) return -1;
    const index = this.count++;
    const hit = this.hits[index]!;
    this.weights[index] = 0;
    hit.slideSpeed = 0;
    hit.dv = 0;
    hit.min.x = hit.min.z = Infinity;
    hit.max.x = hit.max.z = -Infinity;
    hit.localPoint.x = hit.localPoint.y = hit.localPoint.z = 0;
    hit.worldPoint.x = hit.worldPoint.y = hit.worldPoint.z = 0;
    return index;
  }

  private swap(a: number, b: number): void {
    if (a === b) return;
    const hit = this.hits[a]!;
    this.hits[a] = this.hits[b]!;
    this.hits[b] = hit;
    const weight = this.weights[a]!;
    this.weights[a] = this.weights[b]!;
    this.weights[b] = weight;
  }

  /** Turn weighted sums into averages and fill in the chassis-space normal. */
  private finish(hit: ShellHit, k: number): void {
    const { right: r, up: u, back: b } = this.sim;
    const n = hit.normal;
    hit.localPoint.x *= k; hit.localPoint.y *= k; hit.localPoint.z *= k;
    hit.worldPoint.x *= k; hit.worldPoint.y *= k; hit.worldPoint.z *= k;
    hit.slideSpeed *= k;
    hit.localNormal.x = n.x * r.x + n.y * r.y + n.z * r.z;
    hit.localNormal.y = n.x * u.x + n.y * u.y + n.z * u.z;
    hit.localNormal.z = n.x * b.x + n.y * b.y + n.z * b.z;
  }
}

/** Grip of the bodywork on whatever it is lying on, in this weather. */
export function updateShellFriction(shell: CarBody, tumble: Tumble, sim: Vehicle, conditions: RoadConditions | null): void {
  // In coarse steps, so a sliding wreck doesn't touch every collider every time.
  const weather = conditions?.gripAt('asphalt', sim.position, 0) ?? 1;
  const friction = shellFriction(tumble, sim) * Math.ceil(weather * 10) / 10;
  if (friction === shell.friction) return;
  shell.friction = friction;
  for (const collider of shell.colliders) collider.setFriction(friction);
}

/** A lost wheel must stop shielding its corner. */
export function dropLostGuards({ colliders, wheelOf }: CarBody, sim: Vehicle): void {
  for (let i = 0; i < colliders.length; i++) {
    const wheel = wheelOf[i]!;
    if (wheel === null || !sim.wheels[wheel]!.isDetached) continue;
    colliders[i]!.setEnabled(false);
    wheelOf[i] = null;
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
