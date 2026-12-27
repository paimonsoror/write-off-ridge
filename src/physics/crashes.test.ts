import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, test } from 'node:test';
import type { ImpactEvent, VehicleConfig } from '../shared/contract.ts';
import { createPhysics } from './index.ts';
import { CARS, coast, drive, FRAME, kmh, on, rollDeg, run, stock, turning, zoneSum } from './test-kit.ts';
import type { Engine } from './test-kit.ts';
import { bumpAt, rampTo, testTrack, wall } from './test-tracks.ts';
import type { TestTrackOptions } from './test-tracks.ts';
import { deriveParams } from './vehicle.ts';

const flat = await on({ length: 8000, width: 600 });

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
    for (const id of CARS) {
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
    for (const id of CARS) {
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
  for (const id of CARS) {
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
    /** How far down the road it ends up beyond the pillar, m. */
    passed: number;
    /** How far from the pillar it is 3 s after the hit, whichever way it went, m. */
    thrown: number;
  }

  async function crash(config: VehicleConfig, speedKmh: number, offset: number): Promise<Crash> {
    const p = await road;
    p.reset(config, { distanceMeters: 20, lateral: -offset, speedKmh });
    const { mass, inertia } = deriveParams(config);
    const recent: number[] = [];
    const out: Crash = { tail: 0, kept: 0, hit: 0, total: 0, turns: 0, settle: 0, gain: 0, passed: 0, thrown: 0 };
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
      if (since === 180) out.thrown = Math.hypot(-position.z - pillar.distance, position.x);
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
    for (const id of CARS) {
      const none = await crash(stock(id, { crashBounce: 0 }), 120, 0);
      const some = await crash(stock(id, { crashBounce: 0.4 }), 120, 0);
      const full = await crash(stock(id, { crashBounce: 1 }), 120, 0);
      const list = [none, some, full];
      assert.ok(none.kept < 35 && none.passed < 0 && none.turns < 0.6, `${id} ${shape(list, 'kept')} ${shape(list, 'turns')}`);
      assert.ok(some.tail > 2 && some.tail > none.tail + 0.4, `${id} ${shape(list, 'tail')}`);
      assert.ok(full.turns > 1 && full.thrown > 8, `${id} ${shape(list, 'turns')} ${shape(list, 'thrown')}`);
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
    for (const id of CARS) {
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
      p.reset(stock(CARS[i % CARS.length]!));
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
    // The best of a few, so it measures the engine and not the compiler or what else is running.
    let perStep = Infinity;
    for (let round = 0; round < 5; round++) {
      p.reset(stock('86_coupe'));
      p.launch({ speed: 20 });
      const start = performance.now();
      run(p, 12, () => drive(p.vehicle.speedKmh < 120 ? 1 : 0));
      perStep = Math.min(perStep, (performance.now() - start) / (12 * 120));
    }
    t.diagnostic(`${perStep.toFixed(3)} ms per 1/120 s step`);
    assert.ok(perStep < 1, `${perStep} ms`);
  });
});
