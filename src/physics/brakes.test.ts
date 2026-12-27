import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CARS, drive, kmh, on, run, stock } from './test-kit.ts';

const flat = await on({ length: 8000, width: 600 });
const hill = await on({ grade: 0.09, length: 4000 });

describe('brakes', () => {
  test('one hard stop from 200 km/h works, though it cooks them', () => {
    flat.reset(stock('86_coupe'));
    flat.launch({ speed: kmh(200) });
    const seconds = run(flat, 20, drive(0, 1), () => flat.vehicle.forwardSpeed < 1);
    assert.ok(seconds < 11, `took ${seconds}`);
    assert.ok(flat.vehicle.brakeHeat01 > 0.6);
  });

  test('they cool once released', () => {
    flat.reset(stock('86_coupe'));
    flat.launch({ speed: kmh(180) });
    run(flat, 2, drive(0, 1));
    const hot = flat.vehicle.brakeHeat01;
    run(flat, 15, drive(0.6));
    assert.ok(flat.vehicle.brakeHeat01 < hot * 0.75, `${hot} to ${flat.vehicle.brakeHeat01}`);
  });

  for (const target of [30, 50]) {
    test(`nobody rides them down 3.2 km of 9% at ${target} km/h`, () => {
      for (const id of CARS) {
        hill.reset(stock(id));
        hill.launch({ speed: kmh(target) });
        const speedAt = (): number => hill.vehicle.speedKmh;
        run(hill, 300, () => drive(0, speedAt() > target ? 1 : 0), () => speedAt() > target + 25);
        assert.ok(-hill.vehicle.position.z < 3200, `${id} still at ${speedAt()}`);
        assert.equal(hill.vehicle.brakeHeat01, 1);
      }
    });
  }
});
