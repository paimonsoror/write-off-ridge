import * as THREE from 'three';
import type { Vec3 } from '../../shared/contract.ts';
import { computeGroupNormals } from '../mesh/part-builder.ts';
import type { PartData } from '../mesh/part-builder.ts';

/** Where a long body gives way: most at `z`, not at all `reach` either side of it. */
export interface Bend {
  z: number;
  reach: number;
}

/** One more notch of folding, metres at the deepest point. */
export interface Fold extends Bend {
  sag: number;
}

/** Vertices per chunk: small enough to skip most of the car, large enough to loop over quickly. */
const CHUNK = 96;

type Corner = [number, number, number];

/** What only depends on the undamaged shape. Shared by every car built from the same part. */
interface RestTables {
  min: Corner;
  max: Corner;
  order: Uint32Array;
  bounds: Float32Array;
  sphere: THREE.Sphere;
}

const tables = new WeakMap<PartData, RestTables>();

function restTables(data: PartData, geometry: THREE.BufferGeometry): RestTables {
  const known = tables.get(data);
  if (known) return known;
  const r = data.position;
  const min: Corner = [Infinity, Infinity, Infinity];
  const max: Corner = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < r.length; i++) {
    const a = i % 3;
    min[a] = Math.min(min[a]!, r[i]!);
    max[a] = Math.max(max[a]!, r[i]!);
  }
  const key = (i: number): number => Math.floor(r[i * 3 + 2]! / 0.28) * 1e4 + (r[i * 3]! > 0 ? 5e3 : 0) + Math.floor(r[i * 3 + 1]! / 0.16) * 100 + r[i * 3]!;
  const keys = Float64Array.from({ length: r.length / 3 }, (_, i) => key(i));
  const order = Uint32Array.from(keys.keys()).sort((a, b) => keys[a]! - keys[b]!);
  const bounds = new Float32Array(Math.ceil(order.length / CHUNK) * 6);
  for (let c = 0; c * CHUNK < order.length; c++) measure(c, order, r, bounds);
  geometry.computeBoundingSphere();
  // Dents never bulge past the caps in `limit`, so one roomy sphere stays valid for good.
  const sphere = geometry.boundingSphere!.clone();
  sphere.radius += 0.3;
  const made = { min, max, order, bounds, sphere };
  tables.set(data, made);
  return made;
}

