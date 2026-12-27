import { add, cross, dot, length, normalize, scale, sub } from './geo.ts';
import type { V3 } from './geo.ts';
import { mirrorLight } from './surfaces.ts';
import type { Surf } from './surfaces.ts';
import { Color } from 'three';

/** Which way faces should look, so callers never have to think about winding. */
export type Facing = { out: V3 } | { in: V3 } | { dir: V3 } | null;
export type Transform = (p: V3) => V3;
type UV = readonly [number, number];

/** Finished geometry as plain arrays. Cached per model; views copy what they deform. */
export interface PartData {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  surf: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
  /** Leading indices that are worth drawing into the shadow map. */
  shadowCount: number;
  /** Leading indices left without the factory tailpipes, which run from here to `coreCount`. */
  pipesFrom: number;
  /** Leading indices left when the stand-in interior is not wanted. */
  coreCount: number;
  /** Vertices sharing a value share a smoothed normal, even where colours split them. */
  normalGroup: Uint32Array;
  groupCount: number;
}

/** Rigid placement: rotate about X, then Y, then Z, then move. */
export function place(at: V3, rx = 0, ry = 0, rz = 0): Transform {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  return (p) => {
    const y1 = p[1] * cx - p[2] * sx;
    const z1 = p[1] * sx + p[2] * cx;
    const x2 = p[0] * cy + z1 * sy;
    const z2 = -p[0] * sy + z1 * cy;
    return [x2 * cz - y1 * sz + at[0], x2 * sz + y1 * cz + at[1], z2 + at[2]];
  };
}

const CREASE_COS = Math.cos((47 * Math.PI) / 180);

/** Numbers rows of `width` whole numbers by first appearance; equal rows get the same number. */
function numberEqual(rows: Int32Array, width: number): { ids: Uint32Array; firsts: Uint32Array; count: number } {
  const n = rows.length / width;
  const mask = (1 << (32 - Math.clz32(n * 2))) - 1;
  // One more than the row's number, so that zero means free.
  const slots = new Int32Array(mask + 1);
  const ids = new Uint32Array(n);
  const firsts = new Uint32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    let h = 0;
    for (let k = 0; k < width; k++) h = Math.imul(h ^ rows[i * width + k]!, 0x9e3779b1) ^ (h >>> 15);
    h = (h ^ (h >>> 13)) & mask;
    for (; ; h = (h + 1) & mask) {
      const held = slots[h]! - 1;
      if (held < 0) {
        firsts[count] = i;
        ids[i] = count++;
        slots[h] = count;
        break;
      }
      const f = firsts[held]! * width;
      let k = 0;
      while (k < width && rows[f + k] === rows[i * width + k]) k++;
      if (k === width) {
        ids[i] = held;
        break;
      }
    }
  }
  return { ids, firsts, count };
}

export class PartBuilder {
  /** While set, every triangle is also emitted mirrored in X into this builder. */
  twin: PartBuilder | null = null;
  /** Faces only smooth together inside the same group. */
  smooth = 0;
  /** While set, faces also get a reverse side in this finish, for sheet panels that can fly off. */
  lining: Surf | null = null;
  /** Clear while adding trim, interior and other faces whose shadow nobody would miss. */
  casts = true;
  /** Set while adding the stand-in interior, which the driver's own view replaces. */
  isStandIn = false;
  /** Set while adding factory tailpipes, which make way for a fitted exhaust. */
  isTailpipe = false;
  /** While set, replaces the light channel of every face: the moving part it belongs to in a cockpit. */
  tag: number | null = null;
  mapMirrored: (light: number) => number = mirrorLight;
  private readonly corners: number[] = [];
  private readonly uvs: number[] = [];
  private readonly triSurf: number[] = [];
  private readonly triSmooth: number[] = [];
  /** Draw order: 0 casts shadows, 1 does not, 2 is tailpipes, 3 is the stand-in interior. */
  private readonly triTier: number[] = [];
  private readonly surfs: Surf[] = [];
  private readonly surfIds = new Map<string, number>();
  /** Finishes already looked up, by object: most are shared constants. */
  private readonly known = new Map<Surf, number>();
  private readonly twins = new Map<Surf, Surf>();
  private readonly stack: Transform[] = [];

  get isEmpty(): boolean {
    return this.triSurf.length === 0;
  }

  /** Model the right-hand side once; the left is mirrored (into `twin`, default this part). */
  mirrored(fn: () => void, twin: PartBuilder = this): void {
    const before = this.twin;
    this.twin = twin;
    fn();
    this.twin = before;
  }

