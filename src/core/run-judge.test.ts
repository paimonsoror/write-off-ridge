import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DamageState, TrackLayout, VehicleState } from '../shared/contract.ts';
import { RunJudge } from './run-judge.ts';

const LENGTH = 1000;
const track = {
  lengthMeters: LENGTH,
  locate: ({ z }: { z: number }) => ({ distance: -z, lateral: 0, height: 0 }),
  isOutOfBounds: ({ y }: { y: number }) => y < -20,
} as unknown as TrackLayout;
const damage = (totaledPercent = 0) => ({ totaledPercent, isWrecked: totaledPercent >= 100 }) as DamageState;
const at = (s: number, over: object = {}) =>
  ({ position: { x: 0, y: 0, z: -s }, speedKmh: 60, airTimeSeconds: 0, isUpsideDown: false, ...over }) as unknown as VehicleState;
const thrown = (isSettled: boolean) => ({ rider: { isThrown: true, isSettled, parts: [] } });

test('a run goes on for as long as the rider does', () => {
  const judge = new RunJudge(track);
  assert.equal(judge.update(0.1, at(100), damage()), null);
  assert.equal(judge.update(0.1, at(110, thrown(false)), damage(20), at(180)), null);
  assert.equal(judge.distance, 180, 'sliding down the road counts');
  assert.equal(judge.update(0.1, at(112, thrown(true)), damage(20), at(195)), 'thrown');
  assert.equal(judge.distance, 195);
});

test('a machine that writes itself off still waits for its rider', () => {
  const judge = new RunJudge(track);
  assert.equal(judge.update(0.1, at(100, thrown(false)), damage(100), at(130)), null);
  assert.equal(judge.update(0.1, at(100, thrown(true)), damage(100), at(150)), 'wrecked');
});

test('nobody finishes without the machine, and distance stops at the line', () => {
  const judge = new RunJudge(track);
  assert.equal(judge.update(0.1, at(990, thrown(false)), damage(), at(1030)), null);
  assert.equal(judge.update(0.1, at(990, thrown(true)), damage(), at(1040)), 'thrown');
  assert.equal(judge.distance, LENGTH);
});

test('a rider can go over the edge alone', () => {
  const judge = new RunJudge(track);
  assert.equal(judge.update(0.1, at(500, thrown(false)), damage(), at(510, { position: { x: 0, y: -40, z: -510 } })), 'overboard');
});
