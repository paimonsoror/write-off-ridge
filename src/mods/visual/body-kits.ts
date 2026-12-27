import { clamp, lerp, smoothstep, steps } from '../../vehicles/mesh/geo.ts';
import type { V3 } from '../../vehicles/mesh/geo.ts';
import { addRoundLamp } from '../../vehicles/mesh/kit.ts';
import type { PartBuilder } from '../../vehicles/mesh/part-builder.ts';
import { S, surf } from '../../vehicles/mesh/surfaces.ts';
import { bend, loft, plate } from './bench.ts';
import type { Bench, Box } from './bench.ts';

const ARMOR = surf(0x2a2d31, 0.5, 0.55, 0.2);

/** Nose outline at height y, from dead ahead round to the side at z = `back`, smoothed over any gaps. */
function noseLine(k: Bench, y: number, back: number, half: number): V3[] {
  const pts: V3[] = [];
  let last: V3 = [0, y, k.fit.nose.z];
  for (const a of [0, 6, 12, 18, 24, 30, 36, 41, 46, 52, 60, 70, 80, 90]) {
    const p = k.skin.around(y, back, (a * Math.PI) / 180) ?? k.skin.around(y + 0.05, back, (a * Math.PI) / 180);
    // A ray through a grille or past a tow hook jumps inward; keep to the outer shape.
    const isIn = p !== null && p[0] < last[0] - 0.02;
    const q: V3 = p && !isIn ? [clamp(p[0], 0, half), y, p[2]] : [Math.max(last[0], Math.min(half, last[0] + 0.01)), y, last[2] + 0.05];
    pts.push(q);
    last = q;
  }
  return pts;
}

export function splitter(b: PartBuilder, k: Bench, box: Box): void {
  const { nose } = k.fit;
  const chin = box.y0;
  const top = nose.frame?.hem ?? nose.y + 0.05;
  const back = box.z1;
  const line = noseLine(k, nose.y + 0.03, back, box.x1 - 0.035);
  const n = line.length;
  // Outward direction in plan at each point.
  const outward = line.map((_, i): V3 => {
    const [p, q] = [line[Math.max(0, i - 1)]!, line[Math.min(n - 1, i + 1)]!];
    const [dx, dz] = [q[0] - p[0], q[2] - p[2]];
    const l = Math.hypot(dx, dz) || 1;
    return i === 0 ? [0, 0, -1] : [dz / l, 0, -dx / l];
  });
  const shift = (i: number, d: number, y: number): V3 => {
    const [p, o] = [line[i]!, outward[i]!];
    return [clamp(p[0] + o[0] * d, 0, box.x1), y, clamp(p[2] + o[2] * d, box.z0, back)];
  };
  const reach = (i: number): number => lerp(0.142, 0.045, smoothstep(0.55, 1, i / (n - 1)));
  const T = 0.018;
  b.mirrored(() => {
    const rows = line.map((p, i) => ({
      ring: [
        // Over open tubework the dam is boxed in back to the sheet metal.
        shift(i, nose.frame ? -0.1 : -0.02, top),
        shift(i, 0.008, top - 0.008),
        shift(i, 0.012, chin + T + 0.018),
        shift(i, 0.022, chin + T),
        shift(i, reach(i), chin + T),
        shift(i, reach(i) + 0.004, chin + T / 2),
        shift(i, reach(i), chin),
        [p[0] * 0.96, chin, lerp(p[2], back, 0.6)] as V3,
      ],
      core: [p[0] * 0.8, chin + T * 0.4, lerp(p[2], back, 0.3)] as V3,
    }));
    loft(b, rows, (j) => (j < 2 ? k.paint : j === 2 ? k.paint : S.carbon));
    // Belly panel closes the back half.
    const belly = rows.map((r) => r.ring[7]!);
    for (let i = 0; i + 1 < n; i++) b.tri(belly[i]!, belly[i + 1]!, [0, chin, back], S.under, { dir: [0, -1, 0] });
    b.casts = false;
    // Rods from the lip up to the bumper, where there is one behind it.
    const rod = Math.max(1, line.findIndex((p) => p[0] > nose.half * 0.45));
    const eye = shift(rod, reach(rod) * 0.7, chin + T);
    const face = k.skin.front(eye[0], nose.y + 0.085);
    if (face !== null && face > eye[2]) b.tube([eye, [eye[0], nose.y + 0.085, face - 0.002]], 0.006, S.steel, 5);
    b.casts = true;
  });
}

