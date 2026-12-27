import type { Centerline } from '../track/centerline.ts';
import type { CoursePlan, FloodPlan, GapPlan } from '../track/course-plan.ts';
import { clamp, smoothstep } from '../track/rng.ts';
import type { EventClock } from './timeline.ts';

/** The stone face coughs and dribbles for this long before it lets go. */
export const FLOOD_WARN_S = 1.3;
/** How fast the water runs down the road, m/s, and how much of that a car in it takes on. */
export const FLOOD_MS = 26;
const CARRY = 0.92;
/** The front is a slope this long, never a step. */
export const FRONT_M = 11;
/** At any one place it stays deep this long, then drains, and then the next surge comes: nobody is left in the pit. */
export const DEEP_S = 6;
export const DRAIN_S = 2;
export const PERIOD_S = 12;
/** It wells up over this many metres of road where it bursts out. */
export const MOUTH_M = 12;
/** It is off the road and over the edge within this much of its end. */
export const RUN_OFF_M = 36;
/** Deeper over the pit and well past its far lip, so that nothing catches there. */
export const PIT_EXTRA_M = 0.3;
const PIT_AFTER_M = 26;
/** The river under the bridge: how far below the road, and how fast it crosses toward the valley. */
export const RIVER_BELOW_M = 2;
const RIVER_MS = 2.6;
/** The road is a trough: the water runs back from the cliff and the rail toward its middle, this fast at the sides. */
const TROUGH_MS = 2.6;
/** Height of the waves on a thin film of water, and what a full flood adds. */
export const SWELL_M = 0.05;
export const SWELL_DEEP_M = 0.13;
/** Less than this only wets the wheels. */
const SHALLOW_M = 0.06;

/** One flood's timetable, and how deep it is at any place and time. */
export class FloodClock implements EventClock {
  readonly kind = 'water';
  readonly plan: FloodPlan;
  readonly pit: GapPlan | null;
  time = -1;

  constructor(plan: FloodPlan, gaps: readonly GapPlan[]) {
    this.plan = plan;
    this.pit = gaps.find((g) => g.s0 > plan.s && g.s1 < plan.endS) ?? null;
  }

  reset(): void {
    this.time = -1;
  }

  /** It breaks out ahead of the car, just too late to turn back and just too soon to be through. */
  advance(dt: number, carS: number, speed: number): void {
    if (this.time >= 0) {
      this.time += dt;
      return;
    }
    const ahead = this.plan.s - carS;
    if (ahead > -MOUTH_M && speed > 3 && ahead < speed * (this.plan.leadSeconds + FLOOD_WARN_S)) this.time = 0;
  }

  apart(carS: number): number {
    return Math.max(0, this.plan.s - carS, carS - this.plan.endS);
  }

  /** Seconds since the water broke out; negative during the warning. */
  get burst(): number {
    return this.time - FLOOD_WARN_S;
  }

  /** Seconds since the latest surge reached a place, or negative if none has yet. */
  lagAt(s: number): number {
    if (this.time < 0) return -1;
    const lag = this.burst - Math.max(0, s - this.plan.s) / FLOOD_MS;
    return lag < 0 ? lag : lag % PERIOD_S;
  }

  /** Share of its full depth there is at a place, 0..1. */
  fillAt(s: number): number {
    const lag = this.lagAt(s);
    if (lag <= 0) return 0;
    return clamp((lag * FLOOD_MS) / FRONT_M, 0, 1) * (1 - smoothstep((lag - DEEP_S) / DRAIN_S));
  }

  /** Metres of water over the road at full flood. Over the pit, over where the road would be. */
  fullDepthAt(s: number): number {
    const { plan, pit } = this;
    const ends = smoothstep((s - plan.s + MOUTH_M) / MOUTH_M) * (1 - smoothstep((s - plan.endS + RUN_OFF_M) / RUN_OFF_M));
    const extra = pit ? smoothstep((s - pit.s0 + 22) / 20) * (1 - smoothstep((s - pit.s1 - PIT_AFTER_M) / 20)) * PIT_EXTRA_M : 0;
    return (plan.depth + extra) * ends;
  }

  isPit(s: number): boolean {
    return this.pit !== null && s > this.pit.s0 && s < this.pit.s1;
  }

  /** Height of the surface over the line of the road, or -Infinity where there is no water worth the name. */
  levelAt(s: number): number {
    const depth = this.fullDepthAt(s) * this.fillAt(s);
    if (this.isPit(s)) return -RIVER_BELOW_M + (depth > 0 ? (RIVER_BELOW_M + this.fullDepthAt(s)) * this.fillAt(s) : 0);
    return depth > SHALLOW_M ? depth : -Infinity;
  }

  /** Waves on top of `levelAt`, as drawn. */
  swellAt(s: number, lateral: number): number {
    const down = s - this.plan.s;
    const t = this.time;
    const wave = Math.sin(down * 0.42 - t * 5.1 + lateral * 0.5) * 0.5 + Math.sin(down * 0.9 + lateral * 1.3 - t * 7.7) * 0.3 + Math.sin(lateral * 1.9 + t * 3.3) * 0.2;
    return wave * (SWELL_M + SWELL_DEEP_M * this.fillAt(s));
  }

  /** Down the road, and across it toward the valley, m/s. */
  runAt(s: number, lateral: number): { along: number; across: number } {
    const fill = this.fillAt(s);
    const deep = clamp((this.fullDepthAt(s) * fill) / (this.plan.depth * 0.6), 0, 1);
    run.along = FLOOD_MS * CARRY * deep;
    run.across = (this.isPit(s) ? RIVER_MS * (1 - fill) : 0) - TROUGH_MS * deep * clamp((Math.abs(lateral) - 2.5) / 4.5, 0, 1) * Math.sign(lateral);
    return run;
  }
}

const run = { along: 0, across: 0 };

export const floodClocks = (plan: CoursePlan): FloodClock[] => plan.floods.map((flood) => new FloodClock(flood, plan.gaps));

/** World height of a flood's surface at a place on the road, waves and all, or -Infinity. */
export const floodSurface = (line: Centerline, flood: FloodClock, s: number, lateral: number): number => {
  const level = flood.levelAt(s);
  return level === -Infinity ? level : line.surfaceY(s) + level + flood.swellAt(s, lateral);
};
