import type { DynamicPropSpec, TrackZone } from '../shared/contract.ts';
import type { Key, SurfaceStep } from './centerline.ts';
import { createRng, lerp } from './rng.ts';
import type { Rng } from './rng.ts';

/**
 * The authored course: where every hazard sits and how mean it is. Pure numbers, no geometry.
 * Lateral positions are metres from the centreline, + = right (valley side), - = left (cliff side).
 */

export const LENGTH_M = 3200;
export const RUN_OUT_M = 200;
export const LEAD_IN_M = 50;
export const ROAD_WIDTH = 16;
export const ROAD_HALF = ROAD_WIDTH / 2;
/** Guard-rail line; the tight default leaves about a metre of verge. */
export const RAIL_LATERAL = 9;
export const BARRIER_HALF_THICKNESS = 0.34;
/** Tall enough to stop a truck at maximum ride height. */
export const BARRIER_HEIGHT = 1.2;

/** The numbers to turn for difficulty. */
export const DIFFICULTY = {
  /** Scales every bump and washboard height. */
  bumpHeight: 1,
  /** Radius of the curved ramp entry. Smaller = more violent take-off. */
  rampEntryRadius: 55,
  /** Scales every full-width gap's length. The tests pass up to 1.5; at 1.75 a car at 80 km/h no longer clears the longest safely. */
  gapLength: 1,
  /** Scales pit depth. Falling in must cost far more than a clean jump, or crawling beats driving. */
  pitDepth: 1.3,
  /** Scales the height of every road drop. */
  dropHeight: 1,
  gauntlet: {
    /** Metres between rows that force a change of line, first to last. */
    spacing: [56, 43],
    /** Clear width of the intended opening, first to last. The widest car is about 2.1 m over the tyres. */
    opening: [5.8, 3.3],
    /** Largest clear width left elsewhere in a row, first to last. Under 2 m closes the row off. */
    elsewhere: [6.5, 1.7],
    /** From this fraction of the zone on, most rows are followed by a twin this many metres later. */
    twinsFrom: 0.3,
    twinOffset: [19, 14],
  },
  /** Opening widths of the two barrier narrows and the three chicane gates. */
  narrows: [6, 4.6],
  chicaneOpening: 5.6,
} as const;

export interface BumpPlan {
  s: number;
  length: number;
  height: number;
  lateral: number;
  halfWidth: number;
}

export interface WashboardPlan {
  s: number;
  ridges: number;
  pitch: number;
  height: number;
  lateral: number;
  halfWidth: number;
}

export interface RampPlan {
  /** Distance of the take-off edge. */
  lip: number;
  lateral: number;
  halfWidth: number;
  /** Take-off angle relative to the road, degrees. */
  angle: number;
  /** Straight run after the curved entry. */
  straight: number;
}

export interface GapPlan extends SurfaceStep {
  depth: number;
}

export interface PillarPlan {
  s: number;
  lateral: number;
  /** Radius, or half side for square columns. */
  size: number;
  round: boolean;
  height: number;
}

/** A straight run of concrete barrier between two points on the road. */
export interface BarrierPlan {
  s0: number;
  lateral0: number;
  s1: number;
  lateral1: number;
}

/** A corridor between barriers. Informational: the barriers themselves are listed separately. */
export interface NarrowsPlan {
  s: number;
  length: number;
  lateral: number;
  halfWidth: number;
}

export interface PropPlan {
  kind: Extract<DynamicPropSpec['kind'], 'barrel' | 'cone' | 'crate'>;
  s: number;
  lateral: number;
  yaw: number;
}

