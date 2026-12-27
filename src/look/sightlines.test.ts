import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { airUnder, boxSides, clearest, shown, surroundings } from './sightlines.ts';
import type { Target } from './sightlines.ts';

const SUN = { x: 0, y: 1, z: 0 };
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const all = Array.from({ length: 8 }, (_, i) => ({ angle: (i * Math.PI) / 4, radius: 7, height: 0.5 }));

function scene(...meshes: THREE.Mesh[]): THREE.Group {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80, 40, 40).rotateX(-Math.PI / 2));
  const root = new THREE.Group().add(ground, ...meshes);
  root.updateMatrixWorld(true);
  return root;
}

function look(root: THREE.Object3D, places = all, spread = [0]) {
  const at = new THREE.Vector3(0, 0.7, 0);
  const near = surroundings(root, at, 12);
  const target: Target = { at, reach: new THREE.Vector3(0, 0, 1.6), under: airUnder(near, at) };
  return { near, target, view: clearest(near, target, places, () => 0, spread, SUN) };
}

const block = (x: number, y: number, z: number, size: readonly [number, number, number]): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size));
  mesh.position.set(x, y, z);
  return mesh;
};

test('a car in the open shows from end to end', () => {
  assert.equal(look(scene()).view.seen, 1);
});

test('it is seen from the side that is not walled off', () => {
  const { view } = look(scene(block(-3, 2, 0, [0.4, 4, 20])));
  assert.equal(view.seen, 1);
  assert.ok(Math.sin(view.angle) > -0.1, `looked from ${view.angle}`);
});

test('a post across the car counts against a view', () => {
  const post = block(3, 2, 0.8, [0.3, 4, 0.3]);
  const { near, target } = look(scene(post));
  assert.ok(shown(near, target, { angle: Math.PI / 2, radius: 7, height: 0.5 }) < 1);
  assert.equal(look(scene(post)).view.seen, 1);
});

test('from inside a tree nothing shows, however close the camera comes', () => {
  // Four walls of leaves, open above.
  const leaves = [[-1.2, 0], [1.2, 0], [0, -2.4], [0, 2.4]].map(([x, z]) => block(x!, 1.5, z!, x ? [0.2, 3, 5] : [2.6, 3, 0.2]));
  assert.ok(look(scene(...leaves)).view.seen < 0.8);
  const above = all.map((place) => ({ ...place, radius: 2, height: 7 }));
  assert.equal(look(scene(...leaves), above).view.seen, 1);
});

test('the machine somebody fell off is in the way like anything else', () => {
  const { near, target } = look(scene());
  const bike = boxSides({ position: { x: 2, y: 0.7, z: 0 }, rotation: UPRIGHT }, { x: 0.4, y: 0.9, z: 2 });
  assert.ok(bike.every(Number.isFinite));
  assert.equal(shown([...near, ...bike], target, { angle: Math.PI / 2, radius: 7, height: 0.5 }), 0);
  assert.equal(shown([...near, ...bike], target, { angle: -Math.PI / 2, radius: 7, height: 0.5 }), 1);
  const view = clearest([...near, ...bike], target, all, () => 0, [-0.3, 0, 0.3], SUN);
  assert.equal(view.seen, 1);
  assert.ok(Math.sin(view.angle) < 0.8, `looked from ${view.angle}`);
});
