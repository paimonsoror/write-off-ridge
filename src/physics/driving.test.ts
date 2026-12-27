import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DriverInput, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { VEHICLE_CATALOG } from '../shared/vehicle-catalog.ts';
import { CARS, coast, drive, FRAME, kmh, on, pitchDeg, rollDeg, run, stock } from './test-kit.ts';
import { bumpAt, rampTo, wall } from './test-tracks.ts';

const flat = await on({ length: 8000, width: 600 });
const hill = await on({ grade: 0.09, length: 4000 });

describe('at rest', () => {
  for (const id of CARS) {
    test(`${id} sits still at its ride height`, () => {
      const config = stock(id);
      flat.reset(config);
      run(flat, 1, coast);
      const start = { ...flat.vehicle.position };
      let low = Infinity, high = -Infinity;
      run(flat, 3, coast, () => {
        low = Math.min(low, flat.vehicle.position.y);
        high = Math.max(high, flat.vehicle.position.y);
        return false;
      });
      const clearance = flat.vehicle.position.y - VEHICLE_CATALOG[id].halfExtents.y;
      assert.ok(Math.abs(clearance - config.rideHeight) < 0.005, `clearance ${clearance}`);
      assert.ok(high - low < 0.001, `jitter ${high - low}`);
      assert.ok(Math.hypot(flat.vehicle.position.x - start.x, flat.vehicle.position.z - start.z) < 0.001);
      assert.ok(flat.vehicle.wheels.every((wheel) => wheel.isGrounded));
      assert.equal(flat.damage.totaledPercent, 0);
      assert.deepEqual(flat.drainImpacts(), []);
    });
  }

  test('the handbrake holds the car on a 9% slope, and it rolls once released', () => {
    hill.reset(stock('86_coupe'));
    run(hill, 1, drive(0, 0, 0, true));
    const z = hill.vehicle.position.z;
    run(hill, 5, drive(0, 0, 0, true));
    assert.ok(Math.abs(hill.vehicle.position.z - z) < 0.005);
    run(hill, 3, coast);
    assert.ok(hill.vehicle.speedKmh > 5);
  });
});

describe('driving', () => {
  for (const id of CARS) {
    test(`${id} runs straight and tops out near its catalogue speed`, () => {
      const top = VEHICLE_CATALOG[id].topSpeedKmh;
      flat.reset(stock(id));
      const toHundred = run(flat, 20, drive(1), () => flat.vehicle.speedKmh >= 100);
      assert.ok(toHundred > 2 && toHundred < 13, `0-100 in ${toHundred}`);
      flat.reset(stock(id));
      flat.launch({ speed: kmh(top * 0.9) });
      run(flat, 40, drive(1));
      assert.ok(flat.vehicle.speedKmh > top * 0.9 && flat.vehicle.speedKmh < top * 1.03, `${flat.vehicle.speedKmh} of ${top}`);
      assert.ok(Math.abs(flat.vehicle.position.x) < 0.5, `drifted ${flat.vehicle.position.x}`);
    });

    test(`${id} turns the way it is steered and never spins or rolls on the keyboard`, () => {
      for (const speed of [50, 110, 180]) {
        for (const side of [1, -1]) {
          flat.reset(stock(id));
          flat.launch({ speed: kmh(speed) });
          let roll = 0;
          const watch = (): boolean => {
            roll = Math.max(roll, Math.abs(rollDeg(flat.vehicle.rotation)));
            return false;
          };
          run(flat, 1, drive(0.5, 0, side), watch);
          assert.ok(flat.vehicle.position.x * side > 1.5, `moved ${flat.vehicle.position.x} at ${speed}`);
          assert.equal(Math.sign(flat.vehicle.wheels[0].steerAngle), -side);
          run(flat, 1, drive(0.5, 0, -side), watch);
          run(flat, 1.5, drive(0.5), watch);
          assert.ok(Math.abs(flat.vehicle.angularVelocity.y) < 0.05, `still yawing at ${speed}`);
          assert.ok(flat.vehicle.forwardSpeed > kmh(speed) * 0.7);
          assert.ok(roll < 15, `rolled ${roll}`);
        }
      }
    });
  }

  test('wheels spin backwards about +X when rolling forward', () => {
    flat.reset(stock('86_coupe'));
    flat.launch({ speed: 15 });
    run(flat, 1, drive(0.4));
    assert.ok(flat.vehicle.wheels[0].spinAngle < -20);
  });

  test('brake stops the car, then reverses it', () => {
    flat.reset(stock('86_coupe'));
    flat.launch({ speed: kmh(50) });
    const start = flat.vehicle.position.z;
    run(flat, 5, drive(0, 1), () => flat.vehicle.forwardSpeed < 0.5);
    const distance = start - flat.vehicle.position.z;
    assert.ok(distance > 6 && distance < 22, `stopped in ${distance}`);
    run(flat, 2, drive(0, 1));
    assert.equal(flat.vehicle.gear, -1);
    assert.ok(flat.vehicle.forwardSpeed < -3);
  });

  test('the handbrake throws the tail out', () => {
    flat.reset(stock('86_coupe'));
    flat.launch({ speed: kmh(80) });
    run(flat, 1, drive(0, 0, 1, true));
    const { linearVelocity: v, forwardSpeed } = flat.vehicle;
    assert.ok(forwardSpeed < Math.hypot(v.x, v.z) * 0.9);
  });

  test('throttle lifts the nose in the air and brake drops it', () => {
    const pitchAfter = (input: DriverInput): number => {
      flat.reset(stock('86_coupe'));
      flat.launch({ speed: 30, lift: 8 });
      run(flat, 0.9, input);
      assert.ok(flat.vehicle.isAirborne && flat.vehicle.airTimeSeconds > 0.8);
      return pitchDeg(flat.vehicle.rotation);
    };
    const neutral = pitchAfter(coast);
    assert.ok(pitchAfter(drive(1)) > neutral + 8);
    assert.ok(pitchAfter(drive(0, 1)) < neutral - 8);
  });
});