export interface CoursePlan {
  seed: number;
  zones: readonly TrackZone[];
  heading: readonly Key[];
  grade: readonly Key[];
  bumps: readonly BumpPlan[];
  washboards: readonly WashboardPlan[];
  ramps: readonly RampPlan[];
  gaps: readonly GapPlan[];
  drops: readonly SurfaceStep[];
  pillars: readonly PillarPlan[];
  barriers: readonly BarrierPlan[];
  narrows: readonly NarrowsPlan[];
  props: readonly PropPlan[];
  /** Stretches with no guard rail. */
  railBreaks: readonly (readonly [number, number])[];
}

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Run-In', startM: 0, endM: 220 },
  { id: 'bumps', name: 'Bumps', startM: 220, endM: 800 },
  { id: 'launch_ramps', name: 'Launch Ramps', startM: 800, endM: 1560 },
  { id: 'pillar_gauntlet', name: 'Pillar Gauntlet', startM: 1560, endM: 2180 },
  { id: 'meat_grinder', name: 'The Meat Grinder', startM: 2180, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** S-curves, with near-straight stretches wherever cars are meant to be in the air. */
const HEADING: readonly Key[] = [
  [-80, 0], [70, 0], [285, 14], [560, -12], [800, -3], [1010, -3], [1160, 8], [1290, 8], [1390, 1],
  [1510, 1], [1690, 14], [1970, -10], [2160, 1], [2340, 1], [2500, 11], [2720, -6], [2960, -6],
  [3090, 2], [3130, 2], [3330, 13], [3500, 13],
];

const GRADE: readonly Key[] = [
  [-80, 0.05], [0, 0.055], [140, 0.095], [320, 0.115], [480, 0.075], [640, 0.105], [800, 0.075], [930, 0.07],
  [1090, 0.085], [1170, 0.068], [1330, 0.09], [1390, 0.065], [1560, 0.085], [1700, 0.12], [1860, 0.075],
  [2020, 0.12], [2160, 0.085], [2300, 0.07], [2480, 0.1], [2700, 0.07], [2850, 0.065], [2990, 0.095],
  [3060, 0.07], [3170, 0.08], [3290, 0.05], [3390, 0.025], [3500, 0.025],
];

export function createCoursePlan(seed: number): CoursePlan {
  const rng = createRng(seed);
  const bumps: BumpPlan[] = [];
  const washboards: WashboardPlan[] = [];
  const ramps: RampPlan[] = [];
  const gaps: GapPlan[] = [];
  const drops: SurfaceStep[] = [];
  const pillars: PillarPlan[] = [];
  const barriers: BarrierPlan[] = [];
  const narrows: NarrowsPlan[] = [];
  const props: PropPlan[] = [];

  const bump = (s: number, height: number, length: number, lateral = 0, halfWidth = ROAD_HALF): void => {
    bumps.push({ s, height: height * DIFFICULTY.bumpHeight, length, lateral, halfWidth });
  };
  const washboard = (s: number, ridges: number, height: number, lateral: number, halfWidth: number): void => {
    washboards.push({ s, ridges, pitch: 1.9, height: height * DIFFICULTY.bumpHeight, lateral, halfWidth });
  };
  const ramp = (lip: number, lateral: number, halfWidth: number, angle: number, straight = 2.6): void => {
    ramps.push({ lip, lateral, halfWidth, angle, straight });
  };
  const gap = (s: number, length: number, depth: number, drop: number): void => {
    gaps.push({ s0: s, s1: s + length * DIFFICULTY.gapLength, depth: depth * DIFFICULTY.pitDepth, drop, landingGrade: 0.05, holdM: 14, easeM: 75 });
  };
  const drop = (s: number, height: number): void => {
    drops.push({ s0: s, s1: s + 0.5, drop: height * DIFFICULTY.dropHeight, landingGrade: 0.045, holdM: 12, easeM: 70 });
  };
  const prop = (kind: PropPlan['kind'], s: number, lateral: number): void => {
    props.push({ kind, s, lateral, yaw: rng.range(0, Math.PI) });
  };
  const pillar = (s: number, lateral: number, round = rng.chance(0.5)): void => {
    pillars.push({ s, lateral, size: round ? rng.range(0.55, 0.7) : rng.range(0.5, 0.62), round, height: rng.range(5, 6.4) });
  };

  // -------------------------------------------------------------- Bumps
  // `m` mirrors whole groups, so the weaving pattern changes with the seed but never its difficulty.
  let m = rng.sign();
  bump(286, 0.08, 1.7);
  bump(326, 0.09, 1.5, -4.1 * m, 3.9);
  bump(354, 0.1, 1.5, 4.1 * m, 3.9);
  bump(384, 0.11, 1.4, -5.5, 2.5);
  bump(384, 0.11, 1.4, 5.5, 2.5);
  prop('cone', 380, -2.7);
  prop('cone', 380, 2.7);

  m = rng.sign();
  washboard(418, 10, 0.06, 2.1 * m, 5.9);
  prop('barrel', 414, -4.3 * m);
  prop('cone', 446, -4.4 * m);

  prop('barrel', 466, 3.6 * m);
  prop('barrel', 467.4, 4.8 * m);
  prop('barrel', 468.2, 3.9 * m);
  prop('crate', 474, -5.2 * m);

  bump(498, 0.1, 1.5);
  bump(504.5, 0.12, 1.5);

  bump(540, 0.13, 1.3, 0, 4.4);
  prop('cone', 537, -4.9);
  prop('cone', 537, 4.9);

  m = rng.sign();
  bump(572, 0.12, 1.2, -3.6 * m, 4.4);
  bump(596, 0.13, 1.2, 3.6 * m, 4.4);
  bump(620, 0.14, 1.2, -3.6 * m, 4.4);
  prop('barrel', 608, 0);

  washboard(650, 14, 0.075, 0, ROAD_HALF);

  prop('crate', 700, -1.2);
  prop('crate', 700.6, 0.1);
  prop('barrel', 701, 1.4);
  prop('barrel', 704, -3.1);

  bump(728, 0.14, 1.8);
  // Left then right rocks a light car. Any taller and it rolls at 100 km/h on luck alone.
  bump(744, 0.11, 1.2, -4 * m, 4);
  bump(752, 0.11, 1.2, 4 * m, 4);
  bump(772, 0.16, 2);

  // -------------------------------------------------------------- Launch Ramps
  // First taste: no gap, and the centre is free.
  ramp(878, -4.8, 2.6, 7);
  ramp(878, 4.8, 2.6, 5.5);

  // Gap A: ramps wall to wall. Steep on the cliff side, mild on the valley side.
  ramp(985, -5.35, 2.5, 10);
  ramp(985, 0, 2.55, 7);
  ramp(985, 5.35, 2.5, 4.5);
  gap(985, 10, 2.2, 0.8);

  ramp(1092, -4.9, 2.5, 9);
  ramp(1106, 3.6, 2.8, 6.5);
  prop('cone', 1088, -1.9);
  prop('cone', 1096, 0.3);

  // Gap B: steep, mild, and a bare lane that only speed will carry.
  ramp(1210, 5.3, 2.5, 11.5);
  ramp(1210, -4.1, 3.4, 6.5);
  gap(1210, 13, 2.5, 1);

  ramp(1322, 0, 2.4, 13);
  prop('barrel', 1306, -3.6);
  prop('barrel', 1306, 3.6);

  // Gap C: the long one.
  ramp(1424, -5.35, 2.5, 12);
  ramp(1424, 0, 2.55, 8.5);
  ramp(1424, 5.35, 2.5, 6);
  gap(1424, 17, 2.8, 1.6);

  // -------------------------------------------------------------- Pillar Gauntlet
  planGauntlet(rng, 1626, 2142, pillar);
  prop('barrel', 1650, -6.3);
  prop('crate', 1742, 6.4);
  prop('barrel', 1836, -6.6);

  // -------------------------------------------------------------- The Meat Grinder
  // Narrows, with a washboard laid between the walls.
  corridor(2226, 2246, 2274, -2.4, DIFFICULTY.narrows[0], barriers, narrows);
  washboard(2252, 8, 0.065, -2.4, DIFFICULTY.narrows[0] / 2 - 0.35);
  prop('barrel', 2281, 3.6);
  prop('barrel', 2282.2, 4.6);

  drop(2326, 1.5);
  // Pillars after the landing: aim before you leave the edge.
  for (const lateral of [-6.8, -2.5, 6.4]) pillar(2388, lateral);
  for (const lateral of [-7.2, 1.7, 5.6]) pillar(2424, lateral);

  // Two ramps, one free lane, and columns waiting where the steep one lands you.
  ramp(2482, -5, 2.6, 8);
  ramp(2482, 4.9, 2.6, 11.5);
  prop('crate', 2476, -0.7);
  prop('crate', 2476.5, 0.7);
  for (const lateral of [-7, 1.2, 7.2]) pillar(2560, lateral);

  // Chicane: three walls, alternating sides.
  gate(2612, 3.6, DIFFICULTY.chicaneOpening, barriers, narrows);
  gate(2662, -3, DIFFICULTY.chicaneOpening, barriers, narrows);
  gate(2712, 3.2, DIFFICULTY.chicaneOpening, barriers, narrows);
  prop('barrel', 2686, 5.6);
  prop('barrel', 2687.2, 6.4);

  drop(2774, 2.2);
  for (const lateral of [-7.2, -3.6, 3.2, 6.6]) pillar(2834, lateral);

  // Gap D: a barrier nose splits the approach, so the choice is made early.
  barriers.push({ s0: 2884, lateral0: -0.35, s1: 2906, lateral1: -0.35 });
  ramp(2912, -4.5, 3, 11);
  ramp(2912, 4.1, 3.4, 7);
  gap(2912, 15, 2.7, 1.4);

  prop('barrel', 3004, -4.6);
  prop('barrel', 3005, -3.4);
  prop('crate', 3006.5, -5.6);
  corridor(3012, 3028, 3048, 2.2, DIFFICULTY.narrows[1], barriers, narrows);

  drop(3084, 3);
  for (const lateral of [-6.8, -3.9, 1.6, 4.4, 7.2]) pillar(3140, lateral);
  bump(3162, 0.16, 1.8);

  return {
    seed,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    bumps,
    washboards,
    ramps,
    gaps,
    drops,
    pillars,
    barriers,
    narrows,
    props,
    railBreaks: [
      [404, 424], [676, 694], [1046, 1064], [1352, 1372], [1764, 1780], [1998, 2016], [2510, 2530], [2736, 2750], [2966, 2984],
    ],
  };
}

/**
 * Pillar rows with one guaranteed opening each. Every main row puts a column on the line that
 * led through the one before, so the zone can't be driven straight; twins then punish anyone
 * still sliding. The space around the openings fills in as the zone goes on.
 */
function planGauntlet(
  rng: Rng,
  startS: number,
  endS: number,
  pillar: (s: number, lateral: number, round?: boolean) => void,
): void {
  const { spacing, opening, elsewhere, twinsFrom, twinOffset } = DIFFICULTY.gauntlet;
  const radius = 0.62;
  const limit = ROAD_HALF + 0.9;

  const row = (s: number, center: number, width: number, maxClear: number): void => {
    const round = rng.chance(0.55);
    for (const direction of [-1, 1]) {
      let edge = center + direction * (width / 2 + radius);
      let isFirst = true;
      while (direction * edge < limit - (isFirst ? 0 : radius)) {
        // Only push columns outward, so the opening never shrinks.
        const jitter = isFirst ? 0 : rng.range(0, 0.25) * direction;
        pillar(s + (isFirst ? 0 : rng.range(-1.6, 1.6)), edge + jitter + direction * 0.08, round);
        isFirst = false;
        edge += direction * (radius * 2 + maxClear);
      }
    }
  };

  let s = startS;
  let side = rng.sign();
  let center = side * rng.range(1.4, 2.2);
  for (;;) {
    const t = (s - startS) / (endS - startS);
    const width = lerp(opening[0], opening[1], t);
    const maxClear = lerp(elsewhere[0], elsewhere[1], Math.min(1, t * 1.25));
    row(s, center, width, maxClear);
    if (t > twinsFrom && rng.chance(0.75)) {
      const twinS = s + lerp(twinOffset[0], twinOffset[1], t);
      if (twinS < endS) row(twinS, center + rng.range(-0.3, 0.3), width + 0.3, maxClear + 1);
    }

    s += lerp(spacing[0], spacing[1], t);
    if (s > endS) break;
    const nextWidth = lerp(opening[0], opening[1], (s - startS) / (endS - startS));
    const shift = (nextWidth / 2 + radius + 0.35) * rng.range(1, 1.12);
    const room = ROAD_HALF - nextWidth / 2 - 0.4;
    // Mostly alternate; sometimes go the same way twice so it isn't a metronome.
    if (rng.chance(0.75)) side = side === 1 ? -1 : 1;
    if (Math.abs(center + side * shift) > room) side = side === 1 ? -1 : 1;
    center += side * shift;
  }
}

/** Barriers funnel the full road into a corridor of the given width. */
function corridor(
  funnelS: number,
  startS: number,
  endS: number,
  center: number,
  width: number,
  barriers: BarrierPlan[],
  narrows: NarrowsPlan[],
): void {
  const wall = width / 2 + BARRIER_HALF_THICKNESS;
  const outer = ROAD_HALF + 0.6;
  for (const side of [-1, 1]) {
    const lateral = center + side * wall;
    // Run the funnel slightly past the joint so it covers the straight's end face; otherwise cars snag on it.
    const slope = (lateral - side * outer) / (startS - funnelS);
    barriers.push({ s0: funnelS, lateral0: side * outer, s1: startS + 0.4, lateral1: lateral + slope * 0.4 });
    barriers.push({ s0: startS + 0.1, lateral0: lateral, s1: endS, lateral1: lateral });
  }
  narrows.push({ s: startS, length: endS - startS, lateral: center, halfWidth: width / 2 });
}

/** One chicane wall pair: angled deflectors from both road edges, leaving a single opening. */
function gate(s: number, center: number, width: number, barriers: BarrierPlan[], narrows: NarrowsPlan[]): void {
  const outer = ROAD_HALF + 0.6;
  for (const side of [-1, 1]) {
    const lateral = center + side * (width / 2 + BARRIER_HALF_THICKNESS);
    const reach = Math.abs(side * outer - lateral);
    if (reach < 1.2) continue;
    barriers.push({ s0: s - reach * 1.5, lateral0: side * outer, s1: s, lateral1: lateral });
  }
  narrows.push({ s: s - 1, length: 2, lateral: center, halfWidth: width / 2 });
}
