import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { modsFor, resolveVehicle } from '../mods/index.ts';
import { MOD_SLOTS } from '../shared/contract.ts';
import type { DriverInput, LostPartEvent, ModLoadout, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { stockConfig, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { createPhysics } from './index.ts';
import { testTrack, wall } from './test-tracks.ts';
import type { TestTrackOptions } from './test-tracks.ts';

type Engine = Awaited<ReturnType<typeof createPhysics>>;

const engines: Engine[] = [];
const on = async (options?: TestTrackOptions): Promise<Engine> => {
  const engine = await createPhysics(testTrack(options));
  engines.push(engine);
  return engine;
};
after(() => engines.forEach((engine) => engine.dispose()));

const flat = await on({ length: 6000, width: 600 });
const walled = await on({ length: 400, objects: [wall(100)] });

const input = (over: Partial<DriverInput> = {}): DriverInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...over });
const fitted = (id: VehicleModelId, mods: ModLoadout, over: Partial<VehicleConfig> = {}): VehicleConfig => ({ ...stockConfig(id), ...over, mods });

function run(p: Engine, seconds: number, what: DriverInput): LostPartEvent[] {
  const lost: LostPartEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    p.step(1 / 60, what);
    lost.push(...p.drainLostParts());
  }
  return lost;
}

function crash(mods: ModLoadout, speed: number, id: VehicleModelId = '86_coupe'): LostPartEvent[] {
  walled.reset(fitted(id, mods));
  walled.launch({ speed });
  return run(walled, 100 / speed + 1.5, input());
}

test('a car without mods has no gas, no boost and nothing to lose', () => {
  walled.reset(stockConfig('86_coupe'));
  walled.launch({ speed: 25 });
  assert.deepEqual(run(walled, 5, input({ nitrous: true })), []);
  assert.equal(walled.vehicle.nitrous01, undefined);
  assert.equal(walled.vehicle.isBoosting, false);
});

test('every part on every car sits at rest at its own ride height, undamaged', () => {
  for (const id of VEHICLE_ORDER) {
    for (const mod of MOD_SLOTS.flatMap((slot) => modsFor(slot))) {
      const config = fitted(id, { [mod.slot]: mod.id });
      const { spec, config: built } = resolveVehicle(config);
      flat.reset(config);
      assert.deepEqual(run(flat, 1.5, input()), [], `${id} ${mod.id} lost a part standing still`);
      const clearance = flat.vehicle.position.y - spec.halfExtents.y;
      // Heavier than the sliders say, so a little lower than asked for.
      assert.ok(clearance < built.rideHeight + 0.01 && clearance > built.rideHeight - 0.09, `${id} ${mod.id}: ${clearance} vs ${built.rideHeight}`);
      assert.equal(flat.damage.totaledPercent, 0, `${id} ${mod.id}`);
      assert.ok(Math.hypot(flat.vehicle.position.x, flat.vehicle.position.z) < 0.02, `${id} ${mod.id} crept`);
    }
  }
});

test('nitrous pushes hard while held, then runs dry', () => {
  const speedAfter = (nitrous: boolean): number => {
    flat.reset(fitted('86_coupe', { nitrous: 'double_shot' }));
    flat.launch({ speed: 25 });
    run(flat, 2, input({ throttle: 1, nitrous }));
    return flat.vehicle.forwardSpeed;
  };
  const without = speedAfter(false);
  assert.equal(flat.vehicle.nitrous01, 1);
  assert.ok(speedAfter(true) > without + 8);
  assert.equal(flat.vehicle.isBoosting, true);
  assert.ok(flat.vehicle.nitrous01! > 0.4 && flat.vehicle.nitrous01! < 0.6);
  run(flat, 3, input({ throttle: 1, nitrous: true }));
  assert.equal(flat.vehicle.nitrous01, 0);
  assert.equal(flat.vehicle.isBoosting, false);
});

test('a full bottle bursts in a crash and throws the car; an empty one does not', () => {
  const [event, ...rest] = crash({ nitrous: 'double_shot' }, 22);
  assert.equal(rest.length, 0);
  assert.equal(event!.partId, 'nitrous_bottle');
  assert.equal(event!.blast01, 1);
  assert.equal(walled.vehicle.nitrous01, 0);
  const full = walled.damage.totaledPercent;

  walled.reset(fitted('86_coupe', { nitrous: 'double_shot' }));
  run(walled, 6, input({ brake: 1, nitrous: true }));
  assert.equal(walled.vehicle.nitrous01, 0);
  walled.launch({ speed: 22 });
  for (const lost of run(walled, 8, input())) assert.equal(lost.blast01, undefined);
  assert.ok(walled.damage.totaledPercent < full - 5);
});

test('a blast tops the usual tumble height but never leaves the scenery behind', () => {
  walled.reset(fitted('86_coupe', { nitrous: 'bad_idea' }));
  walled.launch({ speed: 28 });
  let top = 0;
  let wasThrown = false;
  for (let i = 0; i < 60 * 8; i++) {
    walled.step(1 / 60, input());
    top = Math.max(top, walled.vehicle.position.y);
    wasThrown ||= walled.drainLostParts().some((lost) => lost.blast01 !== undefined);
  }
  assert.ok(wasThrown);
  assert.ok(top > 5 && top < 25, `rose to ${top}`);
});

test('a street kit survives level driving and comes off in a crash, taking its downforce along', () => {
  const config = fitted('v12_wedge', { body: 'street_kit' });
  flat.reset(config);
  assert.deepEqual(run(flat, 6, input({ throttle: 1 })), []);
  assert.deepEqual(run(flat, 3, input({ brake: 1 })), []);
  const lost = crash({ body: 'street_kit' }, 20, 'v12_wedge');
  const splitter = lost.find((event) => event.partId === 'front_splitter');
  assert.ok(splitter);
  assert.ok(Object.values(splitter.velocity).every(Number.isFinite));
  assert.equal(new Set(lost.map((event) => event.partId)).size, lost.length, 'a part came off twice');
});

test('a bull bar takes the edge off a head-on crash', () => {
  crash({}, 14);
  const bare = walled.damage.totaledPercent;
  crash({ body: 'trail_armor' }, 14);
  assert.ok(walled.damage.totaledPercent < bare * 0.85, `${walled.damage.totaledPercent} vs ${bare}`);
});

test('tires change how far it takes to stop', () => {
  const stopping = (mods: ModLoadout): number => {
    flat.reset(fitted('muscle_gt', mods));
    flat.launch({ speed: 28 });
    const from = flat.vehicle.position.z;
    while (flat.vehicle.forwardSpeed > 1) flat.step(1 / 60, input({ brake: 1 }));
    return from - flat.vehicle.position.z;
  };
  assert.ok(stopping({ tires: 'slicks' }) < stopping({}));
  assert.ok(stopping({ tires: 'spares' }) > stopping({}) * 1.1);
});

test('the same run with mods ends the same way, lost parts included', () => {
  const once = (): string => {
    const lost = crash({ body: 'street_kit', aero: 'big_wing', nitrous: 'double_shot', exhaust: 'stacks' }, 30);
    return JSON.stringify([lost, walled.vehicle.position, walled.damage.totaledPercent]);
  };
  const first = once();
  assert.equal(once(), first);
});
