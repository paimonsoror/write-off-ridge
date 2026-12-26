/** A point on a side profile: height and slope (rise per metre) at a distance. */
export interface ProfilePoint {
  s: number;
  y: number;
  slope: number;
}

const RAD = Math.PI / 180;
/** Longest straight piece between samples, so textures and shading have something to hold on to. */
const LINE_STEP = 6;
/** Arcs bend by at most this much per sample (radians), and no sample is longer than ARC_STEP metres. */
const ARC_BEND = 0.0085;
const ARC_STEP = 2.5;

/**
 * Side view of a slope as straight pieces and circular arcs, sampled once. Meshes, colliders and
 * `frameAt` all read the same samples, so what is drawn is exactly what is driven on.
 */
export class Profile {
  readonly points: ProfilePoint[] = [];
  private angle: number;

  /** `angleDeg`: + is uphill. */
  constructor(s: number, y: number, angleDeg: number) {
    this.angle = angleDeg * RAD;
    this.points.push({ s, y, slope: Math.tan(this.angle) });
  }

  get end(): ProfilePoint {
    return this.points[this.points.length - 1]!;
  }

  get start(): ProfilePoint {
    return this.points[0]!;
  }

  /** Straight on for `length` metres of distance. */
  line(length: number): this {
    if (length <= 0) return this;
    const { s, y } = this.end;
    const slope = Math.tan(this.angle);
    const count = Math.max(1, Math.ceil(length / LINE_STEP));
    for (let i = 1; i <= count; i++) this.points.push({ s: s + (length * i) / count, y: y + (slope * length * i) / count, slope });
    return this;
  }

  /** Straight on until distance `s`. */
  lineTo(s: number): this {
    return this.line(s - this.end.s);
  }

  /** Bend to a new angle along a circle. */
  arc(radius: number, toDeg: number): this {
    const from = this.angle;
    const to = toDeg * RAD;
    const { s, y } = this.end;
    const sign = to > from ? 1 : -1;
    const bend = Math.abs(to - from);
    if (bend < 1e-9) return this;
    const count = Math.max(1, Math.ceil(bend / Math.min(ARC_BEND, ARC_STEP / radius)));
    for (let i = 1; i <= count; i++) {
      const a = from + ((to - from) * i) / count;
      this.points.push({
        s: s + sign * radius * (Math.sin(a) - Math.sin(from)),
        y: y + sign * radius * (Math.cos(from) - Math.cos(a)),
        slope: Math.tan(a),
      });
    }
    this.angle = to;
    return this;
  }

  /** A near-vertical face: `drop` metres down over a hand's breadth, then on at the same angle as before. */
  step(drop: number, run = 0.25): this {
    const { s, y } = this.end;
    this.points.push({ s: s + run, y: y - drop, slope: Math.tan(this.angle) });
    return this;
  }

  /** Trace `y(s)` until distance `until`, then carry on level. */
  follow(until: number, y: (s: number) => number, spacing = 4): this {
    const from = this.end.s;
    const count = Math.max(1, Math.ceil((until - from) / spacing));
    for (let i = 1; i <= count; i++) {
      const s = from + ((until - from) * i) / count;
      this.points.push({ s, y: y(s), slope: (y(s + 0.5) - y(s - 0.5)) });
    }
    this.angle = 0;
    return this;
  }

  /** Index of the piece containing `s`. */
  private index(s: number): number {
    const { points } = this;
    let lo = 0;
    let hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid]!.s <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Height, running on straight past either end. */
  y(s: number): number {
    const i = this.index(s);
    const p = this.points[i]!;
    const q = this.points[i + 1]!;
    return p.y + ((q.y - p.y) * (s - p.s)) / (q.s - p.s);
  }

  /** Slope of the piece at `s`: rise per metre. */
  slope(s: number): number {
    const i = this.index(s);
    const p = this.points[i]!;
    const q = this.points[i + 1]!;
    return (q.y - p.y) / (q.s - p.s);
  }
}

/** A ski jump: start platform, over a brow, straight down, round a dip and off a short table. */
export function inRunProfile(shape: InRunShape): Profile {
  const { platform, browRadius, steepDeg, steepLength, dipRadius, lipDeg, table } = shape;
  return new Profile(-LEAD_IN_M, LEAD_IN_M * Math.tan(PLATFORM_DEG * RAD), -PLATFORM_DEG)
    .lineTo(platform)
    .arc(browRadius, -steepDeg)
    .line(steepLength)
    .arc(dipRadius, lipDeg)
    .line(table);
}

export interface InRunShape {
  /** Metres of gently sloping start platform ahead of the car. */
  platform: number;
  browRadius: number;
  steepDeg: number;
  /** Horizontal length of the straight steep part. */
  steepLength: number;
  dipRadius: number;
  /** Take-off angle, + is up. */
  lipDeg: number;
  /** Straight run at the take-off angle, so the car leaves without any pitching left in it. */
  table: number;
}

/** Deck behind the start line. */
export const LEAD_IN_M = 9;
/** The start tips the car forward, so the driver looks down the whole jump instead of over a brow. */
const PLATFORM_DEG = 13;
