import { add, cross, dot, length, lerp, normalize, scale, sub } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import { PartBuilder } from '../../mesh/part-builder.ts';
import type { Facing } from '../../mesh/part-builder.ts';
import { mirrorLight, surf } from '../../mesh/surfaces.ts';
import type { Surf } from '../../mesh/surfaces.ts';
import * as shapes from '../shapes.ts';
import type { P2, Ring } from '../shapes.ts';
import { tileOf, WEAVE_BASE, weaveOf } from './weaves.ts';
import type { Weave } from './weaves.ts';

/** Something made of a fabric. `art` lets the drawn pattern show on it; `coat` is polish. */
export const made = (weave: Weave, color: number, rough = 0.88, { art = false, coat = 0 } = {}): Surf => surf(color, rough, 0, art ? 1 : coat, WEAVE_BASE + weave);

type UV = readonly [number, number];
/** Lays cloth over a triangle, in tiles of `size` metres. */
type Lay = (points: readonly [V3, V3, V3], size: number) => readonly [UV, UV, UV];

/** Straight on, from whichever side the triangle faces most. */
const flat: Lay = ([a, b, c], size) => {
  const [x, y, z] = cross(sub(b, a), sub(c, a)).map(Math.abs) as unknown as V3;
  const [u, v] = x > y && x > z ? ([2, 1] as const) : y > z ? ([0, 2] as const) : ([0, 1] as const);
  const at = (p: V3): UV => [p[u] / size, p[v] / size];
  return [at(a), at(b), at(c)];
};

/** Rolled round an axis, with a whole number of tiles to the turn, so that no seam shows. */
function rolled(from: V3, axis: V3, radius: number): Lay {
  const t = normalize(axis);
  const u = normalize(cross(Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], t));
  const v = cross(t, u);
  return ([a, b, c], size) => {
    const turn = Math.max(1, Math.round((2 * Math.PI * radius) / size));
    const isEnd = Math.abs(dot(normalize(cross(sub(b, a), sub(c, a))), t)) > 0.8;
    const polar = [a, b, c].map((p) => {
      const d = sub(p, from);
      const [x, y] = [dot(d, u), dot(d, v)];
      return { x, y, r: Math.hypot(x, y), h: dot(d, t) };
    });
    // The bearing of the whole triangle, so that none of it wraps the wrong way round.
    const middle = Math.atan2(polar.reduce((n, p) => n + p.y, 0), polar.reduce((n, p) => n + p.x, 0));
    const [cos, sin] = [Math.cos(middle), Math.sin(middle)];
    const at = (i: number): UV => {
      const { x, y, r, h } = polar[i]!;
      const off = r < 1e-5 ? 0 : Math.atan2(y * cos - x * sin, x * cos + y * sin);
      return [((middle + off) / (2 * Math.PI)) * turn, (isEnd ? r : h) / size];
    };
    return [at(0), at(1), at(2)];
  };
}

/** A builder that gives every face made of something the direction of its threads. */
export class Tailor extends PartBuilder {
  private lay: Lay = flat;
  override mapMirrored = (light: number): number => (weaveOf(light) ? light : mirrorLight(light));

  rolled(from: V3, axis: V3, radius: number, fn: () => void): void {
    const before = this.lay;
    this.lay = rolled(from, axis, radius);
    fn();
    this.lay = before;
  }

  override tri(a: V3, b: V3, c: V3, s: Surf, facing: Facing = null, uv?: readonly [UV, UV, UV]): void {
    const weave = weaveOf(s.light);
    super.tri(a, b, c, s, facing, uv ?? (weave && length(cross(sub(b, a), sub(c, a))) > 1e-9 ? this.lay([a, b, c], tileOf(weave)) : undefined));
  }
}

type Finish = Parameters<typeof shapes.stack>[2];
const mean = (n: readonly number[]): number => n.reduce((a, b) => a + b, 0) / n.length;

export function stack(b: Tailor, rings: readonly Ring[], s: Finish, sides = 12, square = 0): void {
  const from: V3 = [mean(rings.map((r) => r[4] ?? 0)), 0, mean(rings.map((r) => r[5] ?? 0))];
  b.rolled(from, [0, 1, 0], mean(rings.map((r) => (r[1] * 2 + r[2] + r[3]) / 4)), () => shapes.stack(b, rings, s, sides, square));
}

