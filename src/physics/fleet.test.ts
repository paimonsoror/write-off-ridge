import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FLEET_CATALOG } from '../shared/fleet-catalog.ts';
import type { TunableKey, VehicleModelId } from '../shared/contract.ts';
import { clampConfig, limitsOf, specOf, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { coast, drive, FRAME, kmh, on, rollDeg, run, stock, upright } from './test-kit.ts';
import { rampTo } from './test-tracks.ts';
import * as T from './tuning.ts';
import { deriveParams } from './vehicle.ts';

const FLEET: readonly VehicleModelId[] = VEHICLE_ORDER.filter((id) => id in FLEET_CATALOG);
const flat = await on({ length: 8000, width: 600 });

function stopping(id: VehicleModelId, from: number): number {
  flat.reset(stock(id));
  flat.launch({ speed: kmh(from) });
  const z = flat.vehicle.position.z;
  run(flat, 40, drive(0, 1), () => flat.vehicle.forwardSpeed < 0.5);
  return z - flat.vehicle.position.z;
}

describe('the fleet', () => {
  test('stock settings are within each one\'s own ranges, on whole slider steps', () => {
    for (const id of FLEET) {
      const config = stock(id);
      assert.deepEqual(clampConfig(config), config, id);
      for (const [key, { min, step }] of Object.entries(limitsOf(id))) {
        const steps = (config[key as TunableKey] - min) / step;
        assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `${id} ${key} is ${steps} steps up`);
      }
    }
  });

  test('ordinary cars carry none of the weight penalties', () => {
    for (const id of ['86_coupe', 'baja_hauler', 'micro_van'] as const) {
      const { heft, agility, brakeG, brakeToil, tumbleSize, tumbleSpan } = deriveParams(stock(id));
      assert.deepEqual([heft, agility, brakeG, brakeToil, tumbleSize, tumbleSpan], [1, 1, T.BRAKE_G, 1, 1, 1]);
    }
  });

  for (const id of FLEET) {
    const spec = specOf(id);

    test(`${id} sits still at its ride height`, () => {
      flat.reset(stock(id));
      run(flat, 3, coast);
      const { position, wheels } = flat.vehicle;
      assert.ok(Math.abs(position.y - spec.halfExtents.y - spec.stock.rideHeight) < 0.01, `${position.y}`);
      assert.ok(Math.hypot(position.x, position.z) < 0.002 && wheels.every((w) => w.isGrounded));
      assert.equal(flat.damage.totaledPercent, 0);
      assert.deepEqual(flat.drainImpacts(), []);
      assert.deepEqual(flat.drainLostParts(), []);
    });

    test(`${id} runs straight, and holds near its catalogue speed`, () => {
      const top = spec.topSpeedKmh;
      flat.reset(stock(id));
      flat.launch({ speed: kmh(top * 0.95) });
      run(flat, 40, drive(1));
      assert.ok(flat.vehicle.speedKmh > top * 0.9 && flat.vehicle.speedKmh < top * 1.03, `${flat.vehicle.speedKmh} of ${top}`);
      assert.ok(Math.abs(flat.vehicle.position.x) < 0.5, `drifted ${flat.vehicle.position.x}`);
    });

    test(`${id} turns the way it is steered and never spins or rolls on the keyboard`, () => {
      for (const speed of [40, 80, 110]) {
        for (const side of [1, -1]) {
          flat.reset(stock(id));
          flat.launch({ speed: kmh(speed) });
          let tilt = 1;
          const watch = (): boolean => {
            tilt = Math.min(tilt, upright(flat.vehicle.rotation));
            return false;
          };
          run(flat, 1, drive(0.5, 0, side), watch);
          assert.ok(flat.vehicle.position.x * side > 1.2, `moved ${flat.vehicle.position.x} at ${speed}`);
          run(flat, 1, drive(0.5, 0, -side), watch);
          run(flat, 2, drive(0.5), watch);
          assert.ok(Math.abs(flat.vehicle.angularVelocity.y) < 0.1, `still yawing at ${speed}`);
          assert.ok(tilt > 0.93, `tilted to ${tilt}`);
          assert.equal(flat.damage.totaledPercent, 0);
        }
      }
    });
  }

  test('it clears a ramp and gap upright and nearly unhurt', async () => {
    const lip = 60;
    const p = await on({ grade: 0.09, length: 700, segment: 0.25, profile: rampTo(lip, 9), gaps: [[lip + 0.3, lip + 18]] });
    for (const id of FLEET) {
      p.reset(stock(id));
      p.launch({ speed: kmh(115) });
      let air = 0;
      run(p, 6, () => drive(p.vehicle.speedKmh < 115 ? 0.6 : 0), () => {
        air = Math.max(air, p.vehicle.airTimeSeconds);
        return false;
      });
      assert.ok(air > 0.6, `${id} flew ${air}`);
      assert.ok(-p.vehicle.position.z > lip + 60, `${id} stopped at ${-p.vehicle.position.z}`);
      assert.ok(Math.abs(rollDeg(p.vehicle.rotation)) < 10 && !p.vehicle.isUpsideDown, id);
      assert.ok(p.damage.totaledPercent < 8, `${id} took ${p.damage.totaledPercent}`);
      assert.ok(p.vehicle.trailer?.isHitched !== false, `${id} lost its trailer`);
    }
  });
});

