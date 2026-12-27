import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CourseSpec } from '../track/course-spec.ts';
import { COURSES } from '../track/courses/index.ts';
import { LIGHTNING_ALLEY } from '../track/courses/lightning-alley.ts';
import { MONSOON_GORGE } from '../track/courses/monsoon-gorge.ts';
import { eventClocks } from './conditions.ts';
import { FLASH_APART_S } from './flash.ts';
import { Lightning } from './lightning.ts';
import { Storm } from './storm.ts';
import { StrikeClock } from './strike-clock.ts';
import { Timeline } from './timeline.ts';

/** The system's setting for less motion, as the browser would tell it. */
const lessMotion = { matches: false };
Object.assign(globalThis, { matchMedia: () => lessMotion });

/** The two that are known to have it, released or not, and whatever else is on the menu. */
const stormy = [...new Set([MONSOON_GORGE, LIGHTNING_ALLEY, ...COURSES])].filter((spec) => spec.weather?.lightningEvery || spec.plan(1).strikes.length > 0);
const FPS = 60;

/** The same parts as in the game, put together the same way. */
function stormOf({ plan: planOf, weather }: CourseSpec, seed: number): { storm: Storm; timeline: Timeline; signs: number } {
  const plan = planOf(seed);
  const clocks = eventClocks(plan);
  const far = weather?.lightningEvery ? new Lightning(plan.seed, weather.lightningEvery) : null;
  return { storm: new Storm(far, clocks.filter((c) => c instanceof StrikeClock)), timeline: new Timeline(clocks, null), signs: plan.strikes.length };
}

interface Run {
  /** When the picture began to brighten, each time. A second beat would be one more. */
  rises: number[];
  peak: number;
  thunder: number;
  /** Brightness, frame by frame. */
  frames: number[];
  history: readonly number[];
}

/** From the start until the car is past the finish, or for so many seconds. `speedAt`: m/s after so many seconds. */
function run(spec: CourseSpec, seed: number, speedAt: (t: number) => number, forSeconds = Infinity): Run {
  const { storm, timeline } = stormOf(spec, seed);
  const out: Run = { rises: [], peak: 0, thunder: 0, frames: [], history: [] };
  storm.onThunder = () => out.thunder++;
  let [s, was, isRising] = [0, 0, false];
  for (let i = 0; s < spec.lengthM + 60 && i < forSeconds * FPS; i++) {
    s += speedAt(i / FPS) / FPS;
    timeline.update(1 / FPS, s);
    storm.show(timeline.elapsed, true);
    const now = Math.max(storm.glow, storm.glare);
    if (now > was && !isRising) out.rises.push(timeline.elapsed);
    if (now !== was) isRising = now > was;
    out.peak = Math.max(out.peak, now);
    out.frames.push(now);
    was = now;
  }
  out.history = timeline.history();
  return out;
}

const DRIVERS: readonly [string, (t: number) => number][] = [
  ...[8, 14, 20, 28, 40, 55].map((v): [string, (t: number) => number] => [`${v} m/s`, () => v]),
  ['foot down', (t) => Math.min(60, t * 5)],
  ['stop and go', (t) => (t % 20 < 12 ? 30 : 2)],
];

describe('lightning', () => {
  it('is where it should be', () => {
    assert.ok(stormy.includes(MONSOON_GORGE));
    assert.ok(stormy.includes(LIGHTNING_ALLEY));
  });

  it('lights the picture up once a strike, and never twice within a second', () => {
    for (const spec of stormy) {
      for (const seed of [1, 2, 3]) {
        for (const [who, speedAt] of DRIVERS) {
          const { rises, peak, thunder } = run(spec, seed, speedAt);
          const where = `${spec.name}, layout ${seed}, ${who}`;
          assert.ok(rises.length > 0 && peak > 0.9 && peak <= 1, `${where}: no lightning`);
          // The last one may have struck on the very last frame, before there was anything to see.
          assert.ok(thunder - rises.length >= 0 && thunder - rises.length <= 1, `${where}: ${thunder} strikes, ${rises.length} flashes`);
          for (let i = 1; i < rises.length; i++) assert.ok(rises[i]! - rises[i - 1]! >= FLASH_APART_S, `${where}: ${rises[i - 1]!.toFixed(2)} s and ${rises[i]!.toFixed(2)} s`);
        }
      }
    }
  });

  it('keeps to that for somebody who waits half an hour', () => {
    for (const spec of stormy) {
      const { rises } = run(spec, 1, () => 0, 1800);
      for (let i = 1; i < rises.length; i++) assert.ok(rises[i]! - rises[i - 1]! >= FLASH_APART_S, `${spec.name}: ${rises[i - 1]} s and ${rises[i]} s`);
    }
  });

  it('hits every sign, whatever the distance is doing', () => {
    for (const spec of stormy) {
      const { storm, timeline, signs } = stormOf(spec, 1);
      let [glares, was] = [0, 0];
      for (let s = 0; s < spec.lengthM; s += 0.5) {
        timeline.update(1 / FPS, s);
        storm.show(timeline.elapsed, true);
        if (storm.glare > 0 && was === 0) glares++;
        was = storm.glare;
        assert.ok(storm.glare === 0 || storm.glow === 0, `${spec.name}: both at once at ${s} m`);
      }
      assert.equal(glares, signs, spec.name);
    }
  });

  it('is the same again in a replay', () => {
    for (const spec of stormy) {
      const { frames, history } = run(spec, 1, () => 30);
      const { storm, timeline } = stormOf(spec, 1);
      storm.onThunder = () => assert.fail('thunder in a replay');
      frames.forEach((bright, i) => {
        timeline.seek((i + 1) / FPS, history);
        storm.show(timeline.elapsed, false);
        assert.ok(Math.abs(Math.max(storm.glow, storm.glare) - bright) < 1e-6, `${spec.name} after ${i / FPS} s`);
      });
    }
  });

  it('is soft and slow for whoever asked their system for less motion', () => {
    lessMotion.matches = true;
    try {
      for (const spec of stormy) {
        for (const [who, speedAt] of DRIVERS) {
          const { rises, peak, frames } = run(spec, 1, speedAt);
          assert.ok(peak > 0.05 && peak <= 0.35, `${spec.name}, ${who}: ${peak}`);
          for (let i = 1; i < rises.length; i++) assert.ok(rises[i]! - rises[i - 1]! >= FLASH_APART_S);
          for (let i = 1; i < frames.length; i++) assert.ok(frames[i]! - frames[i - 1]! < 0.04, `${spec.name}, ${who}: a jump to ${frames[i]}`);
        }
      }
    } finally {
      lessMotion.matches = false;
    }
  });
});
