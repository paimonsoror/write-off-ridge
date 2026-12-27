/** Finding somewhere to look at a wreck from, with nothing in the way. */
import * as THREE from 'three';
import type { Pose, Vec3 } from '../shared/contract.ts';

/** What is being looked at, and how far it reaches to either side of the middle. */
export interface Target {
  at: THREE.Vector3;
  reach: THREE.Vector3;
  /** Metres of air under the middle of it, at most 1. */
  under: number;
}

/** Around it, away from it and above it. */
export interface Viewpoint {
  angle: number;
  radius: number;
  height: number;
}

export interface View extends Viewpoint {
  /** How much of it shows from there, 0 to 1. */
  seen: number;
}

const ray = new THREE.Ray();
const to = new THREE.Vector3();
const hit = new THREE.Vector3();
const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const box = new THREE.Box3();
const ball = new THREE.Sphere();
const local = new THREE.Sphere();
const world = new THREE.Matrix4();
const inverse = new THREE.Matrix4();

/**
 * Corners of every triangle within reach, nine numbers each. A mountain is a lot of triangles to throw a
 * ray at; the few around one car are quick.
 */
export function surroundings(scenery: THREE.Object3D, center: THREE.Vector3, reach: number): number[] {
  const near: number[] = [];
  ball.set(center, reach);
  const scan = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void => {
    local.copy(ball).applyMatrix4(inverse.copy(matrix).invert());
    if (!local.intersectsSphere(geometry.boundingSphere!)) return;
    const at = geometry.getAttribute('position');
    const { index } = geometry;
    const count = index?.count ?? at.count;
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(at, index ? index.getX(i) : i);
      b.fromBufferAttribute(at, index ? index.getX(i + 1) : i + 1);
      c.fromBufferAttribute(at, index ? index.getX(i + 2) : i + 2);
      box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
      if (!local.intersectsBox(box)) continue;
      for (const corner of [a, b, c]) near.push(...corner.applyMatrix4(matrix).toArray());
    }
  };
  scenery.traverseVisible((o) => {
    // Mist, water and falling snow are no obstacle.
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material) || (o.material as THREE.Material).transparent) return;
    const geometry = o.geometry as THREE.BufferGeometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (!(o instanceof THREE.InstancedMesh)) return scan(geometry, o.matrixWorld);
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, world);
      // Grass, cones and spectators hide nothing.
      if (geometry.boundingSphere!.radius * world.getMaxScaleOnAxis() < 0.8) continue;
      scan(geometry, world.premultiply(o.matrixWorld));
    }
  });
  return near;
}

/** Metres to the first thing in the way, at most `reach`. */
export function clearance(near: readonly number[], start: THREE.Vector3, direction: THREE.Vector3, reach: number): number {
  ray.set(start, direction);
  let free = reach;
  for (let i = 0; i < near.length; i += 9) {
    if (ray.intersectTriangle(a.fromArray(near, i), b.fromArray(near, i + 3), c.fromArray(near, i + 6), false, hit)) free = Math.min(free, start.distanceTo(hit));
  }
  return free;
}

/** Air between the lens and whatever is behind it. */
const MARGIN = 0.6;
const from = new THREE.Vector3();
const lens = new THREE.Vector3();
const sight = new THREE.Vector3();

/** Where the lens would be. */
export const lensAt = ({ x, y, z }: Vec3, { angle, radius, height }: Viewpoint, out = new THREE.Vector3()): THREE.Vector3 =>
  out.set(x + Math.sin(angle) * radius, y + height, z + Math.cos(angle) * radius);

/** Metres of clear view past the lens, once over the roof and once past the wheels, where the guard rails are. Below 0 something is in between. */
function room(near: readonly number[], { at, under }: Target, view: Viewpoint): number {
  // Never from under the road, which is where the wheels of a flat wreck would be.
  const wheels = -Math.min(0.45, under - 0.2);
  lensAt(at, view, lens);
  return Math.min(...[Math.max(0, wheels), wheels].map((low) => {
    from.copy(at).setY(at.y + low);
    const far = sight.subVectors(lens, from).length();
    return clearance(near, from, sight.normalize(), far + MARGIN) - far;
  }));
}

export const airUnder = (near: readonly number[], at: THREE.Vector3): number => clearance(near, at, to.set(0, -1, 0), 1);

/** How much of it shows from there, looking at five places from end to end. */
export function shown(near: readonly number[], { at, reach }: Target, view: Viewpoint): number {
  lensAt(at, view, lens);
  let count = 0;
  for (const end of [-1, -0.5, 0, 0.5, 1]) {
    from.copy(at).addScaledVector(reach, end).setY(at.y + reach.y * end + 0.25);
    const far = sight.subVectors(lens, from).length();
    if (clearance(near, from, sight.normalize(), far) >= far - 0.05) count++;
  }
  return count / 5;
}

/**
 * The best of some places to look from. Seeing all of it counts most, then room to stand, then the light.
 * With something in the way the camera comes closer. `spread`: how far it will wander to the sides.
 */
export function clearest(near: readonly number[], target: Target, places: readonly Viewpoint[], bonus: (index: number) => number, spread: readonly number[], sun: Vec3): View {
  let best: View | null = null;
  let bestScore = -Infinity;
  places.forEach((place, i) => {
    const wander = (view: Viewpoint): Viewpoint[] => spread.map((aside) => ({ ...view, angle: view.angle + aside }));
    const free = Math.min(...wander(place).map((view) => room(near, target, view)));
    const isClear = free >= MARGIN - 0.01;
    const far = Math.hypot(place.radius, place.height);
    const closer = isClear ? 1 : Math.max(0.6, (far + free - MARGIN) / far);
    const view = { angle: place.angle, radius: place.radius * closer, height: place.height * closer };
    const seen = Math.min(...wander(view).map((v) => shown(near, target, v)));
    const light = (Math.sin(place.angle) * sun.x + Math.cos(place.angle) * sun.z) * 2;
    const score = seen * 80 + (isClear ? 40 : closer * 20) + light + bonus(i);
    if (score <= bestScore) return;
    bestScore = score;
    best = { ...view, seen };
  });
  return best!;
}

/** The sides of a box, as `surroundings` gives them: for something that is not part of the scenery. */
export function boxSides({ position, rotation }: Pose, half: Vec3): number[] {
  const geometry = new THREE.BoxGeometry(half.x * 2, half.y * 2, half.z * 2).toNonIndexed();
  // `compose` reads the insides of a real quaternion, and this may be a plain one.
  const { x, y, z, w } = rotation;
  world.compose(position as THREE.Vector3, new THREE.Quaternion(x, y, z, w), to.set(1, 1, 1));
  return [...geometry.applyMatrix4(world).getAttribute('position').array];
}
