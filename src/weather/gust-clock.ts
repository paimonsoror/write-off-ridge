import { clamp, smoothstep } from '../track/rng.ts';
import type { EventClock } from './timeline.ts';

/** A gust that belongs to one place, and is always there when the car is. */
export interface GustPlan {
  /** Where it does its worst: the take-off edge of a jump, or the middle of an open stretch. */
  s: number;
  /** Socks and flags are up this long before the car arrives, whatever its speed. */
  leadSeconds: number;
  /** How long it blows at full strength: long enough for a slow car to get there. The push itself ends with the place. */
  holdSeconds: number;
  /** m/s² on a car in the air, + = to the right. Taller vehicles get up to twice that. */
  push: number;
}

export const GUST_BUILD_S = 0.9;
export const GUST_FADE_S = 1.8;
/** It starts at least this far ahead of the car, so that whoever is careful gets the longest look at it. */
const LEAST_AHEAD_M = 95;
/** It pushes from here before the place to about where a jump comes down, and dies away over the last few metres. */
const BEFORE_M = 55;
const AFTER_M = 50;
const EDGE_M = 12;

/** One gust's timetable. Physics and scenery each run their own, off the same car. */
export class GustClock implements EventClock {
  readonly kind = 'wind';
  readonly plan: GustPlan;
  time = -1;

  constructor(plan: GustPlan) {
    this.plan = plan;
  }

  reset(): void {
    this.time = -1;
  }

  advance(dt: number, carS: number, speed: number): void {
    if (this.time >= 0) {
      this.time += dt;
      return;
    }
    const ahead = this.plan.s - carS;
    if (ahead > 0 && ahead < Math.max(LEAST_AHEAD_M, speed * this.plan.leadSeconds)) this.time = 0;
  }

  apart(carS: number): number {
    return Math.max(0, Math.abs(this.plan.s - carS) - BEFORE_M);
  }

  /** How hard it blows, 0..1. */
  get blow(): number {
    const { time, plan } = this;
    if (time < 0) return 0;
    return smoothstep(time / GUST_BUILD_S) * (1 - smoothstep((time - GUST_BUILD_S - plan.holdSeconds) / GUST_FADE_S));
  }

  /** Sideways acceleration at a distance along the course, m/s² on a car in the air. */
  pushAt(s: number): number {
    const from = s - (this.plan.s - BEFORE_M);
    const to = this.plan.s + AFTER_M - s;
    if (from <= 0 || to <= 0) return 0;
    return this.plan.push * this.blow * clamp(Math.min(from, to) / EDGE_M, 0, 1);
  }
}