  within(xf: Transform, fn: () => void): void {
    this.stack.push(xf);
    fn();
    this.stack.pop();
  }

  private push(a: V3, b: V3, c: V3, s: Surf, ua: UV, ub: UV, uc: UV): void {
    const isTagged = this.tag !== null && s.light !== this.tag;
    let id = isTagged ? undefined : this.known.get(s);
    if (id === undefined) {
      if (isTagged) s = { ...s, light: this.tag! };
      const key = `${s.color},${s.rough},${s.metal},${s.coat},${s.light}`;
      id = this.surfIds.get(key);
      if (id === undefined) {
        id = this.surfs.length;
        this.surfs.push(s);
        this.surfIds.set(key, id);
      }
      this.known.set(s, id);
    }
    this.corners.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    this.triSurf.push(id);
    this.triSmooth.push(this.smooth);
    this.triTier.push(this.isStandIn ? 3 : this.isTailpipe ? 2 : this.casts ? 0 : 1);
  }

  tri(a: V3, b: V3, c: V3, s: Surf, facing: Facing = null, uv?: readonly [UV, UV, UV]): void {
    const n = cross(sub(b, a), sub(c, a));
    if (length(n) < 1e-9) return;
    let [ua, ub, uc] = uv ?? [[0, 0], [0, 0], [0, 0]];
    if (facing) {
      const mid = scale(add(add(a, b), c), 1 / 3);
      const want = 'dir' in facing ? facing.dir : 'out' in facing ? sub(mid, facing.out) : sub(facing.in, mid);
      if (dot(n, want) < 0) {
        [b, c] = [c, b];
        [ub, uc] = [uc, ub];
      }
    }
    if (this.lining) {
      const lining = this.lining;
      // Shadow maps draw faces turned away from the sun; for a two-sided sheet the lining does that job.
      const casts = this.casts;
      this.lining = null;
      this.tri(a, c, b, lining);
      this.casts = false;
      this.tri(a, b, c, s, null, [ua, ub, uc]);
      this.lining = lining;
      this.casts = casts;
      return;
    }
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const xf = this.stack[i]!;
      a = xf(a);
      b = xf(b);
      c = xf(c);
    }
    this.push(a, b, c, s, ua, ub, uc);
    if (this.twin) {
      const twin = this.twin;
      const m = this.mapMirrored(this.tag ?? s.light);
      const { smooth, casts, isStandIn, isTailpipe, tag } = twin;
      twin.smooth = this.smooth;
      twin.casts = this.casts;
      twin.isStandIn = this.isStandIn;
      twin.isTailpipe = this.isTailpipe;
      twin.tag = this.tag === null ? null : m;
      twin.push(
        [-a[0], a[1], a[2]],
        [-c[0], c[1], c[2]],
        [-b[0], b[1], b[2]],
        m === s.light ? s : this.twinOf(s, m),
        ua,
        uc,
        ub,
      );
      twin.smooth = smooth;
      twin.casts = casts;
      twin.isStandIn = isStandIn;
      twin.isTailpipe = isTailpipe;
      twin.tag = tag;
    }
  }

  private twinOf(s: Surf, light: number): Surf {
    let twin = this.twins.get(s);
    if (twin?.light !== light) {
      twin = { ...s, light };
      this.twins.set(s, twin);
    }
    return twin;
  }

  /** a-b-c-d in order around the quad. Split along the shorter diagonal. */
  quad(a: V3, b: V3, c: V3, d: V3, s: Surf, facing: Facing = null, uv?: readonly [UV, UV, UV, UV]): void {
    if (length(sub(a, c)) <= length(sub(b, d))) {
      this.tri(a, b, c, s, facing, uv && [uv[0], uv[1], uv[2]]);
      this.tri(a, c, d, s, facing, uv && [uv[0], uv[2], uv[3]]);
    } else {
      this.tri(a, b, d, s, facing, uv && [uv[0], uv[1], uv[3]]);
      this.tri(b, c, d, s, facing, uv && [uv[1], uv[2], uv[3]]);
    }
  }

  grid(
    points: readonly (readonly V3[])[],
    s: Surf | ((i: number, j: number) => Surf | null),
    facing: Facing = null,
  ): void {
    for (let i = 0; i + 1 < points.length; i++) {
      const p = points[i]!;
      const q = points[i + 1]!;
      for (let j = 0; j + 1 < p.length; j++) {
        const f = typeof s === 'function' ? s(i, j) : s;
        if (f) this.quad(p[j]!, p[j + 1]!, q[j + 1]!, q[j]!, f, facing);
      }
    }
  }

  /** Convex polygon fan. */
  fan(points: readonly V3[], s: Surf, facing: Facing = null): void {
    for (let i = 1; i + 1 < points.length; i++) this.tri(points[0]!, points[i]!, points[i + 1]!, s, facing);
  }

  /** Box with chamfered edges, centred on `at`. `size` is full width, height, length. */
  box(at: V3, size: V3, s: Surf, opt: { bevel?: number; rx?: number; ry?: number; rz?: number } = {}): void {
    const h: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
    const e = Math.min(opt.bevel ?? 0, h[0] * 0.95, h[1] * 0.95, h[2] * 0.95);
    this.within(place(at, opt.rx, opt.ry, opt.rz), () => {
      const out: Facing = { out: [0, 0, 0] };
      for (const axis of [0, 1, 2]) {
        const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
        for (const side of [-1, 1]) {
          const p = (su: number, sv: number): V3 => {
            const q = [0, 0, 0];
            q[axis] = side * h[axis]!;
            q[u] = su * (h[u]! - e);
            q[v] = sv * (h[v]! - e);
            return q as unknown as V3;
          };
          this.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), s, out);
          if (e <= 0) continue;
          // Edge strip between this face and the +u neighbour's faces.
          for (const su of [-1, 1]) {
            const near = (sv: number): V3 => p(su, sv);
            const far = (sv: number): V3 => {
              const q = [0, 0, 0];
              q[axis] = side * (h[axis]! - e);
              q[u] = su * h[u]!;
              q[v] = sv * (h[v]! - e);
              return q as unknown as V3;
            };
            this.quad(near(-1), near(1), far(1), far(-1), s, out);
          }
        }
      }
      if (e <= 0) return;
      for (const sx of [-1, 1])
        for (const sy of [-1, 1])
          for (const sz of [-1, 1])
            this.tri(
              [sx * h[0], sy * (h[1] - e), sz * (h[2] - e)],
              [sx * (h[0] - e), sy * h[1], sz * (h[2] - e)],
              [sx * (h[0] - e), sy * (h[1] - e), sz * h[2]],
              s,
              out,
            );
    });
  }

  /** Round bar through `path`, mitred at the bends. */
  tube(path: readonly V3[], radius: number, s: Surf, sides = 6, closed = false): void {
    const n = path.length;
    const rings: V3[][] = [];
    let side: V3 | null = null;
    for (let i = 0; i < n; i++) {
      const prev = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!;
      const next = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
      const t = normalize(sub(next, prev));
      const seed: V3 = side ?? (Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
      const u = normalize(sub(seed, scale(t, dot(seed, t))));
      side = u;
      const v = cross(t, u);
      const ring: V3[] = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        ring.push(add(path[i]!, add(scale(u, Math.cos(a) * radius), scale(v, Math.sin(a) * radius))));
      }
      rings.push(ring);
    }
    if (closed) rings.push(rings[0]!);
    for (let i = 0; i + 1 < rings.length; i++) {
      const mid = scale(add(path[i % n]!, path[(i + 1) % n]!), 0.5);
      for (let k = 0; k < sides; k++) {
        const [a, b, c, d] = [rings[i]![k]!, rings[i]![k + 1]!, rings[i + 1]![k + 1]!, rings[i + 1]![k]!];
        this.quad(a, b, c, d, s, { out: mid });
      }
    }
    if (!closed) {
      this.fan(rings[0]!.slice(0, sides), s, { dir: sub(path[0]!, path[1]!) });
      this.fan(rings[n - 1]!.slice(0, sides), s, { dir: sub(path[n - 1]!, path[n - 2]!) });
    }
  }

  /** Surface of revolution about +Z: profile is [z, radius] pairs, outer skin listed front to back. */
  lathe(
    profile: readonly (readonly [number, number])[],
    segments: number,
    s: Surf | ((row: number) => Surf),
    hollow = false,
  ): void {
    for (let r = 0; r + 1 < profile.length; r++) {
      const [z0, r0] = profile[r]!;
      const [z1, r1] = profile[r + 1]!;
      const f = typeof s === 'function' ? s(r) : s;
      // Outward normal of a front-to-back profile segment in the (radius, z) half-plane.
      const nr = z1 - z0;
      const nz = -(r1 - r0);
      for (let k = 0; k < segments; k++) {
        const a0 = (k / segments) * Math.PI * 2;
        const a1 = ((k + 1) / segments) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        const at = (a: number, z: number, rr: number): V3 => [Math.cos(a) * rr, Math.sin(a) * rr, z];
        const sign = hollow ? -1 : 1;
        this.quad(at(a0, z0, r0), at(a1, z0, r0), at(a1, z1, r1), at(a0, z1, r1), f, {
          dir: [Math.cos(am) * nr * sign, Math.sin(am) * nr * sign, nz * sign],
        });
      }
    }
  }

  /** Highest point of the part's faces under a vertical line, or null. */
  heightAt(x: number, z: number): number | null {
    let best: number | null = null;
    const c = this.corners;
    for (let i = 0; i < c.length; i += 9) {
      const [ax, ay, az] = [c[i]!, c[i + 1]!, c[i + 2]!];
      const [bx, by, bz] = [c[i + 3]!, c[i + 4]!, c[i + 5]!];
      const [dx, dy, dz] = [c[i + 6]!, c[i + 7]!, c[i + 8]!];
      const det = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz);
      if (Math.abs(det) < 1e-10) continue;
      const u = ((bz - dz) * (x - dx) + (dx - bx) * (z - dz)) / det;
      const v = ((dz - az) * (x - dx) + (ax - dx) * (z - dz)) / det;
      const w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
      const y = u * ay + v * by + w * dy;
      if (best === null || y > best) best = y;
    }
    return best;
  }

  build(): PartData {
    const triCount = this.triSurf.length;
    const c = this.corners;
    const cornerCount = triCount * 3;

    // Corners within a fifth of a millimetre count as one point.
    const grid = new Int32Array(cornerCount * 3);
    for (let i = 0; i < grid.length; i++) grid[i] = Math.round(c[i]! * 5e3);
    const weld = numberEqual(grid, 3);

    const unit = new Float32Array(triCount * 3);
    for (let t = 0; t < triCount; t++) {
      const o = t * 9;
      const n = normalize(
        cross(
          [c[o + 3]! - c[o]!, c[o + 4]! - c[o + 1]!, c[o + 5]! - c[o + 2]!],
          [c[o + 6]! - c[o]!, c[o + 7]! - c[o + 1]!, c[o + 8]! - c[o + 2]!],
        ),
      );
      unit[t * 3] = n[0];
      unit[t * 3 + 1] = n[1];
      unit[t * 3 + 2] = n[2];
    }

    // Union corners that meet at a point and are within the crease angle of each other.
    const parent = new Uint32Array(cornerCount);
    for (let i = 0; i < cornerCount; i++) parent[i] = i;
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]!]!;
        i = parent[i]!;
      }
      return i;
    };
    // Corners sorted by the point they sit on; `starts` says where each point's run begins.
    const starts = new Uint32Array(weld.count + 1);
    for (let i = 0; i < cornerCount; i++) starts[weld.ids[i]! + 1]!++;
    for (let i = 0; i < weld.count; i++) starts[i + 1]! += starts[i]!;
    const filled = starts.slice();
    const sorted = new Uint32Array(cornerCount);
    for (let i = 0; i < cornerCount; i++) sorted[filled[weld.ids[i]!]!++] = i;
    for (let w = 0; w < weld.count; w++) {
      const end = starts[w + 1]!;
      for (let i = starts[w]!; i < end; i++) {
        const a = (sorted[i]! / 3) | 0;
        for (let j = i + 1; j < end; j++) {
          const b = (sorted[j]! / 3) | 0;
          if (this.triSmooth[a] !== this.triSmooth[b]) continue;
          const d = unit[a * 3]! * unit[b * 3]! + unit[a * 3 + 1]! * unit[b * 3 + 1]! + unit[a * 3 + 2]! * unit[b * 3 + 2]!;
          if (d >= CREASE_COS) parent[find(sorted[i]!)] = find(sorted[j]!);
        }
      }
    }

    const groupOf = new Int32Array(cornerCount).fill(-1);
    let groupCount = 0;
    const corner = new Int32Array(cornerCount * 4);
    for (let i = 0; i < cornerCount; i++) {
      const root = find(i);
      if (groupOf[root] === -1) groupOf[root] = groupCount++;
      corner[i * 4] = groupOf[root]!;
      corner[i * 4 + 1] = this.triSurf[(i / 3) | 0]!;
      corner[i * 4 + 2] = Math.round(this.uvs[i * 2]! * 1e4);
      corner[i * 4 + 3] = Math.round(this.uvs[i * 2 + 1]! * 1e4);
    }
    const { ids: index, firsts, count } = numberEqual(corner, 4);
    const tints = this.surfs.map((s) => new Color(s.color));
    const position = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const surfs = new Float32Array(count * 4);
    const uvs = new Float32Array(count * 2);
    const groups = new Uint32Array(count);
    for (let v = 0; v < count; v++) {
      const i = firsts[v]!;
      for (let k = 0; k < 3; k++) position[v * 3 + k] = c[i * 3 + k]!;
      const sid = corner[i * 4 + 1]!;
      const [s, tint] = [this.surfs[sid]!, tints[sid]!];
      colors[v * 3] = tint.r;
      colors[v * 3 + 1] = tint.g;
      colors[v * 3 + 2] = tint.b;
      surfs[v * 4] = s.rough;
      surfs[v * 4 + 1] = s.metal;
      surfs[v * 4 + 2] = s.coat;
      surfs[v * 4 + 3] = s.light;
      uvs[v * 2] = this.uvs[i * 2]!;
      uvs[v * 2 + 1] = this.uvs[i * 2 + 1]!;
      groups[v] = corner[i * 4]!;
    }
    let shadowCount = 0;
    let pipesFrom = 0;
    let coreCount = 0;

    // Shadow casters first and the stand-in interior last, so either can be cut off by a draw range.
    const ordered = new Uint32Array(cornerCount);
    let at = 0;
    for (const tier of [0, 1, 2, 3]) {
      for (let t = 0; t < triCount; t++) {
        if (this.triTier[t] !== tier) continue;
        for (let k = 0; k < 3; k++) ordered[at++] = index[t * 3 + k]!;
      }
      if (tier === 0) shadowCount = at;
      if (tier === 1) pipesFrom = at;
      if (tier === 2) coreCount = at;
    }

    const data: PartData = {
      position,
      normal: new Float32Array(position.length),
      color: colors,
      surf: surfs,
      uv: uvs,
      index: ordered,
      shadowCount,
      pipesFrom,
      coreCount,
      normalGroup: groups,
      groupCount,
    };
    computeGroupNormals(data.position, data.normal, data.index, data.normalGroup, new Float32Array(groupCount * 3));
    return data;
  }
}

