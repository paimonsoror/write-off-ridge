import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { RunSummary, VehicleState } from '../shared/contract.ts';
import { frameWreck } from './evidence.ts';

/** Where the camera stands for a car left like this, in an open field. */
function standFor(turn: [number, number, number]): ReturnType<typeof frameWreck> {
  const { x, y, z, w } = new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn));
  // As the recording has it: plain numbers.
  const car = { position: { x: 0, y: 2, z: 0 }, rotation: { x, y, z, w } } as VehicleState;
  return frameWreck(new THREE.Group(), { config: { modelId: '86_coupe' } } as RunSummary, car, car);
}

test('steps back from a car standing on its nose, so the headline can be read', () => {
  const flat = standFor([0, 0, 0]);
  const upright = standFor([Math.PI / 2, 0, 0]);
  assert.ok(Object.values(flat).every(Number.isFinite));
  assert.ok(upright.radius > flat.radius * 1.2, `${upright.radius} m for ${flat.radius} m`);
  assert.ok(upright.radius < flat.radius * 1.9);
});

test('stands close to a truck that has lost its trailer', () => {
  const pose = { rotation: { x: 0, y: 0, z: 0, w: 1 } };
  const standOff = (isHitched: boolean): number => {
    const truck = { ...pose, position: { x: 0, y: 2, z: 0 }, trailer: { ...pose, position: { x: 0, y: 2.5, z: isHitched ? 9 : 90 }, isHitched } } as VehicleState;
    return frameWreck(new THREE.Group(), { config: { modelId: 'semi' } } as RunSummary, truck, truck).radius;
  };
  assert.ok(standOff(false) < standOff(true) * 0.7, `${standOff(false)} m, and ${standOff(true)} m with it`);
});
