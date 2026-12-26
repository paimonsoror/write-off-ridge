import type { Quat, Vec3 } from '../shared/contract.ts';
import type { FittedPart } from './types.ts';

/** Share of a part's life one contact just short of its break speed uses up. */
const FATIGUE = 0.35;
/**
 * A flexible part bends away from road that presses on it for this many physics steps, unless it
 * is this many times harder than its break speed. Each step without a touch wins some of that back.
 */
const FLEX_STEPS = 13;
const FLEX_LIMIT = 5.5;
const FLEX_RECOVERY = 0.2;
/** Only what comes from below bends a part: least cosine between the surface and the car's up. */
const FLEX_FACING = 0.7;
/** How far under the road a bent part is still looked for, metres. */
const PRESS_DEPTH = 0.3;
/** Contacts gentler than this (m/s) leave no mark. */
const HARMLESS_SPEED = 0.35;
/** A shell contact this close to a part's box (m) hits the part too. */
const SHELL_REACH = 0.14;
/** Suspension travel moves an overhanging part this much more than the wheel. */
const OVERHANG = 1.8;
/**
 * While neither it nor the shell touches anything, a part is swept once in this many steps, over the
 * whole path since the last time. Straight rays cut the crest of a bump by a centimetre at worst.
 */
const STRIDE = 4;
/** Low parts get rays once compression could bring them within this of the road, metres. */
const RAY_MARGIN = 0.05;

/** Where the car was and is, and how it was moving into this step. */
export interface CarMotion {
  prevPosition: Vec3;
  prevRotation: Quat;
  position: Vec3;
  rotation: Quat;
  /** Centre of mass, world space. */
  com: Vec3;
  velocity: Vec3;
  spin: Vec3;
}

export interface CarContact {
  /** True when at least three wheels are down and nothing solid is within reach of the car. */
  isRoadClear: boolean;
  /** The bodywork is touching something, so the car's velocity may change from step to step. */
  isShellTouching: boolean;
  /** Largest upward wheel travel from rest, metres. */
  travel: number;
}

/** A hit on the car's own shell, as physics already measures it. */
export interface ShellContact {
  localPoint: Vec3;
  worldPoint: Vec3;
  /** Speed lost along the contact normal this step, m/s. */
  dv: number;
}

/**
 * First fixed surface between two world points. Writes its normal and returns the distance along
 * the segment, or -1. Points inside something solid must return -1.
 */
export type CastSegment = (from: Vec3, to: Vec3, normal: Vec3) => number;

export interface PartStrike {
  /** Index into the vehicle's `parts`. */
  index: number;
  speed: number;
  isLost: boolean;
  worldPoint: Vec3;
  /** Velocity the piece leaves with. */
  velocity: Vec3;
}

/**
 * Decides when bolt-ons come off. Each part has a few points that touch things first, and every
 * step a ray covers exactly the path each point took, so no bump is too short or car too fast to
 * miss. On clear road only parts the suspension could push into the ground are checked at all.
 */
export class BreakOff {
  /** Bit i set: part i is gone. */
  lostMask = 0;
  private steps = 0;
  private parts: readonly FittedPart[] = [];
  private wear: number[] = [];
  /** Steps the road has been pressing on each part, its hardest touch since, and the probe that felt it. */
  private bent: number[] = [];
  private peak: number[] = [];
  private pressed: Vec3[] = [];
  /** Height of each part's lowest probe above level ground at rest. */
  private clearance: number[] = [];
  /** Steps since each part was last swept, and where the car started each of the last few. */
  private held: number[] = [];
  private readonly poses = Array.from({ length: STRIDE }, () => ({ position: { x: 0, y: 0, z: 0 } as Vec3, rotation: { x: 0, y: 0, z: 0, w: 1 } as Quat }));
  private readonly from: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly to: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly normal: Vec3 = { x: 0, y: 1, z: 0 };
  private readonly best = { speed: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, probe: { x: 0, y: 0, z: 0 } as Vec3 };

