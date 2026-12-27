import { add, lerp, normalize, scale, steps, sub } from './geo.ts';
import type { V3 } from './geo.ts';
import { place } from './part-builder.ts';
import type { PartBuilder } from './part-builder.ts';
import { S, surf } from './surfaces.ts';
import type { Surf } from './surfaces.ts';

/** Things people strap to vehicles. All of it is modelled standing on y = 0 unless it says otherwise. */

const ring = (r: number, n: number): V3[] => Array.from({ length: n }, (_, i): V3 => [0, Math.sin((i / n) * Math.PI * 2) * r, Math.cos((i / n) * Math.PI * 2) * r]);

/** Bicycle side-on: wheels in the YZ plane, front at -Z. `r` is the wheel radius. */
export function bicycle(b: PartBuilder, r: number, frame: Surf): void {
  const base = r * 3.1;
  const [front, back]: [V3, V3] = [[0, r, -base / 2], [0, r, base / 2]];
  for (const hub of [front, back]) {
    b.within(place(hub), () => {
      b.tube(ring(r * 0.95, 22), r * 0.075, S.rubber, 5, true);
      b.tube(ring(r * 0.84, 22), r * 0.03, S.chrome, 3, true);
      for (const a of [0, 1, 2]) {
        const [c, s] = [Math.cos((a * Math.PI) / 3) * r * 0.84, Math.sin((a * Math.PI) / 3) * r * 0.84];
        b.tube([[0, -c, -s], [0, c, s]], r * 0.018, S.steel, 3);
      }
    });
  }
  const t = r * 0.07;
  const crank: V3 = [0, r * 0.9, base * 0.06];
  const seat: V3 = [0, r * 2.35, base * 0.2];
  const head: V3 = [0, r * 2.3, -base * 0.34];
  b.tube([front, [0, r * 1.7, -base * 0.39], head, [0, r * 2.75, -base * 0.31]], t, frame, 5);
  b.tube([crank, [0, r * 2, -base * 0.36]], t, frame, 5);
  b.tube([head, [0, r * 2.1, base * 0.17]], t, frame, 5);
  b.tube([crank, seat], t, frame, 5);
  b.tube([crank, back, [0, r * 2.1, base * 0.17]], t * 0.7, frame, 4);
  b.box(seat, [r * 0.42, r * 0.12, r * 0.75], S.black, { bevel: r * 0.05 });
  b.tube([[-r * 0.75, r * 2.85, -base * 0.24], [-r * 0.2, r * 2.78, -base * 0.31], [r * 0.2, r * 2.78, -base * 0.31], [r * 0.75, r * 2.85, -base * 0.24]], t * 0.7, S.black, 4);
  b.tube([[-r * 0.35, r * 0.5, crank[2]], [0, r * 0.9, crank[2]], [r * 0.35, r * 1.3, crank[2]]], t * 0.6, S.steel, 4);
}

/** Two rails and rungs between two ends. `across` points from one rail to the other. */
export function ladder(b: PartBuilder, from: V3, to: V3, across: V3, width: number, s: Surf, pitch = 0.3, rail: V3 = [0.03, 0.08, 0.03]): void {
  const half = scale(normalize(across), width / 2);
  const n = Math.max(2, Math.round(Math.hypot(...sub(to, from)) / pitch));
  for (const side of [-1, 1]) {
    const [p, q] = [add(from, scale(half, side)), add(to, scale(half, side))];
    beam(b, p, q, rail[0], rail[1], s);
  }
  for (let i = 0; i < n; i++) {
    const c: V3 = [lerp(from[0], to[0], (i + 0.5) / n), lerp(from[1], to[1], (i + 0.5) / n), lerp(from[2], to[2], (i + 0.5) / n)];
    b.tube([sub(c, half), add(c, half)], 0.017, s, 5);
  }
}

/** Square bar between two points, `w` across and `h` up. */
export function beam(b: PartBuilder, p: V3, q: V3, w: number, h: number, s: Surf): void {
  const d = sub(q, p);
  const l = Math.hypot(...d);
  const mid = scale(add(p, q), 0.5);
  b.box(mid, [w, h, l], s, { rx: -Math.asin(d[1] / l), ry: Math.atan2(d[0], d[2]) });
}

/** Traffic cone. */
export function cone(b: PartBuilder, h: number): void {
  const orange = surf(0xf0561c, 0.6);
  b.box([0, h * 0.03, 0], [h * 0.62, h * 0.06, h * 0.62], S.black, { bevel: h * 0.02 });
  b.within(place([0, h * 0.06, 0], -Math.PI / 2), () => {
    const at = (t: number): [number, number] => [t * h * 0.94, lerp(h * 0.23, h * 0.05, t)];
    b.lathe([at(0), at(0.36), at(0.62), at(1), [h * 0.94, 0]], 9, (i) => (i === 1 ? S.plate : orange));
  });
}

