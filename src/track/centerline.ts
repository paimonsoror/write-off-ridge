import type { Quat, TrackFrame, Vec3 } from '../shared/contract.ts';
import { clamp, smoothstep } from './rng.ts';

/** `[distance, value]`; values between keys are eased with smoothstep. */
export type Key = readonly [number, number];

/** The road surface falls by `drop` between s0 and s1, then runs steeper for a while so landings are forgiving. */
export interface SurfaceStep {
  s0: number;
  s1: number;
  drop: number;
  /** Extra downhill grade at the landing, easing out over `holdM` + `easeM`. */
  landingGrade: number;
  holdM: number;
  easeM: number;
}

export interface CenterlineOptions {
  startS: number;
  endS: number;
  /** Heading in degrees, 0 = -Z, positive = right. */
  heading: readonly Key[];
  /** Downhill grade as a fraction (0.09 = 9% down). */
  grade: readonly Key[];
  steps: readonly SurfaceStep[];
  /** Metres the road falls per metre toward the right, on top of the bank of its bends. */
  bank?: readonly Key[];
}

const STEP = 0.5;
/** Superelevation per unit of curvature, and its cap. */
const BANK_GAIN = 14;
const BANK_MAX = 0.04;

export function sampleKeys(keys: readonly Key[], s: number): number {
  if (s <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (s <= keys[i][0]) {
      const [s0, v0] = keys[i - 1];
      const [s1, v1] = keys[i];
      return v0 + (v1 - v0) * smoothstep((s - s0) / (s1 - s0));
    }
  }
  return keys[keys.length - 1][1];
}

/**
 * The course's reference curve. Distance is horizontal arc length, which keeps it well defined
 * across gaps and drops. Everything (colliders, meshes, `locate`) is placed relative to it.
 */
export class Centerline {
  readonly startS: number;
  readonly endS: number;
  private readonly steps: readonly SurfaceStep[];
  private readonly bank: readonly Key[] | undefined;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  private readonly headings: Float64Array;
  private readonly grades: Float64Array;

  constructor(options: CenterlineOptions) {
    this.startS = options.startS;
    this.endS = options.endS;
    this.steps = options.steps;
    this.bank = options.bank;
    const count = Math.round((options.endS - options.startS) / STEP) + 1;
    this.x = new Float64Array(count);
    this.y = new Float64Array(count);
    this.z = new Float64Array(count);
    this.headings = new Float64Array(count);
    this.grades = new Float64Array(count);

    const headingAt = (s: number): number => (sampleKeys(options.heading, s) * Math.PI) / 180;
    const gradeAt = (s: number): number => {
      let grade = sampleKeys(options.grade, s);
      for (const step of this.steps) {
        if (s <= step.s0) continue;
        const rise = Math.min(1, (s - step.s0) / (step.s1 - step.s0));
        const fall = 1 - smoothstep((s - step.s1 - step.holdM) / step.easeM);
        grade += step.landingGrade * rise * fall;
      }
      return grade;
    };

    for (let i = 0; i < count; i++) {
      const s = this.startS + i * STEP;
      this.headings[i] = headingAt(s);
      this.grades[i] = gradeAt(s);
      if (i === 0) continue;
      const mid = headingAt(s - STEP / 2);
      const h0 = this.headings[i - 1];
      const h1 = this.headings[i];
      this.x[i] = this.x[i - 1] + (STEP / 6) * (Math.sin(h0) + 4 * Math.sin(mid) + Math.sin(h1));
      this.z[i] = this.z[i - 1] - (STEP / 6) * (Math.cos(h0) + 4 * Math.cos(mid) + Math.cos(h1));
      this.y[i] = this.y[i - 1] - (STEP / 6) * (this.grades[i - 1] + 4 * gradeAt(s - STEP / 2) + this.grades[i]);
    }

    // Put distance 0 at the world origin.
    const origin = Math.round(-this.startS / STEP);
    const [ox, oy, oz] = [this.x[origin], this.y[origin], this.z[origin]];
    for (let i = 0; i < count; i++) {
      this.x[i] -= ox;
      this.y[i] -= oy;
      this.z[i] -= oz;
    }
  }

  private index(s: number): number {
    return clamp(Math.floor((s - this.startS) / STEP), 0, this.x.length - 2);
  }

  heading(s: number): number {
    const i = this.index(s);
    const t = (s - this.startS) / STEP - i;
    return this.headings[i] + (this.headings[i + 1] - this.headings[i]) * t;
  }

  /** Radians per metre, positive = turning right. */
  curvature(s: number): number {
    const i = this.index(s);
    return (this.headings[i + 1] - this.headings[i]) / STEP;
  }

  /** Downhill grade as a fraction, ignoring steps. */
  grade(s: number): number {
    const i = this.index(s);
    const t = (s - this.startS) / STEP - i;
    return this.grades[i] + (this.grades[i + 1] - this.grades[i]) * t;
  }

  /** Height of the road surface on the centreline. Gaps are bridged by a straight line. */
  surfaceY(s: number): number {
    const i = this.index(s);
    const t = (s - this.startS) / STEP - i;
    let y = hermite(this.y[i], this.y[i + 1], -this.grades[i] * STEP, -this.grades[i + 1] * STEP, t);
    for (const step of this.steps) y -= step.drop * clamp((s - step.s0) / (step.s1 - step.s0), 0, 1);
    return y;
  }