  /** `groundY` is the road's height in chassis space at rest: -(half height + ride height). */
  reset(parts: readonly FittedPart[], groundY: number): void {
    this.parts = parts;
    this.lostMask = 0;
    this.steps = 0;
    this.wear = parts.map(() => 0);
    this.bent = parts.map(() => 0);
    this.peak = parts.map(() => 0);
    this.pressed = parts.map((p) => p.probes[0]!);
    this.held = parts.map(() => 0);
    this.clearance = parts.map((p) => Math.min(...p.probes.map((q) => q.y)) - groundY);
  }

  isAttached(index: number): boolean {
    return (this.lostMask & (1 << index)) === 0;
  }

  /** Take a part off for a reason of its own, such as a bottle going off. */
  drop(index: number): void {
    this.lostMask |= 1 << index;
  }

  /** Check one fixed step. Returns the parts that were struck; usually the shared empty list. */
  update(motion: CarMotion, contact: CarContact, hits: readonly ShellContact[], hitCount: number, cast: CastSegment): readonly PartStrike[] {
    let strikes: PartStrike[] | null = null;
    const { best } = this;
    const pose = this.poses[this.steps % STRIDE]!;
    copyPose(motion.prevPosition, motion.prevRotation, pose.position, pose.rotation);
    for (let i = 0; i < this.parts.length; i++) {
      if (!this.isAttached(i)) continue;
      const part = this.parts[i]!;
      best.speed = 0;
      const isExposed = !contact.isRoadClear || this.clearance[i]! - OVERHANG * Math.max(0, contact.travel) < RAY_MARGIN;
      // Neighbouring parts take turns, so the work stays even from step to step.
      const isHeld = isExposed && !contact.isShellTouching && this.bent[i] === 0 && (this.steps + i) % STRIDE !== 0;
      const span = this.held[i]! + 1;
      if (!isHeld && (isExposed || span > 1)) for (const probe of part.probes) this.sweep(probe, motion, span, cast);
      this.held[i] = isHeld ? span : 0;
      if (part.isFlexible && !isHeld) this.flex(i, part.breakSpeed, motion, span, cast);
      for (let h = 0; h < hitCount; h++) this.shellHit(part, hits[h]!);
      if (best.speed < HARMLESS_SPEED) continue;

      const ratio = best.speed / part.breakSpeed;
      this.wear[i]! += ratio * ratio * FATIGUE;
      const isLost = ratio >= 1 || this.wear[i]! >= 1;
      if (isLost) this.drop(i);
      (strikes ??= []).push({
        index: i,
        speed: best.speed,
        isLost,
        worldPoint: { ...best.point },
        velocity: this.leavingVelocity(part, motion),
      });
    }
    this.steps++;
    return strikes ?? NONE;
  }