/** Cardboard box with tape over the top. */
export function parcel(b: PartBuilder, at: V3, size: V3, card: Surf, ry = 0): void {
  b.box(at, size, card, { bevel: 0.006, ry });
  b.box(at, [size[0] * 0.16, size[1] * 1.01, size[2] * 1.01], surf(0xe8d9b4, 0.5), { ry });
}

/** Suitcase lying flat, handle toward +Z. */
export function suitcase(b: PartBuilder, at: V3, size: V3, s: Surf, ry = 0): void {
  b.within(place(at, 0, ry), () => {
    b.box([0, 0, 0], size, s, { bevel: Math.min(...size) * 0.2 });
    for (const x of [-0.3, 0.3]) b.box([x * size[0], 0, 0], [size[0] * 0.07, size[1] * 1.04, size[2] * 1.02], S.black);
    b.tube([[-0.07, 0, size[2] / 2], [-0.06, 0, size[2] / 2 + 0.04], [0.06, 0, size[2] / 2 + 0.04], [0.07, 0, size[2] / 2]], 0.01, S.black, 4);
  });
}

/** Open-ended spanner lying along Z, `l` long. */
export function spanner(b: PartBuilder, l: number): void {
  b.box([0, 0, 0], [l * 0.1, l * 0.05, l * 0.7], S.chrome, { bevel: l * 0.015 });
  for (const s of [-1, 1]) {
    b.box([0, 0, s * l * 0.36], [l * 0.24, l * 0.07, l * 0.1], S.chrome, { bevel: l * 0.02 });
    for (const x of [-1, 1]) b.box([x * l * 0.09, 0, s * l * 0.45], [l * 0.07, l * 0.07, l * 0.12], S.chrome, { bevel: l * 0.015 });
  }
}

/** Beach ball in stripes. */
export function beachBall(b: PartBuilder, r: number, stripe: Surf): void {
  const n = 12;
  const rows = steps(0, Math.PI, Math.PI / 6).map((a) => Array.from({ length: n + 1 }, (_, i): V3 => {
    const t = (i / n) * Math.PI * 2;
    return [Math.sin(a) * Math.cos(t) * r, Math.cos(a) * r, Math.sin(a) * Math.sin(t) * r];
  }));
  b.grid(rows, (_i, j) => (j % 4 < 2 ? stripe : surf(0xf6f1e2, 0.5)), { out: [0, 0, 0] });
}

/** Bath duck, `r` high at the head. Faces -Z. */
export function duck(b: PartBuilder, h: number): void {
  const yellow = surf(0xffd21f, 0.35);
  const orange = surf(0xf2761b, 0.4);
  const blob = (at: V3, r: V3, n: number, rows: number): void => {
    const pts = steps(0, Math.PI, Math.PI / rows).map((a) => Array.from({ length: n + 1 }, (_, i): V3 => {
      const t = (i / n) * Math.PI * 2;
      return [at[0] + Math.sin(a) * Math.cos(t) * r[0], at[1] + Math.cos(a) * r[1], at[2] + Math.sin(a) * Math.sin(t) * r[2]];
    }));
    b.grid(pts, yellow, { out: at });
  };
  blob([0, h * 0.27, h * 0.04], [h * 0.36, h * 0.27, h * 0.46], 8, 5);
  blob([0, h * 0.75, -h * 0.2], [h * 0.25, h * 0.25, h * 0.25], 7, 5);
  b.box([0, h * 0.7, -h * 0.47], [h * 0.24, h * 0.09, h * 0.18], orange, { bevel: h * 0.03 });
  b.quad([-h * 0.16, h * 0.42, h * 0.4], [h * 0.16, h * 0.42, h * 0.4], [h * 0.05, h * 0.62, h * 0.66], [-h * 0.05, h * 0.62, h * 0.66], yellow, { dir: [0, 1, 0.3] });
  b.quad([-h * 0.16, h * 0.42, h * 0.4], [h * 0.16, h * 0.42, h * 0.4], [h * 0.05, h * 0.62, h * 0.66], [-h * 0.05, h * 0.62, h * 0.66], yellow, { dir: [0, -1, 0.3] });
  for (const x of [-1, 1]) b.box([x * h * 0.15, h * 0.82, -h * 0.39], [h * 0.07, h * 0.1, h * 0.05], S.black, { bevel: h * 0.015 });
}

