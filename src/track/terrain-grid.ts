import type { SurfaceKind, Vec3 } from '../shared/contract.ts';
import type { Centerline } from './centerline.ts';
import { RAIL_LATERAL, ROAD_HALF, RUN_OUT_M } from './course-plan.ts';
import type { CoursePlan } from './course-plan.ts';
import type { LandSpec } from './course-spec.ts';
import { clamp, hash2, lerp, noise1, smoothstep } from './rng.ts';

/**
 * Everything the car can stand on or run into that is not a hazard: road, verges, pits, drop
 * faces, the cliff wall and the outer slope. It is one lattice swept along the course, so
 * neighbouring surfaces share vertices and cannot crack, and the meshes and colliders are
 * both read straight from it.
 */

export const TERRAIN_START = -62;
/** Ground past the finish line, and how much of it is asphalt; the closing barrier stands where that stops. */
const GROUND_AFTER_FINISH = RUN_OUT_M + 44;
const ROAD_AFTER_FINISH = RUN_OUT_M + 6;

export const CLIFF_LAYERS = 8;
/** Column indices, left (mountain) to right (valley). Cliff columns 0..2*LAYERS-1 come first, top to bottom. */
export const COL_CLIFF_BASE = CLIFF_LAYERS * 2 - 1;
export const COL_ROAD_LEFT = CLIFF_LAYERS * 2;
export const COL_ROAD_RIGHT = COL_ROAD_LEFT + 4;
/** Verge just past the rail; pits are cut out to here. */
export const COL_VERGE = COL_ROAD_RIGHT + 1;
/** Same place, never sunk: the top of the pit's outer wall. */
export const COL_VERGE_TOP = COL_VERGE + 1;
export const COL_LEDGE_MID = COL_VERGE + 2;
export const COL_LEDGE_EDGE = COL_VERGE + 3;
export const COL_SLOPE = COL_VERGE + 4;
export const COL_SLOPE_FOOT = COL_VERGE + 5;
export const COLUMN_COUNT = COL_SLOPE_FOOT + 1;

/** Cliff layers that get collision: about 12 m, higher than a car can fly alongside. */
const SOLID_CLIFF_LAYERS = 3;
const ROW_SPACING = 4;
const PIT_EXIT_SLOPE = Math.tan((27 * Math.PI) / 180);
/** The top of the exit eases off in two steps, so a low car doesn't beach itself on the crest. */
const PIT_CREST: readonly { sink: number; slope: number }[] = [
  { sink: 0.75, slope: Math.tan((17 * Math.PI) / 180) },
  { sink: 0.25, slope: Math.tan((8 * Math.PI) / 180) },
];
export const VERGE_LATERAL = RAIL_LATERAL + 0.55;
/** Where the deck of an open stretch ends, a hand's breadth outside its rails, and how thick it is. */
export const DECK_HALF = VERGE_LATERAL + 0.35;
export const DECK_THICK = 1.2;
/** Over this much road the land comes down to a cape where a bridge starts, and climbs again after it. */
const CAPE_M = 80;

/** What the cells between this row and the next are. */
export type Strip = 'road' | 'pit' | 'drop' | 'beyond';

export interface Row {
  s: number;
  /** Depth of the pit floor below the road surface. */
  sink: number;
  strip: Strip;
}

export type Skin = 'asphalt' | 'grass' | 'dirt' | 'concrete' | 'slope' | 'cliff';

export interface Cell {
  skin: Skin;
  /** Null for scenery that is out of reach. */
  surface: SurfaceKind | null;
}

const ASPHALT: Cell = { skin: 'asphalt', surface: 'asphalt' };
const GRASS: Cell = { skin: 'grass', surface: 'grass' };
const PIT: Cell = { skin: 'dirt', surface: 'rock' };
/** The strips of a bridge's deck outside the lanes. */
const DECK: Cell = { skin: 'concrete', surface: 'concrete' };
const DROP_FACE: Cell = { skin: 'concrete', surface: 'concrete' };
const SLOPE: Cell = { skin: 'slope', surface: 'rock' };
const CLIFF: Cell = { skin: 'cliff', surface: 'rock' };
const CLIFF_HIGH: Cell = { skin: 'cliff', surface: null };

