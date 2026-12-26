import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CONFIG_LIMITS, RIDER_PARTS } from '../../shared/contract.ts';
import type { DriverInput, RideModelId, RiderState, TunableKey, VehicleConfig } from '../../shared/contract.ts';
import { RIDE_CATALOG, RIDE_ORDER } from '../../shared/ride-catalog.ts';
import { stockConfig } from '../../shared/vehicle-catalog.ts';
import { createPhysics } from '../index.ts';
import type { LaunchMotion } from '../index.ts';
import { testTrack } from '../test-tracks.ts';
import type { TrackObject } from '../test-tracks.ts';
import { clampRideConfig } from './machine.ts';
import { LINKS, pointOn, seatedPose } from './pose.ts';
import * as R from './tuning.ts';

type Engine = Awaited<ReturnType<typeof createPhysics>>;

const COAST: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const BIKES: readonly RideModelId[] = ['sport_bike', 'dirt_bike', 'moped', 'kick_scooter'];
const DT = 1 / 60;

// The catalogue's ids join `VehicleModelId` later; the engine takes them already.
const ride = (id: RideModelId, over: Partial<VehicleConfig> = {}): VehicleConfig =>
  ({ ...RIDE_CATALOG[id].stock, ...over, modelId: id }) as unknown as VehicleConfig;
const rider = (p: Engine): RiderState => p.vehicle.rider!;

async function flat(objects: readonly TrackObject[] = [], grade = 0): Promise<Engine> {
  return createPhysics(testTrack({ grade, length: 2500, width: 300, objects }));
}

function start(p: Engine, id: RideModelId, speedKmh: number, motion?: LaunchMotion, over?: Partial<VehicleConfig>): void {
  p.reset(ride(id, over), { distanceMeters: 60, lateral: 0, speedKmh });
  if (motion) p.launch(motion);
}

function run(p: Engine, seconds: number, input: Partial<DriverInput> = {}, each?: () => void): void {
  for (let i = 0; i < seconds * 60; i++) {
    p.step(DT, { ...COAST, ...input });
    each?.();
  }
}

/** Degrees to the right of upright. */
function lean(p: Engine): number {
  const { x, y, z, w } = p.vehicle.rotation;
  return (-Math.asin(2 * (x * y + w * z)) * 180) / Math.PI;
}

const upright = (p: Engine): number => 1 - 2 * (p.vehicle.rotation.x ** 2 + p.vehicle.rotation.z ** 2);

/** The widest gap in any of the rider's joints, m. */
function gap(p: Engine): number {
  const { parts } = rider(p);
  return Math.max(
    ...LINKS.map(({ parent, limb, onParent, onLimb }) => {
      const a = pointOn(parts[parent]!, onParent), b = pointOn(parts[limb]!, onLimb);
      return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    }),
  );
}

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