const piped = new WeakMap<PartData, PartData>();

/** The same part with its factory tailpipes folded away to nothing. */
export function withoutTailpipes(data: PartData): PartData {
  if (data.pipesFrom === data.coreCount) return data;
  let bare = piped.get(data);
  if (!bare) {
    bare = { ...data, index: data.index.slice().fill(0, data.pipesFrom, data.coreCount) };
    piped.set(data, bare);
  }
  return bare;
}

/** Area-weighted normals averaged per group: big panels stay flat and small bevels carry the highlight. */
export function computeGroupNormals(
  p: Float32Array,
  out: Float32Array,
  index: Uint32Array,
  groups: Uint32Array,
  scratch: Float32Array,
): void {
  scratch.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]! * 3;
    const b = index[t + 1]! * 3;
    const c = index[t + 2]! * 3;
    const ux = p[b]! - p[a]!;
    const uy = p[b + 1]! - p[a + 1]!;
    const uz = p[b + 2]! - p[a + 2]!;
    const vx = p[c]! - p[a]!;
    const vy = p[c + 1]! - p[a + 1]!;
    const vz = p[c + 2]! - p[a + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const ga = groups[index[t]!]! * 3;
    const gb = groups[index[t + 1]!]! * 3;
    const gc = groups[index[t + 2]!]! * 3;
    scratch[ga]! += nx;
    scratch[ga + 1]! += ny;
    scratch[ga + 2]! += nz;
    scratch[gb]! += nx;
    scratch[gb + 1]! += ny;
    scratch[gb + 2]! += nz;
    scratch[gc]! += nx;
    scratch[gc + 1]! += ny;
    scratch[gc + 2]! += nz;
  }
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]! * 3;
    const x = scratch[g]!;
    const y = scratch[g + 1]!;
    const z = scratch[g + 2]!;
    const l = Math.hypot(x, y, z) || 1;
    out[i * 3] = x / l;
    out[i * 3 + 1] = y / l;
    out[i * 3 + 2] = z / l;
  }
}