export class TerrainGrid {
  readonly rows: readonly Row[];
  /** xyz per vertex, row-major. */
  readonly positions: Float64Array;
  readonly endS: number;
  readonly roadEndS: number;
  private readonly line: Centerline;
  private readonly plan: CoursePlan;
  private readonly land: LandSpec;

  constructor(line: Centerline, plan: CoursePlan, land: LandSpec) {
    this.line = line;
    this.plan = plan;
    this.land = land;
    this.endS = plan.lengthM + GROUND_AFTER_FINISH;
    this.roadEndS = plan.lengthM + ROAD_AFTER_FINISH;
    this.rows = buildRows(plan, (s) => this.isOpen(s));
    this.positions = new Float64Array(this.rows.length * COLUMN_COUNT * 3);
    this.rows.forEach((row, i) => this.fillRow(row, i));
  }

  vertex(row: number, column: number): number {
    return row * COLUMN_COUNT + column;
  }

  get openStretches(): readonly (readonly [number, number])[] {
    return this.land.open ?? [];
  }

  /** Whether the road is a bridge here. */
  isOpen(s: number): boolean {
    return this.land.open?.some(([from, to]) => s >= from && s <= to) ?? false;
  }

  /** How far the land has thinned out before a bridge takes over: 1 is the full mountain, 0 the tip of the cape. */
  capeAt(s: number): number {
    let cape = 1;
    for (const [from, to] of this.openStretches) cape = Math.min(cape, smoothstep(Math.max(from - s, s - to, 0) / CAPE_M));
    return cape;
  }

  /** The four corners of cell (row, column), counter-clockwise seen from outside, or null if it is empty. */
  cell(row: number, column: number): Cell | null {
    const { strip, sink } = this.rows[row];
    const nextSink = this.rows[row + 1].sink;
    if (this.isOpen(this.rows[row].s) && this.isOpen(this.rows[row + 1].s)) {
      // Only the deck, and nothing at all where a piece of it is missing.
      if (column < COL_CLIFF_BASE || column >= COL_VERGE || (sink > 0 && nextSink > 0)) return null;
      if (sink > 0 || nextSink > 0 || strip === 'drop') return DROP_FACE;
      return column >= COL_ROAD_LEFT && column < COL_ROAD_RIGHT ? ASPHALT : DECK;
    }
    if (column < COL_CLIFF_BASE) return column >= (CLIFF_LAYERS - SOLID_CLIFF_LAYERS) * 2 ? CLIFF : CLIFF_HIGH;
    if (column === COL_VERGE) return sink > 0 || nextSink > 0 ? PIT : null;
    if (column < COL_VERGE) {
      if (strip === 'pit') return PIT;
      if (strip === 'drop') return DROP_FACE;
      const isRoad = column >= COL_ROAD_LEFT && column < COL_ROAD_RIGHT;
      return isRoad && strip === 'road' ? ASPHALT : GRASS;
    }
    if (column < COL_LEDGE_EDGE) return GRASS;
    return SLOPE;
  }

  /** Lateral position of the ledge's outer edge. It pinches in beside gaps so nothing can drive around them. */
  ledgeEdge(s: number): number {
    if (this.isOpen(s)) return DECK_HALF;
    let width = 5.2 + 1.8 * noise1(s / 47, this.plan.seed + 11) + 0.6 * noise1(s / 13, this.plan.seed + 12);
    for (const gap of this.plan.gaps) {
      const outside = Math.max(gap.s0 - s, s - gap.s1, 0);
      width = Math.min(width, lerp(0.9, 8, smoothstep((outside - 3) / 22)));
    }
    for (const [from, to] of this.openStretches) width = Math.min(width, lerp(1.4, 8, smoothstep(Math.max(from - s, s - to) / 50)));
    return VERGE_LATERAL + width;
  }

