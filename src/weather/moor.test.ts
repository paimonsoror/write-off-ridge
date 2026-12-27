import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROP_NATURES } from '../physics/tuning.ts';
import { RAIL_LATERAL } from '../track/course-plan.ts';
import { PEA_SOUP_PASS } from '../track/courses/pea-soup-pass.ts';
import { SHEEP_SIZE } from '../track/hazard-shapes.ts';
import { createTrackLayout } from '../track/layout.ts';
import { SHEEP } from '../track/models/sheep-shape.ts';

const G = 9.81;
/** m/s: about what people do down there. */
const CAR = 26;
/** Nothing in the fleet is taller. */
const TALLEST = 4.1;

const layouts = [1, 2, 3].map((seed) => createTrackLayout(seed, PEA_SOUP_PASS));
const sheepOf = ({ course, props }: (typeof layouts)[number]) =>
  course.plan.props.flatMap((plan, i) => (plan.kind === 'sheep' ? [{ plan, spec: props[i]!, size: SHEEP_SIZE[plan.who ?? 'ewe'] }] : []));

/** Through the air with the drag the physics gives them: how far across, and how high above the start. */
function flight(across: number, up: number, t: number): { across: number; rise: number } {
  const k = PROP_NATURES.sheep!.damping;
  const gone = (1 - Math.exp(-k * t)) / k;
  return { across: across * gone, rise: (up + G / k) * gone - (G * t) / k };
}

describe('Pea Soup Pass', () => {
  it('has a flock, and nobody inside anybody else', () => {
    for (const layout of layouts) {
      const sheep = sheepOf(layout);
      assert.ok(sheep.length >= 30 && sheep.length <= 50, `${sheep.length} sheep`);
      for (const [i, a] of sheep.entries()) for (const b of sheep.slice(i + 1)) {
        const [dx, dy, dz] = [a.spec.position.x - b.spec.position.x, a.spec.position.y - b.spec.position.y, a.spec.position.z - b.spec.position.z];
        const size = (a.size + b.size) / 2;
        assert.ok(Math.hypot(dx, dz) > SHEEP.halfWidth * 2 * size || Math.abs(dy) > SHEEP.halfHeight * 2 * size - 0.03, `at ${a.plan.s} and ${b.plan.s}`);
      }
    }
  });

  it('sheep jump over a car, one at a time, and the boss comes down in front of it', () => {
    for (const layout of layouts) {
      const { plan } = layout.course;
      assert.equal(plan.throws.length, 9, 'the billboard says so');
      const times = plan.throws.map(({ prop, s, leadSeconds, across, up = 0 }) => {
        const start = layout.locate(layout.props[prop]!.position);
        assert.ok(start.lateral < -RAIL_LATERAL - 0.8 && start.height > 2, `waits at ${start.lateral}, ${start.height}`);
        const who = plan.props[prop]!.who!;
        const feet = (t: number): number => start.height - SHEEP.halfHeight * SHEEP_SIZE[who] + flight(across, up, t).rise;
        if (who === 'boss') {
          let landing = 0.5;
          while (feet(landing) > 0) landing += 0.01;
          const left = leadSeconds - landing;
          assert.ok(left > 0.7 && left < 1.5, `lands ${left} s before the car`);
          assert.ok(Math.abs(start.lateral + flight(across, up, landing).across) < 3);
        } else {
          assert.ok(feet(leadSeconds) > TALLEST, `${feet(leadSeconds)} m over the road`);
          assert.ok(Math.abs(start.lateral + flight(across, up, leadSeconds).across) < 4);
        }
        return s / CAR - leadSeconds;
      });
      assert.equal(plan.props[plan.throws.at(-1)!.prop]!.who, 'boss');
      times.reduce((a, b) => (assert.ok(b - a > 0.2, 'two at once'), b));
    }
  });

  it('nothing is worth braking for that the fog hides until too late', () => {
    const { fogFar } = PEA_SOUP_PASS.light;
    // A second to believe it, then what tires on damp asphalt can do.
    const stop = CAR + CAR ** 2 / (2 * 0.8 * G);
    assert.ok(stop < fogFar * 0.85, `${stop} m to stop, ${fogFar} m of road to see`);
  });

  it('the tractor has a driver', () => {
    for (const layout of layouts) {
      const [tractor] = layout.course.plan.parked;
      assert.equal(tractor!.kind, 'tractor');
      assert.ok(sheepOf(layout).some(({ plan }) => Math.abs(plan.s - tractor!.s) < 1 && plan.lateral === tractor!.lateral && plan.lift));
    }
  });
});
