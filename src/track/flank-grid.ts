import type { ColliderShape, Vec3 } from '../shared/contract.ts';
import type { Centerline } from './centerline.ts';
import type { CoursePlan } from './course-plan.ts';
import type { LandSpec } from './course-spec.ts';
import { clamp, lerp, noise2, smoothstep } from './rng.ts';
import { COL_SLOPE_FOOT, TERRAIN_START } from './terrain-grid.ts';
import type { TerrainGrid } from './terrain-grid.ts';

/** The mountain flattens out as the road reaches the finish. */
export function capRise(s: number, lengthM: number): number {
  return 1 - smoothstep((s - lengthM) / 160);
}

export interface FlankRow {
  s: number;
  center: Vec3;
  heading: number;
  left: Vec3;
  right: Vec3;
  /** No detailed terrain here, so the strip between the two edges is part of the flank too. */
  isBeyond: boolean;
  /** Under a bridge: only water. */
  isOpen: boolean;
}

/**
 * The mountain the road is cut into: one coarse lattice for the whole course, from the ridge down
 * to the sea. Rows run parallel to world X away from the road, so they cannot cross on bends. The
 * valley side is also solid, so a car that goes over the edge has something to land on.
 */
export class FlankGrid {
  readonly rows: readonly FlankRow[];
  /** Per row, points from the road's edge up to the ridge, and from the road's edge down to the sea. */
  readonly lefts: readonly Vec3[][];
  readonly rights: readonly Vec3[][];
  /** Height of the water. */
  readonly sea: number;

  constructor(line: Centerline, plan: CoursePlan, terrain: TerrainGrid, land: LandSpec) {
    this.sea = line.surfaceY(terrain.endS) - land.seaBelowFinish;
    const { rows, lefts, rights } = buildLattice(line, plan, terrain, land, this.sea);
    this.rows = rows;
    this.lefts = lefts;
    this.rights = rights;
  }

  /** The valley side as one mesh, relative to its first vertex. */
  valleyShape(): { shape: ColliderShape; position: Vec3 } {
    const columns = this.rights[0]!.length;
    const position = this.rights[0]![0]!;
    const vertices = new Float32Array(this.rights.length * columns * 3);
    this.rights.flat().forEach((p, i) => vertices.set([p.x - position.x, p.y - position.y, p.z - position.z], i * 3));
    const indices: number[] = [];
    for (let row = 0; row < this.rights.length - 1; row++) {
      if (this.rows[row]!.isOpen && this.rows[row + 1]!.isOpen) continue;
      for (let k = 0; k < columns - 1; k++) {
        const a = row * columns + k;
        const d = a + columns;
        indices.push(a, a + 1, d + 1, a, d + 1, d);
      }
    }
    return { shape: { type: 'trimesh', vertices, indices: new Uint32Array(indices) }, position };
  }

  /** Height of the valley side under a point, or null where there is none. */
  heightAt(x: number, z: number): number | null {
    const { rows, rights } = this;
    // Rows run down the course toward -Z; each one wanders a few metres either side of its start.
    let low = 0;
    let high = rows.length - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (rows[mid]!.right.z > z) low = mid;
      else high = mid;
    }
    for (let row = Math.max(0, low - 1); row <= Math.min(rows.length - 2, low + 1); row++) {
      if (rows[row]!.isOpen && rows[row + 1]!.isOpen) continue;
      const near = rights[row]!;
      const next = rights[row + 1]!;
      for (let k = 0; k < near.length - 1; k++) {
        const y = heightIn(near[k]!, near[k + 1]!, next[k + 1]!, x, z) ?? heightIn(near[k]!, next[k + 1]!, next[k]!, x, z);
        if (y !== null) return y;
      }
    }
    return null;
  }
}

/** Height of triangle abc at (x, z), or null outside it. */
function heightIn(a: Vec3, b: Vec3, c: Vec3, x: number, z: number): number | null {
  const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
  if (Math.abs(area) < 1e-9) return null;
  const u = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area;
  const v = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area;
  if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return null;
  return a.y + u * (b.y - a.y) + v * (c.y - a.y);
}

