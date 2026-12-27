import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIGHTNING_ALLEY } from '../track/courses/lightning-alley.ts';
import { createTrackLayout } from '../track/index.ts';
import { FLASH_APART_S, flashAt } from './flash.ts';
import { StrikeClock } from './strike-clock.ts';

const STEP = 1 / 120;

/** Moments at which it starts to get brighter. */
function rises(at: (t: number) => number, seconds: number): number[] {
  const found: number[] = [];
  let isRising = false;
  for (let t = STEP; t < seconds; t += STEP) {
    const change = at(t) - at(t - STEP);
    if (change > 1e-6 && !isRising) found.push(t);
    if (change !== 0) isRising = change > 0;
  }
  return found;
}

describe('a flash of lightning', () => {
  it('goes up once and down once, and is over within the time between two of them', () => {
    for (const calm of [false, true]) {
      assert.equal(rises((t) => flashAt(t, calm), 5).length, 1, calm ? 'calm' : 'full');
      assert.equal(flashAt(0, calm), 0);
      assert.equal(flashAt(calm ? 1.5 : FLASH_APART_S, calm), 0);
    }
  });

  it('is much softer and slower for whoever asked for less motion', () => {
    const steps = Array.from({ length: 200 }, (_, i) => i * STEP);
    const peak = Math.max(...steps.map((t) => flashAt(t, true)));
    const steepest = Math.max(...steps.map((t) => flashAt(t + STEP, true) - flashAt(t, true)));
    assert.ok(peak <= 0.31, `peak ${peak}`);
    assert.ok(steepest / STEP < 2, `rises by ${(steepest / STEP).toFixed(1)} a second`);
  });

  it('comes once to a falling sign, and only after a second in which nothing else has flashed', () => {
    const { plan } = createTrackLayout(1, LIGHTNING_ALLEY).course;
    for (const strike of plan.strikes) {
      const clock = new StrikeClock(strike);
      assert.ok(clock.boltAt >= FLASH_APART_S, `${strike.lip}: only ${clock.boltAt} s after it starts`);
      const seen = rises((t) => {
        clock.time = t;
        return clock.flash;
      }, clock.restAt + 5);
      assert.equal(seen.length, 1, `${strike.lip}`);
    }
  });
});
