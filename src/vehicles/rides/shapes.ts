import { add, cross, lerp, normalize, scale, sub } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { place } from '../mesh/part-builder.ts';
import type { PartBuilder } from '../mesh/part-builder.ts';
import { S } from '../mesh/surfaces.ts';
import type { Surf } from '../mesh/surfaces.ts';

/** Shapes that bikes and riders are made of. */

export type P2 = readonly [number, number];
type Finish = Surf | ((row: number, column: number) => Surf | null);

/** One slice of a body: the right-hand outline from top centre to bottom centre, as [x, y]. */
export interface Station {
  z: number;
  /** Extra z per point, for noses that rake back. */
  dz?: readonly number[];
  pts: readonly P2[];
}

/** Bodywork through a row of slices, front to back, closed at both ends. */
export function shell(b: PartBuilder, stations: readonly Station[], s: Finish, isClosed = true): void {
  const rows = stations.map((t) => t.pts.map(([x, y], i): V3 => [x, y, t.z + (t.dz?.[i] ?? 0)]));
  b.mirrored(() => {
    rows.slice(1).forEach((row, i) => {
      const before = rows[i]!;
      for (let j = 0; j + 1 < row.length; j++) {
        const f = typeof s === 'function' ? s(i, j) : s;
        if (!f) continue;
        const quad = [before[j]!, before[j + 1]!, row[j + 1]!, row[j]!] as const;
        const mid = middle([...before, ...row]);
        b.quad(...quad, f, { out: [0, mid[1], (before[j]![2] + row[j]![2]) / 2] });
      }
    });
    if (!isClosed) return;
    for (const [row, dir, i] of [[rows[0]!, -1, 0], [rows[rows.length - 1]!, 1, rows.length - 2]] as const) {
      const hub: V3 = [0, (row[0]![1] + row[row.length - 1]![1]) / 2, (row[0]![2] + row[row.length - 1]![2]) / 2];
      for (let j = 0; j + 1 < row.length; j++) {
        const f = typeof s === 'function' ? s(i, j) : s;
        if (f) b.tri(hub, row[j]!, row[j + 1]!, f, { dir: [0, 0, dir] });
      }
    }
  });
}

function middle(points: readonly V3[]): V3 {
  return scale(points.reduce((a, p) => add(a, p), [0, 0, 0] as V3), 1 / points.length);
}

/** A flat plate seen from the side: `outline` is [z, y] around its edge, `x0`..`x1` its thickness. */
export function plate(b: PartBuilder, outline: readonly P2[], x0: number, x1: number, s: Surf, rim: Surf = s): void {
  const at = (x: number, [z, y]: P2): V3 => [x, y, z];
  const mid = middle(outline.map((p) => at((x0 + x1) / 2, p)));
  for (const [x, dir] of [[x0, x0 < x1 ? -1 : 1], [x1, x0 < x1 ? 1 : -1]] as const) {
    const hub = at(x, [mid[2], mid[1]]);
    outline.forEach((p, i) => b.tri(hub, at(x, p), at(x, outline[(i + 1) % outline.length]!), s, { dir: [dir, 0, 0] }));
  }
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length]!;
    b.quad(at(x0, p), at(x0, q), at(x1, q), at(x1, p), rim, { out: mid });
  });
}

/** Mudguard over a wheel: angles in degrees from straight ahead (-Z), climbing over the top. */
export function mudguard(
  b: PartBuilder,
  hub: P2,
  radius: number,
  half: number,
  from: number,
  to: number,
  s: Surf,
  opt: { lip?: number; crown?: number; steps?: number; flare?: number } = {},
): void {
  const { lip = 0.035, crown = 0.015, steps = 7, flare = 0 } = opt;
  const [hz, hy] = hub;
  const rows: V3[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = (lerp(from, to, t) * Math.PI) / 180;
    const r = radius + flare * Math.max(0, t * 2 - 1) ** 2;
    const at = (x: number, rr: number): V3 => [x, hy + Math.sin(a) * rr, hz - Math.cos(a) * rr];
    rows.push([at(-half, r - lip), at(-half, r), at(-half * 0.6, r + crown * 0.8), at(0, r + crown), at(half * 0.6, r + crown * 0.8), at(half, r), at(half, r - lip)]);
  }
  const lining = b.lining;
  b.lining = lining ?? S.under;
  b.grid(rows, s, { out: [0, hy, hz] });
  b.lining = lining;
}

/** Turned part between two points: `profile` is [share of the way, radius]. */
export function turned(b: PartBuilder, from: V3, to: V3, profile: readonly P2[], s: Finish, sides = 8): void {
  const axis = sub(to, from);
  const t = normalize(axis);
  const u = normalize(cross(Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], t));
  const v = cross(t, u);
  const rings = profile.map(([k, r]) =>
    Array.from({ length: sides + 1 }, (_, i): V3 => {
      const a = (i / sides) * Math.PI * 2;
      return add(add(from, scale(axis, k)), add(scale(u, Math.cos(a) * r), scale(v, Math.sin(a) * r)));
    }),
  );
  for (let i = 0; i + 1 < rings.length; i++) {
    const [k0, r0] = profile[i]!;
    const [k1, r1] = profile[i + 1]!;
    const f = typeof s === 'function' ? s(i, 0) : s;
    if (!f) continue;
    // Faces that step in or out along the axis look along it.
    const rise = (k1 - k0) * Math.hypot(...axis);
    for (let j = 0; j < sides; j++) {
      const a = ((j + 0.5) / sides) * Math.PI * 2;
      const radial = add(scale(u, Math.cos(a) * rise), scale(v, Math.sin(a) * rise));
      b.quad(rings[i]![j]!, rings[i]![j + 1]!, rings[i + 1]![j + 1]!, rings[i + 1]![j]!, f, { dir: add(radial, scale(t, r0 - r1)) });
    }
  }
}