function buildLattice(
  line: Centerline,
  plan: CoursePlan,
  terrain: TerrainGrid,
  land: LandSpec,
  sea: number,
): { rows: FlankRow[]; lefts: Vec3[][]; rights: Vec3[][] } {
  const { seed, lengthM } = plan;
  const terrainEnd = terrain.endS;
  const flankRows: FlankRow[] = [];
  const at = (row: number, column: number): Vec3 => {
    const o = terrain.vertex(row, column) * 3;
    return { x: terrain.positions[o], y: terrain.positions[o + 1], z: terrain.positions[o + 2] };
  };

  // Behind the start the mountain rises; beyond the finish it slides into the sea.
  const first = line.frame(TERRAIN_START);
  const last = line.frame(terrainEnd);
  for (const [k, rise] of [[260, 150], [170, 104], [95, 62], [38, 34], [3, 20]]) {
    const center = { x: first.position.x - first.tangent.x * k, y: first.position.y + rise, z: first.position.z - first.tangent.z * k };
    flankRows.push({ s: TERRAIN_START - k, center, heading: 0, left: { ...center, x: center.x - 24, y: center.y + 3 }, right: { ...center, x: center.x + 24, y: center.y - 8 }, isBeyond: true, isOpen: false });
  }
  let previous = -Infinity;
  terrain.rows.forEach((row, i) => {
    const isOpen = terrain.isOpen(row.s);
    // Both sides of where a bridge begins or ends belong in the lattice.
    const isEdge = [i - 1, i + 1].some((n) => terrain.rows[n] !== undefined && terrain.isOpen(terrain.rows[n]!.s) !== isOpen);
    if (row.sink > 0 || (row.s - previous < (terrain.capeAt(row.s) < 1 ? 3 : 15) && i < terrain.rows.length - 1 && !isEdge)) return;
    previous = row.s;
    const f = line.frame(row.s);
    const left = at(i, 0);
    const right = at(i, COL_SLOPE_FOOT);
    flankRows.push({
      s: row.s,
      center: f.position,
      heading: line.heading(row.s),
      left: isOpen ? left : { x: left.x - f.right.x * 7, y: left.y + 7 * 0.32 * capRise(row.s, lengthM) - 0.9, z: left.z - f.right.z * 7 },
      right: isOpen ? right : { x: right.x - f.right.x * 1.4, y: right.y + 1.2, z: right.z - f.right.z * 1.4 },
      isBeyond: false,
      isOpen,
    });
  });
  const endLeft = at(terrain.rows.length - 1, 0);
  const endRight = at(terrain.rows.length - 1, COL_SLOPE_FOOT);
  for (const [k, t] of [[2, 0.05], [22, 0.45], [60, 0.86], [120, 1.1]]) {
    const shift = (p: Vec3, spread: number): Vec3 => ({
      x: p.x + last.tangent.x * k + last.right.x * spread,
      y: Math.max(lerp(p.y - 0.8, sea, t), sea - 3),
      z: p.z + last.tangent.z * k,
    });
    flankRows.push({ s: terrainEnd + k, center: shift(last.position, 0), heading: line.heading(terrainEnd), left: shift(endLeft, -k * 0.5), right: shift(endRight, k * 0.2), isBeyond: true, isOpen: false });
  }

  const leftSteps = [0, 22, 50, 84, 125, 180, 260, 380];
  const rightSteps = [0, 0.03, 0.065, 0.11, 0.165, 0.23, 0.31, 0.41, 0.53, 0.67, 0.83, 1, 1.12];
  // From a bridge you can see behind the mountain, so there it has to have a back.
  const backs = terrain.openStretches.length > 0 ? [1, 1, 1, 1, 0.97, 0.86, 0.5, 0] : null;
  const lefts: Vec3[][] = [];
  const rights: Vec3[][] = [];
  for (const row of flankRows) {
    if (row.isOpen) {
      const under = (x: number): Vec3 => ({ x, y: sea - 0.6, z: row.center.z });
      // The first point is the edge of the deck, so that the cape closes up against it.
      lefts.push(leftSteps.map((distance, k) => (k === 0 ? row.left : under(row.left.x - distance * 0.5))));
      rights.push(rightSteps.map((t, k) => (k === 0 ? row.right : under(row.right.x + t * 110))));
      continue;
    }
    const cape = row.isBeyond ? 1 : terrain.capeAt(row.s);
    const back = (1 - smoothstep((row.s - lengthM + 500) / 620)) * cape;
    lefts.push(leftSteps.map((distance, k) => {
      if (k === 0) return row.left;
      // A cape is narrow at its tip.
      const x = row.left.x - distance * lerp(cape < 1 ? lerp(0.1, 0.6, cape) : 0.6, 1, back);
      const n = noise2(x / 74, row.left.z / 74, seed + 61) * 15 + noise2(x / 29, row.left.z / 29, seed + 62) * 5;
      const ridge = Math.sin(Math.min(1, distance / 330) * Math.PI * 0.62) * land.ridge;
      const crag = land.peaks === 0 ? 0 : land.peaks * peak(x / 105, row.left.z / 105, seed + 68) * Math.min(1, distance / 120);
      const y = row.left.y + (ridge + crag + n * Math.min(1, distance / 50)) * back - (1 - back) * (distance / 380) * (row.left.y - sea + 6);
      const height = backs ? lerp(sea - 4, y, backs[k]!) : y;
      return { x, y: Math.max(height, sea - 4), z: row.left.z + noise2(k * 3, row.s / 20, seed) * 5 };
    }));
    const fullReach = lerp(980, 130, clamp(row.s / terrainEnd, 0, 1) ** 0.8);
    const reach = cape < 1 ? lerp(40, fullReach, cape) : fullReach;
    rights.push(rightSteps.map((t, k) => {
      if (k === 0) return row.right;
      const x = row.right.x + t * reach;
      const fall = 1 - (1 - Math.min(1, t)) ** 1.75;
      const n = noise2(x / 95, row.right.z / 95, seed + 63) * 26 + noise2(x / 37, row.right.z / 37, seed + 64) * 9;
      const y = lerp(row.right.y, sea - 1, fall) + n * Math.sin(Math.PI * Math.min(1, t)) * lerp(1, 0.25, clamp(row.s / terrainEnd, 0, 1));
      return { x, y: k === rightSteps.length - 1 ? sea - 5 : Math.max(y, sea - 2), z: row.right.z + noise2(k * 5, row.s / 20, seed + 1) * 6 };
    }));
  }
  return { rows: flankRows, lefts, rights };
}

/** Noise folded over at its middle: sharp crests between round hollows, 0..1. */
function peak(x: number, y: number, seed: number): number {
  return (1 - Math.abs(noise2(x, y, seed))) ** 2;
}
