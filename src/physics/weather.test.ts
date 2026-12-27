import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { DriverInput, RoadConditions, VehicleModelId } from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { createPhysics } from './index.ts';
import { testTrack } from './test-tracks.ts';

const FRAME = 1 / 60;
const drive = (throttle = 0, brake = 0, steer = 0): DriverInput => ({ throttle, brake, steer, handbrake: false });
const weather = (grip: number, over: Partial<RoadConditions> = {}): RoadConditions => ({
  gripAt: () => grip,
  dragAt: () => 0,
  wind: { x: 0, y: 0, z: 0 },
  ...over,
});
const course = (conditions?: RoadConditions) => createPhysics(testTrack({ length: 4000, width: 600, conditions }));

const dry = await course();
const same = await course(weather(1));
const ice = await course(weather(0.15));
const snow = await course(weather(1, { dragAt: () => 0.15 }));
const gale = await course(weather(1, { wind: { x: 25, y: 0, z: 0 } }));
after(() => [dry, same, ice, snow, gale].forEach((p) => p.dispose()));

type Engine = typeof dry;
const MODELS: readonly VehicleModelId[] = ['86_coupe', 'baja_hauler', 'quad'];

/** Metres to stop from a speed. */
function stopping(p: Engine, id: VehicleModelId, kmh: number): number {
  p.reset(stockConfig(id));
  p.launch({ speed: kmh / 3.6 });
  const from = p.vehicle.position.z;
  for (let t = 0; t < 40 && p.vehicle.speedKmh > 3; t += FRAME) p.step(FRAME, drive(0, 1));
  return from - p.vehicle.position.z;
}

function coastedKmh(p: Engine, id: VehicleModelId): number {
  p.reset(stockConfig(id));
  p.launch({ speed: 30 });
  for (let t = 0; t < 4; t += FRAME) p.step(FRAME, drive());
  return p.vehicle.speedKmh;
}

test('conditions that change nothing change nothing', () => {
  for (const id of MODELS) assert.equal(stopping(same, id, 100), stopping(dry, id, 100));
});

test('ice takes several times further to stop on', () => {
  for (const id of MODELS) {
    const [onDry, onIce] = [stopping(dry, id, 80), stopping(ice, id, 80)];
    assert.ok(onIce > onDry * 3, `${id}: ${onDry.toFixed(0)} m dry, ${onIce.toFixed(0)} m on ice`);
  }
});

test('a wreck slides further on its roof on ice', () => {
  const slide = (p: Engine): number => {
    p.reset(stockConfig('86_coupe'));
    p.launch({ speed: 25, lift: 0.4, roll: Math.PI });
    const from = p.vehicle.position.z;
    for (let t = 0; t < 12 && p.vehicle.speedKmh > 2; t += FRAME) p.step(FRAME, drive());
    return from - p.vehicle.position.z;
  };
  assert.ok(slide(ice) > slide(dry) * 1.5);
});

test('deep snow slows a coasting car', () => {
  for (const id of MODELS) assert.ok(coastedKmh(snow, id) < coastedKmh(dry, id) - 10, id);
});

test('a side wind carries a car that is in the air', () => {
  const drift = (p: Engine): number => {
    p.reset(stockConfig('micro_van'));
    p.launch({ speed: 30, up: 12 });
    for (let t = 0; t < 2; t += FRAME) p.step(FRAME, drive());
    return p.vehicle.position.x;
  };
  assert.ok(Math.abs(drift(dry)) < 0.1);
  assert.ok(drift(gale) > 0.4, `${drift(gale).toFixed(2)} m`);
});
