import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MONSOON_GORGE } from '../track/courses/monsoon-gorge.ts';
import { createTrackLayout } from '../track/layout.ts';
import { DEEP_S, DRAIN_S, FLOOD_MS, FLOOD_WARN_S, FRONT_M, FloodClock, PERIOD_S, RIVER_BELOW_M, SWELL_DEEP_M, SWELL_M } from './flood-clock.ts';
import { Timeline } from './timeline.ts';

const STEP = 1 / 120;
const layout = createTrackLayout(1, MONSOON_GORGE);
const { course, obstacles } = layout;
const conditions = layout.conditions!;
const water = conditions.water!;
const { line, plan } = course;
const flood = plan.floods[0]!;
const pit = plan.gaps.find((g) => g.s0 > flood.s && g.s1 < flood.endS)!;

/** Drives at a steady speed until the water has been out for `seconds`; says where the car had got when it broke out. */
function run(speed: number, seconds: number): number {
  conditions.reset!();
  let s = flood.s - 260;
  let brokeOut = NaN;
  let since = -FLOOD_WARN_S;
  for (let i = 0; i < 120 * 60 && since < seconds; i++) {
    const before = water.surfaceAt(line.point(flood.s + 1, 0));
    s += speed * STEP;
    conditions.advance!(STEP, line.point(s, 0), () => {});
    if (since > -FLOOD_WARN_S || conditions.clocks[0]!.time >= 0) since += STEP;
    if (Number.isNaN(brokeOut) && before === -Infinity && water.surfaceAt(line.point(flood.s + 1, 0)) > -Infinity) brokeOut = s;
  }
  return brokeOut;
}

const depthAt = (s: number, lateral = 0): number => water.surfaceAt(line.point(s, lateral)) - line.surfaceY(s);

describe('the flash flood', () => {
  it('breaks out just ahead of the car, whatever its speed', () => {
    for (const speed of [12, 22, 35, 55]) {
      const ahead = (flood.s - run(speed, 1)) / speed;
      assert.ok(ahead > 1 && ahead < 3, `${speed} m/s: ${ahead.toFixed(2)} s ahead`);
    }
  });

  it('is deep enough to float a car everywhere between the face and the spill, most of all over the pit', () => {
    run(25, 0);
    const clock = new FloodClock(flood, plan.gaps);
    assert.equal(clock.pit, pit);
    for (let s = flood.s + 2; s < flood.endS - 40; s += 4) assert.ok(clock.fullDepthAt(s) >= 1.05, `${s}: ${clock.fullDepthAt(s)}`);
    for (let s = pit.s0; s < pit.s1 + 22; s += 2) assert.ok(clock.fullDepthAt(s) >= 1.5, `${s}: ${clock.fullDepthAt(s)}`);
    assert.ok(clock.fullDepthAt(flood.endS) < 0.05 && clock.fullDepthAt(flood.s - 13) < 0.05);
  });

  it('comes as a slope, runs with the road and stays between the cliff and the rail', () => {
    run(25, 2.5);
    const front = flood.s + 2.5 * FLOOD_MS;
    let steepest = 0;
    for (let s = flood.s - 5; s < pit.s0 - 1; s += 0.5) {
      const [a, b] = [Math.max(0, depthAt(s)), Math.max(0, depthAt(s + 0.5))];
      // Its very toe is too shallow to count as water.
      if (b > 0) steepest = Math.max(steepest, (a - b) / 0.5);
    }
    assert.ok(steepest > 0 && steepest < flood.depth / FRONT_M + (SWELL_M + SWELL_DEEP_M) * 0.6, `${steepest}`);
    assert.equal(depthAt(front + 3), -Infinity);
    assert.equal(depthAt(front - 25, 13), -Infinity);
    const at = line.point(front - 25, 0);
    const out = { x: 0, y: 0, z: 0 };
    water.currentAt(at, out);
    const ahead = line.point(front - 24, 0);
    const along = out.x * (ahead.x - at.x) + out.y * (ahead.y - at.y) + out.z * (ahead.z - at.z);
    assert.ok(along > 20 && Math.abs(Math.hypot(out.x, out.y, out.z) - along) < 0.5, `${along}`);
  });

  it('runs back toward the middle of the road from both sides', () => {
    run(25, 3);
    const s = flood.s + 40;
    const { right } = line.frame(s);
    const out = { x: 0, y: 0, z: 0 };
    for (const lateral of [-7, 7]) {
      water.currentAt(line.point(s, lateral), out);
      assert.ok((out.x * right.x + out.z * right.z) * Math.sign(lateral) < -1.5, `${lateral}`);
    }
  });

  it('leaves a river in the pit before and after, running toward the valley', () => {
    const middle = (pit.s0 + pit.s1) / 2;
    conditions.reset!();
    const out = { x: 0, y: 0, z: 0 };
    assert.ok(Math.abs(depthAt(middle) + RIVER_BELOW_M) <= SWELL_M);
    assert.equal(depthAt(pit.s0 - 3), -Infinity);
    water.currentAt(line.point(middle, 0), out);
    const { right } = line.frame(middle);
    assert.ok(out.x * right.x + out.z * right.z > 2);
    run(25, (middle - flood.s) / FLOOD_MS + DEEP_S + DRAIN_S + 0.2);
    assert.ok(Math.abs(depthAt(middle) + RIVER_BELOW_M) <= SWELL_M);
  });

  it('comes again, so that nobody has to stay in the pit', () => {
    const clock = new FloodClock(flood, plan.gaps);
    for (const after of [0.3, 3, 7, 10]) {
      const s = pit.s0 + 5;
      clock.time = FLOOD_WARN_S + (s - flood.s) / FLOOD_MS + after;
      const first = clock.levelAt(s);
      clock.time += PERIOD_S;
      assert.ok(Math.abs(clock.levelAt(s) - first) < 1e-6, `${after}`);
    }
  });

  it('shows the same water in a replay as in the run', () => {
    run(25, 3);
    const clock = new FloodClock(flood, plan.gaps);
    const timeline = new Timeline([clock], null);
    const live = conditions.clocks[0]! as FloodClock;
    timeline.seek(40, [40 - live.time]);
    for (let s = flood.s - 20; s < flood.endS + 20; s += 7) assert.ok(clock.levelAt(s) === live.levelAt(s) || Math.abs(clock.levelAt(s) - live.levelAt(s)) < 1e-6);
  });

  it('has nothing in it that will not float away', () => {
    for (const o of obstacles) assert.ok(o.kind === 'gap' || o.kind === 'prop' || o.distance + o.length < flood.s || o.distance > flood.endS, `${o.kind} at ${o.distance}`);
  });
});
