import type { ColliderSpec, Vec3 } from '../shared/contract.ts';
import type { Centerline } from './centerline.ts';
import type { CourseSpec, IdolSpec } from './course-spec.ts';
import { hash2, lerp } from './rng.ts';
import type { SpanBuilder, Rgb, Uv } from './span-mesh.ts';
import type { TerrainGrid } from './terrain-grid.ts';

/**
 * Great stone faces set into the cliff, looking up the road at whoever is coming. They have been
 * here a thousand years and have not been impressed yet. Water comes out of their mouths.
 */
export interface IdolPlace {
  spec: IdolSpec;
  /** World position of a point of the face: across it to the viewer's right, up it, and out of it, in face units. */
  at(across: number, up: number, out: number): Vec3;
  across: Vec3;
  out: Vec3;
}

/** Half the width of a face, its height and depth, in units; one unit is `size` metres. */
const HALF = 3.7;
const TALL = 10;
const DEEP = 5;
/** No part of a face below its brow is nearer the middle of the road than this, metres: cameras pass here too. */
const CLEAR_M = 9.2;
/** Turned from straight across the road toward the traffic. */
const TURN = 0.62;
export const MOUTH = { up: 2.05, half: 1.75, halfHeight: 0.62 } as const;

export function placeIdol(line: Centerline, terrain: TerrainGrid, spec: IdolSpec): IdolPlace {
  const f = line.frame(spec.s);
  const flat = Math.hypot(f.tangent.x, f.tangent.z);
  const ahead = { x: f.tangent.x / flat, z: f.tangent.z / flat };
  const right = { x: -ahead.z, z: ahead.x };
  const [sin, cos] = [Math.sin(TURN), Math.cos(TURN)];
  const out = { x: right.x * cos - ahead.x * sin, y: 0, z: right.z * cos - ahead.z * sin };
  // Facing it, the viewer's right is further down the course.
  const across = { x: right.x * sin + ahead.x * cos, y: 0, z: right.z * sin + ahead.z * cos };
  // It sits on the first ledge and leans out over the verge, so that its mouth clears the rock.
  const ledge = terrain.ledge(spec.s, 2.2);
  const reach = Math.max(-terrain.cliffFoot(spec.s) + (HALF * sin - 1.5) * spec.size, HALF * sin * spec.size + CLEAR_M);
  const middle = { x: f.position.x - right.x * reach, y: ledge.y - 0.5 * spec.size, z: f.position.z - right.z * reach };
  return {
    spec,
    across,
    out,
    at: (a, u, o) => ({
      x: middle.x + (across.x * a + out.x * o) * spec.size,
      y: middle.y + u * spec.size,
      z: middle.z + (across.z * a + out.z * o) * spec.size,
    }),
  };
}

export function idolCollider({ at, out, spec }: IdolPlace): Pick<ColliderSpec, 'shape' | 'position' | 'rotation'> {
  const yaw = Math.atan2(out.x, out.z);
  return {
    shape: { type: 'box', halfExtents: { x: HALF * spec.size, y: (TALL / 2) * spec.size, z: (DEEP / 2) * spec.size } },
    position: at(0, TALL / 2, -DEEP / 2),
    rotation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
  };
}

const FLAT: readonly [Uv, Uv, Uv, Uv] = [[0, 0], [1, 0], [1, 1], [0, 1]];

