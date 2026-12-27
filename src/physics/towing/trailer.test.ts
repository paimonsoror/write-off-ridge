import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DriverInput, ImpactEvent, Quat, TrailerState } from '../../shared/contract.ts';
import { coast, drive, FRAME, kmh, on, run, stock, upright, zoneSum } from '../test-kit.ts';
import type { Engine } from '../test-kit.ts';
import { wall } from '../test-tracks.ts';
import { TRAILER_LOSS_POINTS } from './tuning.ts';

const flat = await on({ length: 4000, width: 600 });
const hill = await on({ length: 3000, width: 900, grade: 0.09 });

const trailer = (p: Engine): TrailerState => p.vehicle.trailer!;
const yaw = (q: Quat): number => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
/** Degrees between the two, whichever side it folds to. */
function fold(p: Engine): number {
  const turn = yaw(trailer(p).rotation) - yaw(p.vehicle.rotation);
  return Math.abs((Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI);
}
const release = (p: Engine): void => {
  p.reset(stock('semi'));
  p.launch({ speed: kmh(100), roll: 0.5, lift: 3 });
  run(p, 3, coast, () => !trailer(p).isHitched);
  assert.equal(trailer(p).isHitched, false);
};

describe('hitched', () => {
  test('it stands level behind the truck, and starts the run undamaged', () => {
    flat.reset(stock('semi'));
    run(flat, 3, coast);
    const { position, rotation, wheels, isHitched } = trailer(flat);
    assert.ok(isHitched && wheels.every((w) => w.isGrounded));
    assert.ok(upright(rotation) > 0.9999 && fold(flat) < 0.1);
    assert.ok(Math.abs(position.x) < 0.005 && position.z > 4 && Math.abs(flat.vehicle.position.z) < 0.001);
    assert.equal(flat.damage.totaledPercent, 0);
    assert.deepEqual(flat.drainImpacts(), []);
  });

  test('it follows through corners and stops with the truck', () => {
    for (const side of [1, -1]) {
      flat.reset(stock('semi'));
      flat.launch({ speed: kmh(80) });
      let most = 0;
      run(flat, 2, drive(0.5, 0, side), () => {
        most = Math.max(most, fold(flat));
        return false;
      });
      assert.ok(most > 4 && most < 45, `folded ${most} degrees`);
      run(flat, 25, drive(0, 1), () => flat.vehicle.speedKmh < 1);
      assert.ok(trailer(flat).isHitched && Math.hypot(trailer(flat).linearVelocity.x, trailer(flat).linearVelocity.z) < 1);
    }
  });

  test('it holds through a square landing, and through hard braking', () => {
    flat.reset(stock('semi'));
    flat.launch({ speed: kmh(100), lift: 4 });
    run(flat, 4, drive(0.3));
    run(flat, 8, drive(0, 1));
    assert.ok(trailer(flat).isHitched);
    assert.ok(flat.damage.totaledPercent < 3, `${flat.damage.totaledPercent}`);
  });

  test('full lock for long enough lays it down', () => {
    hill.reset(stock('semi'));
    hill.launch({ speed: kmh(100) });
    let tilt = 1;
    run(hill, 6, drive(0.3, 0, 1), () => {
      tilt = Math.min(tilt, upright(trailer(hill).rotation));
      return false;
    });
    assert.ok(tilt < 0.5, `${tilt}`);
  });

  test('the handbrake in a corner folds it up beside the cab', () => {
    flat.reset(stock('semi'));
    flat.launch({ speed: kmh(90) });
    let most = 0;
    const input = (): DriverInput => drive(0, 0, 0.8, true);
    run(flat, 5, input, () => {
      most = Math.max(most, fold(flat));
      return !trailer(flat).isHitched;
    });
    assert.ok(most > 70, `folded ${most} degrees`);
  });
});

describe('breaking free', () => {
  test('a wall at 70 km/h tears it off, once, for a fixed price on the rear', async () => {
    const p = await on({ length: 200, objects: [wall(14)] });
    p.reset(stock('semi'));
    p.launch({ speed: kmh(70) });
    run(p, 3, coast);
    assert.equal(trailer(p).isHitched, false);
    const losses = p.drainImpacts().filter((e) => e.kind === 'crash' && e.surface === 'metal' && !e.body);
    assert.equal(losses.length, 1);
    assert.ok(Math.abs(losses[0]!.damagePoints - TRAILER_LOSS_POINTS) < 1e-6);
    assert.ok(p.damage.zones.rear >= TRAILER_LOSS_POINTS);
    assert.ok(Math.abs(zoneSum(p) - p.damage.totaledPercent) < 1e-9);
  });

  test('then it is on its own: it stops somewhere else, and nothing it hits is on the bill', () => {
    release(hill);
    hill.drainImpacts();
    const before = hill.damage.zones.rear;
    const events: ImpactEvent[] = [];
    run(hill, 14, drive(1), () => {
      events.push(...hill.drainImpacts());
      return false;
    });
    const own = events.filter((e) => e.body === 'trailer');
    assert.ok(own.length > 0, 'its crashes are still reported');
    assert.equal(own.reduce((sum, e) => sum + e.damagePoints, 0), 0);
    assert.equal(hill.damage.zones.rear - before, events.filter((e) => e.zone === 'rear').reduce((sum, e) => sum + e.damagePoints, 0));
    const a = trailer(hill).position, b = hill.vehicle.position;
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 15);
  });

  test('what it scrapes while hitched is reported as its own, and a share goes on the rear of the truck', async () => {
    const barrier = { distance: 300, lateral: 1.9, height: 0.6, halfExtents: { x: 0.3, y: 0.9, z: 300 }, surface: 'metal' as const };
    const p = await on({ length: 700, objects: [barrier] });
    p.reset(stock('semi'));
    p.launch({ speed: kmh(80) });
    const events: ImpactEvent[] = [];
    run(p, 4, drive(0.5, 0, 0.35), () => {
      events.push(...p.drainImpacts());
      return false;
    });
    assert.ok(trailer(p).isHitched);
    const own = events.filter((e) => e.body === 'trailer').reduce((sum, e) => sum + e.damagePoints, 0);
    assert.ok(own > 0 && events.some((e) => e.body === 'trailer' && e.zone === 'right'), `${own}`);
    assert.ok(own < p.damage.zones.right, 'the truck has it worse');
    assert.ok(Math.abs(p.damage.zones.rear - own) < 0.01, `${p.damage.zones.rear} ${own}`);
  });
});

