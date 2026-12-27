import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import type { DynamicPropSpec, Vec3 } from '../shared/contract.ts';
import { specOf } from '../shared/vehicle-catalog.ts';
import { propShape, SHEEP_SIZE } from '../track/hazard-shapes.ts';
import type { SheepName } from '../track/models/sheep.ts';
import { createPhysics } from './index.ts';
import { coast, drive, FRAME, kmh, stock, upright } from './test-kit.ts';
import type { Engine } from './test-kit.ts';
import { testTrack } from './test-tracks.ts';

/** Nobody is hurt: a sheep that is hit bounces, rolls, lies there a moment, and hops back onto its feet. */

const engines: Engine[] = [];
after(() => engines.forEach((p) => p.dispose()));

const GRADE = 0.09;
const NAMES = Object.keys(SHEEP_SIZE) as SheepName[];
interface Standing { who: SheepName; at: number; across?: number; /** On top of somebody, m. */ up?: number }

/** `throws`: what the weather gives each of them on the first step. */
async function flock(sheep: readonly Standing[], throws?: readonly Vec3[]): Promise<Engine> {
  let isNew = true;
  const conditions = throws && {
    gripAt: () => 1,
    dragAt: () => 0,
    wind: { x: 0, y: 0, z: 0 },
    advance: (_dt: number, _car: Vec3, throwProp: (id: number, velocity: Vec3) => void) => {
      if (isNew) throws.forEach((v, id) => throwProp(id, v));
      isNew = false;
    },
    reset: () => void (isNew = true),
  };
  const props = sheep.map(({ who, at, across = 0, up = 0 }, id): DynamicPropSpec => {
    const { shape, massKg, standHeight } = propShape({ kind: 'sheep', who, s: at, lateral: across, yaw: 0 });
    const lean = Math.atan(GRADE) / 2;
    return {
      id, kind: 'sheep', shape: shape as DynamicPropSpec['shape'], massKg,
      position: { x: across, y: -at * GRADE + (standHeight + up) / Math.cos(lean * 2) + 0.002, z: -at },
      rotation: { x: -Math.sin(lean), y: 0, z: 0, w: Math.cos(lean) },
    };
  });
  const p = await createPhysics({ ...testTrack({ grade: GRADE, length: 1500, width: 300, conditions }), props });
  engines.push(p);
  return p;
}

/** Runs on and keeps the last pose seen of everything that moved. */
function follow(p: Engine, seconds: number, input = coast, last = new Map<number, DynamicPropSpec['rotation'] & { at: Vec3 }>()): typeof last {
  for (let i = 0; i < seconds / FRAME; i++) {
    p.step(FRAME, input);
    for (const { id, position, rotation } of p.movedProps) last.set(id, { ...rotation, at: { ...position } });
  }
  return last;
}

/** Who isn't on their feet, and where. */
const lying = (last: ReturnType<typeof follow>): string[] =>
  [...last].filter(([, pose]) => upright(pose) < 0.9).map(([id, pose]) => `${id} at ${pose.at.x.toFixed(1)}, ${(-pose.at.z).toFixed(1)}: ${upright(pose).toFixed(2)}`);

describe('sheep', () => {
  test('however hard it is thrown, it ends up on its feet and asleep', async () => {
    const sheep = Array.from({ length: 40 }, (_, i): Standing => ({ who: NAMES[i % NAMES.length]!, at: 40, across: (i - 20) * 6 }));
    // Every which way, the same in every run of the test.
    const throws = sheep.map((_, i): Vec3 => ({ x: 8 * Math.sin(i * 2.4), y: 2 + 8 * Math.abs(Math.sin(i * 1.7)), z: -5 - 25 * Math.abs(Math.cos(i * 3.1)) }));
    const p = await flock(sheep, throws);
    p.reset(stock('86_coupe'));
    // Parked, so that it runs nobody over.
    const last = follow(p, 14, drive(0, 0, 0, true));
    assert.equal(last.size, sheep.length);
    assert.deepEqual(lying(last), []);
    p.step(FRAME, drive(0, 0, 0, true));
    assert.equal(p.movedProps.length, 0, 'all asleep');
  });

  test('a dozen at once: no damage, no parts lost, and everybody gets up', async () => {
    const sheep = Array.from({ length: 12 }, (_, i): Standing => ({ who: NAMES[i % NAMES.length]!, at: 60 + Math.floor(i / 4) * 1.8, across: ((i % 4) - 1.5) * 1.1 }));
    const p = await flock(sheep);
    for (const id of ['86_coupe', 'micro_van', 'school_bus'] as const) {
      p.reset(stock(id));
      p.launch({ speed: kmh(110) });
      const before = p.vehicle.speedKmh;
      const last = follow(p, 2.5);
      assert.ok(p.vehicle.speedKmh < before + 5, `${id} noticed`);
      // It may stop on top of one, which gets up when it has gone.
      follow(p, 5, drive(0, 1), last);
      follow(p, 12, drive(1), last);
      assert.ok(p.damage.totaledPercent < 0.5, `${id} ${p.damage.totaledPercent}`);
      assert.equal(p.drainLostParts().length, 0);
      // A bus may still be pushing one along.
      const { position: at } = p.vehicle;
      for (const [who, pose] of last) if (Math.hypot(pose.at.x - at.x, pose.at.z - at.z) < specOf(id).halfExtents.z + 1.5) last.delete(who);
      assert.ok(last.size >= 5, `${id} hit only ${last.size}`);
      assert.deepEqual(lying(last), [], id);
    }
  });

  test('a bike stays up after one of them', async () => {
    const p = await flock([{ who: 'ewe', at: 60 }]);
    for (const id of ['dirt_bike', 'sport_bike', 'moped', 'quad'] as const) {
      p.reset(stock(id));
      p.launch({ speed: kmh(70) });
      const last = follow(p, 5);
      assert.ok(last.size === 1, `${id} missed`);
      assert.equal(p.vehicle.rider?.isThrown, false, `${id} threw its rider`);
      assert.ok(p.damage.totaledPercent < 1, `${id} ${p.damage.totaledPercent}`);
    }
  });

  test('one on another\'s back sleeps until somebody hits the lower one', async () => {
    const tall = propShape({ kind: 'sheep', who: 'boss', s: 0, lateral: 0, yaw: 0 }).standHeight;
    const p = await flock([{ who: 'boss', at: 80 }, { who: 'lamb', at: 80, up: tall * 2 }]);
    p.reset(stock('86_coupe'));
    assert.equal(follow(p, 1.5).size, 0, 'nobody moves by themselves');
    p.launch({ speed: kmh(90) });
    const last = follow(p, 16, drive(0, 0.2));
    assert.equal(last.size, 2);
    assert.deepEqual(lying(last), []);
  });
});
