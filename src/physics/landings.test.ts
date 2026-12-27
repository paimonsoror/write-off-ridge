import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { createTrackLayout } from '../track/layout.ts';
import { createPhysics } from './index.ts';
import { CARS, coast, drive, on, run, stock } from './test-kit.ts';
import { rampTo } from './test-tracks.ts';

describe('landings and pits', () => {
  const course = createTrackLayout();
  const real = createPhysics(course);
  after(async () => (await real).dispose());

  test('an ordinary jump at 100 km/h costs next to nothing, and only as a landing', async () => {
    const jump = await on({ length: 400, grade: 0.09, segment: 0.25, profile: rampTo(60, 9) });
    for (const id of CARS) {
      jump.reset(stock(id), { distanceMeters: 10, lateral: 0, speedKmh: 100 });
      let air = 0;
      run(jump, 4, drive(0.4), () => {
        air = Math.max(air, jump.vehicle.airTimeSeconds);
        return false;
      });
      assert.ok(air > 0.8, `${id} flew ${air}`);
      assert.ok(jump.damage.totaledPercent <= 1.5, `${id} ${jump.damage.totaledPercent}`);
      assert.ok(jump.drainImpacts().every((event) => event.kind !== 'crash'), id);
    }
  });

  test('falling into a pit slowly costs far more, and every stock car can drive out again', async () => {
    const p = await real;
    const pits = course.obstacles.filter((obstacle) => obstacle.kind === 'gap');
    assert.equal(pits.length, 4);
    const costs: number[] = [];
    for (const id of CARS) {
      for (const pit of pits) {
        // The last pit has a divider in front of it, and pillars before that.
        const isLast = pit === pits[3];
        p.reset(stock(id), { distanceMeters: pit.distance - (isLast ? 22 : 40), lateral: isLast ? 4.1 : 0, speedKmh: 30 });
        run(p, 9, () => (p.vehicle.speedKmh < 30 ? drive(0.5) : drive(0, 0.4)), () => course.locate(p.vehicle.position, pit.distance).height < -0.4 && !p.vehicle.isAirborne);
        run(p, 1.5, coast);
        costs.push(p.damage.totaledPercent);

        p.reset(stock(id), { distanceMeters: pit.distance + pit.length * 0.35, lateral: 0, speedKmh: 0 });
        run(p, 2, drive(0, 0, 0, true));
        const time = run(p, 10, drive(1), () => course.locate(p.vehicle.position, pit.distance).distance > pit.distance + pit.length + 3);
        assert.ok(time < 7, `${id} is stuck in the pit at ${pit.distance}`);
      }
    }
    const average = costs.reduce((a, b) => a + b, 0) / costs.length;
    assert.ok(average > 9 && average < 22, `${average}: ${costs.map((c) => c.toFixed(0))}`);
    assert.ok(Math.min(...costs) > 7.9, `${costs.map((c) => c.toFixed(0))}`);
  });

  test('a rolling start is already up to speed, in gear and settled', async () => {
    const p = await real;
    for (const id of CARS) {
      p.reset(stock(id), { distanceMeters: 60, lateral: -2, speedKmh: 120 });
      const at = course.locate(p.vehicle.position, 60);
      assert.ok(Math.abs(at.distance - 60) < 0.5 && Math.abs(at.lateral + 2) < 0.1);
      assert.ok(Math.abs(p.vehicle.speedKmh - 120) < 0.5 && p.vehicle.gear > 1);
      const compression = p.vehicle.wheels[0].compression;
      run(p, 0.4, coast, () => {
        assert.ok(p.vehicle.wheels.every((wheel) => wheel.isGrounded && Math.abs(wheel.compression - compression) < 0.15), id);
        return false;
      });
      assert.ok(Math.abs(p.vehicle.speedKmh - 120) < 5 && p.vehicle.wheels[0].spinAngle < -10);
      assert.equal(p.damage.totaledPercent, 0);
    }
    p.reset(stock('86_coupe'));
    assert.ok(Math.abs(course.locate(p.vehicle.position, 0).distance) < 5 && p.vehicle.speedKmh < 0.1);
  });
});