export function addIdol(out: SpanBuilder, place: IdolPlace, course: CourseSpec, tone: (hex: number, scale?: number) => Rgb): void {
  const { at, spec } = place;
  const { s, size } = spec;
  out.span(s - 6 * size, s + 6 * size);
  const stone = tone(course.paint.idol ?? 0x8a9a90);
  const light = tone(course.paint.idol ?? 0x8a9a90, 1.22);
  const dark = tone(course.paint.idol ?? 0x8a9a90, 0.62);
  const night = tone(0x07100f);
  const moss = course.paint.cover.map((hex) => tone(hex));

  type P = readonly [number, number, number];
  const uv = ([a, u, o]: P): Uv => [((a + o) * size) / 12, (u * size) / 6];
  const quad = (a: P, b: P, c: P, d: P, color: Rgb): void => out.quad(at(...a), at(...b), at(...c), at(...d), [uv(a), uv(b), uv(c), uv(d)], color);
  /** A block between two outlines, [half width, front, back] at the bottom and the top. */
  const block = (a: number, u0: number, u1: number, low: P, high: P, front: Rgb, side: Rgb = dark, top: Rgb = light): void => {
    const [l0, f0, b0] = low;
    const [l1, f1, b1] = high;
    quad([a - l0, u0, f0], [a + l0, u0, f0], [a + l1, u1, f1], [a - l1, u1, f1], front);
    quad([a + l0, u0, f0], [a + l0, u0, b0], [a + l1, u1, b1], [a + l1, u1, f1], side);
    quad([a - l0, u0, b0], [a - l0, u0, f0], [a - l1, u1, f1], [a - l1, u1, b1], side);
    quad([a - l1, u1, f1], [a + l1, u1, f1], [a + l1, u1, b1], [a - l1, u1, b1], top);
    quad([a - l0, u0, b0], [a + l0, u0, b0], [a + l0, u0, f0], [a - l0, u0, f0], dark);
  };
  const ball = (a: number, u: number, o: number, r: P, color: Rgb, from = 0, to = 1): void => {
    const [columns, rows] = [12, 6];
    const point = (i: number, j: number): { p: Vec3; n: Vec3 } => {
      const [turn, tip] = [(i / columns) * Math.PI * 2, lerp(from, to, j / rows) * Math.PI];
      const n = [Math.cos(turn) * Math.sin(tip), Math.cos(tip), Math.sin(turn) * Math.sin(tip)] as const;
      const world = { x: place.across.x * n[0] + place.out.x * n[2], y: n[1], z: place.across.z * n[0] + place.out.z * n[2] };
      return { p: at(a + n[0] * r[0], u + n[1] * r[1], o + n[2] * r[2]), n: world };
    };
    for (let i = 0; i < columns / 2; i++) {
      for (let j = 0; j < rows; j++) {
        // Only the half that faces out.
        const [w, x, y, z] = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
        out.quad(w.p, x.p, y.p, z.p, FLAT, [color, color, color, color], [w.n, x.n, y.n, z.n]);
      }
    }
  };

  const back = -DEEP;
  // Jaw, cheeks and forehead, with the mouth left open between two lips.
  const { up, half, halfHeight } = MOUTH;
  const [low, high] = [up - halfHeight, up + halfHeight];
  block(0, -1, low, [2.9, -0.1, back], [3.2, 0.05, back], stone);
  for (const side of [-1, 1]) block(side * ((half + 3.35) / 2), low, high, [(3.3 - half) / 2, 0.05, back], [(3.4 - half) / 2, 0.05, back], stone);
  block(0, high, 6.4, [3.4, 0.05, back], [3.6, 0, back], stone);
  block(0, 6.4, TALL, [3.7, 0.1, back], [3.3, -0.5, back], stone);
  quad([-half, low, -1.4], [half, low, -1.4], [half, high, -1.4], [-half, high, -1.4], night);
  quad([-half, low, 0], [half, low, 0], [half, low, -1.4], [-half, low, -1.4], dark);
  block(0, low - 0.5, low, [half + 0.35, 0.5, -0.1], [half + 0.3, 0.42, -0.1], light);
  block(0, high, high + 0.42, [half + 0.3, 0.42, -0.1], [half + 0.1, 0.36, -0.1], light);
  // A long nose under one straight brow.
  block(0, 3.35, 6.9, [0.95, 1.05, -0.1], [0.5, 0.5, -0.1], light);
  block(0, 6.75, 7.75, [3.75, 0.95, -0.1], [3.7, 0.7, -0.1], light);
  for (const side of [-1, 1]) {
    // Heavy lids, and pupils that are looking at you.
    block(side * 1.95, 4.95, 6.75, [1.5, 0.08, -0.1], [1.5, 0.08, -0.1], dark);
    ball(side * 1.95, 5.75, 0.05, [1.12, 0.98, 0.72], tone(0xd9e2cf));
    ball(side * 1.95 - 0.12, 5.5, 0.55, [0.36, 0.38, 0.3], night);
    ball(side * 1.95, 5.75, 0.05, [1.24, 1.08, 0.84], stone, 0, 0.5);
    block(side * 4.05, 3.2, 7.3, [0.42, -0.5, -2.2], [0.52, -0.3, -2.4], stone);
    block(side * 4.05, 2.5, 3.2, [0.62, -0.2, -1.4], [0.6, -0.2, -1.4], light);
  }
  // Three carved lines across the forehead.
  for (const u of [8.25, 8.75, 9.25]) block(0, u, u + 0.16, [2.5, 0.02, -0.5], [2.5, -0.04, -0.5], dark, dark, dark);
  // Whatever has grown on it since.
  const lobes = 9;
  for (let i = 0; i < lobes; i++) {
    const [a0, a1] = [-3.6 + (7.2 * i) / lobes, -3.6 + (7.2 * (i + 1)) / lobes];
    const green = moss[i % 3]!;
    const hang = (k: number): number => TALL - 0.2 - 1.7 * hash2(k, 3, Math.round(s)) ** 2;
    quad([a0, hang(i), -0.35], [a1, hang(i + 1), -0.35], [a1, TALL + 0.35, -0.7], [a0, TALL + 0.35, -0.7], green);
    quad([a0, TALL + 0.35, -0.7], [a1, TALL + 0.35, -0.7], [a1 * 0.8, TALL + 0.9, back], [a0 * 0.8, TALL + 0.9, back], moss[(i + 1) % 3]!);
  }
}

/** Water running out of the mouth and down to the verge, as a ribbon: [near edge, far edge] at each step. */
export function idolSpout({ at, spec }: IdolPlace, line: Centerline): readonly (readonly [Vec3, Vec3])[] {
  const { up, half, halfHeight } = MOUTH;
  const lip = up - halfHeight + 0.1;
  const floor = (line.surfaceY(spec.s) - at(0, 0, 0).y) / spec.size;
  const w = half * 0.62;
  return Array.from({ length: 8 }, (_, i) => {
    const t = i / 7;
    const fall = i === 0 ? 0 : t * t;
    const [u, o, k] = [lerp(lip, floor - 0.02, fall), i === 0 ? -0.6 : 0.3 + 1.1 * t, w * (1 + 0.25 * t)];
    return [at(-k, u, o), at(k, u, o)] as const;
  });
}