  /** Lateral position (negative) of the foot of the cliff. */
  cliffFoot(s: number): number {
    if (this.isOpen(s)) return -VERGE_LATERAL;
    return -(ROAD_HALF + 2.3 + 0.7 * noise1(s / 21, this.plan.seed + 21));
  }

  /** Middle of the first cliff ledge more than `above` metres over the road. */
  ledge(s: number, above: number): Vec3 {
    let row = 1;
    while (row < this.rows.length - 2 && this.rows[row]!.s < s) row++;
    const road = this.line.surfaceY(this.rows[row]!.s);
    // Odd columns are the back of a ledge, the next even one its brink; the top one has no back.
    for (let column = COL_CLIFF_BASE - 2; column > 0; column -= 2) {
      const back = this.vertex(row, column) * 3;
      if (this.positions[back + 1]! - road < above && column > 1) continue;
      const mix = (k: number): number => (this.positions[back + k]! + this.positions[back + k + 3]!) / 2;
      return { x: mix(0), y: mix(1), z: mix(2) };
    }
    throw new Error('No cliff here');
  }

  private fillRow(row: Row, i: number): void {
    const { s } = row;
    const seed = this.plan.seed;
    const f = this.line.frame(s);
    // Past the finish area the ground rolls over and falls away toward the sea.
    const falloff = Math.max(0, s - (this.endS - 14));
    const groundDrop = falloff * falloff * 0.09;
    const set = (column: number, lateral: number, height: number): void => {
      const o = (i * COLUMN_COUNT + column) * 3;
      this.positions[o] = f.position.x + f.right.x * lateral;
      this.positions[o + 1] = f.position.y + f.right.y * lateral + height - groundDrop;
      this.positions[o + 2] = f.position.z + f.right.z * lateral;
    };

    const isOpen = this.isOpen(s);
    const foot = this.cliffFoot(s);
    set(COL_CLIFF_BASE, foot, (isOpen ? -0.06 : this.land.bank) - row.sink);
    for (let c = 0; c <= 4; c++) set(COL_ROAD_LEFT + c, -ROAD_HALF + c * 4, -row.sink);
    set(COL_VERGE, VERGE_LATERAL, -0.06 - row.sink);
    set(COL_VERGE_TOP, VERGE_LATERAL, -0.06);

    if (isOpen) {
      // Whatever would have been beside the road is folded away under the edge of the deck.
      for (let c = 0; c < COL_CLIFF_BASE; c++) set(c, -DECK_HALF, -DECK_THICK);
      for (let c = COL_LEDGE_MID; c < COLUMN_COUNT; c++) set(c, DECK_HALF, -DECK_THICK);
      return;
    }
    const edge = this.ledgeEdge(s);
    const wide = clamp((edge - VERGE_LATERAL - 1) / 4, 0, 1);
    set(COL_LEDGE_MID, lerp(VERGE_LATERAL, edge, 0.55), 0.04 + wide * 0.3 * (1 + noise1(s / 9, seed + 31)));
    set(COL_LEDGE_EDGE, edge, -0.25 + wide * 0.25 * noise1(s / 7, seed + 32));
    set(COL_SLOPE, edge + 1.9 + 0.8 * hash2(i, 1, seed), -4.6 - 1.4 * hash2(i, 2, seed));
    set(COL_SLOPE_FOOT, edge + 5.6 + 1.6 * hash2(i, 3, seed), -12.5 - 2 * hash2(i, 4, seed));

    // Cliff: stacked beds, each a steep face with a small ledge above. Big folds vary over tens
    // of metres, facets vary per row.
    const taper = 1 - 0.94 * smoothstep((s - this.plan.lengthM - 20) / 170);
    const cape = this.capeAt(s);
    const scale = (cape < 1 ? lerp(0.05, 1, cape) : 1) * taper * this.land.cliffHeight * (1 + 0.32 * noise1(s / 88, seed + 41) + 0.12 * noise1(s / 27, seed + 42));
    const fold = 2.4 * (1 + noise1(s / 44, seed + 43)) + 1.1 * (1 + noise1(s / 15, seed + 44));
    let out = -foot;
    let height = this.land.bank;
    for (let layer = 0; layer < CLIFF_LAYERS; layer++) {
      const bottomColumn = COL_CLIFF_BASE - layer * 2;
      if (layer > 0) {
        if (this.land.turf) out += this.land.turf.back * (0.7 + 0.6 * hash2(i >> 2, layer + 60, seed));
        out += 0.25 + (0.4 + 1.5 * hash2(layer, 77, seed)) * (0.4 + 0.9 * hash2(i, layer + 20, seed)) + fold * LAYER_FOLD[layer];
        set(bottomColumn, -out, height + 0.15);
      }
      // The bottom bed never tapers: it is the wall that keeps cars on the course.
      const bed = layer === 0 ? Math.max(scale, 0.8) : scale;
      const thickness = (2.7 + 3.4 * hash2(layer, 78, seed)) * bed * (0.92 + 0.16 * noise1(s / 19 + layer * 5, seed + 45));
      out += 0.25 + 0.85 * hash2(i, layer + 40, seed);
      height += Math.max(0.05, thickness);
      set(bottomColumn - 1, -out, height);
    }
  }
}

