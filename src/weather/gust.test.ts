import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { BRIDGE, GALE_FORCE, GUSTS } from '../track/courses/gale-force.ts';
import { createTrackLayout } from '../track/index.ts';
import { GUST_BUILD_S, GustClock } from './gust-clock.ts';
import { GustView } from './gust-view.ts';

const STEP = 1 / 60;

/** Drives past at a steady speed. Returns the longest warning before the push begins to matter, and what it was like at the lip. */
function pass(clock: GustClock, speed: number): { warning: number; atLip: number; after: number } {
  clock.reset();
  const { s, push } = clock.plan;
  let warning = 0;
  let atLip = 0;
  let after = 0;
  for (let at = s - 400; at < s + 200; at += speed * STEP) {
    clock.advance(STEP, at, speed);
    const share = clock.pushAt(at) / push;
    if (clock.time >= 0 && share < 0.1 && at < s) warning = clock.time;
    if (at < s) atLip = share;
    if (at > s + 60) after = Math.max(after, share);
  }
  return { warning, atLip, after };
}

describe('gusts', () => {
  it('blow at every jump, whether you creep or fly, and are over where you come down', () => {
    for (const plan of GUSTS) {
      const clock = new GustClock(plan);
      for (const speed of [8, 14, 22, 30, 38]) {
        const { atLip, after } = pass(clock, speed);
        if (speed >= 14) assert.ok(atLip > 0.85, `${plan.s} at ${speed} m/s: only ${atLip.toFixed(2)} at the lip`);
        assert.equal(after, 0, `${plan.s} at ${speed} m/s still pushes past the landing`);
      }
    }
  });

  it('show themselves for a while before they push', () => {
    for (const plan of GUSTS) {
      for (const speed of [10, 14, 22, 30]) {
        const { warning } = pass(new GustClock(plan), speed);
        assert.ok(warning > GUST_BUILD_S * 0.7, `${plan.s} at ${speed} m/s: ${warning.toFixed(2)} s`);
      }
    }
  });

  it('never blow two ways at once', () => {
    const clocks = GUSTS.map((plan) => new GustClock(plan));
    for (let at = 0; at < 2950; at += 25 * STEP) {
      for (const clock of clocks) clock.advance(STEP, at, 25);
      const pushes = clocks.map((clock) => clock.pushAt(at)).filter((push) => Math.abs(push) > 0.8);
      assert.ok(pushes.every((push) => Math.sign(push) === Math.sign(pushes[0]!)), `at ${at.toFixed(0)}: ${pushes.map((p) => p.toFixed(1)).join(', ')}`);
    }
  });
});

describe('the wind you can see', () => {
  const { course } = createTrackLayout(1, GALE_FORCE);
  const clocks = GUSTS.map((plan) => new GustClock(plan));
  const picture = (view: GustView): string => {
    const parts: string[] = [];
    view.root.traverse((o) => {
      parts.push(`${o.visible} ${o.position.toArray().map((n) => n.toFixed(4))} ${o.rotation.x.toFixed(4)} ${o.rotation.z.toFixed(4)}`);
      if (o instanceof THREE.InstancedMesh) {
        const values = [...o.instanceMatrix.array].slice(0, o.count * 16);
        assert.ok(values.every(Number.isFinite), 'a number got lost');
        parts.push(`${o.count} ${values.reduce((sum, v, i) => sum + v * ((i % 97) + 1), 0).toFixed(3)}`);
      }
    });
    return parts.join('\n');
  };

  it('depends on nothing but the clocks and the seconds, so a replay can jump about', () => {
    const view = new GustView(course, clocks);
    const at = (carS: number, seconds: number, since: number): string => {
      for (const clock of clocks) clock.time = Math.abs(clock.plan.s - carS) < 120 ? since : -1;
      view.show(carS, seconds);
      return picture(view);
    };
    const first = at(1330, 61.3, 2.2);
    const later = at(1390, 63.6, 4.5);
    at(200, 9, 1);
    assert.notEqual(first, later);
    assert.equal(at(1330, 61.3, 2.2), first);
    assert.equal(at(1390, 63.6, 4.5), later);
    view.dispose();
  });

  it('gives back everything it took', () => {
    const view = new GustView(course, clocks);
    const open = new Set<unknown>();
    view.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const item of [o.geometry, o.material] as THREE.EventDispatcher<{ dispose: object }>[]) {
        open.add(item);
        item.addEventListener('dispose', () => open.delete(item));
      }
    });
    assert.ok(open.size > 8);
    view.dispose();
    assert.equal(open.size, 0);
  });
});

it('no giant stands in front of a jump', () => {
  for (const s of BRIDGE.towers) assert.ok(!GUSTS.some((gust) => Math.abs(gust.s - s) < 30), `a gust is hidden behind the tower at ${s}`);
});

it('nobody at the bus stop has a tree in the way, or a sign', () => {
  const { course } = createTrackLayout(1, GALE_FORCE);
  const at = GALE_FORCE.land.bridge!.queueAt!;
  for (const { s } of [...course.palms, ...course.billboards]) assert.ok(Math.abs(s - at) > 8, `something at ${s.toFixed(0)}`);
});
