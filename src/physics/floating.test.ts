import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import type { DriverInput, RoadConditions, TrackLayout, Vec3, VehicleModelId } from '../shared/contract.ts';
import { isRoller, LINEUP, specOf } from '../shared/vehicle-catalog.ts';
import { createPhysics } from './index.ts';
import { coast, drive, FRAME, run, stock, tiltDeg } from './test-kit.ts';
import type { Engine } from './test-kit.ts';
import { testTrack } from './test-tracks.ts';
import type { TestTrackOptions } from './test-tracks.ts';

/** Deep water, and the side wind. The rollers have tests of their own. */

const ON_TIRES = LINEUP.filter((id) => !isRoller(id));

const engines: Engine[] = [];
after(() => engines.forEach((p) => p.dispose()));

/** The same depth and current everywhere, on a level road unless `floor` says otherwise. */
const flood = { depth: 1.3, run: 24, floor: (_z: number): number => 0 };
const calm = (): void => {
  flood.depth = 1.3;
  flood.run = 24;
  flood.floor = () => 0;
};
const STILL: RoadConditions = { gripAt: () => 1, dragAt: () => 0, wind: { x: 0, y: 0, z: 0 } };
const flooded: RoadConditions = {
  ...STILL,
  water: {
    surfaceAt: ({ z }) => (flood.depth > 0.05 ? flood.floor(z) + flood.depth : -Infinity),
    currentAt: (_, out) => {
      out.x = out.y = 0;
      out.z = -flood.run;
    },
  },
};

async function course(conditions: RoadConditions | undefined, options: TestTrackOptions = {}, change = (track: TrackLayout): TrackLayout => track): Promise<Engine> {
  const p = await createPhysics(change(testTrack({ length: 3000, width: 600, conditions, ...options })));
  engines.push(p);
  return p;
}

/** Steps and looks at every frame. */
function watch(p: Engine, seconds: number, input: Partial<DriverInput>, look: (time: number) => void): void {
  for (let i = 1; i <= Math.round(seconds / FRAME); i++) {
    p.step(FRAME, { ...coast, ...input });
    look(i * FRAME);
  }
}

/** Lowest point of any tire over a level road. */
function clearance(p: Engine, id: VehicleModelId): number {
  const { position: at, rotation: q, wheels } = p.vehicle;
  const { wheelRadius } = specOf(id);
  return Math.min(...wheels.map(({ localPosition: l }) => at.y + 2 * (q.x * q.y + q.w * q.z) * l.x + (1 - 2 * (q.x * q.x + q.z * q.z)) * l.y + 2 * (q.y * q.z - q.w * q.x) * l.z - wheelRadius));
}