export function turned(b: Tailor, from: V3, to: V3, profile: readonly P2[], s: Finish, sides = 8): void {
  b.rolled(from, sub(to, from), Math.max(...profile.map((p) => p[1])) * 0.92, () => shapes.turned(b, from, to, profile, s, sides));
}

export function egg(b: Tailor, at: V3, r: V3, ...rest: Parameters<typeof shapes.egg> extends [unknown, unknown, unknown, ...infer R] ? R : never): void {
  b.rolled(at, [0, 1, 0], Math.max(r[0], r[2]) * 0.8, () => shapes.egg(b, at, r, ...rest));
}

/** Something bendy through a few points, on a curve, as thick as `radius` says along the way from 0 to 1. */
export function rope(b: Tailor, points: readonly V3[], radius: (t: number) => number, s: Surf, sides = 6, steps = 3): void {
  const last = points.length - 1;
  const count = last * steps;
  const path = Array.from({ length: count + 1 }, (_, n): V3 => {
    const i = Math.min(last - 1, Math.floor(n / steps));
    const t = n / steps - i;
    const [p, q, r, z] = [points[Math.max(0, i - 1)]!, points[i]!, points[i + 1]!, points[Math.min(last, i + 2)]!];
    const mix = (k: 0 | 1 | 2): number => q[k] + 0.5 * t * (r[k] - p[k] + t * (2 * p[k] - 5 * q[k] + 4 * r[k] - z[k] + t * (3 * (q[k] - r[k]) + z[k] - p[k])));
    return [mix(0), mix(1), mix(2)];
  });
  let side: V3 | null = null;
  const rings = path.map((p, i) => {
    const t = normalize(sub(path[Math.min(count, i + 1)]!, path[Math.max(0, i - 1)]!));
    const seed: V3 = side ?? (Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    const u = (side = normalize(sub(seed, scale(t, dot(seed, t)))));
    const v = cross(t, u);
    const r = radius(i / count);
    return Array.from({ length: sides + 1 }, (_, k): V3 => {
      const a = ((k % sides) / sides) * Math.PI * 2;
      return add(p, add(scale(u, Math.cos(a) * r), scale(v, Math.sin(a) * r)));
    });
  });
  for (let i = 0; i < count; i++) b.grid([rings[i]!, rings[i + 1]!], s, { out: scale(add(path[i]!, path[i + 1]!), 0.5) });
  b.fan(rings[0]!.slice(0, sides), s, { dir: sub(path[0]!, path[1]!) });
  b.fan(rings[count]!.slice(0, sides), s, { dir: sub(path[count]!, path[count - 1]!) });
}

/** More rings through the ones given, on a curve, for shapes that light runs over slowly; but only where a straight line would show. */
export function rounded(rings: readonly Ring[], between: number): Ring[] {
  const at = (i: number, k: number): number => rings[Math.min(rings.length - 1, Math.max(0, i))]![k] ?? 0;
  const fine = rings.flatMap((ring, i) => {
    if (i + 1 === rings.length) return [ring];
    return Array.from({ length: between + 1 }, (_, j): Ring => {
      const t = j / (between + 1);
      const mix = (k: number): number => {
        const [p, q] = [at(i, k), at(i + 1, k)];
        // Never past either neighbour: a curve that overshoots makes a waist where there is none.
        const slope = (n: number): number => {
          const [before, after] = [at(n, k) - at(n - 1, k), at(n + 1, k) - at(n, k)];
          return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
        };
        const d = q - p;
        const [m, n] = [slope(i), slope(i + 1)];
        return p + t * (m + t * (3 * d - 2 * m - n + t * (m + n - 2 * d)));
      };
      return [mix(0), mix(1), mix(2), mix(3), mix(4), mix(5)];
    });
  });
  return fine.filter((r, i) => {
    if (i % (between + 1) === 0) return true;
    const first = i - (i % (between + 1));
    const [p, q] = [fine[first]!, fine[first + between + 1]!];
    const t = (r[0] - p[0]) / (q[0] - p[0]);
    return Math.max(...([1, 2, 3] as const).map((k) => Math.abs(lerp(p[k], q[k], t) - r[k]))) > 0.0012;
  });
}
