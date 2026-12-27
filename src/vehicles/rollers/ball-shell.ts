import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import { add, cross, dot, length, normalize, scale, sub } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import type { PartBuilder } from '../mesh/part-builder.ts';
import { paint, surf } from '../mesh/surfaces.ts';
import { onRim, ShellKit, TAU } from './shell-kit.ts';
import type { Shell } from './shell-kit.ts';

const { radius: R } = ROLLER_CATALOG.hamster_ball;
export const SHARDS = 34;
/** Lengths of the two bands that hold it together, half of them on each, and lids at the ends of the axle. */
export const ARCS = 12;
/** How far the bands are from the middle, where they would hide the hamster, and the road from the hamster. */
const BAND_AT = 0.5;
export const LIDS = 2;
export const BALL_FLOOR = R - 0.025;

/** The clear part. It is drawn apart from everything else, but shares the bones: one for each piece it breaks into. */
export interface ClearPart {
  position: Float32Array;
  /** Straight out from the middle, wherever the vertex is on its shard. */
  normal: Float32Array;
  /** Metres to the edge of the shard, which shard, and 1 on the outside or 0 on the inside. */
  shard: Float32Array;
  index: Uint32Array;
  /** Middle of each shard, of length 1. */
  middles: readonly V3[];
  bones: Uint8Array;
  weights: Float32Array;
}

/** Points spread evenly over a ball, then knocked about a little: cracks do not run in rows. */
function scatter(count: number): V3[] {
  let seed = 71;
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    return normalize([Math.cos(a) * r + rand() * 0.3, y + rand() * 0.3, Math.sin(a) * r + rand() * 0.3]);
  });
}