/** Smooth ball or egg, or part of one where the finish is null. `push` swells it by bearing and elevation. */
export function egg(b: PartBuilder, at: V3, r: V3, s: Finish, columns: number | readonly number[] = 12, rows: number | readonly number[] = 8, push: (bearing: number, elevation: number) => number = () => 1): void {
  // Columns are bearings in degrees, 0 = straight ahead (-Z), clockwise from above; rows are elevations.
  const across = typeof columns === 'number' ? Array.from({ length: columns + 1 }, (_, i) => (i / columns) * 360) : columns;
  const up = typeof rows === 'number' ? Array.from({ length: rows + 1 }, (_, i) => 90 - (i / rows) * 180) : rows;
  const points = up.map((e) =>
    across.map((c): V3 => {
      const [a, h] = [(c * Math.PI) / 180, (e * Math.PI) / 180];
      const k = push(c, e);
      return [at[0] + Math.sin(a) * Math.cos(h) * r[0] * k, at[1] + Math.sin(h) * r[1] * k, at[2] - Math.cos(a) * Math.cos(h) * r[2] * k];
    }),
  );
  b.grid(points, s, { out: at });
}

/** Limb or trunk: level rings stacked up Y. Each is [y, half width, depth ahead, depth behind, centre x, centre z]. */
export type Ring = readonly [y: number, rx: number, ahead: number, behind: number, x?: number, z?: number];

export function stack(b: PartBuilder, rings: readonly Ring[], s: Finish, sides = 12, square = 0): void {
  const rows = rings.map(([y, rx, ahead, behind, x = 0, z = 0]) =>
    Array.from({ length: sides + 1 }, (_, i): V3 => {
      const a = ((i % sides) / sides) * Math.PI * 2;
      const [c, d] = [Math.sin(a), Math.cos(a)];
      const k = 1 + square * (Math.abs(c * d) * 2) ** 2 * 0.35;
      return [x + c * rx * k, y, z - (d > 0 ? d * ahead : d * behind) * k];
    }),
  );
  for (let i = 0; i + 1 < rows.length; i++) {
    const [p, q] = [rings[i]!, rings[i + 1]!];
    const mid: V3 = [((p[4] ?? 0) + (q[4] ?? 0)) / 2, (p[0] + q[0]) / 2, ((p[5] ?? 0) + (q[5] ?? 0)) / 2];
    for (let k = 0; k < sides; k++) {
      const f = typeof s === 'function' ? s(i, k) : s;
      if (f) b.quad(rows[i]![k]!, rows[i]![k + 1]!, rows[i + 1]![k + 1]!, rows[i + 1]![k]!, f, { out: mid });
    }
  }
  const ends: [V3[], number, number][] = [[rows[0]!, Math.sign(rings[0]![0] - rings[1]![0]), 0], [rows[rows.length - 1]!, Math.sign(rings[rings.length - 1]![0] - rings[0]![0]), rows.length - 2]];
  for (const [row, dir, i] of ends) {
    const hub = middle(row.slice(0, sides));
    for (let k = 0; k < sides; k++) {
      const f = typeof s === 'function' ? s(i, k) : s;
      if (f) b.tri(hub, row[k]!, row[k + 1]!, f, { dir: [0, dir, 0] });
    }
  }
}

/** Coil spring with its damper, from the origin up Y to `length`. */
export function coil(b: PartBuilder, length: number, radius: number, turns: number, s: Surf): void {
  turned(b, [0, 0, 0], [0, length, 0], [[0, radius * 0.75], [0.45, radius * 0.75], [0.46, radius * 0.4], [1, radius * 0.4]], S.darkSteel, 6);
  const n = turns * 7;
  const path = Array.from({ length: n + 1 }, (_, i): V3 => {
    const a = (i / 7) * Math.PI * 2;
    return [Math.cos(a) * radius, length * lerp(0.12, 0.92, i / n), Math.sin(a) * radius];
  });
  b.tube(path, radius * 0.24, s, 4);
  for (const y of [0.09, 0.95]) turned(b, [0, length * y - 0.006, 0], [0, length * y + 0.006, 0], [[0, 0], [0, radius * 1.25], [1, radius * 1.25], [1, 0]], S.steel, 8);
}

/** Moves a shape built along Y so that it runs from one point to another. */
export function along(b: PartBuilder, from: V3, to: V3, fn: (length: number) => void): void {
  const d = sub(to, from);
  const l = Math.hypot(...d);
  const y = scale(d, 1 / l);
  const x = normalize(cross(y, Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const z = cross(x, y);
  b.within((p) => add(from, add(scale(x, p[0]), add(scale(y, p[1]), scale(z, p[2])))), () => fn(l));
}

export { place };