  frame(s: number): TrackFrame {
    const i = this.index(s);
    const t = (s - this.startS) / STEP - i;
    const h = this.heading(s);
    const g = this.grade(s);
    const sin = Math.sin(h);
    const cos = Math.cos(h);
    const h0 = this.headings[i];
    const h1 = this.headings[i + 1];
    const position = {
      x: hermite(this.x[i], this.x[i + 1], Math.sin(h0) * STEP, Math.sin(h1) * STEP, t),
      y: this.surfaceY(s),
      z: hermite(this.z[i], this.z[i + 1], -Math.cos(h0) * STEP, -Math.cos(h1) * STEP, t),
    };
    const tl = Math.hypot(1, g);
    const tangent = { x: sin / tl, y: -g / tl, z: -cos / tl };
    let bank = clamp(this.curvature(s) * BANK_GAIN, -BANK_MAX, BANK_MAX);
    if (this.bank) bank += sampleKeys(this.bank, s);
    // Horizontal right tilted by the bank, then squared up against the tangent.
    const along = -bank * tangent.y;
    let rx = cos - along * tangent.x;
    let ry = -bank - along * tangent.y;
    let rz = sin - along * tangent.z;
    const rl = Math.hypot(rx, ry, rz);
    rx /= rl;
    ry /= rl;
    rz /= rl;
    return {
      position,
      tangent,
      right: { x: rx, y: ry, z: rz },
      up: {
        x: ry * tangent.z - rz * tangent.y,
        y: rz * tangent.x - rx * tangent.z,
        z: rx * tangent.y - ry * tangent.x,
      },
    };
  }

  /** World point at (distance, lateral), `lift` metres along the road normal. */
  point(s: number, lateral: number, lift = 0): Vec3 {
    const f = this.frame(s);
    return {
      x: f.position.x + f.right.x * lateral + f.up.x * lift,
      y: f.position.y + f.right.y * lateral + f.up.y * lift,
      z: f.position.z + f.right.z * lateral + f.up.z * lift,
    };
  }

  /** Metres to the right of the centreline at distance `s`, in plan view. Allocates nothing. */
  across(p: Vec3, s: number): number {
    const i = this.index(s);
    const t = (s - this.startS) / STEP - i;
    const h = this.heading(s);
    const dx = p.x - (this.x[i] + (this.x[i + 1] - this.x[i]) * t);
    const dz = p.z - (this.z[i] + (this.z[i + 1] - this.z[i]) * t);
    return dx * Math.cos(h) + dz * Math.sin(h);
  }

  /**
   * Distance of the closest centreline point in plan view. The heading stays well inside
   * +/-90 degrees of -Z, so z is monotonic and a bad or missing hint costs one binary search.
   */
  project(p: Vec3, hint?: number): number {
    let s = hint !== undefined && Number.isFinite(hint) ? clamp(hint, this.startS, this.endS) : NaN;
    if (!(Math.abs(p.z - this.z[this.index(s)]) < 60)) {
      let lo = 0;
      let hi = this.z.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (this.z[mid] > p.z) lo = mid;
        else hi = mid;
      }
      s = this.startS + lo * STEP;
    }
    for (let iteration = 0; iteration < 8; iteration++) {
      const i = this.index(s);
      const t = (s - this.startS) / STEP - i;
      const h = this.heading(s);
      const sin = Math.sin(h);
      const cos = Math.cos(h);
      const dx = p.x - (this.x[i] + (this.x[i + 1] - this.x[i]) * t);
      const dz = p.z - (this.z[i] + (this.z[i + 1] - this.z[i]) * t);
      const along = dx * sin - dz * cos;
      const across = dx * cos + dz * sin;
      s = clamp(s + along / Math.max(0.35, 1 - this.curvature(s) * across), this.startS, this.endS);
      if (Math.abs(along) < 0.002) break;
    }
    return s;
  }
}

function hermite(p0: number, p1: number, m0: number, m1: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * p1 + (t3 - t2) * m1;
}

/** Rotation whose local axes are +X = right, +Y = up, -Z = tangent, with an optional extra yaw about up. */
export function frameRotation(f: TrackFrame, yaw = 0): Quat {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  // Yaw about +Y takes X to (c, 0, -n) and Z to (n, 0, c); local Z is -tangent.
  const xx = f.right.x * c + f.tangent.x * n;
  const xy = f.right.y * c + f.tangent.y * n;
  const xz = f.right.z * c + f.tangent.z * n;
  const zx = f.right.x * n - f.tangent.x * c;
  const zy = f.right.y * n - f.tangent.y * c;
  const zz = f.right.z * n - f.tangent.z * c;
  return quatFromBasis(xx, xy, xz, f.up.x, f.up.y, f.up.z, zx, zy, zz);
}

function quatFromBasis(
  m00: number, m10: number, m20: number,
  m01: number, m11: number, m21: number,
  m02: number, m12: number, m22: number,
): Quat {
  const trace = m00 + m11 + m22;
  let x: number, y: number, z: number, w: number;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    w = 0.25 / s;
    x = (m21 - m12) * s;
    y = (m02 - m20) * s;
    z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  const l = Math.hypot(x, y, z, w);
  return { x: x / l, y: y / l, z: z / l, w: w / l };
}

export function yawRotation(yaw: number): Quat {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