/** Football, `r` big: white with dark patches. */
export function football(b: PartBuilder, r: number): void {
  const [white, dark] = [surf(0xf2f0ea, 0.5), surf(0x23262b, 0.5)];
  const n = 10;
  const rows = steps(0, Math.PI, Math.PI / 6).map((a) => Array.from({ length: n + 1 }, (_, i): V3 => {
    const t = ((i + 0.5) / n) * Math.PI * 2;
    return [Math.sin(a) * Math.cos(t) * r, Math.cos(a) * r, Math.sin(a) * Math.sin(t) * r];
  }));
  b.grid(rows, (i, j) => (i === 0 || i === 5 || ((i === 2 && j % 2 === 0) || (i === 3 && j % 2 === 1)) && j % 5 < 2 ? dark : white), { out: [0, 0, 0] });
}

/** Strokes on a grid two wide and four high. */
const STROKES: Readonly<Record<string, readonly (readonly number[])[]>> = {
  A: [[0, 0, 0, 3, 1, 4, 2, 3, 2, 0], [0, 1.7, 2, 1.7]],
  B: [[0, 0, 0, 4, 1.7, 4, 1.7, 2.1, 0, 2.1], [1.7, 2.1, 2, 1.8, 2, 0, 0, 0]],
  C: [[2, 4, 0, 4, 0, 0, 2, 0]],
  D: [[0, 0, 0, 4, 1.4, 4, 2, 3.2, 2, 0.8, 1.4, 0, 0, 0]],
  E: [[2, 4, 0, 4, 0, 0, 2, 0], [0, 2, 1.6, 2]],
  F: [[2, 4, 0, 4, 0, 0], [0, 2, 1.6, 2]],
  G: [[2, 4, 0, 4, 0, 0, 2, 0, 2, 2, 1.1, 2]],
  H: [[0, 0, 0, 4], [2, 0, 2, 4], [0, 2, 2, 2]],
  I: [[1, 0, 1, 4]],
  K: [[0, 0, 0, 4], [2, 4, 0, 2, 2, 0]],
  L: [[0, 4, 0, 0, 2, 0]],
  M: [[0, 0, 0, 4, 1, 2, 2, 4, 2, 0]],
  N: [[0, 0, 0, 4, 2, 0, 2, 4]],
  O: [[0, 0, 0, 4, 2, 4, 2, 0, 0, 0]],
  P: [[0, 0, 0, 4, 2, 4, 2, 2, 0, 2]],
  R: [[0, 0, 0, 4, 2, 4, 2, 2, 0, 2], [0.9, 2, 2, 0]],
  S: [[2, 4, 0, 4, 0, 2, 2, 2, 2, 0, 0, 0]],
  T: [[0, 4, 2, 4], [1, 4, 1, 0]],
  U: [[0, 4, 0, 0, 2, 0, 2, 4]],
  V: [[0, 4, 1, 0, 2, 4]],
  W: [[0, 4, 0.4, 0, 1, 2.4, 1.6, 0, 2, 4]],
  Y: [[0, 4, 1, 2, 2, 4], [1, 2, 1, 0]],
  Z: [[0, 4, 2, 4, 0, 0, 2, 0]],
  '1': [[0.3, 3.2, 1, 4, 1, 0]],
  '3': [[0, 4, 2, 4, 2, 0, 0, 0], [0.5, 2, 2, 2]],
  '6': [[2, 4, 0, 4, 0, 0, 2, 0, 2, 2, 0, 2]],
};

/** Block capitals in the XY plane, centred, facing +Z, for faces that a livery cannot reach. */
export function letters(b: PartBuilder, text: string, h: number, s: Surf, bold = 0.17): void {
  const cell = h / 4;
  const pitch = cell * 3.1;
  const w = (h * bold) / 2;
  [...text].forEach((ch, i) => {
    const x0 = (i - (text.length - 1) / 2) * pitch - cell;
    for (const line of STROKES[ch] ?? []) {
      for (let k = 0; k + 3 < line.length; k += 2) {
        const [ax, ay, bx, by] = [x0 + line[k]! * cell, line[k + 1]! * cell - h / 2, x0 + line[k + 2]! * cell, line[k + 3]! * cell - h / 2];
        const l = Math.hypot(bx - ax, by - ay);
        const [dx, dy] = [((bx - ax) / l) * w, ((by - ay) / l) * w];
        b.quad([ax - dx - dy, ay - dy + dx, 0], [bx + dx - dy, by + dy + dx, 0], [bx + dx + dy, by + dy - dx, 0], [ax - dx + dy, ay - dy - dx, 0], s, { dir: [0, 0, 1] });
      }
    }
  });
}
