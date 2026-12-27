import type { TrackZone } from '../shared/contract.ts';
import type { SheepName } from './models/sheep.ts';
import type { GustPlan } from '../weather/gust-clock.ts';
import type { StrikePlan } from '../weather/strike-clock.ts';
import type { PatchPlan } from '../weather/patches.ts';
import type { Key, SurfaceStep } from './centerline.ts';
import { createRng, lerp } from './rng.ts';
import type { Rng } from './rng.ts';

/**
 * What a course is made of: where every hazard sits and how mean it is. Pure numbers, no geometry.
 * The courses themselves are in `courses/`. Lateral positions are metres from the centreline,
 * + = right (valley side), - = left (cliff side).
 */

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
  /** False: solid as ever, but something else lies there to be looked at. */
  isDrawn?: boolean;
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
  kind: 'barrel' | 'cone' | 'crate' | 'snowman' | 'snowball' | 'gate_pole' | 'duck' | 'coin' | 'pot' | 'sheep' | 'trampoline' | 'toilet';
  s: number;
  lateral: number;
  yaw: number;
  /** Which sheep. */
  who?: SheepName;
  /** Waits on the cliff instead, on the first ledge above this height. */
  ledge?: number;
  /** Stands on something this high, such as others of its kind. */
  lift?: number;
}

/** A prop that stays put until the car is near, then comes at it. */
export interface ThrowPlan {
  /** Index into `props`. */
  prop: number;
  /** Where it is going to cross the road, and how long before the car gets there it is let go. */
  s: number;
  leadSeconds: number;
  /** m/s down the course and out over the road, and off the ground if it jumps. */
  along: number;
  across: number;
  up?: number;
}

/** A slope that lets go as the car comes by and buries the road. */
export interface SlidePlan {
  s: number;
  halfLength: number;
  leadSeconds: number;
  /** Metres of snow it leaves. */
  depth: number;
}

/** A river that takes to the road ahead of the car and carries it along, over whatever is missing. */
export interface FloodPlan {
  /** Where it breaks out, and where the last of it has gone over the edge. */
  s: number;
  endS: number;
  leadSeconds: number;
  depth: number;
}

/** The lane the plough has cleared, down to where the driver gave up. */
export interface ClearedPlan {
  center: readonly Key[];
  halfWidth: number;
  endS: number;
}

/** A vehicle somebody has left standing in the road. Solid. */
export interface ParkedPlan {
  kind: 'plough' | 'car' | 'tractor';
  s: number;
  lateral: number;
}

/** Words and stripes painted on the asphalt. */
export interface RoadMarkPlan {
  text: 'slow' | 'jump';
  s: number;
  length: number;
  lateral: number;
  halfWidth: number;
}

export interface CoursePlan {
  seed: number;
  /** Start line to finish line. */
  lengthM: number;
  zones: readonly TrackZone[];
  heading: readonly Key[];
  grade: readonly Key[];
  /** Extra lean of the road: metres it falls per metre toward the right. For where something has given way. */
  bank?: readonly Key[];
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
  /** The same for the second rail of a bridge. */
  railBreaksLeft?: readonly (readonly [number, number])[];
  roadMarks: readonly RoadMarkPlan[];
  /** What the weather has done. */
  patches: readonly PatchPlan[];
  cleared: ClearedPlan | null;
  slides: readonly SlidePlan[];
  floods: readonly FloodPlan[];
  gusts: readonly GustPlan[];
  strikes: readonly StrikePlan[];
  throws: readonly ThrowPlan[];
  parked: readonly ParkedPlan[];
}

/** How steep the ground falls away after a gap, and for how long. */
const GAP_LANDING: Pick<GapPlan, 'landingGrade' | 'holdM' | 'easeM'> = { landingGrade: 0.05, holdM: 14, easeM: 75 };

export const COIN_THICK = 0.15;

