import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Vec3 } from '../shared/contract.ts';
import { FLEET_CATALOG } from '../shared/fleet-catalog.ts';
import { LINEUP, specOf } from '../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { sampleKeys } from '../track/centerline.ts';
import { findCleanLine } from '../track/clean-line.ts';
import { RAIL_LATERAL, ROAD_HALF } from '../track/course-plan.ts';
import { COURSES } from '../track/courses/index.ts';
import { createTrackLayout } from '../track/layout.ts';
import type { CourseLayout } from '../track/layout.ts';
import { COAST } from '../track/courses/coast.ts';
import { ICE_GRIP } from './conditions.ts';
import { patchCover } from './patches.ts';
import type { WeatherSpec } from './patches.ts';

const layouts = COURSES.map((spec) => createTrackLayout(1, spec));
const wintry = layouts.find((l) => l.course.spec.season === 'winter')!;
const at = (l: CourseLayout, s: number, lateral: number): Vec3 => l.course.line.point(s, lateral);

/** Outside sizes, tires and trailer included. */
function sizeOf({ halfExtents, trackWidth, wheelWidth, trailer }: VehicleSpec): { width: number; length: number } {
  return {
    width: 2 * Math.max(halfExtents.x, trailer?.halfExtents.x ?? 0, (trackWidth + wheelWidth) / 2),
    // A trailer follows its tractor, so the search only has to clear about one body.
    length: Math.min(9.5, 2 * (halfExtents.z + (trailer?.halfExtents.z ?? 0))),
  };
}

describe('every course', () => {
  it('is what its menu entry says', () => {
    assert.equal(new Set(COURSES.map((c) => c.id)).size, COURSES.length);
    for (const { lengthMeters, zones, course } of layouts) {
      const { spec, plan } = course;
      assert.equal(lengthMeters, spec.lengthM);
      assert.equal(spec.signs.zones.length, zones.length - 2);
      assert.ok(spec.signs.billboards.length <= 11);
      assert.equal(new Set(zones.map((z) => z.name)).size, zones.length, 'the HUD tells zones apart by name');
      zones.forEach((zone, i) => assert.equal(zone.startM, i === 0 ? 0 : zones[i - 1]!.endM));
      assert.ok(plan.props.every((p) => p.s > 0 && p.s < spec.lengthM));
      assert.equal(spec.weather === null, spec.sound === null);
    }
  });

  it('comes out the same twice', () => {
    for (const spec of COURSES) assert.deepEqual(spec.plan(3), spec.plan(3));
  });

  it('keeps its hazards on the road and leaves a way past the solid ones', () => {
    for (const { obstacles } of layouts) {
      for (const o of obstacles) assert.ok(Math.abs(o.lateral) <= RAIL_LATERAL && o.halfWidth > 0 && o.length > 0, `${o.kind} at ${o.distance}`);
      for (const o of obstacles.filter((other) => other.isSolid)) {
        const beside = obstacles.filter((b) => b.isSolid && b.distance < o.distance + o.length && b.distance + b.length > o.distance).sort((a, b) => a.lateral - b.lateral);
        let edge = -ROAD_HALF;
        let widest = 0;
        for (const b of beside) {
          widest = Math.max(widest, b.lateral - b.halfWidth - edge);
          edge = Math.max(edge, b.lateral + b.halfWidth);
        }
        assert.ok(Math.max(widest, ROAD_HALF - edge) > 2.9, `no way past ${o.kind} at ${o.distance}`);
      }
    }
  });

  it('can be driven clean in every stock vehicle, turning no harder than the weather allows', () => {
    const vehicles = [...LINEUP, ...Object.keys(FLEET_CATALOG)].map((id) => sizeOf(specOf(id as (typeof LINEUP)[number])));
    // The widest and the longest of each decide it.
    const widest = vehicles.toSorted((a, b) => b.width - a.width)[0]!;
    const longest = vehicles.toSorted((a, b) => b.length - a.length || b.width - a.width)[0]!;
    const smallest = vehicles.toSorted((a, b) => a.width - b.width)[0]!;
    for (const { course, obstacles, lengthMeters } of layouts) {
      const grip = course.spec.weather?.grip.asphalt ?? 1;
      for (const { width, length } of [widest, longest, smallest]) {
        const { line, reachedM } = findCleanLine(course.plan, obstacles, lengthMeters + 60, { speedKmh: 90, carWidth: width + 0.2, carLength: length, lateralAccel: 4.6 * grip });
        assert.ok(line, `${course.spec.name}: ${width.toFixed(2)} by ${length.toFixed(1)} m gets no further than ${reachedM.toFixed(0)} m`);
      }
    }
  });
});

