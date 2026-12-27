import { clamp, smoothstep } from '../track/rng.ts';
import type { EventClock } from './timeline.ts';

/** What a sign says. Colours as in the course's other signs. */
export interface StrikeArt {
  back: string;
  glow: string;
  /** Text, height on the sign 0..1 from the top, letter size as a share of the sign's height, colour. */
  lines: readonly (readonly [string, number, number, string])[];
}

/** A sign over the road that lightning turns into a ramp. */
export interface StrikePlan {
  /** Take-off edge of the ramp it becomes: the one in `ramps` with the same edge, there from the start and never drawn. */
  lip: number;
  art: StrikeArt;
  /** Where it stands before: `sign` just hangs there, `screen` counts down from three first. */
  kind: 'sign' | 'screen';
  /** It lies still this long before the car gets there, at the speed the car is doing. */
  spareSeconds: number;
}

/** From the first crackle to the bolt, for a sign; and a screen's countdown before that. */
export const CRACKLE_S = 0.7;
export const COUNT_S = 0.95;
/** Hangs by one post, then comes down, then settles. */
export const HANG_S = 0.35;
export const FALL_S = 1.05;
const SETTLE_S = 0.5;
/** Nobody has ever driven faster than this. It has to be down for them too. */
const FASTEST_MS = 95;

/** One strike's timetable. Physics and scenery each run their own, off the same car. */
export class StrikeClock implements EventClock {
  readonly kind = 'bolt';
  readonly plan: StrikePlan;
  time = -1;

  constructor(plan: StrikePlan) {
    this.plan = plan;
  }

  /** The bolt itself, in seconds after the start. */
  get boltAt(): number {
    return CRACKLE_S + (this.plan.kind === 'screen' ? COUNT_S * 3 : 0);
  }

  /** When it has come to rest. */
  get restAt(): number {
    return this.boltAt + HANG_S + FALL_S + SETTLE_S;
  }

  reset(): void {
    this.time = -1;
  }

  /** Early enough for the car as it is now, and for one that picks up speed on the way. */
  advance(dt: number, carS: number, speed: number): void {
    if (this.time >= 0) {
      this.time += dt;
      return;
    }
    const ahead = this.plan.lip - carS;
    const least = this.restAt * Math.min(FASTEST_MS, Math.max(28, speed * 1.35));
    if (ahead > 0 && ahead < Math.max(least, speed * (this.restAt + this.plan.spareSeconds))) this.time = 0;
  }

  apart(carS: number): number {
    return Math.abs(this.plan.lip - carS);
  }

  /** Seconds since the bolt, negative before. */
  get struck(): number {
    return this.time < 0 ? -Infinity : this.time - this.boltAt;
  }

  /** Which number is on the screen: 3, 2, 1, and 0 when it isn't counting. */
  get count(): number {
    if (this.plan.kind !== 'screen' || this.time < 0) return 0;
    return Math.max(0, 3 - Math.floor(this.time / COUNT_S));
  }

  /** How far down it is: 0 standing, 1 lying on the road. */
  get down(): number {
    const t = (this.struck - HANG_S) / FALL_S;
    return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (0.7 + 0.3 * t);
  }

  /** One corner lets go first. */
  get lean(): number {
    const { struck } = this;
    return struck < 0 ? 0 : smoothstep(struck / HANG_S) * (1 - this.down);
  }

  /** A shudder after it lands, dying away. */
  get shudder(): number {
    const t = this.struck - HANG_S - FALL_S;
    return t < 0 || t > SETTLE_S ? 0 : Math.sin(t * 34) * (1 - t / SETTLE_S) ** 2;
  }

  /** How bright the flash is, 0..1, in two beats. */
  get flash(): number {
    const { struck } = this;
    if (struck < 0 || struck > 0.6) return 0;
    return Math.max(clamp(1 - struck / 0.14, 0, 1), 0.85 * clamp(1 - Math.abs(struck - 0.24) / 0.2, 0, 1));
  }
}