describe('deep water', async () => {
  const p = await course(flooded);

  test('1.3 m of it lifts everything off the road, and carries it along the right way up', () => {
    calm();
    for (const id of ON_TIRES) {
      p.reset(stock(id));
      p.launch({ speed: 10 });
      let half = 0, most = 0, worst = 0, least = Infinity, sunk = 0;
      watch(p, 6, {}, (time) => {
        const { vehicle: v } = p;
        if (!half && -v.linearVelocity.z > 17) half = time;
        if (!most && -v.linearVelocity.z > 22) most = time;
        worst = Math.max(worst, tiltDeg(p));
        if (time < 3) return;
        least = Math.min(least, clearance(p, id));
        if (!v.isAfloat) sunk++;
      });
      assert.ok(least > 0.05, `${id} drags its tires, ${least.toFixed(2)} m`);
      assert.ok(half > 0.3 && half < 1.5 && most > 0 && most < 3, `${id} took ${half} s to move with it, ${most} s for nearly all`);
      assert.ok(worst < 25, `${id} leaned ${worst}`);
      assert.equal(sunk, 0, id);
      assert.equal(p.vehicle.isAirborne, false, `${id} isn't flying`);
      assert.equal(p.vehicle.airTimeSeconds, 0, id);
      assert.equal(p.damage.totaledPercent, 0, `${id} was damaged`);
      assert.notEqual(p.vehicle.rider?.isThrown, true, `${id} lost its rider`);
      assert.notEqual(p.vehicle.trailer?.isHitched, false, `${id} lost its trailer`);
    }
  });

  test('about half of a car is under', () => {
    calm();
    for (const id of ['86_coupe', 'muscle_gt', 'stretch_limo'] as const) {
      p.reset(stock(id));
      run(p, 5, coast);
      const { halfExtents: h } = specOf(id);
      const under = (1.3 - (p.vehicle.position.y - h.y)) / (2 * h.y);
      assert.ok(under > 0.3 && under < 0.65, `${id} ${under}`);
    }
  });

  test('steering and pedals still count for something', () => {
    calm();
    for (const id of ['86_coupe', 'semi', 'dirt_bike'] as const) {
      const at = [-1, 0, 1].map((steer) => {
        p.reset(stock(id));
        p.launch({ speed: 24 });
        run(p, 2, coast);
        run(p, 3, { ...coast, steer });
        return p.vehicle.position.x;
      });
      assert.ok(Math.abs(at[1]!) < 0.6, `${id} wanders ${at[1]}`);
      assert.ok(at[2]! > 2.5 && at[2]! < 9 && at[0]! < -2.5, `${id} ${at}`);
    }
    const [slow, fast] = [drive(0, 1), drive(1)].map((pedal) => {
      p.reset(stock('86_coupe'));
      p.launch({ speed: 24 });
      run(p, 4, pedal);
      return p.vehicle.speedKmh / 3.6;
    });
    assert.ok(fast! - slow! > 3, `${slow} to ${fast} m/s`);
  });

  test('backwards or sideways, the nose comes round downstream', () => {
    calm();
    for (const yaw of [Math.PI * 0.9, Math.PI / 2]) {
      p.reset(stock('86_coupe'));
      p.launch({ yaw });
      run(p, 7, coast);
      assert.ok(p.vehicle.forwardSpeed > 20, `${p.vehicle.forwardSpeed}`);
    }
  });

  test('falling into it costs nothing', () => {
    calm();
    flood.run = 0;
    for (const id of ON_TIRES) {
      p.reset(stock(id));
      p.launch({ lift: 1.3 + 3, speed: 15 });
      let top = 0;
      watch(p, 4, {}, (time) => {
        if (time > 1.5) top = Math.max(top, p.vehicle.linearVelocity.y);
      });
      assert.ok(p.damage.totaledPercent < 0.5, `${id} ${p.damage.totaledPercent}`);
      assert.notEqual(p.vehicle.rider?.isThrown, true, `${id} lost its rider`);
      assert.ok(top < 2.5, `${id} was spat out at ${top} m/s`);
    }
  });

  test('onto its roof, it stays there and floats all the same', () => {
    calm();
    p.reset(stock('86_coupe'));
    p.launch({ lift: 2.5, speed: 20, roll: Math.PI });
    run(p, 5, coast);
    assert.ok(p.vehicle.isUpsideDown);
    assert.ok(p.vehicle.isAfloat);
    assert.ok(p.vehicle.speedKmh > 75);
  });

  test('it puts an end to a tumble', () => {
    calm();
    flood.run = 10;
    p.reset(stock('86_coupe', { crashBounce: 1 }));
    p.launch({ lift: 2, speed: 35, rollRate: 9, pitchRate: 4 });
    run(p, 6, coast);
    const { angularVelocity: w } = p.vehicle;
    assert.ok(Math.hypot(w.x, w.y, w.z) < 0.5, `${Math.hypot(w.x, w.y, w.z)}`);
  });

  test('a wreck drifts, and nobody steers it', () => {
    const at = [-1, 1].map((steer) => {
      calm();
      flood.depth = 0;
      p.reset(stock('86_coupe', { chassisDurability: 0.5 }));
      p.launch({ lift: 45, speed: 40, roll: 2 });
      run(p, 8, coast);
      assert.ok(p.damage.isWrecked);
      calm();
      run(p, 4, drive(0, 0, steer));
      assert.ok(p.vehicle.isAfloat && p.vehicle.speedKmh > 60);
      return p.vehicle.position.x;
    });
    assert.ok(Math.abs(at[0]! - at[1]!) < 0.01, `${at}`);
  });

  test('as it drains, the car comes down on its tires without a jolt', () => {
    for (const id of ON_TIRES) {
      calm();
      p.reset(stock(id));
      p.launch({ speed: 24 });
      run(p, 4, coast);
      let before = p.vehicle.linearVelocity.y, jolt = 0;
      watch(p, 5, {}, (time) => {
        flood.depth = Math.max(0, 1.3 - time * 0.65);
        flood.run = 24 * Math.min(1, flood.depth / 0.78);
        const now = p.vehicle.linearVelocity.y;
        jolt = Math.max(jolt, Math.abs(now - before) / FRAME);
        before = now;
      });
      // A drop of 10 cm on a dry road comes to 10.
      assert.ok(jolt < 11, `${id} ${jolt} m/s^2`);
      assert.ok(p.vehicle.wheels.every((w) => w.isGrounded) && !p.vehicle.isAfloat, id);
      assert.equal(p.damage.totaledPercent, 0, id);
      assert.ok(tiltDeg(p) < 5, id);
    }
    calm();
  });

  test('a hand deep, it is only a wet road', async () => {
    const dry = await course({ ...STILL });
    calm();
    flood.depth = 0.2;
    const ways = [p, dry].map((q) => {
      q.reset(stock('86_coupe'));
      q.launch({ speed: 25 });
      run(q, 3, { ...coast, steer: 0.3, throttle: 0.5 });
      return { ...q.vehicle.position };
    });
    assert.ok(Math.hypot(ways[0]!.x - ways[1]!.x, ways[0]!.z - ways[1]!.z) < 4, JSON.stringify(ways));
  });

  test('every run through it goes the same way', () => {
    calm();
    const ends = [1, 2].map(() => {
      p.reset(stock('semi'));
      p.launch({ speed: 20, lift: 1 });
      run(p, 4, { ...coast, steer: 0.4 });
      return JSON.stringify([p.vehicle.position, p.vehicle.rotation, p.vehicle.trailer?.position]);
    });
    assert.equal(ends[0], ends[1]);
  });
});

