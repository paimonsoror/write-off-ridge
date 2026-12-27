import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARS, coast, drive, kmh, on, run, stock, zoneSum } from './test-kit.ts';
import type { Engine } from './test-kit.ts';
import { wall } from './test-tracks.ts';
import * as T from './tuning.ts';

const flat = await on({ length: 1500, width: 400 });
const walled = await on({ objects: [wall(25)] });

function addsUp(p: Engine, label: string): void {
  assert.ok(Math.abs(zoneSum(p) - p.damage.totaledPercent) < 1e-6, `${label}: ${zoneSum(p)} of ${p.damage.totaledPercent}`);
  for (const [zone, points] of Object.entries(p.damage.zones)) assert.ok(points > -1e-9, `${label} ${zone} ${points}`);
}

test('a car that lands on its roof shows it there', () => {
  for (const id of CARS) {
    flat.reset(stock(id));
    flat.launch({ speed: kmh(90), lift: 5, roll: Math.PI * 0.9 });
    run(flat, 5, coast, () => {
      addsUp(flat, id);
      return false;
    });
    const { zones, totaledPercent } = flat.damage;
    assert.ok(zones.roof > totaledPercent * 0.2, `${id}: ${zones.roof} of ${totaledPercent}`);
  }
});

test('the roof takes over damage that others paid for, but never more than its share', () => {
  flat.reset(stock('muscle_gt'));
  flat.launch({ speed: kmh(60), lift: 1, roll: Math.PI });
  run(flat, 6, coast);
  const { zones, totaledPercent } = flat.damage;
  assert.ok(totaledPercent > 0 && zones.roof >= totaledPercent * T.ROOF_CLAIM_MOST - 1e-6, `${zones.roof} of ${totaledPercent}`);
});

test('driving into a wall leaves the roof alone', () => {
  for (const id of CARS) {
    walled.reset(stock(id));
    walled.launch({ speed: kmh(60) });
    run(walled, 2.5, drive(0, 0));
    addsUp(walled, id);
    assert.ok(walled.damage.totaledPercent > 1 && walled.damage.zones.roof < 0.1 * walled.damage.totaledPercent, `${id}: ${walled.damage.zones.roof}`);
  }
});

test('the next run starts with a clean roof', () => {
  const crash = (): number[] => {
    walled.reset(stock('86_coupe'));
    walled.launch({ speed: kmh(60) });
    run(walled, 2, coast);
    return Object.values(walled.damage.zones);
  };
  const first = crash();
  walled.reset(stock('86_coupe'));
  walled.launch({ speed: kmh(20), lift: 0.2, roll: Math.PI });
  run(walled, 2, coast);
  assert.deepEqual(crash(), first);
});