/** Corners of the piece of ball that is nearer to `middle` than to any other, in order round it. */
function cell(middle: V3, others: readonly V3[]): V3[] {
  const u = normalize(cross(middle, Math.abs(middle[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const v = cross(middle, u);
  // Worked out flat, on the plane that touches the ball at `middle`, where every border is a straight line.
  let shape: (readonly [number, number])[] = [[-4, -4], [4, -4], [4, 4], [-4, 4]];
  for (const o of others) {
    if (o === middle) continue;
    const n = sub(middle, o);
    const [a, b, c] = [dot(n, u), dot(n, v), dot(n, middle)];
    const side = ([x, y]: readonly [number, number]): number => a * x + b * y + c;
    shape = shape.flatMap((p, i) => {
      const q = shape[(i + 1) % shape.length]!;
      const [s, t] = [side(p), side(q)];
      const cut = [p[0] + ((q[0] - p[0]) * s) / (s - t), p[1] + ((q[1] - p[1]) * s) / (s - t)] as const;
      return s >= 0 ? (t >= 0 ? [p] : [p, cut]) : t >= 0 ? [cut] : [];
    });
  }
  return shape.map(([x, y]) => normalize(add(middle, add(scale(u, x), scale(v, y)))));
}

function clearPart(boneOf: (shard: number) => number): ClearPart {
  const middles = scatter(SHARDS);
  const position: number[] = [];
  const normal: number[] = [];
  const shard: number[] = [];
  const inner: number[] = [];
  const outer: number[] = [];
  const bones: number[] = [];
  const borders = middles.map((m) => cell(m, middles));
  middles.forEach((m, k) => {
    const corners = borders[k]!;
    // Sides in short steps, or the ball would have corners.
    const rim = corners.flatMap((p, i) => {
      const q = corners[(i + 1) % corners.length]!;
      const n = Math.max(1, Math.round(length(sub(q, p)) / 0.14));
      return Array.from({ length: n }, (_, j) => normalize(add(scale(p, 1 - j / n), scale(q, j / n))));
    });
    const planes = corners.map((p, i) => normalize(cross(p, corners[(i + 1) % corners.length]!)));
    const toEdge = (d: V3): number => Math.max(0, Math.min(...planes.map((n) => Math.abs(dot(n, d))))) * R;
    for (const isOut of [0, 1]) {
      const first = position.length / 3;
      const point = (d: V3): void => {
        const r = R - (isOut ? 0 : 0.014);
        position.push(d[0] * r, d[1] * r, d[2] * r);
        normal.push(...d);
        shard.push(toEdge(d), k, isOut);
        bones.push(boneOf(k), 0, 0, 0);
      };
      point(m);
      const n = rim.length;
      for (const t of [0.55, 1]) for (const p of rim) point(normalize(add(scale(m, 1 - t), scale(p, t))));
      const tri = (a: number, b: number, c: number): void => {
        const at = (i: number): V3 => [position[(first + i) * 3]!, position[(first + i) * 3 + 1]!, position[(first + i) * 3 + 2]!];
        const faces = dot(cross(sub(at(b), at(a)), sub(at(c), at(a))), m) > 0;
        const list = isOut ? outer : inner;
        if (faces === (isOut === 1)) list.push(first + a, first + b, first + c);
        else list.push(first + a, first + c, first + b);
      };
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        tri(0, 1 + i, 1 + j);
        tri(1 + i, 1 + n + i, 1 + n + j);
        tri(1 + i, 1 + n + j, 1 + j);
      }
    }
  });
  return {
    position: new Float32Array(position),
    normal: new Float32Array(normal),
    shard: new Float32Array(shard),
    // The far wall seen from inside, then the near one: right for a ball from anywhere, without sorting.
    index: new Uint32Array([...inner, ...outer]),
    middles,
    bones: new Uint8Array(bones),
    weights: new Float32Array(bones.map((_, i) => (i % 4 ? 0 : 1))),
  };
}

export interface BallShell extends Shell {
  clear: ClearPart;
}

/** A ball for a hamster. It had a size chart. */
export function ballShell(): BallShell {
  const k = new ShellKit();
  const magenta = paint(0xe0337f);
  const lilac = surf(0xf26aa6, 0.32, 0, 0.9);
  const gold = surf(0xffc93a, 0.25, 0.7, 0.4);
  k.on('shell');
  // Where the parts meet: a tongue and a groove, in lengths.
  const each = ARCS / 2;
  for (let i = 0; i < ARCS; i++) {
    const b = k.on(`arc${i}`);
    const steps = 7;
    const side = i < each ? -1 : 1;
    // Upright on the ball, which leans away from the middle here.
    const [s, c] = [(side * BAND_AT) / R, Math.sqrt(1 - (BAND_AT / R) ** 2)];
    const on = (a: number, r: number, x: number): V3 => onRim(a, r * c - x * s, r * s + x * c);
    const angle = (j: number): number => (((i % each) + j / steps) / each) * TAU;
    const row = (x: number, r: number): V3[] => Array.from({ length: steps + 1 }, (_, j) => on(angle(j), r, x));
    const profile = [[-0.034, R - 0.018], [-0.034, R + 0.008], [-0.012, R + 0.01], [-0.009, R + 0.002], [0.009, R + 0.002], [0.012, R + 0.01], [0.034, R + 0.008], [0.034, R - 0.018]] as const;
    const rows = profile.map(([x, r]) => row(x, r));
    b.grid(rows.slice(1, 7), (s) => (s === 2 ? surf(0x9c1f57, 0.5) : magenta), { out: [0, 0, 0] });
    b.grid([rows[7]!, rows[0]!], magenta, { in: [0, 0, 0] });
    b.grid(rows.slice(0, 2), magenta, { dir: [-1, 0, 0] });
    b.grid(rows.slice(6), magenta, { dir: [1, 0, 0] });
    for (const [j, dir] of [[0, 1], [steps, -1]] as const) b.fan(profile.map(([x, r]) => on(angle(j), r, x)), magenta, { dir: scale(onRim(angle(j) + Math.PI / 2, 1), -dir) });
    // Clips, every other one of them done up.
    if (i % 2 === 0) clip(b, (da, r, x) => on(angle(steps / 2) + da / R, r, x), gold);
  }
  for (const side of [1, -1]) lid(k.on(side > 0 ? 'lid0' : 'lid1'), side, magenta, lilac, gold);
  const first = Array.from({ length: SHARDS }, (_, i) => k.bone(`shard${i}`))[0]!;
  const shell = k.finish({ y0: -0.3, y1: 0.3, flank: ({ text }) => text('CRYSTAL BALL', 0, 0.0, 0.052, '#fff4d8', '900', 0.4) }, [0xdff0fa, 0xe0337f, 0xf4fbff, 0xdff0fa, 0xffc93a], 0.3);
  return { ...shell, clear: clearPart((i) => first + i) };
}

function clip(b: PartBuilder, at: (along: number, r: number, x: number) => V3, s: ReturnType<typeof surf>): void {
  const mid = at(0, R - 0.01, 0);
  for (const [r0, r1, half, wide] of [[R + 0.004, R + 0.026, 0.062, 0.036]] as const) {
    const top = [at(-half, r1, -wide), at(half, r1, -wide), at(half, r1, wide), at(-half, r1, wide)] as const;
    const low = [at(-half * 1.12, r0, -wide * 1.2), at(half * 1.12, r0, -wide * 1.2), at(half * 1.12, r0, wide * 1.2), at(-half * 1.12, r0, wide * 1.2)] as const;
    b.quad(...top, s, { out: mid });
    for (let i = 0; i < 4; i++) b.quad(top[i]!, top[(i + 1) % 4]!, low[(i + 1) % 4]!, low[i]!, s, { out: mid });
  }
}

/** The way in. It screws shut from the outside. */
function lid(b: PartBuilder, side: number, ring: ReturnType<typeof surf>, face: ReturnType<typeof surf>, gold: ReturnType<typeof surf>): void {
  const on = (r: number, lift: number): number => side * (Math.sqrt(R * R - r * r) + lift);
  const n = 32;
  const row = (r: number, lift: number): V3[] => Array.from({ length: n + 1 }, (_, i) => onRim(((i % n) / n) * TAU, r, on(r, lift)));
  b.grid([row(0.355, -0.016), row(0.36, 0.012), row(0.33, 0.02), row(0.3, 0.02), row(0.292, 0.006), row(0.292, -0.016)], ring, { dir: [side, 0, 0] });
  b.grid([row(0.355, -0.016), row(0.292, -0.016)], ring, { dir: [-side, 0, 0] });
  // Grip across the middle, with the name on it, and studs for the fingers.
  const bar = (z: number, y: number): V3 => [on(Math.hypot(y, z), 0.03), y, z];
  const rows = [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3].map((z) => [-0.052, 0.052].map((y) => bar(z, y)));
  b.grid(rows, ring, { dir: [side, 0, 0] });
  b.grid(rows.map((r) => r.map(([x, y, z]): V3 => [x - side * 0.036, y, z])), face, { dir: [-side, 0, 0] });
  for (const y of [-0.052, 0.052]) b.grid(rows.map((r) => {
    const [x, , z] = r[y < 0 ? 0 : 1]!;
    return [[x, y, z], [x - side * 0.036, y, z]] as V3[];
  }), ring, { dir: [0, y, 0] });
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU;
    const [x, y, z] = onRim(a, 0.315, on(0.315, 0.024));
    b.box([x, y, z], [0.022, 0.03, 0.02], gold, { bevel: 0.006, rx: -a });
  }
}
