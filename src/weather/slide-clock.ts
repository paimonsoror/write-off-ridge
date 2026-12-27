import type { SlidePlan } from '../track/course-plan.ts';
import type { EventClock } from './timeline.ts';

/** Where the leading edge starts, up on the cliff, and the road edge it comes down on. */
const TOP = -46;
const EDGE = -9;
export const SLIDE_FALL_S = 2.4;
const POWER = 1.6;
/** Speed of the edge as it meets the road, kept from there on. */
const RUN = ((EDGE - TOP) * POWER) / SLIDE_FALL_S;
/** The snow that hits you is still moving for this long after its edge has gone by. */
const SHOVE_S = 1.1;
/** As a wind: enough to carry a car to the rail. */
const SHOVE_MS = 138;
/** It has settled this long after it reached the road. */
const SETTLE_S = 2;

/** One avalanche's timetable. Physics and scenery each run their own, off the same car. */
export class SlideClock implements EventClock {
  readonly plan: SlidePlan;
  /** Seconds since it broke loose, or negative while it is still up there. */
  time = -1;

  constructor(plan: SlidePlan) {
    this.plan = plan;
  }

  reset(): void {
    this.time = -1;
  }

  /** It goes when the car is `leadSeconds` away, whatever its speed, so it is always a close thing. */
  advance(dt: number, carS: number, speed: number): void {
    if (this.time >= 0) {
      this.time += dt;
      return;
    }
    const ahead = this.plan.s - this.plan.halfLength - carS;
    if (ahead > -this.plan.halfLength && speed > 3 && ahead < speed * this.plan.leadSeconds) this.time = 0;
  }

  get isMoving(): boolean {
    return this.time > 0 && this.time < SLIDE_FALL_S + SETTLE_S;
  }

  /** Lateral position of the leading edge. */
  get front(): number {
    const { time } = this;
    if (time < 0) return -Infinity;
    return time < SLIDE_FALL_S ? TOP + (EDGE - TOP) * (time / SLIDE_FALL_S) ** POWER : EDGE + RUN * (time - SLIDE_FALL_S);
  }

  covers(s: number, lateral: number): boolean {
    return this.time > 0 && lateral < this.front && Math.abs(s - this.plan.s) < this.plan.halfLength;
  }

  /** Push toward the valley on whatever stands in it, as a wind speed. */
  pushAt(s: number, lateral: number): number {
    if (!this.covers(s, lateral)) return 0;
    const since = (this.front - lateral) / RUN;
    return since < SHOVE_S ? SHOVE_MS * (1 - since / SHOVE_S) : 0;
  }
}
