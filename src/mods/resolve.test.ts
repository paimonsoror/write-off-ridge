import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOD_SLOTS } from '../shared/contract.ts';
import { MAX_LOUDNESS } from './engine-sounds.ts';
import type { ModLoadout, VehicleConfig } from '../shared/contract.ts';
import { limitsOf, stockConfig, VEHICLE_CATALOG, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { BODY_FIT } from './body-fit.ts';
import { MODS, modsFor } from './catalog.ts';
import { MIN_RIDE_HEIGHT, resolveAtHeight, resolveVehicle, runningLoads, sanitizeMods } from './resolve.ts';

function* everyLoadout(): Generator<ModLoadout> {
  const options = MOD_SLOTS.map((slot) => [undefined, ...modsFor(slot).map((mod) => mod.id)]);
  const total = options.reduce((n, list) => n * list.length, 1);
  for (let i = 0; i < total; i++) {
    const mods: ModLoadout = {};
    let rest = i;
    MOD_SLOTS.forEach((slot, s) => {
      const id = options[s]![rest % options[s]!.length];
      rest = Math.floor(rest / options[s]!.length);
      if (id) mods[slot] = id;
    });
    yield mods;
  }
}

test('no mods means exactly the stock numbers', () => {
  for (const id of VEHICLE_ORDER) {
    for (const mods of [undefined, {}, { tires: 'none', wheels: 'mud' } as unknown as ModLoadout]) {
      const config: VehicleConfig = { ...stockConfig(id), ...(mods ? { mods } : {}) };
      const { spec, config: out, tires, parts, nitrous, camber, rollSupport } = resolveVehicle(config);
      const added = parts.filter((p) => p.slot !== 'fixture');
      assert.deepEqual(spec, VEHICLE_CATALOG[id]);
      assert.deepEqual({ ...out, mods: undefined }, { ...config, mods: undefined });
      assert.deepEqual(new Set([...Object.values(tires.grip), tires.slipAngle, tires.rolling, tires.softDrag, tires.gearing]), new Set([1]));
      assert.deepEqual([tires.extraWheelKg, tires.spinMassKg, camber, rollSupport, added.length, nitrous], [0, 0, 0, 1, 0, null]);
    }
  }
});

test('the input config and the catalogue are never modified', () => {
  const config = { ...stockConfig('micro_van'), mods: { tires: 'balloons', aero: 'picnic_table' } };
  const before = structuredClone([config, VEHICLE_CATALOG]);
  resolveVehicle(config);
  assert.deepEqual([config, VEHICLE_CATALOG], before);
});

test('sanitizeMods keeps only real mods in their own slot', () => {
  for (const junk of [null, undefined, 7, 'mud', [], { tires: 4 }, { tires: { id: 'mud' } }, { tires: 'big_wing' }, { __proto__: { tires: 'mud' } }]) {
    assert.deepEqual(sanitizeMods(junk), {});
  }
  assert.deepEqual(sanitizeMods({ tires: 'mud', aero: 'nope', constructor: 'mud', nitrous: 'bad_idea' }), { tires: 'mud', nitrous: 'bad_idea' });
});

test('ids are unique and every mod says what it gains and costs', () => {
  assert.equal(new Set(MODS.map((mod) => mod.id)).size, MODS.length);
  for (const mod of MODS) assert.ok(mod.blurb.length <= 90, `${mod.id}: ${mod.blurb.length} characters`);
});

test('every combination on every car is something physics can run', () => {
  for (const id of VEHICLE_ORDER) {
    const stock = VEHICLE_CATALOG[id];
    const fit = BODY_FIT[id];
    for (const ride of [stock.stock.rideHeight, Math.max(0.12, limitsOf(id).rideHeight.min), 0.6]) {
      for (const mods of everyLoadout()) {
        const { spec, config, parts, bare } = resolveVehicle({ ...stockConfig(id), rideHeight: ride, mods });
        const where = `${id} ${ride} ${JSON.stringify(mods)}`;
        const { rideHeight } = config;
        assert.ok(rideHeight >= Math.min(ride, MIN_RIDE_HEIGHT) && rideHeight < 1.8, `${where}: ride ${rideHeight}`);
        const added = parts.filter((p) => p.slot !== 'fixture').length;
        assert.ok(added <= 8 && parts.length <= 16, `${where}: ${added} parts and ${parts.length - added} fixtures`);
        assert.ok(Math.abs(spec.centerOfMass.x) < 1e-3 + 0.32 * (68 / config.massKg), `${where}: lopsided`);
        assert.ok(spec.centerOfMass.y > -spec.halfExtents.y - 0.12 && spec.centerOfMass.y < 0.15, `${where}: com ${spec.centerOfMass.y}`);
        assert.ok(config.massKg > 500 && bare.massKg <= config.massKg, where);

        if (mods.tires || mods.suspension) {
          // Tyres stay under the wing tops, or right outside the body.
          const top = 2 * spec.wheelRadius - spec.halfExtents.y - rideHeight;
          const inner = (spec.trackWidth - spec.wheelWidth) / 2;
          // Someone who winds the ride right down on the big truck gets there with factory tyres too.
          const asBuilt = 2 * stock.wheelRadius - stock.halfExtents.y - ride;
          const lowest = Math.max(asBuilt + 1e-9, Math.min(fit.front.top, fit.rear.top));
          assert.ok(top < lowest || inner > Math.max(fit.front.x, fit.rear.x), `${where}: tyre through the wing`);
        }
        const road = -spec.halfExtents.y - rideHeight;
        for (const p of parts) {
          const { x, y, z } = p.halfExtents;
          assert.ok(x > 0.01 && y > 0.01 && z > 0.01, `${where}: ${p.id} is inside out`);
          assert.ok(p.position.y - y > road + 0.012, `${where}: ${p.id} drags on the road by ${road - p.position.y + y}`);
          assert.ok(p.breakSpeed > 1 && p.massKg > 0 && p.probes.length > 0, `${where}: ${p.id}`);
          for (const q of p.probes) {
            assert.ok(Math.abs(q.x - p.position.x) <= x + 0.03 && Math.abs(q.y - p.position.y) <= y + 0.03 && Math.abs(q.z - p.position.z) <= z + 0.03, `${where}: ${p.id} probe`);
          }
        }
      }
    }
  }
});

test('asking for a finished ride height gives back the car that has it', () => {
  for (const id of VEHICLE_ORDER) {
    for (const mods of [{}, { suspension: 'slammed', body: 'street_kit' }, { suspension: 'lift', tires: 'mud' }]) {
      const built = resolveVehicle({ ...stockConfig(id), mods });
      const again = resolveAtHeight({ ...stockConfig(id), mods, rideHeight: 0.5 }, built.config.rideHeight);
      assert.ok(Math.abs(again.config.rideHeight - built.config.rideHeight) < 1e-5, `${id}: ${again.config.rideHeight}`);
    }
  }
});

test('losing a part takes its weight, downforce and drag along', () => {
  const v = resolveVehicle({ ...stockConfig('86_coupe'), mods: { aero: 'big_wing', body: 'street_kit', exhaust: 'side_pipes' } });
  const all = runningLoads(v, 0);
  assert.ok(Math.abs(all.massKg - v.config.massKg) < 1e-9);
  assert.ok(Math.abs(all.downforce + v.base.downforce - v.config.downforce) < 1e-9);
  assert.deepEqual(all.centerOfMass, v.spec.centerOfMass);
  assert.ok(all.downforceArm > 0.4 && all.hasExhaust);

  const wing = v.parts.findIndex((p) => p.id === 'track_wing');
  const less = runningLoads(v, 1 << wing);
  assert.ok(Math.abs(all.massKg - less.massKg - v.parts[wing]!.massKg) < 1e-9);
  assert.ok(Math.abs(all.downforce - less.downforce - v.parts[wing]!.downforce) < 1e-9);
  assert.ok(less.downforceArm < 0 && less.drag < all.drag);

  const none = runningLoads(v, (1 << v.parts.length) - 1);
  assert.deepEqual([none.massKg, none.downforce, none.downforceArm, none.drag, none.hasExhaust], [v.bare.massKg, 0, 0, 0, false]);
});

test('armour covers its own zones, each side its own', () => {
  const v = resolveVehicle({ ...stockConfig('baja_hauler'), mods: { body: 'trail_armor' } });
  const on = runningLoads(v, 0).armor;
  assert.ok(on.front < 1 && on.wheels < 1 && on.left < 1 && on.right < 1 && on.rear === 1 && on.roof === 1);
  const left = v.parts.findIndex((p) => p.id === 'rock_slider_l');
  const off = runningLoads(v, 1 << left).armor;
  assert.ok(off.left === 1 && off.right < 1);
});

test('an exhaust that falls off leaves the engine louder and rougher', () => {
  for (const id of VEHICLE_ORDER) {
    for (const { id: exhaust } of modsFor('exhaust')) {
      const { sound, soundOpen, outlets, outletsOpen } = resolveVehicle({ ...stockConfig(id), mods: { exhaust } });
      assert.ok(soundOpen.loudness > sound.loudness && soundOpen.voice.grit >= sound.voice.grit, `${id} ${exhaust}`);
      for (const s of [sound, soundOpen]) {
        assert.ok(s.loudness > 0 && s.loudness <= MAX_LOUDNESS);
        const { grit, breath, sub, lope } = s.voice;
        for (const v of [s.rasp, s.burble, s.crackle, s.whine, grit, breath, sub, lope]) assert.ok(v >= 0 && v <= 1);
      }
      for (const o of [...outlets, ...outletsOpen]) {
        const { x, y, z } = o.direction;
        assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 0.01, `${id} ${exhaust}: direction`);
      }
      assert.ok(outlets.length > 0 && outletsOpen.length > 0);
    }
  }
});