describe('coming off', async () => {
  const barrier = { distance: 90, height: 0.4, halfExtents: { x: 3, y: 0.4, z: 0.3 } };
  const empty = await flat([], 0.09);

  test('a head-on throws the rider over the bars, on past what stopped the machine', async () => {
    const p = await flat([barrier]);
    for (const id of RIDE_ORDER) {
      start(p, id, 70);
      run(p, 6);
      const { isThrown, parts } = rider(p);
      assert.ok(isThrown, id);
      assert.ok(parts[0]!.position.z < -93, `${id}: rider ends at ${parts[0]!.position.z}`);
      assert.ok(parts[0]!.position.z < p.vehicle.position.z, `${id}: further than the machine`);
    }
    p.dispose();
  });

  test('a slide that grips flings the rider up, onward and never faster than it was going', () => {
    for (const id of ['sport_bike', 'dirt_bike'] as const) {
      start(empty, id, 80, { speed: 22, yaw: 1, lift: 0.5 });
      let top = 0, fastest = 0;
      run(empty, 5, {}, () => {
        if (!rider(empty).isThrown) return;
        const { position } = rider(empty).parts[0]!;
        top = Math.max(top, position.y - position.z * 0.09);
        fastest = Math.max(fastest, -position.z);
      });
      assert.ok(top > 2.2 && top < 8, `${id}: ${top} m up`);
      assert.ok(fastest - 60 < 22 * 5, id);
    }
  });

  test('upside down throws the rider on landing, not during a trick', () => {
    start(empty, 'dirt_bike', 70, { speed: 20, up: 7, roll: 3 }, { airControl: 'off' });
    run(empty, 0.5);
    assert.equal(rider(empty).isThrown, false);
    run(empty, 2.5);
    assert.equal(rider(empty).isThrown, true);
  });

  test('the dirt bike soaks up a landing that ends the scooter rider', () => {
    const drop = (id: RideModelId): boolean => {
      start(empty, id, 80, { speed: 22, lift: 5 });
      run(empty, 3);
      return rider(empty).isThrown;
    };
    assert.equal(drop('dirt_bike'), false);
    assert.equal(drop('kick_scooter'), true);
  });

  test('balance can be beaten: a hard sideways slide or a clipped pillar puts a bike down', async () => {
    const p = await flat([{ distance: 90, lateral: 0.7, height: 1.5, halfExtents: { x: 0.5, y: 1.5, z: 0.5 } }]);
    for (const id of ['sport_bike', 'dirt_bike', 'moped'] as const) {
      start(p, id, 80);
      run(p, 4);
      assert.ok(rider(p).isThrown, id);
    }
    p.dispose();
  });

  test('the machine carries on alone, lighter and deaf to the controls', async () => {
    const p = await flat([], 0.03);
    start(p, 'sport_bike', 80, { speed: 22, yaw: 1, lift: 0.5 });
    run(p, 1);
    assert.ok(rider(p).isThrown);
    run(p, 1, { throttle: 1, steer: 1, brake: 1 });
    const { throttle, brake, steer } = p.vehicle;
    assert.ok(throttle < 0.01 && brake < 0.01 && Math.abs(steer) < 0.01);
    p.dispose();
  });
});