describe('snow', () => {
  const { course, conditions } = wintry;
  const { plan, line } = course;
  const { cleared } = plan;
  const grip = (s: number, lateral: number, speed = 25): number => conditions!.gripAt('asphalt', at(wintry, s, lateral), speed);

  it('holds best where the plough has been and not at all on ice', () => {
    let lane = 0;
    for (let s = 10; s < cleared!.endS - 5; s += 7) {
      const middle = sampleKeys(cleared!.center, s);
      if (plan.patches.some((p) => patchCover(p, s - p.s, middle - p.lateral) > -0.3)) continue;
      assert.equal(grip(s, middle), course.spec.weather!.clearedGrip, `lane at ${s}`);
      lane++;
    }
    assert.ok(lane > 100);
    for (const p of plan.patches.filter((q) => q.kind === 'ice')) {
      assert.ok(Math.abs(grip(p.s, p.lateral) - ICE_GRIP) < 1e-6, `ice at ${p.s}`);
      assert.ok(grip(p.s + p.halfLength + 0.5, p.lateral) >= 0.6, `past the ice at ${p.s}`);
    }
  });

  it('drifts swallow speed but let a stopped car dig itself out', () => {
    const fresh = createTrackLayout(1, course.spec).conditions!;
    const drift = plan.patches.find((p) => p.kind === 'drift')!;
    const drag = (): number => fresh.dragAt('asphalt', at(wintry, drift.s, drift.lateral));
    fresh.reset!();
    const run = (from: number, metresPerStep: number): void => {
      for (let i = 0; i < 30; i++) fresh.advance!(1 / 120, at(wintry, from + i * metresPerStep, 0), () => {});
    };
    run(300, 0.25);
    assert.ok(drag() > 0.7, `${drag()} at speed`);
    run(307.5, 0);
    assert.ok(drag() < 0.2, `${drag()} at a standstill`);
  });

  it('sends the snowballs and the avalanche when the car is close, the same way every run', () => {
    const run = (): string => {
      const log: string[] = [];
      conditions!.reset!();
      let wind = 0;
      for (let t = 0; t < 40; t += 1 / 120) {
        const s = 700 + t * 28;
        if (s > 1300) break;
        conditions!.advance!(1 / 120, at(wintry, s, 0), (id, v) => log.push(`${id}@${s.toFixed(0)} ${v.x.toFixed(2)} ${v.z.toFixed(2)}`));
        wind = Math.max(wind, conditions!.wind.x);
      }
      return `${log.join('\n')}\n${wind.toFixed(1)}`;
    };
    const first = run();
    assert.equal(run(), first);
    assert.equal(first.split('\n').length - 1, plan.throws.length);
    assert.ok(Number(first.split('\n').at(-1)) > 100, 'the avalanche never reached the road');
  });

  it('snowballs wait on the cliff, out of reach', () => {
    for (const { prop } of plan.throws) {
      const { distance, lateral, height } = wintry.locate(wintry.props[prop]!.position);
      assert.ok(lateral < -RAIL_LATERAL - 1 && height > 6, `ball at ${distance} sits at ${lateral}, ${height}`);
    }
  });

  it('nothing solid stands on the landing of the ski jump', () => {
    const last = plan.gaps.at(-1)!;
    assert.ok(!wintry.obstacles.some((o) => o.isSolid && o.distance > last.s0));
    assert.ok(line.surfaceY(last.s0) - line.surfaceY(last.s1 + 60) > 10);
  });
});

describe('rain', () => {
  const weather: WeatherSpec = { falling: { kind: 'rain', count: 1000 }, grip: { asphalt: 0.7 }, drag: {}, clearedGrip: 1, wind: 2, gust: 8 };
  const pool = { kind: 'water', s: 400, lateral: 2, halfLength: 9, halfWidth: 3, depth: 0.08 } as const;
  const wet = createTrackLayout(1, { ...COAST, weather, plan: (seed) => ({ ...COAST.plan(seed), patches: [pool] }) });
  const { gripAt, dragAt } = wet.conditions!;

  it('standing water floats a fast tire and only wets a slow one', () => {
    const inPool = at(wet, pool.s, pool.lateral);
    assert.equal(gripAt('asphalt', inPool, 12), 0.7);
    assert.ok(gripAt('asphalt', inPool, 32) < 0.2);
    assert.ok(gripAt('asphalt', inPool, 23) < 0.6 && gripAt('asphalt', inPool, 23) > 0.2);
    assert.ok(dragAt('asphalt', inPool) > 0.05);
    assert.equal(gripAt('asphalt', at(wet, pool.s, -5), 32), 0.7);
    assert.equal(dragAt('asphalt', at(wet, pool.s, -5)), 0);
  });

  it('gusts come and go, and the getter says how strong', () => {
    const { conditions } = wet;
    conditions!.reset!();
    let [least, most] = [Infinity, 0];
    for (let t = 0; t < 60; t += 1 / 120) {
      conditions!.advance!(1 / 120, at(wet, 100 + t, 0), () => {});
      assert.ok(conditions!.gust01! >= 0 && conditions!.gust01! <= 1);
      least = Math.min(least, conditions!.wind.x);
      most = Math.max(most, conditions!.wind.x);
    }
    assert.ok(most > least * 2, `${least} to ${most}`);
    // The same moment again, off the ground.
    conditions!.reset!();
    let aloft = 0;
    for (let t = 0; t < 60; t += 1 / 120) {
      const p = at(wet, 100 + t, 0);
      conditions!.advance!(1 / 120, { ...p, y: p.y + 6 }, () => {});
      aloft = Math.max(aloft, conditions!.wind.x);
    }
    assert.ok(aloft > most * 3, `${most} on the road, ${aloft} in the air`);
  });
});