/** Side skirt for the right-hand sill; the caller mirrors it for the left. */
export function skirt(b: PartBuilder, k: Bench, box: Box): void {
  const { sill } = k.fit;
  const [z0, z1] = [box.z0 + 0.004, box.z1 - 0.004];
  const top = sill.y + 0.075;
  const rows = steps(z0, z1, 0.16).map((z) => {
    const t = (z - z0) / (z1 - z0);
    const wall = clamp(k.skin.side(z, top) ?? sill.x, box.x0 + 0.012, box.x1 - 0.02);
    // Waisted in the middle, kicked out ahead of the rear wheel.
    const out = lerp(sill.x + 0.028, box.x1 - 0.006, Math.max(smoothstep(0.55, 1, t), 1 - smoothstep(0, 0.2, t)));
    const lift = 0.012 * smoothstep(0.7, 1, t);
    const ring: V3[] = [
      [wall - 0.012, top + lift, z],
      [Math.max(wall + 0.006, out - 0.03), top - 0.012 + lift, z],
      [out - 0.006, sill.y + 0.012, z],
      [out - 0.012, box.y0 + 0.024, z],
      [out + 0.005, box.y0 + 0.016, z],
      [out + 0.005, box.y0 + 0.002, z],
      [box.x0 + 0.01, box.y0 + 0.002, z],
    ];
    return { ring, core: [sill.x - 0.03, (top + box.y0) / 2, z] as V3 };
  });
  loft(b, rows, (j) => (j < 3 ? k.paint : S.satin));
  b.fan(rows[0]!.ring, k.paint, { dir: [0, 0, -1] });
  b.fan(rows[rows.length - 1]!.ring, k.paint, { dir: [0, 0, 1] });
  b.casts = false;
  // Winglet at the trailing end.
  b.box([box.x1 - 0.022, sill.y + 0.012, z1 - 0.1], [0.036, 0.008, 0.16], S.carbon, { bevel: 0.002, rx: 0.12 });
  b.casts = true;
}

export function diffuser(b: PartBuilder, k: Bench, box: Box): void {
  const { tail } = k.fit;
  const half = box.x1;
  const z0 = box.z0;
  const z1 = box.z1;
  const roof = tail.y + 0.004;
  // The tunnel floor climbs from the keel to the bumper's lower edge.
  const climb = (z: number): number => lerp(box.y0 + 0.03, roof, smoothstep(0, 1, (z - z0) / (z1 - 0.05 - z0)));
  const zs = steps(z0, z1 - 0.01, 0.1);
  b.mirrored(() => {
    const upper = zs.map((z): V3[] => [[0, climb(z) + 0.012, z], [half, climb(z) + 0.012, z]]);
    const lower = zs.map((z): V3[] => [[0, climb(z), z], [half, climb(z), z]]);
    b.grid(lower, S.satin, { dir: [0, -1, 0] });
    b.grid(upper, S.satin, { dir: [0, 1, 0] });
    const [a, c] = [lower[lower.length - 1]!, upper[upper.length - 1]!];
    b.quad(a[0]!, a[1]!, c[1]!, c[0]!, S.satin, { dir: [0, 0, 1] });
    const fin = (x: number, s = S.carbon, drop = 0.03): void => {
      const rear = z1 - 0.004;
      const pts: V3[] = [[x, climb(z0 + 0.08), z0 + 0.08], [x, climb(rear) + 0.004, rear - 0.01], [x, box.y0 + drop, rear - 0.045], [x, box.y0 + drop * 0.3, z0 + 0.34]];
      for (const side of [-1, 1]) b.fan(pts.map((p): V3 => [p[0] + side * 0.005, p[1], p[2]]), s, { dir: [side, 0, 0] });
      for (let i = 1; i < 4; i++) {
        const [p, q] = [pts[i]!, pts[(i + 1) % 4]!];
        b.quad([p[0] - 0.005, p[1], p[2]], [p[0] + 0.005, p[1], p[2]], [q[0] + 0.005, q[1], q[2]], [q[0] - 0.005, q[1], q[2]], s, { dir: [0, -1, 0.4] });
      }
    };
    for (const f of [0.17, 0.5, 0.8]) fin(half * f);
    fin(half - 0.006, k.paint, 0.045);
  });
}

/** Bolted-on arch extension for the right-hand side. */
/** One sheet bent over both axles of a bogie, on two brackets. */
function mudguard(b: PartBuilder, k: Bench, box: Box, a: { z: number; y: number; r: number }, apart: number): void {
  const r = a.r + 0.05;
  const over: [number, number][] = [
    ...steps(0.05, Math.PI / 2, 0.24).map((t): [number, number] => [a.z - apart - Math.cos(t) * r, a.y + Math.sin(t) * r]),
    ...steps(Math.PI / 2, Math.PI - 0.05, 0.24).map((t): [number, number] => [a.z + apart - Math.cos(t) * r, a.y + Math.sin(t) * r]),
  ];
  const middle: V3 = [(box.x0 + box.x1) / 2, a.y, a.z];
  const [inner, outer] = [box.x0 + 0.01, box.x1 - 0.01];
  const sheet = (y: number): V3[][] => over.map(([z, h]) => [[inner, h + y, z], [outer, h + y, z]]);
  b.grid(sheet(0), k.paint, { out: middle });
  b.grid(sheet(-0.012), S.black, { in: middle });
  // Rolled edges, and arms back to the chassis rail.
  for (const x of [inner, outer]) b.tube(over.map(([z, h]): V3 => [x, h, z]), 0.014, S.chrome, 5);
  for (const z of [a.z - apart, a.z + apart]) b.tube([[inner + 0.02, a.y + r - 0.03, z], [inner - 0.02, a.y + r - 0.12, z]], 0.016, S.darkSteel, 5);
}