describe('weight', () => {
  test('the big ones need far more road to stop in', () => {
    const car = stopping('86_coupe', 90);
    for (const id of FLEET) {
      const metres = stopping(id, 90);
      const least = specOf(id).stock.massKg > 5000 ? 1.2 : 0.95;
      assert.ok(metres > car * least && metres < car * 4, `${id}: ${metres.toFixed(0)} m, a coupe ${car.toFixed(0)} m`);
    }
  });

  test('downhill, cold brakes always manage one hard stop; dragged all the way down, they give out', async () => {
    const hill = await on({ grade: 0.09, length: 3000, width: 200 });
    const stops = (): boolean => run(hill, 25, drive(0, 1), () => hill.vehicle.forwardSpeed < 0.5) < 25;
    for (const id of FLEET) {
      for (const speed of [90, 110]) {
        hill.reset(stock(id));
        hill.launch({ speed: kmh(speed) });
        assert.ok(stops(), `${id} runs away from ${speed}`);
      }
      if (specOf(id).stock.massKg < 5000) continue;
      hill.reset(stock(id));
      hill.launch({ speed: kmh(80) });
      run(hill, 60, () => drive(0, hill.vehicle.speedKmh > 80 ? 0.6 : 0), () => hill.vehicle.position.z < -900);
      assert.ok(!stops(), `${id} stops after dragging its brakes`);
    }
  });

  test('they plough through what stops a car', async () => {
    const p = await on({
      length: 300,
      objects: [0, 1, 2, 3].map((i) => ({ distance: 14 + i * 4, height: 0.6, halfExtents: { x: 0.6, y: 0.6, z: 0.4 }, massKg: 180 })),
    });
    const lost = (id: VehicleModelId): { speed: number; damage: number } => {
      p.reset(stock(id, { chassisDurability: 1 }));
      p.launch({ speed: kmh(90) });
      run(p, 1.4, coast);
      return { speed: 90 - p.vehicle.speedKmh, damage: p.damage.totaledPercent };
    };
    const car = lost('86_coupe');
    for (const id of ['semi', 'school_bus'] as const) {
      const it = lost(id);
      assert.ok(it.speed < car.speed * 0.4 && it.damage < car.damage * 0.5, `${id}: ${it.speed} ${it.damage}, coupe ${car.speed} ${car.damage}`);
    }
  });

  test('once they do go over, they go on for longer', () => {
    const tumble = (id: VehicleModelId): number => {
      let total = 0;
      for (const roll of [0.5, -0.35]) {
        flat.reset(stock(id, { crashBounce: 0.5 }));
        flat.launch({ speed: kmh(130), up: -5, lift: 2.5, yaw: Math.PI / 2, roll });
        run(flat, 14, coast, () => {
          const w = flat.vehicle.angularVelocity;
          if (Math.hypot(w.x, w.y, w.z) > 0.6) total += FRAME;
          return false;
        });
      }
      return total;
    };
    assert.ok(tumble('school_bus') > tumble('86_coupe'));
  });
});