describe('sliders', () => {
  const wallTrack = on({ length: 100, objects: [wall(6)] });
  const bumpTrack = on({ length: 300, segment: 0.1, profile: bumpAt(12, 1.4, 0.13) });
  const washboard = on({
    length: 300,
    segment: 0.2,
    profile: (d) => (d > 10 && d < 60 ? 0.035 * (1 - Math.cos((2 * Math.PI * d) / 1.6)) : 0),
  });
  const base: VehicleModelId = 'muscle_gt';

  const toHundred = (c: Partial<VehicleConfig>): number => {
    flat.reset(stock(base, c));
    return run(flat, 30, drive(1), () => flat.vehicle.speedKmh >= 100);
  };
  const topSpeed = (c: Partial<VehicleConfig>): number => {
    flat.reset(stock(base, c));
    flat.launch({ speed: kmh(210) });
    run(flat, 40, drive(1));
    return flat.vehicle.speedKmh;
  };
  const stopFrom = (speed: number, c: Partial<VehicleConfig>): { metres: number; heat: number } => {
    flat.reset(stock(base, c));
    flat.launch({ speed: kmh(speed) });
    const z = flat.vehicle.position.z;
    run(flat, 20, drive(0, 1), () => flat.vehicle.forwardSpeed < 1);
    return { metres: z - flat.vehicle.position.z, heat: flat.vehicle.brakeHeat01 };
  };
  const corner = (speed: number, c: Partial<VehicleConfig>): { g: number; roll: number } => {
    flat.reset(stock(base, c));
    flat.launch({ speed: kmh(speed) });
    let g = 0, roll = 0, frames = 0;
    run(flat, 3, () => drive(flat.vehicle.speedKmh < speed ? 0.8 : 0, 0, 1), () => {
      roll = Math.max(roll, Math.abs(rollDeg(flat.vehicle.rotation)));
      g += (Math.abs(flat.vehicle.angularVelocity.y) * kmh(flat.vehicle.speedKmh)) / 9.81;
      frames++;
      return false;
    });
    return { g: g / frames, roll };
  };
  const drop = (height: number, c: Partial<VehicleConfig>): { damage: number; settle: number } => {
    flat.reset(stock(base, c));
    flat.launch({ speed: 25, lift: height });
    const heights: number[] = [];
    run(flat, 6, coast, () => {
      heights.push(flat.vehicle.position.y);
      return false;
    });
    const end = heights.at(-1)!;
    return { damage: flat.damage.totaledPercent, settle: heights.findLastIndex((y) => Math.abs(y - end) > 0.015) * FRAME };
  };
  const overBump = async (c: Partial<VehicleConfig>): Promise<{ kick: number; damage: number }> => {
    const p = await bumpTrack;
    p.reset(stock(base, c));
    p.launch({ speed: kmh(90) });
    let kick = 0;
    run(p, 1.5, coast, () => {
      kick = Math.max(kick, p.vehicle.linearVelocity.y);
      return false;
    });
    return { kick, damage: p.damage.totaledPercent };
  };
  const overWashboard = async (c: Partial<VehicleConfig>): Promise<{ contact: number; shake: number }> => {
    const p = await washboard;
    p.reset(stock(base, c));
    p.launch({ speed: kmh(100) });
    let contact = 0, shake = 0, frames = 0, last = 0;
    run(p, 5, drive(0.3), () => {
      const { y } = p.vehicle.linearVelocity;
      contact += p.vehicle.wheels.filter((wheel) => wheel.isGrounded).length / 4;
      shake += (y - last) ** 2;
      last = y;
      frames++;
      return p.vehicle.position.z < -60;
    });
    return { contact: contact / frames, shake: Math.sqrt(shake / frames) };
  };
  const hitWall = async (c: Partial<VehicleConfig>): Promise<number> => {
    const p = await wallTrack;
    p.reset(stock(base, c));
    p.launch({ speed: kmh(60) });
    run(p, 1.5, coast);
    return p.damage.totaledPercent;
  };

  test('massKg: slower to go and stop, hotter brakes, saggier, hits harder, ploughs props', async () => {
    const light = { massKg: 1000 }, heavy = { massKg: 2700 };
    assert.ok(toHundred(heavy) > toHundred(light) * 1.2);
    const a = stopFrom(130, light), b = stopFrom(130, heavy);
    assert.ok(b.metres > a.metres * 1.2 && b.heat > a.heat * 1.5, `${a.metres}/${a.heat} ${b.metres}/${b.heat}`);
    assert.ok((await hitWall(heavy)) > (await hitWall(light)) * 1.15);
    const sag = (c: Partial<VehicleConfig>): number => {
      flat.reset(stock(base, c));
      run(flat, 1, coast);
      return flat.vehicle.wheels[0].compression;
    };
    assert.ok(sag(heavy) > sag(light) + 0.15);
    assert.ok(drop(5, heavy).damage > drop(5, light).damage + 0.5);

    const props = await on({
      length: 300,
      objects: [0, 1, 2].map((i) => ({ distance: 10 + i * 4, height: 0.46, halfExtents: { x: 0.3, y: 0.45, z: 0.3 }, massKg: 60 })),
    });
    const after = (c: Partial<VehicleConfig>): number => {
      props.reset(stock(base, c));
      props.launch({ speed: kmh(90) });
      run(props, 1.2, coast);
      return props.vehicle.speedKmh;
    };
    assert.ok(after(heavy) > after(light) + 4);
  });

  test('suspensionStiffness: stiff is flat and never bottoms out, but skips and kicks', async () => {
    const soft = { suspensionStiffness: 14 }, stiff = { suspensionStiffness: 95 };
    assert.ok(corner(80, soft).roll > corner(80, stiff).roll * 2);
    assert.ok(drop(6, soft).damage > drop(6, stiff).damage + 0.5);
    assert.ok((await overBump(stiff)).kick > (await overBump(soft)).kick * 1.4);
    assert.ok((await overWashboard(stiff)).contact < (await overWashboard(soft)).contact - 0.05);
  });

  test('suspensionDamping: low keeps bouncing, high passes the hits on', async () => {
    const low = { suspensionDamping: 1.5 }, mid = { suspensionDamping: 8 }, high = { suspensionDamping: 19 };
    assert.ok(drop(0.6, low).settle > drop(0.6, high).settle * 2);
    assert.ok((await overWashboard(high)).shake > (await overWashboard(mid)).shake * 1.1);
  });

  test('rideHeight: high clears bumps but leans and rolls over', async () => {
    const low = { rideHeight: 0.12 }, high = { rideHeight: 0.85 };
    const p = await on({ length: 300, segment: 0.1, profile: bumpAt(12, 1.4, 0.16) });
    const belly = (c: Partial<VehicleConfig>): number => {
      p.reset(stock(base, c));
      p.launch({ speed: kmh(90) });
      run(p, 2, coast);
      return p.damage.totaledPercent;
    };
    assert.ok(belly(low) > 0.7);
    assert.ok(belly(high) < 0.05);
    assert.ok(corner(60, high).roll > corner(60, low).roll * 2);
    assert.ok(corner(90, { ...high, tireGrip: 2.6 }).roll > 45);
    assert.ok(corner(90, { ...low, tireGrip: 2.6 }).roll < 8);
  });

  test('tireGrip: high corners and stops harder, but costs top speed', () => {
    const slick = { tireGrip: 0.6 }, sticky = { tireGrip: 2.8 };
    assert.ok(corner(80, sticky).g > corner(80, slick).g * 1.5);
    assert.ok(stopFrom(100, sticky).metres < stopFrom(100, slick).metres * 0.75);
    assert.ok(topSpeed(sticky) < topSpeed(slick) - 5);
  });

  test('downforce: high grips at speed, but costs top speed and jump distance', async () => {
    const none = { downforce: 0 }, lots = { downforce: 450 };
    assert.ok(corner(150, lots).g > corner(150, none).g * 1.1);
    assert.ok(topSpeed(lots) < topSpeed(none) - 25);
    const p = await on({ grade: 0.09, length: 500, segment: 0.25, profile: rampTo(60, 9) });
    const jump = (c: Partial<VehicleConfig>): number => {
      p.reset(stock(base, c));
      p.launch({ speed: kmh(130) });
      let from = 0, to = 0;
      run(p, 6, drive(0.5), () => {
        const d = -p.vehicle.position.z;
        if (!from && d > 55 && p.vehicle.isAirborne) from = d;
        if (from && !p.vehicle.isAirborne) to = d;
        return to > 0;
      });
      return to - from;
    };
    assert.ok(jump(none) > jump(lots) * 1.2);
  });

  test('chassisDurability: hits cost less, but the plating weighs the car down', async () => {
    const thin = { chassisDurability: 0.5 }, plated = { chassisDurability: 2 };
    assert.ok((await hitWall(thin)) > (await hitWall(plated)) * 2.5);
    assert.ok(toHundred(plated) > toHundred(thin));
    assert.ok(topSpeed(plated) < topSpeed(thin) - 5);
  });
});
