import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { VehicleConfig } from '../../shared/contract.ts';
import { RIDE_CATALOG, RIDE_ORDER } from '../../shared/ride-catalog.ts';
import { stockConfig } from '../../shared/vehicle-catalog.ts';
import { BIKES, COAST, DT, flat, lean, ride, rider, run, start, upright } from './test-kit.ts';
import * as R from './tuning.ts';

describe('riding', async () => {
  const p = await flat();

  test('every ride stands and rolls hands-off without falling', () => {
    for (const id of RIDE_ORDER) {
      for (const kmh of [0, 8, 40, 80]) {
        start(p, id, kmh);
        run(p, 6);
        assert.equal(rider(p).isThrown, false, `${id} at ${kmh}`);
        assert.ok(Math.abs(lean(p)) < 1.5, `${id} at ${kmh} leans ${lean(p)}`);
        assert.equal(p.damage.totaledPercent, 0);
      }
    }
  });

  test('every ride nearly reaches its catalogue top speed on the flat', () => {
    for (const id of RIDE_ORDER) {
      const { topSpeedKmh } = RIDE_CATALOG[id];
      start(p, id, topSpeedKmh * 0.9);
      run(p, 20, { throttle: 1 });
      const share = p.vehicle.speedKmh / topSpeedKmh;
      assert.ok(share > 0.94 && share < 1.01, `${id}: ${share}`);
    }
  });

  test('bikes lean into a corner, by as much as they are steered, and come back up', () => {
    for (const id of BIKES) {
      const at = (steer: number): number => {
        start(p, id, 70);
        run(p, 2.5, { steer, throttle: 0.4 });
        return lean(p);
      };
      const half = at(0.5), full = at(1);
      assert.ok(half > 10 && full > half + 5, `${id}: ${half}, ${full}`);
      assert.ok(full < (R.RIDES[id].maxLean * 180) / Math.PI + 4, `${id}: ${full}`);
      assert.ok(at(-1) < -20, id);
      run(p, 2);
      assert.ok(Math.abs(lean(p)) < 3 && !rider(p).isThrown, `${id} ends at ${lean(p)}`);
    }
  });

  test('a turn goes the way it is steered, on two, three and four wheels', () => {
    for (const id of RIDE_ORDER) {
      start(p, id, 50);
      run(p, 1.5, { steer: 1, throttle: 0.3 });
      assert.ok(p.vehicle.position.x > 3, `${id}: ${p.vehicle.position.x}`);
    }
  });

  test('the tricycle carries its inside wheel through a corner without going over', () => {
    start(p, 'tricycle', 40);
    let lifted = 0;
    run(p, 6, { steer: 1, throttle: 0.4 }, () => {
      if (!p.vehicle.wheels[3].isGrounded) lifted++;
    });
    assert.ok(lifted > 120, `${lifted}`);
    assert.equal(rider(p).isThrown, false);
    // The quad stays flat.
    start(p, 'quad', 40);
    run(p, 6, { steer: 1, throttle: 0.4 });
    assert.ok(Math.abs(lean(p)) < 6 && !rider(p).isThrown);
  });

  test('flips are quicker than a car and can be landed', () => {
    const flip = (config: VehicleConfig): number => {
      p.reset(config, { distanceMeters: 60, lateral: 0, speedKmh: 80 });
      p.launch({ speed: 22, up: 9 });
      let turned = 0, seconds = 0;
      while (turned < 5.6 && seconds < 2) {
        p.step(DT, { ...COAST, throttle: 1, handbrake: true });
        const { x, y, z } = p.vehicle.angularVelocity;
        turned += Math.hypot(x, y, z) * DT;
        seconds += DT;
      }
      run(p, 3);
      return seconds;
    };
    const car = flip(stockConfig('86_coupe'));
    for (const id of RIDE_ORDER) {
      assert.ok(flip(ride(id)) < car, id);
      // Nobody lands four metres of air on a kick scooter.
      if (id === 'kick_scooter') continue;
      assert.ok(!rider(p).isThrown && upright(p) > 0.95, `${id} lands its backflip`);
    }
  });
});