describe('the ragdoll', async () => {
  const objects: TrackObject[] = [
    { distance: 110, lateral: -2, height: 1, halfExtents: { x: 2, y: 1, z: 0.1 } },
    { distance: 125, lateral: 1, height: 2, halfExtents: { x: 0.6, y: 2, z: 0.6 } },
    { distance: 145, lateral: -1, height: 2, halfExtents: { x: 0.6, y: 2, z: 0.6 } },
    { distance: 230, height: 2, halfExtents: { x: 100, y: 2, z: 0.12 } },
  ];
  const p = await flat(objects, 0.09);

  test('seated poses hold together, inside the joints\' limits', () => {
    for (const id of RIDE_ORDER) {
      const pose = seatedPose(id);
      assert.equal(pose.length, RIDER_PARTS.length);
      for (const { kind, parent, limb, onParent, onLimb } of LINKS) {
        const a = pointOn(pose[parent]!, onParent), b = pointOn(pose[limb]!, onLimb);
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-6, `${id} ${kind}`);
        if (kind !== 'elbow' && kind !== 'knee') continue;
        const q = pose[parent]!.rotation, r = pose[limb]!.rotation;
        const cos = Math.abs(q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w);
        const bend = 2 * Math.acos(Math.min(1, cos));
        const [min, max] = R.JOINT_LIMITS[kind][0];
        assert.ok(bend > Math.min(Math.abs(min), Math.abs(max)) && bend < Math.max(Math.abs(min), Math.abs(max)), `${id} ${kind} ${bend}`);
      }
    }
  });

  test('violent throws keep joints together, stay above the road and in front of walls, and come to rest', () => {
    let thrown = 0;
    RIDE_ORDER.forEach((id, i) => {
      for (const [k, speed] of [20, 38, 60].entries()) {
        const s = i + k;
        start(p, id, 60, { speed, up: s % 4, yaw: (s % 5) * 0.5 - 1, roll: (s % 3) - 1, pitchRate: (s % 7) * 2 - 6, rollRate: 8 - (s % 6) * 3 }, { crashBounce: (s % 4) / 3 });
        let widest = 0, seconds = 0;
        while (seconds < 25 && !(rider(p).isThrown && rider(p).isSettled)) {
          p.step(DT, COAST);
          seconds += DT;
          if (!rider(p).isThrown) {
            if (seconds > 6) break;
            continue;
          }
          widest = Math.max(widest, gap(p));
          const { x, y, z } = rider(p).parts[0]!.position;
          assert.ok(Number.isFinite(x + y + z));
          assert.ok(y - z * 0.09 > -0.05, `${id} ${speed}: hips ${y - z * 0.09} m above the road`);
          assert.ok(z > -230.2 || y - z * 0.09 > 3.5, `${id} ${speed}: through the wall`);
        }
        if (!rider(p).isThrown) continue;
        thrown++;
        assert.ok(widest < 0.12, `${id} ${speed}: ${widest} m gap`);
        assert.ok(rider(p).isSettled, `${id} ${speed} never settles`);
        // At rest means at rest, on a 9 % slope.
        const before = { ...rider(p).parts[0]!.position };
        run(p, 1);
        const after = rider(p).parts[0]!.position;
        assert.ok(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) < 0.6, `${id} ${speed} creeps`);
      }
    });
    assert.ok(thrown >= 14, `${thrown} of 18 came off`);
  });

  test('the same crash ends the same way twice', () => {
    const end = (): string => {
      start(p, 'moped', 90, { speed: 30, yaw: 0.8, lift: 0.5 });
      run(p, 6);
      return JSON.stringify([rider(p).parts, p.vehicle.position, p.damage.totaledPercent]);
    };
    assert.equal(end(), end());
  });

  test('a reset leaves nothing behind, for the next ride or the next car', async () => {
    const fresh = await flat(objects, 0.09);
    const drive = (e: Engine, config: VehicleConfig): string => {
      e.reset(config);
      run(e, 2, { throttle: 1, steer: 0.4 });
      // Limbs mean nothing until the next throw.
      return JSON.stringify([{ ...e.vehicle, rider: null }, e.damage]);
    };
    const crash = (): void => {
      start(p, 'sport_bike', 90, { speed: 40, yaw: 1, lift: 0.5 });
      run(p, 3);
      assert.ok(rider(p).isThrown);
    };
    crash();
    assert.equal(p.counts().bodies, fresh.counts().bodies + RIDER_PARTS.length);
    assert.equal(drive(p, stockConfig('86_coupe')), drive(fresh, stockConfig('86_coupe')));
    assert.equal(p.vehicle.rider, undefined);
    assert.deepEqual(p.counts(), fresh.counts());
    crash();
    assert.equal(drive(p, ride('quad')), drive(fresh, ride('quad')));
    assert.equal(rider(p).isThrown, false);
    assert.equal(rider(p).isSettled, false);
    fresh.dispose();
  });
});

test('sliders are held to each ride\'s own range', () => {
  for (const id of RIDE_ORDER) {
    const { limits } = RIDE_CATALOG[id];
    for (const [value, end] of [[-1e9, 0], [1e9, 1]] as const) {
      const wild = Object.fromEntries(Object.keys(CONFIG_LIMITS).map((key) => [key, value]));
      const out = clampRideConfig(ride(id, wild));
      for (const key of Object.keys(CONFIG_LIMITS) as TunableKey[]) {
        const { min, max } = CONFIG_LIMITS[key];
        assert.equal(out[key], (limits[key] ?? [min, max])[end], `${id} ${key}`);
      }
    }
  }
});
