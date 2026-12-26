import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NitrousSpec, Vec3 } from '../shared/contract.ts';
import { stockConfig, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { modsFor } from './catalog.ts';
import { blastFrom, BOOST, NitrousSystem, VOLATILE_GAS } from './nitrous.ts';
import type { BlastCar } from './nitrous.ts';
import { resolveVehicle } from './resolve.ts';

const STEP = 1 / 120;
const SPEC: NitrousSpec = { seconds: 3, thrust: 8000, ruptureSpeed: 8, blastSpeed: 10 };
const system = (spec: NitrousSpec | null = SPEC): NitrousSystem => {
  const n = new NitrousSystem();
  n.reset(spec);
  return n;
};

test('a full bottle lasts its rated time, then nothing', () => {
  const n = system();
  let on = 0;
  for (let i = 0; i < 1000; i++) if (n.update(STEP, true, true, true) > SPEC.thrust * 0.99) on++;
  assert.ok(Math.abs(on * STEP - SPEC.seconds) < 0.15, `${on * STEP}`);
  assert.equal(n.gas01, 0);
  assert.equal(n.isBoosting, false);
  assert.equal(n.update(STEP, true, true, true), 0);
});

test('push builds smoothly, is weaker in the air, and a wreck gets none', () => {
  const n = system();
  assert.ok(n.update(STEP, true, true, true) < SPEC.thrust * 0.2);
  for (let i = 0; i < 40; i++) n.update(STEP, true, true, true);
  assert.equal(n.update(STEP, true, true, false), SPEC.thrust * BOOST.airShare);
  for (let i = 0; i < 40; i++) n.update(STEP, true, false, true);
  assert.equal(n.push, 0);
  assert.ok(n.gas01 > 0.8);
});

test('without a system every call is a no-op', () => {
  const n = system(null);
  assert.deepEqual([n.update(STEP, true, true, true), n.hit(STEP, 100), n.gas01, n.isFitted, n.isBoosting], [0, 0, 0, false, false]);
});

test('only a hard enough hit bursts it, once, and an empty one is harmless', () => {
  const n = system();
  assert.equal(n.hit(STEP, SPEC.ruptureSpeed * 0.75), 0);
  for (let i = 0; i < 120; i++) n.hit(STEP, 0);
  assert.equal(n.hit(STEP, SPEC.ruptureSpeed * 0.85), 1);
  assert.equal(n.hit(STEP, 50), 0);
  assert.equal(n.gas01, 0);

  const empty = system();
  for (let i = 0; i < 1000; i++) empty.update(STEP, true, true, true);
  assert.equal(empty.hit(STEP, 50), 0);
});

test('a mostly burnt bottle takes a much harder hit', () => {
  const n = system();
  while (n.gas01 > VOLATILE_GAS) n.update(STEP, true, true, true);
  assert.equal(n.hit(STEP, SPEC.ruptureSpeed * 0.9), 0);
  for (let i = 0; i < 120; i++) n.hit(STEP, 0);
  assert.ok(Math.abs(n.hit(STEP, SPEC.ruptureSpeed) - VOLATILE_GAS) < 0.01);
});

test('a crash the solver spreads over several steps still counts as one hit', () => {
  const n = system();
  let gas = 0;
  for (let i = 0; i < 4; i++) gas = Math.max(gas, n.hit(STEP, SPEC.ruptureSpeed * 0.35));
  assert.equal(gas, 1);
});

const upright = (centerOfMass: Vec3): BlastCar => ({
  massKg: 1200,
  inertia: { x: 1800, y: 2000, z: 450 },
  centerOfMass,
  right: { x: 1, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
  back: { x: 0, y: 0, z: 1 },
});

test('the blast throws the car up and away from the bottle, scaled by the gas left', () => {
  const at = { x: 0, y: 0.3, z: 1.6 };
  const full = blastFrom(SPEC, 1, at, upright({ x: 0, y: -0.2, z: 0 }));
  assert.ok(full.velocity.y > 7 && full.velocity.z < -2);
  assert.ok(Math.abs(Math.hypot(full.velocity.x, full.velocity.y, full.velocity.z) - SPEC.blastSpeed) < 1e-6);
  const half = blastFrom(SPEC, 0.5, at, upright({ x: 0, y: -0.2, z: 0 }));
  assert.ok(Math.abs(half.velocity.y * 2 - full.velocity.y) < 1e-6 && Math.abs(half.points * 2 - full.points) < 1e-6);
  assert.deepEqual(blastFrom(SPEC, 1, at, upright({ x: 0, y: -0.2, z: 0 })), full);
});

test('an upside-down car is still thrown upward', () => {
  const car = { ...upright({ x: 0, y: -0.2, z: 0 }), right: { x: -1, y: 0, z: 0 }, up: { x: 0, y: -1, z: 0 } };
  assert.ok(blastFrom(SPEC, 1, { x: 0, y: 0.6, z: 0.3 }, car).velocity.y > 7);
});

test('spin from any blast on any car stays within what the solver can take', () => {
  for (const id of VEHICLE_ORDER) {
    for (const mod of modsFor('nitrous')) {
      const { spec, config, parts, nitrous } = resolveVehicle({ ...stockConfig(id), mods: { nitrous: mod.id } });
      const { x, y, z } = spec.halfExtents;
      const k = config.massKg / 3;
      const car = { ...upright(spec.centerOfMass), massKg: config.massKg, inertia: { x: k * (y * y + z * z), y: k * (x * x + z * z), z: k * (x * x + y * y) } };
      const { localSpin: s, velocity: v } = blastFrom(nitrous!, 1, parts[0]!.position, car);
      const rate = Math.hypot(s.x, s.y, s.z);
      assert.ok(rate > 0.2 && rate <= 7.001 && Number.isFinite(v.x), `${id} ${mod.id}: ${rate}`);
    }
  }
});