/** Collects a course's hazards, applying `DIFFICULTY` on the way in. */
export class PlanBuilder {
  readonly rng: Rng;
  readonly bumps: BumpPlan[] = [];
  readonly washboards: WashboardPlan[] = [];
  readonly ramps: RampPlan[] = [];
  readonly gaps: GapPlan[] = [];
  readonly drops: SurfaceStep[] = [];
  readonly pillars: PillarPlan[] = [];
  readonly barriers: BarrierPlan[] = [];
  readonly narrows: NarrowsPlan[] = [];
  readonly props: PropPlan[] = [];
  readonly roadMarks: RoadMarkPlan[] = [];
  readonly patches: PatchPlan[] = [];
  readonly slides: SlidePlan[] = [];
  readonly floods: FloodPlan[] = [];
  readonly gusts: GustPlan[] = [];
  readonly strikes: StrikePlan[] = [];
  readonly throws: ThrowPlan[] = [];
  readonly parked: ParkedPlan[] = [];
  cleared: ClearedPlan | null = null;
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
    this.rng = createRng(seed);
  }

  bump(s: number, height: number, length: number, lateral = 0, halfWidth = ROAD_HALF): void {
    this.bumps.push({ s, height: height * DIFFICULTY.bumpHeight, length, lateral, halfWidth });
  }

  washboard(s: number, ridges: number, height: number, lateral: number, halfWidth: number): void {
    this.washboards.push({ s, ridges, pitch: 1.9, height: height * DIFFICULTY.bumpHeight, lateral, halfWidth });
  }

  ramp(lip: number, lateral: number, halfWidth: number, angle: number, straight = 2.6): void {
    this.ramps.push({ lip, lateral, halfWidth, angle, straight });
  }

  gap(s: number, length: number, depth: number, drop: number, landing = GAP_LANDING): void {
    this.gaps.push({ s0: s, s1: s + length * DIFFICULTY.gapLength, depth: depth * DIFFICULTY.pitDepth, drop, ...landing });
  }

  drop(s: number, height: number): void {
    this.drops.push({ s0: s, s1: s + 0.5, drop: height * DIFFICULTY.dropHeight, landingGrade: 0.045, holdM: 12, easeM: 70 });
  }

  prop(kind: PropPlan['kind'], s: number, lateral: number, yaw = this.rng.range(0, Math.PI)): void {
    this.props.push({ kind, s, lateral, yaw });
  }

  /** A rubber duck, looking up the course at whoever is coming. */
  duck(s: number, lateral: number, yaw = this.rng.range(-0.45, 0.45)): void {
    this.props.push({ kind: 'duck', s, lateral, yaw });
  }

  /** Somebody woolly, looking up the course at whoever is coming. */
  sheep(s: number, lateral: number, who: SheepName = 'ewe', yaw = this.rng.range(-0.35, 0.35), lift = 0): void {
    this.props.push({ kind: 'sheep', s, lateral, yaw, who, ...(lift > 0 && { lift }) });
  }

  /** One that waits on the bank and jumps the road, `leadSeconds` before the car is under it. */
  leap(s: number, who: SheepName, leadSeconds: number, across: number, up: number): void {
    this.throws.push({ prop: this.props.length, s, leadSeconds, along: 0, across, up });
    this.props.push({ kind: 'sheep', s, lateral: 0, yaw: Math.PI / 2, who, ledge: 1.4 });
  }

  /** Two abreast, a headlamp each: from up the road, a car. */
  car(s: number, lateral: number, left: SheepName = 'ewe', right: SheepName = 'ewe'): void {
    this.sheep(s, lateral - 0.72, left, 0);
    this.sheep(s + this.rng.range(-0.2, 0.2), lateral + 0.72, right, 0);
  }

  /** And two on top: something bigger. */
  lorry(s: number, lateral: number, top: SheepName): void {
    for (const side of [-0.72, 0.72]) this.sheep(s, lateral + side, 'ewe', 0);
    for (const side of [-0.72, 0.72]) this.sheep(s, lateral + side, side < 0 ? top : 'ewe', 0, 1.1);
  }

  /** Gold coins in a pile. */
  coins(s: number, lateral: number, count: number): void {
    for (let i = 0; i < count; i++) this.props.push({ kind: 'coin', s: s + this.rng.range(-0.05, 0.05), lateral: lateral + this.rng.range(-0.05, 0.05), yaw: this.rng.range(0, Math.PI), lift: i * (COIN_THICK + 0.004) });
  }

  pillar(s: number, lateral: number, round = this.rng.chance(0.5)): void {
    const { rng } = this;
    this.pillars.push({ s, lateral, size: round ? rng.range(0.55, 0.7) : rng.range(0.5, 0.62), round, height: rng.range(5, 6.4) });
  }

  mark(text: RoadMarkPlan['text'], s: number, length: number, lateral: number, halfWidth: number): void {
    this.roadMarks.push({ text, s, length, lateral, halfWidth });
  }

  /** Something heavy on a ledge at `from` that lets go as the car nears `s`. */
  snowball(from: number, s: number, leadSeconds: number, across: number, along: number, ledge = 13): void {
    this.throws.push({ prop: this.props.length, s, leadSeconds, along, across });
    this.props.push({ kind: 'snowball', s: from, lateral: 0, yaw: this.rng.range(0, Math.PI), ledge });
  }

  gust(s: number, leadSeconds: number, holdSeconds: number, push: number): void {
    this.gusts.push({ s, leadSeconds, holdSeconds, push });
  }

  park(s: number, lateral: number, kind: ParkedPlan['kind'] = 'car'): void {
    this.parked.push({ kind, s, lateral });
  }

  ice(s: number, lateral: number, halfLength: number, halfWidth: number): void {
    this.patches.push({ kind: 'ice', s, lateral, halfLength, halfWidth, depth: 0 });
  }

  water(s: number, lateral: number, halfLength: number, halfWidth: number, depth: number): void {
    this.patches.push({ kind: 'water', s, lateral, halfLength, halfWidth, depth });
  }

  drift(s: number, lateral: number, halfLength: number, halfWidth: number, depth: number): void {
    this.patches.push({ kind: 'drift', s, lateral, halfLength, halfWidth, depth });
  }

  /** The finished plan, given what is not collected here. */
  finish(place: Pick<CoursePlan, 'lengthM' | 'zones' | 'heading' | 'grade' | 'bank' | 'railBreaks' | 'railBreaksLeft'>): CoursePlan {
    const { seed, bumps, washboards, ramps, gaps, drops, pillars, barriers, narrows, props, roadMarks, patches, cleared, slides, floods, gusts, strikes, throws, parked } = this;
    return { seed, ...place, bumps, washboards, ramps, gaps, drops, pillars, barriers, narrows, props, roadMarks, patches, cleared, slides, floods, gusts, strikes, throws, parked };
  }

  /**
   * Pillar rows with one guaranteed opening each. Every main row puts a column on the line that
   * led through the one before, so the zone can't be driven straight; twins then punish anyone
   * still sliding. The space around the openings fills in as the zone goes on.
   */
  gauntlet(startS: number, endS: number): void {
    const { rng } = this;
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
          this.pillar(s + (isFirst ? 0 : rng.range(-1.6, 1.6)), edge + jitter + direction * 0.08, round);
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
  corridor(funnelS: number, startS: number, endS: number, center: number, width: number): void {
    const wall = width / 2 + BARRIER_HALF_THICKNESS;
    const outer = ROAD_HALF + 0.6;
    for (const side of [-1, 1]) {
      const lateral = center + side * wall;
      // Run the funnel slightly past the joint so it covers the straight's end face; otherwise cars snag on it.
      const slope = (lateral - side * outer) / (startS - funnelS);
      this.barriers.push({ s0: funnelS, lateral0: side * outer, s1: startS + 0.4, lateral1: lateral + slope * 0.4 });
      this.barriers.push({ s0: startS + 0.1, lateral0: lateral, s1: endS, lateral1: lateral });
    }
    this.narrows.push({ s: startS, length: endS - startS, lateral: center, halfWidth: width / 2 });
  }

  /** One chicane wall pair: angled deflectors from both road edges, leaving a single opening. */
  gate(s: number, center: number, width: number): void {
    const outer = ROAD_HALF + 0.6;
    for (const side of [-1, 1]) {
      const lateral = center + side * (width / 2 + BARRIER_HALF_THICKNESS);
      const reach = Math.abs(side * outer - lateral);
      if (reach < 1.2) continue;
      this.barriers.push({ s0: s - reach * 1.5, lateral0: side * outer, s1: s, lateral1: lateral });
    }
    this.narrows.push({ s: s - 1, length: 2, lateral: center, halfWidth: width / 2 });
  }
}