export function flare(b: PartBuilder, k: Bench, box: Box, isFront: boolean): void {
  const a = isFront ? k.fit.front : k.fit.rear;
  if (a.bogie) return mudguard(b, k, box, a, a.bogie);
  const out = box.x1;
  // A factory flare stands off the wing, so the skin to land on is further in.
  const inset = a.isFlared ? 0.19 : 0.075;
  // Each leg stops at the bodywork's own lower edge on that side of the wheel.
  const { nose, sill, tail } = k.fit;
  const leg = (y: number): number => Math.asin(clamp((Math.max(y, box.y0) - a.y) / a.r, -0.5, 0.9));
  const foot = leg(sill.y + (a.isFlared ? 0.13 : 0.03));
  const [t0, t1] = isFront ? [leg(nose.frame?.hem ?? nose.y + 0.03), Math.PI - foot] : [foot, Math.PI - leg(tail.y + 0.02)];
  const rows = steps(t0, t1, 0.19).map((t) => {
    const [cz, cy] = [Math.cos(t), Math.sin(t)];
    const at = (r: number, x: number): V3 => [x, a.y + cy * r, a.z - cz * r];
    // Low wings have no room for a full-width flare: shrink until its edge lands on the skin.
    let r1 = a.r + 0.12;
    let wall: number | null = null;
    for (; r1 > a.r + 0.03; r1 -= 0.012) {
      const edge = at(r1 + 0.012, 0);
      wall = k.skin.side(edge[2], edge[1]);
      if (wall !== null && wall > a.x - inset - 0.035) break;
      wall = null;
    }
    const w = clamp(wall ?? a.x - 0.04, a.x - inset, a.x);
    // Ends taper back into the bodywork.
    const f = smoothstep(-0.1, 0.55, Math.sin(((t - t0) / (t1 - t0)) * Math.PI));
    const tip = lerp(a.x + (a.isFlared ? 0.05 : 0.02), out, f);
    // Where the arch nearly reaches the top of the wing, the flare folds over onto it instead.
    const fold = a.x - 0.11;
    const crown = wall === null ? k.skin.top(fold, at(r1, 0)[2]) : null;
    const root: [V3, V3] = crown === null
      ? [at(r1, w - 0.004), at(r1 - 0.006, w + 0.007)]
      : [[fold, crown - 0.004, at(r1, 0)[2]], [fold + 0.012, crown + 0.006, at(r1, 0)[2]]];
    const ring: V3[] = [
      ...root,
      at(lerp(r1, a.r, 0.55), lerp(w, tip, 0.72)),
      at(a.r + 0.022, tip - 0.003),
      at(a.r + 0.006, tip - 0.001),
      at(a.r + 0.002, tip - 0.008),
      at(a.r + 0.002, a.x - 0.06),
    ];
    return { ring, core: at(a.r + 0.04, w - 0.05) };
  });
  loft(b, rows, (j) => (j < 4 ? k.paint : S.black));
  b.fan(rows[0]!.ring, k.paint, { dir: [0, -1, 0] });
  b.fan(rows[rows.length - 1]!.ring, k.paint, { dir: [0, -1, 0] });
  b.casts = false;
  for (let i = 1; i + 1 < rows.length; i += 2) {
    const [p, q] = [rows[i]!.ring[1]!, rows[i]!.ring[2]!];
    const at: V3 = [lerp(p[0], q[0], 0.25) + 0.003, lerp(p[1], q[1], 0.25), lerp(p[2], q[2], 0.25)];
    b.box(at, [0.012, 0.018, 0.018], S.steel, { bevel: 0.004 });
  }
  b.casts = true;
}