describe('between runs', () => {
  const counts = (p: Engine, id: 'semi' | '86_coupe'): string => {
    p.reset(stock(id));
    return JSON.stringify(p.counts());
  };

  test('a reset couples it up again, and other vehicles have none', () => {
    const fresh = counts(flat, 'semi'), car = counts(flat, '86_coupe');
    assert.equal(flat.vehicle.trailer, undefined);
    release(flat);
    assert.equal(counts(flat, '86_coupe'), car);
    assert.equal(counts(flat, 'semi'), fresh);
    assert.ok(trailer(flat).isHitched && fold(flat) < 0.01);
    assert.equal(flat.damage.totaledPercent, 0);
  });

  test('the same crash ends the same way twice', () => {
    const crash = (): string => {
      hill.reset(stock('semi'));
      hill.launch({ speed: kmh(110), yaw: 0.7, lift: 2 });
      run(hill, 8, drive(0.5, 0, 0.3));
      return JSON.stringify([hill.vehicle.position, trailer(hill), hill.damage]);
    };
    const first = crash();
    hill.reset(stock('86_coupe'));
    run(hill, 1, drive(1));
    assert.equal(crash(), first);
  });

  test('a rolling start brings it along at the same speed', () => {
    flat.reset(stock('semi'), { distanceMeters: 200, lateral: 0, speedKmh: 90 });
    assert.ok(Math.abs(trailer(flat).linearVelocity.z + kmh(90)) < 0.1);
    flat.step(FRAME, coast);
    run(flat, 1, coast);
    assert.ok(trailer(flat).isHitched && fold(flat) < 0.5 && flat.damage.totaledPercent === 0);
  });
});