  /** Forget what the probes met while the part can bend away from it, then let it have the worst of it. */
  private flex(i: number, breakSpeed: number, m: CarMotion, span: number, cast: CastSegment): void {
    const { best, bent, peak } = this;
    const q = m.rotation;
    const ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x);
    if (best.speed >= HARMLESS_SPEED) {
      const n = best.normal;
      if (n.x * ux + n.y * uy + n.z * uz < FLEX_FACING) return;
      peak[i] = Math.max(peak[i]!, best.speed);
      this.pressed[i] = best.probe;
    } else if (bent[i] === 0 || !this.isUnderRoad(this.pressed[i]!, m, ux, uy, uz, cast)) {
      bent[i] = Math.max(0, bent[i]! - FLEX_RECOVERY * span);
      if (bent[i] === 0) peak[i] = 0;
      best.speed = 0;
      return;
    }
    bent[i]! += span;
    if (bent[i]! <= FLEX_STEPS && peak[i]! < breakSpeed * FLEX_LIMIT) {
      best.speed = 0;
      return;
    }
    best.speed = peak[i]!;
    bent[i] = peak[i] = 0;
  }

  /** Sweeps only see a probe cross the surface. This finds one that went through and stayed down. */
  private isUnderRoad(probe: Vec3, m: CarMotion, ux: number, uy: number, uz: number, cast: CastSegment): boolean {
    const { from, to, normal, best } = this;
    toWorld(probe, m.position, m.rotation, to);
    set(from, to.x + ux * PRESS_DEPTH, to.y + uy * PRESS_DEPTH, to.z + uz * PRESS_DEPTH);
    const depth = cast(from, to, normal);
    if (depth < 0) return false;
    set(best.point, from.x - ux * depth, from.y - uy * depth, from.z - uz * depth);
    set(best.normal, normal.x, normal.y, normal.z);
    return true;
  }

  /** Follow one probe over the last `span` steps to where it is, and note how hard it met anything. */
  private sweep(probe: Vec3, m: CarMotion, span: number, cast: CastSegment): void {
    const { from, to, normal, best } = this;
    toWorld(probe, m.position, m.rotation, to);
    const rx = to.x - m.com.x, ry = to.y - m.com.y, rz = to.z - m.com.z;
    const { velocity: v, spin: w } = m;
    const vx = v.x + w.y * rz - w.z * ry;
    const vy = v.y + w.z * rx - w.x * rz;
    const vz = v.z + w.x * ry - w.y * rx;
    // No hit can be harder than the point is fast, so a wreck at rest costs nothing.
    const reach = Math.max(HARMLESS_SPEED, best.speed);
    if (vx * vx + vy * vy + vz * vz <= reach * reach) return;
    const start = this.poses[(this.steps - span + 1) % STRIDE]!;
    toWorld(probe, start.position, start.rotation, from);
    const distance = cast(from, to, normal);
    if (distance < 0) return;
    const speed = -(vx * normal.x + vy * normal.y + vz * normal.z);
    if (speed <= best.speed) return;
    best.speed = speed;
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
    const k = Math.min(1, distance / length);
    set(best.point, from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, from.z + (to.z - from.z) * k);
    set(best.normal, normal.x, normal.y, normal.z);
    best.probe = probe;
  }

  /** Catches what slips between the probes, and loose props, which the rays ignore. */
  private shellHit(part: FittedPart, hit: ShellContact): void {
    const { best } = this;
    if (hit.dv <= best.speed) return;
    const { position: p, halfExtents: e } = part;
    const q = hit.localPoint;
    const dx = Math.max(0, Math.abs(q.x - p.x) - e.x);
    const dy = Math.max(0, Math.abs(q.y - p.y) - e.y);
    const dz = Math.max(0, Math.abs(q.z - p.z) - e.z);
    if (dx * dx + dy * dy + dz * dz > SHELL_REACH * SHELL_REACH) return;
    best.speed = hit.dv;
    set(best.point, hit.worldPoint.x, hit.worldPoint.y, hit.worldPoint.z);
    set(best.normal, 0, 1, 0);
  }

  private leavingVelocity(part: FittedPart, m: CarMotion): Vec3 {
    const { best } = this;
    const at = toWorld(part.position, m.position, m.rotation, this.from);
    const { velocity: v, spin: w } = m;
    const rx = at.x - m.com.x, ry = at.y - m.com.y, rz = at.z - m.com.z;
    const kick = Math.min(6, 1 + best.speed * 0.6);
    const n = best.normal;
    return {
      x: (v.x + w.y * rz - w.z * ry) * 0.85 + n.x * kick,
      y: (v.y + w.z * rx - w.x * rz) * 0.85 + n.y * kick,
      z: (v.z + w.x * ry - w.y * rx) * 0.85 + n.z * kick,
    };
  }
}

const NONE: readonly PartStrike[] = [];

function copyPose(p: Vec3, q: Quat, toP: Vec3, toQ: Quat): void {
  set(toP, p.x, p.y, p.z);
  toQ.x = q.x;
  toQ.y = q.y;
  toQ.z = q.z;
  toQ.w = q.w;
}

function set(v: Vec3, x: number, y: number, z: number): void {
  v.x = x;
  v.y = y;
  v.z = z;
}

export function toWorld(local: Vec3, position: Vec3, q: Quat, out: Vec3): Vec3 {
  const { x, y, z } = local;
  const tx = 2 * (q.y * z - q.z * y);
  const ty = 2 * (q.z * x - q.x * z);
  const tz = 2 * (q.x * y - q.y * x);
  set(
    out,
    position.x + x + q.w * tx + q.y * tz - q.z * ty,
    position.y + y + q.w * ty + q.z * tx - q.x * tz,
    position.z + z + q.w * tz + q.x * ty - q.y * tx,
  );
  return out;
}
