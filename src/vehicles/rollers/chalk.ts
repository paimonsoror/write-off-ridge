import type { V3 } from '../mesh/geo.ts';
import type { PartBuilder } from '../mesh/part-builder.ts';
import type { Surf } from '../mesh/surfaces.ts';

type P2 = readonly [number, number];

/** Letters as a mechanic writes them, in a box 1 wide and 1 high. */
const STROKES: Readonly<Record<string, readonly (readonly P2[])[]>> = {
  A: [[[0.02, 0], [0.48, 1], [0.98, 0.02]], [[0.2, 0.36], [0.82, 0.4]]],
  C: [[[0.92, 0.84], [0.56, 1], [0.14, 0.74], [0.08, 0.3], [0.44, 0], [0.92, 0.14]]],
  E: [[[0.94, 0.97], [0.12, 1], [0.08, 0], [0.96, 0.03]], [[0.1, 0.52], [0.76, 0.54]]],
  F: [[[0.94, 0.97], [0.12, 1], [0.1, 0]], [[0.12, 0.52], [0.74, 0.55]]],
  H: [[[0.1, 1], [0.08, 0]], [[0.92, 1], [0.9, 0]], [[0.09, 0.48], [0.91, 0.53]]],
  I: [[[0.5, 1], [0.46, 0]]],
  L: [[[0.12, 1], [0.1, 0], [0.94, 0.04]]],
  N: [[[0.08, 0], [0.12, 1], [0.86, 0.02], [0.92, 1]]],
  O: [[[0.5, 1], [0.1, 0.7], [0.1, 0.28], [0.5, 0], [0.9, 0.3], [0.9, 0.72], [0.46, 1.02]]],
  P: [[[0.1, 0], [0.12, 1], [0.8, 0.94], [0.86, 0.6], [0.12, 0.46]]],
  R: [[[0.1, 0], [0.12, 1], [0.8, 0.94], [0.84, 0.62], [0.12, 0.48], [0.92, 0]]],
  S: [[[0.9, 0.88], [0.46, 1], [0.12, 0.76], [0.84, 0.36], [0.6, 0.02], [0.06, 0.12]]],
  T: [[[0.02, 0.98], [0.98, 1]], [[0.52, 0.99], [0.48, 0]]],
  U: [[[0.1, 1], [0.12, 0.24], [0.48, 0], [0.86, 0.24], [0.9, 1]]],
  W: [[[0.02, 1], [0.24, 0], [0.5, 0.7], [0.76, 0.02], [0.98, 1]]],
  Y: [[[0.04, 1], [0.5, 0.48], [0.94, 1]], [[0.5, 0.48], [0.46, 0]]],
  // An arrow towards the axle.
  v: [[[0.47, 1.6], [0.5, -0.1]], [[-0.02, 0.56], [0.5, -0.14], [1.0, 0.6]]],
};

/** A strip along a line, on whatever `at` lays it on. It is thinner where the hand sped up. */
export function chalkLine(b: PartBuilder, line: readonly P2[], thick: number, at: (u: number, v: number) => V3, out: V3, s: Surf): void {
  line.slice(1).forEach(([u1, v1], i) => {
    const [u0, v0] = line[i]!;
    const l = Math.hypot(u1 - u0, v1 - v0) || 1;
    const [du, dv] = [(u1 - u0) / l, (v1 - v0) / l];
    const edge = (t: number, side: number): V3 => {
      const w = thick * (0.5 + 0.22 * Math.sin(i * 3.1 + t * 5 + side)) * side;
      const r = -thick * 0.3 + t * (l + thick * 0.6);
      return at(u0 + du * r - dv * w, v0 + dv * r + du * w);
    };
    // In steps, to follow a wall that bulges.
    const steps = Math.max(1, Math.ceil(l / 0.45));
    for (let j = 0; j < steps; j++) b.quad(edge(j / steps, -1), edge((j + 1) / steps, -1), edge((j + 1) / steps, 1), edge(j / steps, 1), s, { dir: out });
  });
}

/** Writes on a wall that faces along X, round the axle: `middle` is the angle of the middle letter, `r` the foot of the letters. */
export function chalk(b: PartBuilder, text: string, middle: number, r: number, size: number, side: 1 | -1, wall: (r: number) => number, s: Surf): void {
  const pitch = size * 0.92;
  const mean = r + size / 2;
  [...text].forEach((letter, i) => {
    const strokes = STROKES[letter];
    if (!strokes) return;
    // Clockwise as seen from the side it is written on.
    const turn = middle - (side * (i - (text.length - 1) / 2) * pitch) / mean;
    const tilt = Math.sin(i * 2.7) * 0.05;
    const at = (u: number, v: number): V3 => {
      const [x, y] = [(u - 0.5) * size * 0.68, v * size];
      const [px, py] = [x * Math.cos(tilt) - y * Math.sin(tilt), r + x * Math.sin(tilt) + y * Math.cos(tilt)];
      const reach = Math.hypot(px, py);
      const a = turn - side * Math.atan2(px, py);
      return [side * (wall(reach) + 0.0045), -Math.cos(a) * reach, -Math.sin(a) * reach];
    };
    for (const line of strokes) chalkLine(b, line, 0.15, at, [side, 0, 0], s);
  });
}