/** Share of the large folds taken up by each bed. The bottom one stays put so the verge keeps its width. */
const LAYER_FOLD = [0, 0.05, 0.12, 0.2, 0.2, 0.18, 0.15, 0.1];

function buildRows(plan: CoursePlan, isOpen: (s: number) => boolean): Row[] {
  const rows: Row[] = [];
  const fill = (from: number, to: number, sink: number, strip: Strip): void => {
    const count = Math.max(1, Math.ceil((to - from) / ROW_SPACING - 1e-6));
    for (let i = 0; i < count; i++) rows.push({ s: from + ((to - from) * i) / count, sink, strip });
  };
  const features = [
    ...plan.gaps.map((g) => ({ s0: g.s0, s1: g.s1, depth: g.depth })),
    ...plan.drops.map((d) => ({ s0: d.s0, s1: d.s1, depth: 0 })),
  ].sort((a, b) => a.s0 - b.s0);

  let s = TERRAIN_START;
  for (const feature of features) {
    fill(s, feature.s0, 0, 'road');
    if (feature.depth > 0 && isOpen(feature.s0) && isOpen(feature.s1)) {
      for (const [at, sink, strip] of [[feature.s0, 0, 'pit'], [feature.s0, DECK_THICK, 'pit'], [feature.s1, DECK_THICK, 'pit']] as const) rows.push({ s: at, sink, strip });
    } else if (feature.depth > 0) {
      const [lower, upper] = PIT_CREST as [{ sink: number; slope: number }, { sink: number; slope: number }];
      const upperS = feature.s1 - upper.sink / upper.slope;
      const lowerS = upperS - (lower.sink - upper.sink) / lower.slope;
      const toe = lowerS - (feature.depth - lower.sink) / PIT_EXIT_SLOPE;
      rows.push({ s: feature.s0, sink: 0, strip: 'pit' });
      fill(feature.s0, toe, feature.depth, 'pit');
      rows.push({ s: toe, sink: feature.depth, strip: 'pit' });
      rows.push({ s: lowerS, sink: lower.sink, strip: 'pit' });
      rows.push({ s: upperS, sink: upper.sink, strip: 'pit' });
    } else {
      rows.push({ s: feature.s0, sink: 0, strip: 'drop' });
    }
    s = feature.s1;
  }
  const roadEnd = plan.lengthM + ROAD_AFTER_FINISH;
  const end = plan.lengthM + GROUND_AFTER_FINISH;
  fill(s, roadEnd, 0, 'road');
  fill(roadEnd, end, 0, 'beyond');
  rows.push({ s: end, sink: 0, strip: 'beyond' });
  return rows;
}
