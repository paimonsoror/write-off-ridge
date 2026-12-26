import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { after, describe, test } from 'node:test';
import type { DriverInput, ImpactEvent, Quat, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { stockConfig, VEHICLE_CATALOG, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { createTrackLayout } from '../track/layout.ts';
import { createPhysics } from './index.ts';
import type { LaunchMotion } from './index.ts';
import { bumpAt, rampTo, testTrack, wall } from './test-tracks.ts';
import type { TestTrackOptions } from './test-tracks.ts';
import { deriveParams } from './vehicle.ts';

type Engine = Awaited<ReturnType<typeof createPhysics>>;

const FRAME = 1 / 60;
const engines: Engine[] = [];
const on = async (options?: TestTrackOptions): Promise<Engine> => {
  const engine = await createPhysics(testTrack(options));
  engines.push(engine);
  return engine;
};
after(() => engines.forEach((engine) => engine.dispose()));

const drive = (throttle = 0, brake = 0, steer = 0, handbrake = false): DriverInput => ({ throttle, brake, steer, handbrake });
const coast = drive();
const kmh = (value: number): number => value / 3.6;
const stock = (id: VehicleModelId, changes: Partial<VehicleConfig> = {}): VehicleConfig => ({ ...stockConfig(id), ...changes });

/** Steps until `seconds` pass or `stop` says so; returns the time taken. */
function run(p: Engine, seconds: number, input: DriverInput | (() => DriverInput), stop?: () => boolean): number {
  const frames = Math.round(seconds / FRAME);
  for (let i = 0; i < frames; i++) {
    p.step(FRAME, typeof input === 'function' ? input() : input);
    if (stop?.()) return (i + 1) * FRAME;
  }
  return seconds;
}

const rollDeg = (q: Quat): number => (Math.asin(-2 * (q.x * q.y + q.w * q.z)) * 180) / Math.PI;
const pitchDeg = (q: Quat): number => (Math.asin(-2 * (q.y * q.z - q.w * q.x)) * 180) / Math.PI;
const zoneSum = (p: Engine): number => Object.values(p.damage.zones).reduce((a, b) => a + b, 0);

const flat = await on({ length: 8000, width: 600 });
const hill = await on({ grade: 0.09, length: 4000 });

describe('at rest', () => {
  for (const id of VEHICLE_ORDER) {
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
  for (const id of VEHICLE_ORDER) {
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

describe('obstacles', () => {
  test('wheels feel a short bump at any speed', async () => {
    const p = await on({ length: 400, segment: 0.1, profile: bumpAt(20, 0.5, 0.08) });
    for (const speed of [40, 120, 220, 300]) {
      p.reset(stock('86_coupe'));
      p.launch({ speed: kmh(speed) });
      const rest = p.vehicle.wheels[0].compression;
      let peak = 0;
      run(p, 3, coast, () => {
        peak = Math.max(peak, p.vehicle.wheels[0].compression);
        return p.vehicle.position.z < -40;
      });
      assert.ok(peak > rest + 0.2, `${speed} km/h: ${rest} to ${peak}`);
    }
  });

  test('every stock car clears a ramp and gap upright and nearly unhurt', async () => {
    const lip = 60;
    const p = await on({ grade: 0.09, length: 700, segment: 0.25, profile: rampTo(lip, 9), gaps: [[lip + 0.3, lip + 18]] });
    for (const id of VEHICLE_ORDER) {
      p.reset(stock(id));
      p.launch({ speed: kmh(115) });
      let air = 0;
      run(p, 6, () => drive(p.vehicle.speedKmh < 115 ? 0.6 : 0), () => {
        air = Math.max(air, p.vehicle.airTimeSeconds);
        return false;
      });
      assert.ok(air > 0.6, `${id} flew ${air}`);
      assert.ok(-p.vehicle.position.z > lip + 60, `${id} stopped at ${-p.vehicle.position.z}`);
      assert.ok(Math.abs(rollDeg(p.vehicle.rotation)) < 10 && !p.vehicle.isUpsideDown);
      assert.ok(p.damage.totaledPercent < 8, `${id} took ${p.damage.totaledPercent}`);
      assert.ok(p.drainImpacts().some((e) => e.kind === 'landing'));
    }
  });

  test('a gentle landing is free', () => {
    for (const id of VEHICLE_ORDER) {
      flat.reset(stock(id));
      flat.launch({ speed: 25, lift: 0.7 });
      run(flat, 2, coast);
      assert.ok(flat.damage.totaledPercent < 0.3, `${id} took ${flat.damage.totaledPercent}`);
    }
  });

  test('scraping a speed bump with a low car costs a little', async () => {
    const p = await on({ length: 300, segment: 0.1, profile: bumpAt(15, 1.4, 0.16) });
    p.reset(stock('86_coupe', { rideHeight: 0.12, chassisDurability: 1 }));
    p.launch({ speed: kmh(90) });
    run(p, 3, coast);
    assert.ok(p.damage.zones.wheels > 0.5 && p.damage.totaledPercent < 6, `took ${p.damage.totaledPercent}`);
  });

  test('props sleep until hit, then cost about a point and report their motion', async () => {
    const p = await on({ length: 300, objects: [{ distance: 12, height: 0.46, halfExtents: { x: 0.3, y: 0.45, z: 0.3 }, massKg: 40 }] });
    p.reset(stock('86_coupe', { chassisDurability: 1 }));
    run(p, 0.5, coast);
    assert.equal(p.movedProps.length, 0);
    p.launch({ speed: kmh(100) });
    let moved = 0;
    run(p, 1.5, coast, () => {
      moved = Math.max(moved, p.movedProps.length);
      return false;
    });
    assert.equal(moved, 1);
    assert.ok(p.damage.totaledPercent > 0.5 && p.damage.totaledPercent < 3, `took ${p.damage.totaledPercent}`);
    assert.ok(p.vehicle.speedKmh > 80);
    p.reset(stock('86_coupe'));
    p.step(FRAME, coast);
    assert.equal(p.movedProps.length, 0);
  });
});

describe('damage', () => {
  const bands = [[30, 3.5, 7], [60, 16, 24], [120, 60, 75]] as const;
  for (const id of VEHICLE_ORDER) {
    test(`${id} stops dead at a wall at 30, 60 and 120 km/h with no crashBounce`, async () => {
      const p = await on({ length: 100, objects: [wall(6)] });
      for (const [speed, low, high] of bands) {
        p.reset(stock(id, { chassisDurability: 1, crashBounce: 0 }));
        p.launch({ speed: kmh(speed) });
        run(p, 2, coast);
        const { totaledPercent, zones } = p.damage;
        assert.ok(totaledPercent > low && totaledPercent < high, `${speed} km/h cost ${totaledPercent}`);
        assert.ok(zones.front > totaledPercent * 0.85);
        assert.ok(-p.vehicle.position.z < 6, 'went through the wall');
        const events = p.drainImpacts();
        const sum = events.reduce((total, e) => total + e.damagePoints, 0);
        assert.ok(Math.abs(sum - totaledPercent) < 1e-6);
        const worst = events.reduce((a, b) => (b.damagePoints > a.damagePoints ? b : a));
        assert.equal(worst.kind, 'crash');
        assert.ok(worst.worldNormal.z > 0.9, 'normal points from the wall to the car');
        assert.ok(worst.localPoint.z < 0);
      }
    });
  }

  test('leaning on a barrier costs 0.3 to 1.5 points a second', async () => {
    const barrier = { distance: 500, lateral: 1.6, height: 0.6, halfExtents: { x: 0.3, y: 0.7, z: 500 }, surface: 'metal' as const };
    const p = await on({ length: 1200, objects: [barrier] });
    for (const id of ['86_coupe', 'hyper_halo', 'baja_hauler'] as const) {
      p.reset(stock(id, { chassisDurability: 1 }));
      p.launch({ speed: kmh(130) });
      const scrapes: ImpactEvent[] = [];
      run(p, 1, drive(0.8, 0, 0.35));
      const before = p.damage.totaledPercent;
      p.drainImpacts();
      run(p, 3, drive(0.8, 0, 0.35));
      scrapes.push(...p.drainImpacts());
      const rate = (p.damage.totaledPercent - before) / 3;
      assert.ok(rate > 0.2 && rate < 1.5, `${id}: ${rate}/s`);
      // A tall truck rubs its tyres instead of its doors.
      assert.ok(p.damage.zones.right + p.damage.zones.wheels > p.damage.totaledPercent * 0.95);
      assert.ok(scrapes.length > 15 && scrapes.length < 60, `${scrapes.length} events`);
      assert.ok(p.vehicle.speedKmh > 90, 'caught on the barrier');
    }
  });

  test('total always equals the zones, and failure states arrive in order', async () => {
    const p = await on({ length: 100, objects: [wall(8)] });
    p.reset(stock('86_coupe', { chassisDurability: 1 }));
    let pull = 0;
    for (let hit = 0; hit < 12 && !p.damage.isWrecked; hit++) {
      p.launch({ speed: kmh(55) });
      run(p, 1.2, coast, () => {
        assert.ok(Math.abs(p.damage.totaledPercent - zoneSum(p)) < 1e-9);
        return false;
      });
      const { totaledPercent, steeringPull, enginePowerFactor, isWrecked } = p.damage;
      if (totaledPercent <= 50) assert.equal(steeringPull, 0);
      else {
        assert.notEqual(steeringPull, 0);
        if (pull !== 0) assert.equal(Math.sign(steeringPull), Math.sign(pull));
        assert.ok(Math.abs(steeringPull) >= Math.abs(pull));
        pull = steeringPull;
      }
      if (totaledPercent <= 80) assert.equal(enginePowerFactor, 1);
      else assert.ok(enginePowerFactor < 1);
      assert.equal(isWrecked, totaledPercent >= 100);
      // Back away from the wall for the next go.
      p.launch({ speed: kmh(-20) });
      run(p, 0.8, coast);
    }
    assert.equal(p.damage.isWrecked, true);
    assert.equal(p.damage.totaledPercent, 100);
    assert.ok(Math.abs(zoneSum(p) - 100) < 1e-9);
    assert.equal(p.damage.enginePowerFactor, 0);
    p.launch({ speed: kmh(-60) });
    run(p, 12, drive(1));
    assert.ok(p.vehicle.speedKmh < 1, 'a wreck slides to a halt whatever the driver does');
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
      for (const id of VEHICLE_ORDER) {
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

describe('engine', () => {
  const course: TestTrackOptions = {
    grade: 0.09,
    length: 900,
    segment: 0.25,
    profile: (d) => bumpAt(60, 1.4, 0.12)(d) + rampTo(160, 10)(d),
    objects: [
      { distance: 100, lateral: 0.3, height: 0.46, halfExtents: { x: 0.3, y: 0.45, z: 0.3 }, massKg: 40 },
      { distance: 330, lateral: 4.5, height: 1.5, halfExtents: { x: 0.4, y: 2, z: 0.4 } },
    ],
  };
  const script = (p: Engine): string => {
    let frame = 0;
    p.launch({ speed: 20 });
    run(p, 14, () => drive(p.vehicle.speedKmh < 120 ? 1 : 0, 0, Math.sin(frame++ / 40) * 0.4));
    const { position: a, rotation: b } = p.vehicle;
    return [a.x, a.y, a.z, b.x, b.y, b.z, b.w, p.damage.totaledPercent].join();
  };

  test('the same inputs give the same run, across resets, cars and engines', async () => {
    const p = await on(course);
    p.reset(stock('v12_wedge'));
    const first = script(p);
    p.reset(stock('baja_hauler'));
    assert.notEqual(script(p), first);
    p.reset(stock('v12_wedge'));
    assert.equal(script(p), first);
    const other = await on(course);
    other.reset(stock('v12_wedge'));
    assert.equal(script(other), first);
  });

  test('20 resets leak nothing', async () => {
    const p = await on(course);
    p.reset(stock('86_coupe'));
    const counts = p.counts();
    for (let i = 0; i < 20; i++) {
      p.reset(stock(VEHICLE_ORDER[i % VEHICLE_ORDER.length]!));
      run(p, 0.2, drive(1));
    }
    p.reset(stock('86_coupe'));
    assert.deepEqual(p.counts(), counts);
    assert.equal(p.damage.totaledPercent, 0);
    assert.equal(p.vehicle.speedKmh, 0);
  });

  test('bad and huge deltas are harmless, and dispose can be repeated', async () => {
    const p = await createPhysics(testTrack());
    for (const dt of [0, -1, NaN, 30, Infinity]) p.step(dt, drive(1));
    assert.ok(-p.vehicle.position.z < 1 && Number.isFinite(p.vehicle.position.y));
    p.dispose();
    p.dispose();
    p.step(FRAME, coast);
  });

  test('a fixed step takes well under a millisecond', async (t) => {
    const p = await on(course);
    p.reset(stock('86_coupe'));
    script(p);
    p.reset(stock('86_coupe'));
    p.launch({ speed: 20 });
    const start = performance.now();
    run(p, 12, () => drive(p.vehicle.speedKmh < 120 ? 1 : 0));
    const perStep = (performance.now() - start) / (12 * 120);
    t.diagnostic(`${perStep.toFixed(3)} ms per 1/120 s step`);
    assert.ok(perStep < 1, `${perStep} ms`);
  });
});

const upright = (q: Quat): number => 1 - 2 * (q.x * q.x + q.z * q.z);
const tiltDeg = (p: Engine): number => (Math.acos(Math.max(-1, Math.min(1, upright(p.vehicle.rotation)))) * 180) / Math.PI;

/** Turning about the car's own axes, rad/s: nose up +, right side up +. */
function turning(p: Engine): { pitch: number; roll: number } {
  const { rotation: q, angularVelocity: w } = p.vehicle;
  return {
    pitch: w.x * (1 - 2 * (q.y * q.y + q.z * q.z)) + w.y * 2 * (q.x * q.y + q.w * q.z) + w.z * 2 * (q.x * q.z - q.w * q.y),
    roll: w.x * 2 * (q.x * q.z + q.w * q.y) + w.y * 2 * (q.y * q.z - q.w * q.x) + w.z * (1 - 2 * (q.x * q.x + q.y * q.y)),
  };
}

describe('tumbling', () => {
  const touchdowns: Record<string, LaunchMotion> = {
    sideways: { yaw: Math.PI / 2, roll: 0.5 },
    'side first': { yaw: Math.PI / 2, roll: -0.35 },
    'nose down': { pitch: -1 },
  };

  interface Outcome {
    rolls: number;
    /** Seconds until it stops, or is driving again. */
    settle: number;
    damage: number;
    top: number;
    /** Most mechanical energy gained over what it had in the last third of a second, J/kg. */
    gain: number;
    fastest: number;
  }

  function tumble(config: VehicleConfig, motion: LaunchMotion): Outcome {
    flat.reset(config);
    flat.launch({ speed: kmh(130), up: -5, lift: 2.5, ...motion });
    const { mass, inertia } = deriveParams(config);
    const recent: number[] = [];
    const out: Outcome = { rolls: 0, settle: 0, damage: 0, top: 0, gain: 0, fastest: 0 };
    let isOver = false, time = 0, upFor = 0;
    run(flat, 15, coast, () => {
      const { position, linearVelocity: v, angularVelocity: w, rotation, wheels } = flat.vehicle;
      time += FRAME;
      const spin = Math.hypot(w.x, w.y, w.z);
      assert.ok(Number.isFinite(spin + position.x + position.y + position.z));
      const u = upright(rotation);
      if (u < -0.3 && !isOver) out.rolls++;
      isOver = u < -0.3 || (isOver && u < 0.3);
      const { pitch, roll } = turning(flat);
      const yaw2 = Math.max(0, spin * spin - pitch * pitch - roll * roll);
      const energy =
        0.5 * (v.x ** 2 + v.y ** 2 + v.z ** 2 + (inertia.x * pitch ** 2 + inertia.y * yaw2 + inertia.z * roll ** 2) / mass) +
        9.81 * position.y;
      // The drop starts with the springs compressed, which gives a little back at once.
      if (time > 0.35) out.gain = Math.max(out.gain, energy - Math.max(...recent));
      recent.push(energy);
      if (recent.length > 20) recent.shift();
      out.fastest = Math.max(out.fastest, spin);
      out.top = Math.max(out.top, position.y);
      const isDriving = u > 0.9 && wheels.filter((wheel) => wheel.isGrounded).length >= 3 && spin < 0.6;
      upFor = isDriving ? upFor + FRAME : 0;
      if (!isDriving && spin > 0.6) out.settle = time;
      return upFor > 1.5;
    });
    out.damage = flat.damage.totaledPercent;
    return out;
  }

  const cars = ['86_coupe', 'muscle_gt', 'baja_hauler'] as const;
  const outcomes = [0, 0.4, 1].map((crashBounce) =>
    cars.flatMap((id) => Object.values(touchdowns).map((motion) => tumble(stock(id, { crashBounce }), motion))),
  );
  const mean = (list: Outcome[], key: keyof Outcome): number => list.reduce((sum, o) => sum + o[key], 0) / list.length;
  const [none, some, full] = outcomes as [Outcome[], Outcome[], Outcome[]];

  test('crashBounce sets how many times a bad touchdown at 130 km/h rolls the car', () => {
    const rolls = [none, some, full].map((list) => mean(list, 'rolls'));
    const [a, b, c] = rolls as [number, number, number];
    assert.ok(a <= 2 && b >= 1.8 && b <= 5 && c >= 4.5 && a < b && b < c, `${rolls.map((r) => r.toFixed(1))}`);
    assert.ok(mean(full, 'top') > mean(none, 'top') + 0.5);
    assert.ok(Math.max(...full.map((o) => o.top)) < 8, 'stays below the cliff tops');
  });

  test('every tumble dies out, and never gains energy', () => {
    for (const o of outcomes.flat()) {
      assert.ok(o.settle < 13, `settled after ${o.settle}`);
      assert.ok(o.gain < 3, `gained ${o.gain} J/kg`);
      assert.ok(o.fastest <= 20.5, `${o.fastest} rad/s`);
    }
    assert.ok(mean(outcomes.flat(), 'settle') < 9);
  });

  test('a long tumble at full bounce costs about what a short one costs without', () => {
    const [a, b, c] = [none, some, full].map((list) => mean(list, 'damage')) as [number, number, number];
    assert.ok(b > 20 && b < 65, `${b}`);
    assert.ok(Math.abs(a - c) < 15, `${a} ${c}`);
  });

  test('a square landing is the same whatever crashBounce is', () => {
    const land = (crashBounce: number): number[] => {
      flat.reset(stock('86_coupe', { crashBounce }));
      flat.launch({ speed: kmh(110), lift: 4 });
      const path: number[] = [];
      run(flat, 3, drive(0.3), () => {
        const { position: at, rotation: q } = flat.vehicle;
        path.push(at.x, at.y, at.z, q.x, q.w);
        return false;
      });
      return path;
    };
    const reference = land(0);
    // Not bit for bit: the wheels wear a little less at high bounce.
    for (const crashBounce of [0.4, 1]) {
      land(crashBounce).forEach((value, i) => assert.ok(Math.abs(value - reference[i]!) < 0.02, `${value} ${reference[i]}`));
    }
  });

  test('a car totaled halfway keeps rolling as a dead wreck until it stops', () => {
    flat.reset(stock('v12_wedge', { crashBounce: 1, chassisDurability: 0.5, massKg: 2500 }));
    flat.launch({ speed: kmh(180), up: -4, lift: 1.5, pitch: -0.9 });
    let turned = 0;
    run(flat, 12, drive(1, 0, 1), () => {
      const { x, y, z } = flat.vehicle.angularVelocity;
      if (flat.damage.isWrecked) turned += Math.hypot(x, y, z) * FRAME;
      return false;
    });
    assert.ok(flat.damage.isWrecked && turned > 2 * Math.PI, `${turned}`);
    assert.ok(flat.vehicle.speedKmh < 1 && flat.vehicle.rpm01 < 0.01);
  });

  test('tall and grippy trips in a hard corner; stock does not', () => {
    const worst = (config: VehicleConfig): number => {
      flat.reset(config);
      flat.launch({ speed: kmh(110) });
      let tilt = 0;
      run(flat, 4, drive(0.4, 0, 1), () => {
        tilt = Math.max(tilt, tiltDeg(flat));
        return tilt > 80;
      });
      return tilt;
    };
    for (const id of VEHICLE_ORDER) {
      assert.ok(worst(stock(id)) < 10, id);
      assert.ok(worst(stock(id, { rideHeight: 1, tireGrip: 3 })) > 80, id);
    }
  });

  test('no tune flips on the straight under full throttle and full brakes', () => {
    const extreme = { massKg: 800, rideHeight: 1, tireGrip: 3, airControl: 'off' as const };
    for (const id of VEHICLE_ORDER) {
      for (const [suspensionStiffness, suspensionDamping] of [[10, 1], [100, 1], [10, 20], [16, 1.5]] as const) {
        hill.reset(stock(id, { ...extreme, suspensionStiffness, suspensionDamping, downforce: 0 }));
        let tilt = 0;
        const watch = (): boolean => {
          tilt = Math.max(tilt, tiltDeg(hill));
          return false;
        };
        run(hill, 3.5, drive(1), watch);
        run(hill, 3, drive(0, 1), watch);
        assert.ok(tilt < 30, `${id} ${suspensionStiffness}/${suspensionDamping}: ${tilt}`);
      }
    }
  });
});

describe('hits on pillars and barriers', () => {
  const pillar = { distance: 40, height: 3, halfExtents: { x: 0.6, y: 3, z: 0.6 } };
  const road = on({ grade: 0.09, length: 900, width: 200, objects: [pillar] });

  interface Crash {
    /** Highest the rear axle got above the road, m. */
    tail: number;
    /** km/h, 0.4 s after the hit. */
    kept: number;
    /** Points from the hit itself, and in the end. */
    hit: number;
    total: number;
    /** Full turns about the long and cross axes. */
    turns: number;
    settle: number;
    gain: number;
    passed: number;
  }

  async function crash(config: VehicleConfig, speedKmh: number, offset: number): Promise<Crash> {
    const p = await road;
    p.reset(config, { distanceMeters: 20, lateral: -offset, speedKmh });
    const { mass, inertia } = deriveParams(config);
    const recent: number[] = [];
    const out: Crash = { tail: 0, kept: 0, hit: 0, total: 0, turns: 0, settle: 0, gain: 0, passed: 0 };
    let since = -1;
    run(p, 14, coast, () => {
      const { position, linearVelocity: v, angularVelocity: w, rotation: q } = p.vehicle;
      const spin = Math.hypot(w.x, w.y, w.z);
      assert.ok(Number.isFinite(spin + position.x + position.y + position.z));
      const { pitch, roll } = turning(p);
      const yaw2 = Math.max(0, spin * spin - pitch * pitch - roll * roll);
      const energy =
        0.5 * (v.x ** 2 + v.y ** 2 + v.z ** 2 + (inertia.x * pitch ** 2 + inertia.y * yaw2 + inertia.z * roll ** 2) / mass) +
        9.81 * position.y;
      if (recent.length) out.gain = Math.max(out.gain, energy - Math.max(...recent));
      recent.push(energy);
      if (recent.length > 20) recent.shift();
      if (since < 0 && p.damage.totaledPercent === 0) return false;
      since++;
      if (since === 1) out.hit = p.damage.totaledPercent;
      if (since === 24) out.kept = p.vehicle.speedKmh;
      const rise = position.y + 2 * (q.y * q.z - q.w * q.x) * 1.3 - position.z * 0.09;
      if (since < 60) out.tail = Math.max(out.tail, rise);
      out.turns += (Math.hypot(pitch, roll) * FRAME) / (2 * Math.PI);
      if (spin > 0.6) out.settle = since * FRAME;
      return false;
    });
    out.total = p.damage.totaledPercent;
    out.passed = -p.vehicle.position.z - pillar.distance;
    return out;
  }

  const shape = (list: Crash[], key: keyof Crash): string => `${key} ${list.map((c) => c[key].toFixed(1))}`;

  test('the further off centre, the more speed the car keeps and the less the hit costs', async () => {
    for (const id of ['86_coupe', 'muscle_gt', 'micro_van'] as const) {
      const hits: Crash[] = [];
      for (const offset of [0.2, 0.6, 1.05]) hits.push(await crash(stock(id), 120, offset));
      const [near, mid, far] = hits as [Crash, Crash, Crash];
      assert.ok(near.kept < mid.kept && mid.kept < far.kept && far.kept > 55, `${id} ${shape(hits, 'kept')}`);
      assert.ok(near.hit > far.hit, `${id} ${shape(hits, 'hit')}`);
      assert.ok(hits.every((c) => c.passed > 5), `${id} ${shape(hits, 'passed')}`);
      assert.ok(mid.turns > 1.5 && far.turns > 1.5, `${id} ${shape(hits, 'turns')}`);
    }
  });

  test('dead centre at 120 km/h lifts the tail, and at full crashBounce sends it end over end', async () => {
    for (const id of VEHICLE_ORDER) {
      const none = await crash(stock(id, { crashBounce: 0 }), 120, 0);
      const some = await crash(stock(id, { crashBounce: 0.4 }), 120, 0);
      const full = await crash(stock(id, { crashBounce: 1 }), 120, 0);
      const list = [none, some, full];
      assert.ok(none.kept < 35 && none.passed < 0 && none.turns < 0.6, `${id} ${shape(list, 'kept')} ${shape(list, 'turns')}`);
      assert.ok(some.tail > 2 && some.tail > none.tail + 0.4, `${id} ${shape(list, 'tail')}`);
      assert.ok(full.turns > 1 && full.passed > 3, `${id} ${shape(list, 'turns')} ${shape(list, 'passed')}`);
    }
  });

  test('below 50 km/h it is a dead stop whatever crashBounce is', async () => {
    for (const crashBounce of [0, 0.4, 1]) {
      const { kept, turns, passed } = await crash(stock('86_coupe', { crashBounce }), 45, 0.4);
      assert.ok(kept < 5 && turns < 0.2 && passed < 0, `${kept} ${turns} ${passed}`);
    }
  });

  test('no hit gains energy, all of them settle, and a stock car usually survives', async () => {
    const totals: number[] = [];
    for (const id of VEHICLE_ORDER) {
      for (const offset of [0, 0.7]) {
        const { gain, settle, total } = await crash(stock(id), 120, offset);
        totals.push(total);
        assert.ok(gain < 3, `${id} gained ${gain} J/kg`);
        assert.ok(settle < 11, `${id} settled after ${settle}`);
      }
    }
    const average = totals.reduce((a, b) => a + b, 0) / totals.length;
    assert.ok(average > 45 && average < 90, `${totals.map((t) => t.toFixed(0))}`);
  });

  test('a barrier taken at an angle rolls the car; a graze only scrapes it', async () => {
    const at = async (degrees: number): Promise<{ total: number; turns: number }> => {
      const p = await on({ grade: 0.09, length: 900, width: 200, objects: [{ distance: 40, height: 0.55, halfExtents: { x: 0.34, y: 0.55, z: 60 }, yaw: (degrees * Math.PI) / 180 }] });
      p.reset(stock('86_coupe'), { distanceMeters: 5, lateral: 0, speedKmh: 120 });
      let turns = 0;
      run(p, 8, coast, () => {
        const { pitch, roll } = turning(p);
        turns += (Math.hypot(pitch, roll) * FRAME) / (2 * Math.PI);
        return false;
      });
      return { total: p.damage.totaledPercent, turns };
    };
    const graze = await at(10);
    const climb = await at(30);
    assert.ok(graze.total < 4 && graze.turns < 0.3, `${graze.total} ${graze.turns}`);
    assert.ok(climb.total > 15 && climb.turns > 1, `${climb.total} ${climb.turns}`);
  });
});

describe('air control', () => {
  const flight: LaunchMotion = { speed: kmh(105), up: 6, lift: 1.2 };
  const fly = (airControl: VehicleConfig['airControl'], motion: LaunchMotion): void => {
    flat.reset(stock('86_coupe', { airControl }));
    flat.launch({ ...flight, ...motion });
  };

  test('trick mode turns a full flip or roll in about 1.1-1.3 s, the way it is steered', () => {
    const tricks = [
      [drive(1, 0, 0, true), 'pitch', 1],
      [drive(0, 1, 0, true), 'pitch', -1],
      [drive(0, 0, 1, true), 'roll', -1],
      [drive(0, 0, -1, true), 'roll', 1],
    ] as const;
    for (const airControl of ['assist', 'manual'] as const) {
      for (const [input, axis, way] of tricks) {
        fly(airControl, { lift: 20 });
        let turned = 0;
        const time = run(flat, 3, input, () => {
          turned += turning(flat)[axis] * FRAME;
          return Math.abs(turned) >= 2 * Math.PI;
        });
        assert.equal(Math.sign(turned), way);
        assert.ok(time > 1 && time <= 1.3, `${airControl} ${axis} ${time}`);
      }
    }
  });

  test('letting go catches a trick in time to land it', () => {
    for (const input of [drive(1, 0, 0, true), drive(0, 0, 1, true)]) {
      for (const release of [0.9, 1]) {
        fly('assist', { up: 7.6 });
        run(flat, release, input);
        run(flat, 3, coast);
        assert.ok(tiltDeg(flat) < 5 && flat.damage.totaledPercent < 6, `${flat.damage.totaledPercent}`);
      }
    }
  });

  test('from the same crooked launch, assist levels, off keeps turning and manual can be steered straight', () => {
    const crooked = { rollRate: 0.9 };
    const inFlight = (steer: () => number): number => {
      run(flat, 1.15, () => drive(0, 0, steer()));
      assert.ok(flat.vehicle.isAirborne);
      return tiltDeg(flat);
    };
    fly('assist', crooked);
    assert.ok(inFlight(() => 0) < 8);
    fly('off', crooked);
    const free = inFlight(() => 0);
    assert.ok(free > 50, `${free}`);
    fly('off', crooked);
    assert.ok(Math.abs(inFlight(() => 1) - free) < 1, 'off ignores the keys');
    fly('manual', crooked);
    const drifting = inFlight(() => 0);
    assert.ok(drifting > 12, `${drifting}`);
    fly('manual', crooked);
    // The left side is dropping: steer right in taps until it is level and still.
    const steered = inFlight(() => {
      const want = (rollDeg(flat.vehicle.rotation) * Math.PI) / 90 - 0.6 * turning(flat).roll;
      return Math.abs(want) < 0.15 ? 0 : -Math.sign(want);
    });
    assert.ok(steered < 8 && steered < drifting / 2, `${steered} ${drifting}`);
  });

  test('holding steer rocks a car off its roof in every mode, unless it is wrecked', () => {
    for (const airControl of ['assist', 'manual', 'off'] as const) {
      for (const steer of [-1, 1]) {
        flat.reset(stock('86_coupe', { airControl }));
        flat.launch({ lift: 0.6, roll: Math.PI });
        run(flat, 2, coast);
        assert.ok(flat.vehicle.isUpsideDown);
        const time = run(flat, 4, drive(0, 0, steer), () => tiltDeg(flat) < 10);
        assert.ok(time < 2, `${airControl} ${time}`);
      }
    }
    flat.reset(stock('86_coupe', { chassisDurability: 0.5, massKg: 3000 }));
    flat.launch({ lift: 60 });
    run(flat, 5, coast);
    if (!flat.vehicle.isUpsideDown) flat.launch({ lift: 1, roll: Math.PI });
    run(flat, 3, coast);
    assert.ok(flat.damage.isWrecked && flat.vehicle.isUpsideDown);
    run(flat, 3, drive(0, 0, 1));
    assert.ok(flat.vehicle.isUpsideDown);
  });
});

describe('landings and pits', () => {
  const course = createTrackLayout();
  const real = createPhysics(course);
  after(async () => (await real).dispose());

  test('an ordinary jump at 100 km/h costs next to nothing, and only as a landing', async () => {
    const jump = await on({ length: 400, grade: 0.09, segment: 0.25, profile: rampTo(60, 9) });
    for (const id of VEHICLE_ORDER) {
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
    for (const id of VEHICLE_ORDER) {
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
    for (const id of VEHICLE_ORDER) {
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