export function bullBar(b: PartBuilder, k: Bench, box: Box): void {
  const r = 0.026;
  const face = box.z0 + r;
  const [lo, hi] = [box.y0 + r, box.y1 - r];
  const half = box.x1 - r;
  const mid = lerp(lo, hi, 0.45);
  const inner = half * 0.52;
  b.mirrored(() => {
    // Centre hoop, wing loops swept round the corners, cross bars.
    b.tube(bend([[0, hi, face], [inner, hi, face], [inner + 0.03, lo + 0.05, face], [inner * 0.8, lo, face + 0.01], [0, lo, face + 0.01]], 0.09), r, ARMOR, 8);
    b.tube(bend([[inner, hi - 0.06, face], [half, lerp(mid, hi, 0.45), face + 0.12], [half, lerp(lo, mid, 0.4), face + 0.12], [inner, lo + 0.05, face]], 0.07), r * 0.8, ARMOR, 7);
    b.tube([[0, mid, face], [inner, mid, face]], r * 0.75, ARMOR, 7);
    // Brackets back to the chassis rails.
    const root = box.z1 - 0.01;
    plate(b, [[inner * 0.75, lo - 0.015, face], [inner * 0.75, lo - 0.015, root]], [[inner * 0.75, mid, face], [inner * 0.75, lo + 0.09, root]], 0.012, ARMOR);
    b.casts = false;
    const lamp = Math.min(0.062, (hi - mid) * 0.36);
    if (!k.fit.nose.frame?.hasBar) addRoundLamp(b, [inner * 0.5, lerp(mid, hi, 0.5), face - 0.004], lamp, S.auxR, false, S.black, true);
    b.casts = true;
  });
}

export function skidPlate(b: PartBuilder, k: Bench, box: Box): void {
  const { front } = k.fit;
  const belly = box.y0;
  const knee = Math.min(box.z0 + 0.3, front.z - 0.1);
  const T = 0.01;
  const wide = box.x1;
  const nose = wide * 0.86;
  b.mirrored(() => {
    const rows: [number, number, number][] = [[box.z0, box.y1 - T, nose], [knee, belly, wide], [box.z1, belly, wide]];
    b.grid(rows.map(([z, y, x]): V3[] => [[0, y, z], [x, y, z]]), S.steel, { dir: [0, -1, -0.2] });
    b.grid(rows.map(([z, y, x]): V3[] => [[0, y + T, z], [x, y + T, z]]), S.darkSteel, { dir: [0, 1, 0.2] });
    b.grid(rows.map(([z, y, x]): V3[] => [[x, y, z], [x, y + T, z]]), S.steel, { dir: [1, 0, 0] });
    const [z, y] = rows[0]!;
    b.quad([0, y, z], [nose, y, z], [nose, y + T, z], [0, y + T, z], S.steel, { dir: [0, 0, -1] });
    b.casts = false;
    // Pressed ribs and the bolts through them.
    const slope = Math.atan2(rows[0]![1] - belly, knee - box.z0);
    const len = Math.hypot(rows[0]![1] - belly, knee - box.z0);
    for (const x of [0.12, 0.28]) {
      b.box([x, (rows[0]![1] + belly) / 2 - 0.002, (box.z0 + knee) / 2], [0.05, 0.012, len * 0.75], S.darkSteel, { bevel: 0.004, rx: slope });
      b.box([x, belly + 0.001, (knee + box.z1) / 2], [0.05, 0.002, (box.z1 - knee) * 0.8], S.darkSteel);
    }
    // Hangers up to the rails, wherever those are on something with its sills up in the air.
    const rail = k.fit.sill.y - belly > 0.2 ? belly + 0.01 : k.fit.sill.y;
    for (const zz of [knee + 0.05, box.z1 - 0.06]) b.box([wide - 0.05, (belly + rail) / 2 + 0.03, zz], [0.03, Math.abs(rail - belly) + 0.06, 0.05], ARMOR);
    b.casts = true;
  });
}

/** Tube step for the right-hand sill. */
export function rockSlider(b: PartBuilder, k: Bench, box: Box): void {
  const { sill } = k.fit;
  const r = 0.034;
  const y = box.y0 + r + 0.004;
  const x = box.x1 - r;
  b.tube(bend([[sill.x - 0.05, y + 0.014, box.z0 + r], [x, y, box.z0 + 0.13], [x, y, box.z1 - 0.13], [sill.x - 0.05, y + 0.014, box.z1 - r]], 0.1), r, ARMOR, 8);
  b.box([lerp(sill.x, x, 0.35), y + r * 0.75, (box.z0 + box.z1) / 2], [x - sill.x, 0.008, (box.z1 - box.z0) * 0.72], S.darkSteel, { bevel: 0.002 });
  b.casts = false;
  const n = 4;
  for (let i = 0; i < n; i++) {
    const z = lerp(box.z0 + 0.2, box.z1 - 0.2, i / (n - 1));
    b.tube([[box.x0 + 0.01, y + 0.02, z], [x, y, z]], r * 0.7, ARMOR, 6);
    // Grip dimples in the step.
    b.box([lerp(sill.x, x, 0.45), y + r * 0.75 + 0.006, z + 0.06], [0.04, 0.006, 0.08], S.steel, { bevel: 0.002 });
  }
  b.casts = true;
}
