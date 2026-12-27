import type { WeatherConditions } from './conditions.ts';

/** Something that waits on the mountain until the car is near. */
export interface EventClock {
  readonly kind: 'snow' | 'water' | 'wind' | 'bolt';
  /** Seconds since it broke loose, or negative while it is still up there. */
  time: number;
  advance(dt: number, carS: number, speed: number): void;
  /** Metres of road between the car and the nearest part of it. */
  apart(carS: number): number;
  reset(): void;
}

/** Faster than this between two frames was a cut, not a car. */
const CUT_MS = 140;

/** Notes of how far the car had got, this many a second, for ten minutes. */
const NOTES_HZ = 4;
const NOTES = NOTES_HZ * 600;

/**
 * What the scenery shows of the weather, and when. During a run it keeps step with the physics, so
 * that the snow you see is the snow that pushes you; in a replay the physics stands still and it goes
 * by the times written down. Without physics, as on the dev pages, it watches the car itself.
 */
export class Timeline {
  /** Seconds of `update` since the last reset. */
  elapsed = 0;
  readonly clocks: readonly EventClock[];
  /** Called the moment one breaks loose in a run, and not when a replay shows it again. */
  onStart?: (clock: EventClock) => void;
  private readonly conditions: WeatherConditions | null;
  private readonly starts: number[];
  private readonly notes = new Float32Array(NOTES);
  private stepsSeen = 0;
  private isLed = false;
  private was = NaN;
  private speed = 0;

  constructor(clocks: readonly EventClock[], conditions: WeatherConditions | null) {
    this.clocks = clocks;
    this.conditions = conditions;
    this.starts = clocks.map(() => Infinity);
    this.reset();
  }

  update(dt: number, distance: number): void {
    const { clocks, conditions, starts } = this;
    this.elapsed += dt;
    const isStepped = conditions !== null && conditions.steps !== this.stepsSeen;
    if (isStepped) {
      this.stepsSeen = conditions.steps;
      this.isLed = true;
    }
    if (dt > 0) {
      const speed = Math.max(0, distance - this.was) / dt;
      // Smoothed: the distance arrives once a frame, the physics step does not.
      if (speed < CUT_MS) this.speed += (speed - this.speed) * Math.min(1, dt * 10);
      this.was = distance;
      this.notes[Math.min(NOTES - 1, Math.floor(this.elapsed * NOTES_HZ))] = distance;
    }
    for (let i = 0; i < clocks.length; i++) {
      const clock = clocks[i]!;
      if (isStepped) clock.time = conditions.clocks[i]!.time;
      else if (clock.time >= 0) clock.time += dt;
      else if (this.elapsed >= starts[i]!) clock.time = this.elapsed - starts[i]!;
      else if (!this.isLed) clock.advance(dt, distance, this.speed);
      if (clock.time < 0 || starts[i] !== Infinity) continue;
      starts[i] = this.elapsed - clock.time;
      this.onStart?.(clock);
    }
  }

  /** Where the car was at some moment of the last run. */
  distanceAt(seconds: number): number {
    return this.notes[Math.min(NOTES - 1, Math.max(0, Math.floor(seconds * NOTES_HZ)))]!;
  }

  history(): readonly number[] {
    return [...this.starts];
  }

  seek(seconds: number, history: readonly number[]): void {
    this.elapsed = seconds;
    // From here on it runs by itself, until the physics moves again.
    this.isLed = true;
    this.stepsSeen = this.conditions?.steps ?? 0;
    this.was = NaN;
    for (let i = 0; i < this.clocks.length; i++) {
      const start = history[i] ?? Infinity;
      this.starts[i] = start;
      this.clocks[i]!.time = seconds >= start ? seconds - start : -1;
    }
  }

  reset(): void {
    this.elapsed = 0;
    this.isLed = false;
    this.stepsSeen = this.conditions?.steps ?? 0;
    this.was = NaN;
    this.speed = 0;
    this.starts.fill(Infinity);
    for (const clock of this.clocks) clock.reset();
  }
}
