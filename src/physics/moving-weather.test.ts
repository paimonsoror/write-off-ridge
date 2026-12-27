import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import type { RoadConditions, TrackLayout, Vec3, VehicleModelId } from '../shared/contract.ts';
import { createPhysics } from './index.ts';
import { coast, drive, kmh, run, stock } from './test-kit.ts';
import type { Engine } from './test-kit.ts';
import { testTrack } from './test-tracks.ts';
import type { TrackObject } from './test-tracks.ts';
import * as T from './tuning.ts';

/** Weather that moves things, and what is thrown or towed sliding on it. */

const STILL: RoadConditions = { gripAt: () => 1, dragAt: () => 0, wind: { x: 0, y: 0, z: 0 } };
const weather = (over: Partial<RoadConditions>): RoadConditions => ({ ...STILL, ...over });
const engines: Engine[] = [];
after(() => engines.forEach((p) => p.dispose()));

/** A ball as a hull. With many fewer corners than this it hobbles and soon stops. */
function ball(radius: number, corners = 60): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < corners; i++) {
    const y = 1 - (2 * i + 1) / corners, r = Math.sqrt(1 - y * y), turn = i * 2.39996;
    out.push(radius * r * Math.cos(turn), radius * y, radius * r * Math.sin(turn));
  }
  return new Float32Array(out);
}

async function course(conditions: RoadConditions | undefined, objects: TrackObject[] = [], ballAt?: Vec3): Promise<Engine> {
  let track: TrackLayout = testTrack({ length: 3000, width: 600, conditions, objects });
  if (ballAt) {
    const prop = { id: 7, kind: 'barrel' as const, shape: { type: 'hull' as const, points: ball(1.1) }, massKg: 350, position: ballAt, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    track = { ...track, props: [prop] };
  }
  const p = await createPhysics(track);
  engines.push(p);
  return p;
}

describe('snowballs', async () => {
  let throwAfter = Infinity, clock = 0, calls = 0, resets = 0;
  let carSeen: Vec3 = { x: 0, y: 0, z: 0 };
  let aim: Vec3 = { x: 12, y: 0, z: 0 };
  const p = await course(
    weather({
      advance(dt, car, throwProp) {
        assert.equal(dt, T.FIXED_DT);
        const before = clock;
        clock += dt; calls++;
        carSeen = { ...car };
        if (before < throwAfter && clock >= throwAfter) throwProp(7, aim);
      },
      reset() {
        clock = 0;
        resets++;
      },
    }),
    [],
    { x: -20, y: 1.1, z: -40 },
  );
  const seen = (): { x: number; y: number; z: number } => {
    const moved = p.movedProps.find((prop) => prop.id === 7);
    return moved ? { ...moved.position } : { x: -20, y: 1.1, z: -40 };
  };

  test('the weather is told of every fixed step and every new run', () => {
    const [callsBefore, resetsBefore] = [calls, resets];
    p.reset(stock('86_coupe'));
    p.launch({ speed: 10 });
    run(p, 1, coast);
    assert.equal(calls - callsBefore, 120);
    assert.equal(resets - resetsBefore, 1);
    assert.ok(carSeen.z < -8);
  });

  test('a thrown ball wakes up and rolls, and does the same every run', () => {
    const roll = (): Vec3 => {
      throwAfter = 0.5;
      p.reset(stock('86_coupe'));
      run(p, 0.4, coast);
      assert.ok(Math.abs(seen().x + 20) < 0.01, 'it waits');
      run(p, 1.6, coast);
      return seen();
    };
    const first = roll();
    assert.ok(first.x > -8, `rolled to ${first.x}`);
    assert.ok(first.y > 0.8 && first.y < 1.6, `${first.y}`);
    assert.deepEqual(roll(), first);
    run(p, 3, coast);
    assert.ok(seen().x > first.x + 20, `and it keeps going: ${seen().x}`);
    throwAfter = Infinity;
  });

  test('it hurts a car standing in the way', () => {
    throwAfter = 0.1;
    aim = { x: 8, y: 0, z: 16 };
    p.reset(stock('86_coupe'));
    run(p, 4, coast);
    throwAfter = Infinity;
    assert.ok(p.damage.totaledPercent > 0.5 && p.vehicle.position.z > 0.5, `${p.damage.totaledPercent} moved ${p.vehicle.position.z}`);
  });
});

test('snow deep under one side pulls that way, and cannot throw the car or stop it dead', async () => {
  const drift = await course(weather({ dragAt: (_, at) => (at.x > 0 ? 1.2 : 0) }));
  for (const id of ['86_coupe', 'baja_hauler', 'school_bus', 'semi'] as VehicleModelId[]) {
    drift.reset(stock(id));
    drift.launch({ speed: kmh(90) });
    run(drift, 1.5, coast);
    const { position, linearVelocity: v, isUpsideDown } = drift.vehicle;
    assert.ok(position.x > 0.1, `${id} drifted ${position.x}`);
    assert.ok(!isUpsideDown && Number.isFinite(v.x) && Math.abs(v.y) < 3, `${id} ${v.y}`);
  }
});

test('deep snow stops a car, and then holds it without shaking', async () => {
  const deep = await course(weather({ dragAt: () => 1.2 }));
  for (const id of ['86_coupe', 'semi', 'quad'] as VehicleModelId[]) {
    deep.reset(stock(id));
    deep.launch({ speed: kmh(60) });
    run(deep, 6, coast);
    const from = { ...deep.vehicle.position };
    run(deep, 2, coast);
    assert.ok(Math.hypot(deep.vehicle.position.x - from.x, deep.vehicle.position.z - from.z) < 0.1, id);
    assert.ok(deep.vehicle.speedKmh < 1, `${id} ${deep.vehicle.speedKmh}`);
  }
});

test('more grip than dry is safe', async () => {
  const [dry, glue] = [await course(STILL), await course(weather({ gripAt: () => 1.6 }))];
  for (const id of ['v12_wedge', 'semi', 'sport_bike'] as VehicleModelId[]) {
    for (const p of [dry, glue]) {
      p.reset(stock(id));
      p.launch({ speed: kmh(90) });
      run(p, 4, drive(0, 1));
      assert.ok(Number.isFinite(p.vehicle.position.z) && !p.vehicle.isUpsideDown, id);
    }
  }
});

describe('sliding on ice', async () => {
  const dry = await course(STILL);
  const ice = await course(weather({ gripAt: () => 0.15 }));

  test('a trailer on its side', () => {
    const slide = (p: Engine): number => {
      p.reset(stock('semi'));
      p.launch({ speed: kmh(100), roll: Math.PI / 2, lift: 1 });
      const from = p.vehicle.trailer!.position.z;
      run(p, 8, coast);
      return from - p.vehicle.trailer!.position.z;
    };
    const [onDry, onIce] = [slide(dry), slide(ice)];
    assert.ok(onIce > onDry * 1.4, `${onDry} ${onIce}`);
  });

  test('a rider who has come off', () => {
    const slide = (p: Engine): number => {
      p.reset(stock('sport_bike'));
      p.launch({ speed: kmh(90), roll: Math.PI / 2, lift: 1 });
      run(p, 1, coast, () => !!p.vehicle.rider?.isThrown);
      assert.ok(p.vehicle.rider?.isThrown);
      const from = p.vehicle.rider.parts[0]!.position.z;
      run(p, 8, coast);
      return from - p.vehicle.rider.parts[0]!.position.z;
    };
    const [onDry, onIce] = [slide(dry), slide(ice)];
    assert.ok(onIce > onDry * 1.4, `${onDry} ${onIce}`);
  });
});