describe('things in the water', async () => {
  test('something solid still hurts', async () => {
    const p = await course(flooded, { objects: [{ distance: 60, height: 2, halfExtents: { x: 8, y: 4, z: 1 } }] });
    calm();
    p.reset(stock('86_coupe'));
    p.launch({ speed: 24 });
    run(p, 4, coast);
    assert.ok(p.damage.totaledPercent > 15, `${p.damage.totaledPercent}`);
  });

  test('it fills a pit and lifts out whatever fell in', async () => {
    // 4 m deep and 40 m long, with 2 m of river in the bottom until the flood comes.
    const PIT = [60, 100] as const;
    let time = 0;
    const isPit = (z: number): boolean => -z > PIT[0] && -z < PIT[1];
    const p = await course({
      ...STILL,
      advance: (dt) => void (time += dt),
      reset: () => void (time = 0),
      water: {
        surfaceAt: ({ z }) => {
          const share = Math.min(1, Math.max(0, (time - 6) / 0.6));
          if (isPit(z)) return -2 + 3.6 * share;
          return share > 0 ? 1.6 * share : -Infinity;
        },
        currentAt: ({ z }, out) => {
          out.y = 0;
          out.x = time < 6 && isPit(z) ? 2.6 : 0;
          out.z = time < 6 ? 0 : -24;
        },
      },
    }, { segment: 0.5, profile: (d) => (d > PIT[0] && d < PIT[1] ? -4 : 0) });
    for (const id of ['86_coupe', 'semi', 'school_bus', 'dirt_bike'] as const) {
      p.reset(stock(id));
      p.launch({ speed: 14 });
      let low = 0;
      watch(p, 6, {}, () => (low = Math.min(low, p.vehicle.position.y)));
      // The bus and the semi only get their noses in.
      if (specOf(id).halfExtents.z < 3) assert.ok(low < -1 && -p.vehicle.position.z < 100, `${id} never fell in: ${low}`);
      run(p, 7, coast);
      assert.ok(-p.vehicle.position.z > 110, `${id} was left in the pit at ${-p.vehicle.position.z}`);
      assert.ok(tiltDeg(p) < 30, `${id} ${tiltDeg(p)}`);
    }
  });

  test('loose things and a thrown rider float along; a parked trailer too', async () => {
    const start: Vec3 = { x: 30, y: 0.5, z: -20 };
    const p = await course(flooded, {}, (track) => ({
      ...track,
      props: [{ id: 3, kind: 'crate', shape: { type: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 } }, massKg: 30, position: start, rotation: { x: 0, y: 0, z: 0, w: 1 } }],
    }));
    calm();
    flood.depth = 0;
    let crate = start;
    const see = (): void => {
      for (const prop of p.movedProps) if (prop.id === 3) crate = { ...prop.position };
    };
    p.reset(stock('dirt_bike'));
    p.launch({ speed: 15, roll: 1.4 });
    watch(p, 5, {}, see);
    assert.ok(p.vehicle.rider?.isThrown);
    assert.ok(Math.abs(crate.z - start.z) < 0.05, 'nothing touched the crate yet');
    calm();
    watch(p, 6, {}, see);
    assert.ok(crate.z < start.z - 60, `crate went ${start.z - crate.z} m`);
    assert.ok(crate.y > 0.8, `crate at ${crate.y}`);
    const hips = p.vehicle.rider!.parts[0]!.position;
    assert.ok(hips.z < -90 && hips.y > 0.6, JSON.stringify(hips));

    flood.depth = 0;
    p.reset(stock('semi'));
    p.launch({ speed: 28 });
    run(p, 14, { ...coast, steer: 1, throttle: 0.6 });
    const { trailer } = p.vehicle;
    assert.ok(trailer && !trailer.isHitched, 'it should have come off');
    const parked = { ...trailer.position };
    run(p, 1, coast);
    assert.ok(Math.hypot(trailer.position.x - parked.x, trailer.position.z - parked.z) < 0.1, 'parked');
    calm();
    run(p, 6, coast);
    assert.ok(trailer.position.z < parked.z - 60, `${parked.z - trailer.position.z} m`);
  });
});

