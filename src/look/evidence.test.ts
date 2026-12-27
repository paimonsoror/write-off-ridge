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