/** Fit one chunk's bounds to where its vertices are. */
function measure(chunk: number, order: Uint32Array, p: Float32Array, bounds: Float32Array): void {
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const end = Math.min(order.length, (chunk + 1) * CHUNK);
  for (let k = chunk * CHUNK; k < end; k++) {
    const i = order[k]! * 3;
    const [x, y, z] = [p[i]!, p[i + 1]!, p[i + 2]!];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  bounds.set([x0, y0, z0, x1, y1, z1], chunk * 6);
}

/** A mesh whose vertices can be pushed about and put back exactly. */
export class DentableMesh {
  readonly mesh: THREE.Mesh;
  readonly data: PartData;
  readonly position: Float32Array;
  readonly wear: Float32Array;
  readonly min: Readonly<Corner>;
  readonly max: Readonly<Corner>;
  /** Skipped by new dents once it has left the car. */
  isAttached = true;
  /** How far the car had folded, here, by now. Dents count as travel from the folded shape. */
  sag = 0;
  bend: Bend = { z: 0, reach: 1 };
  /** Vertices that never dent. */
  readonly frozen: Uint8Array | null;
  /** Vertex ids grouped by where they sit, and each group's current bounds (min xyz, max xyz). */
  readonly order: Uint32Array;
  readonly bounds: Float32Array;
  private readonly restBounds: Float32Array;
  private dirty = false;
  private pristine = true;
  private readonly normal: Float32Array;
  private readonly scratch: Float32Array;

  constructor(mesh: THREE.Mesh, data: PartData, frozen: Uint8Array | null = null) {
    this.mesh = mesh;
    this.data = data;
    this.frozen = frozen;
    const g = mesh.geometry;
    this.position = g.getAttribute('position').array as Float32Array;
    this.normal = g.getAttribute('normal').array as Float32Array;
    this.wear = g.getAttribute('aWear').array as Float32Array;
    this.scratch = new Float32Array(data.groupCount * 3);
    const rest = restTables(data, g);
    g.boundingSphere = rest.sphere.clone();
    this.min = rest.min;
    this.max = rest.max;
    this.order = rest.order;
    this.restBounds = rest.bounds;
    this.bounds = rest.bounds.slice();
  }

  /** Refit one chunk's bounds to where its vertices are now. */
  measure(chunk: number): void {
    measure(chunk, this.order, this.position, this.bounds);
  }

  /** Squared distance from a point to a chunk. */
  chunkDistance2(chunk: number, p: Vec3): number {
    const b = this.bounds;
    const o = chunk * 6;
    const dx = Math.max(b[o]! - p.x, 0, p.x - b[o + 3]!);
    const dy = Math.max(b[o + 1]! - p.y, 0, p.y - b[o + 4]!);
    const dz = Math.max(b[o + 2]! - p.z, 0, p.z - b[o + 5]!);
    return dx * dx + dy * dy + dz * dz;
  }

  /** Distance from a chassis-space point to the part's undamaged bounds. */
  distanceTo(p: Vec3): number {
    const dx = Math.max(this.min[0] - p.x, 0, p.x - this.max[0]);
    const dy = Math.max(this.min[1] - p.y, 0, p.y - this.max[1]);
    const dz = Math.max(this.min[2] - p.z, 0, p.z - this.max[2]);
    return Math.hypot(dx, dy, dz);
  }

  markDirty(): void {
    this.dirty = true;
    this.pristine = false;
  }

  /** Upload pending dents. At most one normal rebuild per frame however many hits landed. */
  flush(): boolean {
    if (!this.dirty) return false;
    this.dirty = false;
    computeGroupNormals(this.position, this.normal, this.data.index, this.data.normalGroup, this.scratch);
    this.upload();
    return true;
  }

  restore(): void {
    this.isAttached = true;
    this.sag = 0;
    this.dirty = false;
    if (this.pristine) return;
    this.pristine = true;
    this.position.set(this.data.position);
    this.normal.set(this.data.normal);
    this.wear.fill(0);
    this.bounds.set(this.restBounds);
    this.upload();
  }

  private upload(): void {
    const g = this.mesh.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('normal').needsUpdate = true;
    g.getAttribute('aWear').needsUpdate = true;
  }
}

const tent = (z: number, b: Bend): number => Math.max(0, 1 - Math.abs(z - b.z) / b.reach);

export function applyFold(meshes: readonly DentableMesh[], f: Fold): void {
  for (const m of meshes) {
    if (!m.isAttached) continue;
    const { position: p, order, frozen } = m;
    const rest = m.data.position;
    m.sag += f.sag;
    m.bend = f;
    for (let i = 0; i < p.length; i += 3) if (!frozen?.[i / 3]) p[i + 1]! -= f.sag * tent(rest[i + 2]!, f);
    for (let c = 0; c * CHUNK < order.length; c++) m.measure(c);
    m.markDirty();
  }
}

export interface Dent {
  /** Contact point and push direction (unit, into the car), chassis space. `findSurface` settles the point on metal. */
  point: Vec3;
  push: Vec3;
  depth: number;
  radius: number;
  /** Paint damage at the centre, 0..1. */
  wear: number;
  seed: number;
}

/** The driver's survival space: bodywork above `y` may sag toward it but not into it. */
export interface Cell {
  y: number;
  /** Protection fades out to the right of this. */
  x: number;
}

/** Table sine: a big hit bends ten thousand vertices in one frame, and Math.sin dominated that. */
const TABLE = 4096;
const SINES = Float32Array.from({ length: TABLE }, (_, i) => Math.sin((i / TABLE) * Math.PI * 2));
const TO_TABLE = TABLE / (Math.PI * 2);
const sin = (a: number): number => SINES[Math.floor(a * TO_TABLE) & (TABLE - 1)]!;

/** Smooth pseudo-noise in -1..1. A pure function of position, so touching panels crumple together. */
const ripple = (a: number, b: number, seed: number): number =>
  (sin(a * 7.3 + seed) * sin(b * 6.1 - seed * 1.7 + Math.PI / 2) + 0.35 * sin(a * 13.7 - b * 11.1 + seed * 2.3)) * 0.74;

/**
 * Push metal in around the contact. Three things combine:
 *  - the dent itself, varying only across the push so sheet never folds through itself;
 *  - broad accordion waves at right angles to the push, strongest in a ring round the contact;
 *  - a per-vertex travel limit that grows with distance from the cabin core, which keeps the
 *    order of points along each axis and so makes inversion impossible however often it is hit.
 */
export function applyDent(meshes: readonly DentableMesh[], half: Vec3, cell: Cell, d: Dent): void {
  const { push, depth, seed, point: contact } = d;
  const radius = d.radius;
  const reach = radius / 0.62;
  // Two axes across the push: `u` as vertical as possible, `v` the other.
  const flat = Math.abs(push.y) > 0.75;
  const ux = flat ? 0 : -push.y * push.x;
  const uy = flat ? 0 : 1 - push.y * push.y;
  const uz = flat ? 1 : -push.y * push.z;
  const ul = Math.hypot(ux, uy, uz) || 1;
  const U = { x: ux / ul, y: uy / ul, z: uz / ul };
  const V = { x: push.y * U.z - push.z * U.y, y: push.z * U.x - push.x * U.z, z: push.x * U.y - push.y * U.x };

  for (const m of meshes) {
    if (!m.isAttached || m.distanceTo(contact) > reach) continue;
    const { position: p, order, frozen, wear } = m;
    const rest = m.data.position;
    const { sag, bend } = m;
    let isTouched = false;
    for (let c = 0; c * CHUNK < order.length; c++) {
      if (m.chunkDistance2(c, contact) > reach * reach) continue;
      let hasMoved = false;
      const end = Math.min(order.length, (c + 1) * CHUNK);
      for (let n = c * CHUNK; n < end; n++) {
        const id = order[n]!;
        const i = id * 3;
        const dx = p[i]! - contact.x;
        const dy = p[i + 1]! - contact.y;
        const dz = p[i + 2]! - contact.z;
        const along = dx * push.x + dy * push.y + dz * push.z;
        const du = dx * U.x + dy * U.y + dz * U.z;
        const dv = dx * V.x + dy * V.y + dz * V.z;
        // The crush travels further into the car than it spreads sideways, and pillars hit tall.
        const q2 = (along * along * 0.38 + du * du * 0.55 + dv * dv) / (radius * radius);
        if (q2 >= 1 || frozen?.[id]) continue;
        hasMoved = true;
        const rx = rest[i]!;
        const rz = rest[i + 2]!;
        const ry = sag ? rest[i + 1]! - sag * tent(rz, bend) : rest[i + 1]!;
        const w = (1 - q2) * (1 - q2);
        const a = rx * push.x + ry * push.y + rz * push.z;
        const u = rx * U.x + ry * U.y + rz * U.z;
        const v = rx * V.x + ry * V.y + rz * V.z;
        const inward = depth * w * (1 + 0.22 * ripple(u, v, seed));
        const ring = 4 * w * (1 - w) * depth;
        const lift = ring * (0.11 * sin(a * 12.5 + ripple(u, v, seed + 3) * 1.6) + 0.1);
        const side = ring * 0.08 * sin(a * 9.5 + u * 4 + seed);

        const mx = push.x * inward + U.x * lift + V.x * side;
        const my = push.y * inward + U.y * lift + V.y * side;
        const mz = push.z * inward + U.z * lift + V.z * side;
        p[i] = rx + limit(p[i]! - rx + mx, rx, half.x, 0.36, 0.5, 0.08);
        let y = ry + limit(p[i + 1]! - ry + my, ry + half.y * 0.15, half.y, 0.2, 0.55, 0.11);
        const roof = cell.y - Math.max(0, rx - cell.x) * 0.45;
        if (ry > roof) y = Math.max(y, roof + (ry - roof) * 0.12);
        p[i + 1] = y;
        p[i + 2] = rz + limit(p[i + 2]! - rz + mz, rz, half.z, 0.24, 0.6, 0.09);
        wear[id] = Math.min(1, wear[id]! + d.wear * w);
      }
      if (hasMoved) {
        m.measure(c);
        isTouched = true;
      }
    }
    if (isTouched) m.markDirty();
  }
}

/** Clamp a displacement: inward travel by distance outside the core, outward bulge by a flat cap. */
function limit(move: number, at: number, half: number, core: number, share: number, bulge: number): number {
  const inwardCap = Math.max(0, Math.abs(at) - half * core) * share + 0.02;
  const inward = at > 0 ? -move : move;
  if (inward > inwardCap) return at > 0 ? -inwardCap : inwardCap;
  if (inward < -bulge) return at > 0 ? bulge : -bulge;
  return move;
}

/**
 * Physics reports contacts on its collision box; the bodywork curves away from it. Start the dent
 * from the nearest metal so a hit always lands somewhere visible.
 */
export function findSurface(meshes: readonly DentableMesh[], p: Vec3): Vec3 {
  let best = Infinity;
  const found = { x: p.x, y: p.y, z: p.z };
  for (const m of meshes) {
    if (!m.isAttached) continue;
    const near = m.distanceTo(p);
    if (near * near >= best) continue;
    const { position: a, order } = m;
    for (let c = 0; c * CHUNK < order.length; c++) {
      if (m.chunkDistance2(c, p) >= best) continue;
      const end = Math.min(order.length, (c + 1) * CHUNK);
      for (let n = c * CHUNK; n < end; n++) {
        const i = order[n]! * 3;
        const d = (a[i]! - p.x) ** 2 + (a[i + 1]! - p.y) ** 2 + (a[i + 2]! - p.z) ** 2;
        if (d < best) {
          best = d;
          found.x = a[i]!;
          found.y = a[i + 1]!;
          found.z = a[i + 2]!;
        }
      }
    }
  }
  return found;
}