describe('side wind', async () => {
  const gust = { x: 0, y: 0, z: 0 };
  const p = await course({ ...STILL, push: gust });

  /** Metres blown sideways in 1.3 s of flight. */
  const blown = (id: VehicleModelId): number => {
    gust.x = 4.5;
    p.reset(stock(id));
    p.launch({ speed: 25, lift: 12 });
    run(p, 1.3, coast);
    assert.ok(p.vehicle.isAirborne && tiltDeg(p) < 30, `${id} ${tiltDeg(p)}`);
    return p.vehicle.position.x;
  };

  test('it moves an ordinary car about a lane, and a tall vehicle most', () => {
    const [coupe, bus, home, semi, bike] = (['86_coupe', 'school_bus', 'motorhome', 'semi', 'dirt_bike'] as const).map(blown) as [number, number, number, number, number];
    assert.ok(coupe > 3 && coupe < 4.4, `coupe ${coupe}`);
    assert.ok(bus > coupe * 1.5 && home > coupe * 1.5 && semi > coupe * 1.5, `${bus} ${home} ${semi}`);
    assert.ok(bike > 2.5 && bike < coupe * 1.1, `bike ${bike}`);
  });

  test('on the road it tips nothing over, and can be steered against', () => {
    gust.x = 1;
    for (const id of ON_TIRES) {
      p.reset(stock(id));
      p.launch({ speed: 25 });
      let worst = 0;
      watch(p, 5, drive(0.3), () => (worst = Math.max(worst, tiltDeg(p))));
      assert.ok(worst < 15, `${id} leaned ${worst}`);
      assert.ok(p.vehicle.position.x > 0 && p.vehicle.position.x < 20, `${id} ${p.vehicle.position.x}`);
      assert.equal(p.damage.totaledPercent, 0, id);
      assert.notEqual(p.vehicle.rider?.isThrown, true, id);
    }
  });
});
