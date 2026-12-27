import * as THREE from 'three';
import type { SkySpec } from './course-spec.ts';
import { createRng } from './rng.ts';

/** Azimuth and elevation of the flat base, half the width, height, radians. Few and big, with sky between; farthest first, because nothing back here has depth. */
const BANKS = [
  [0.1, 0.085, 0.42, 0.05],
  [-1.15, 0.1, 0.36, 0.06],
  [1.35, 0.11, 0.4, 0.065],
  [2.75, 0.12, 0.6, 0.09],
  [-0.62, 0.2, 0.5, 0.125],
  [-2.2, 0.24, 0.75, 0.15],
  [0.52, 0.27, 0.62, 0.16],
  [1.95, 0.3, 0.7, 0.17],
] as const;
const RINGS = 5;
const SIDES = 14;

/** Storm clouds: long slabs, dark and level underneath, heaped up on top and leaning the way the wind goes. */
export function stormCloudGeometry(haze: THREE.Color, { clouds }: SkySpec, sun: THREE.Vector3): THREE.BufferGeometry {
  const rng = createRng(78);
  const positions: number[] = [];
  const tints: number[] = [];
  const lit = new THREE.Color(clouds.lit);
  const shade = new THREE.Color(clouds.shade);
  const belly = shade.clone().multiplyScalar(0.55);
  const color = new THREE.Color();
  const normal = new THREE.Vector3();
  const p = new THREE.Vector3();
  const lean = Math.sign(clouds.speed ?? 0) * 0.9;

  /** Half a ball, seen from the middle of the world, cut off level at `base`. */
  const heap = (azimuth: number, up: number, wide: number, tall: number, base: number, height: number, away: number): void => {
    const vertex = (ring: number, k: number): void => {
      const r = ring / RINGS;
      const a = (k / SIDES) * Math.PI * 2;
      const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
      const z = Math.sqrt(Math.max(0, 1 - r * r));
      const [turn, high] = [azimuth + x * wide, Math.max(base, up + y * tall)];
      p.set(Math.sin(turn) * Math.cos(high), Math.sin(high), -Math.cos(turn) * Math.cos(high));
      normal.set(Math.cos(turn) * x, y, Math.sin(turn) * x).addScaledVector(p, -z);
      const rise = (high - base) / height;
      const light = THREE.MathUtils.clamp(0.12 + 0.5 * normal.dot(sun) + 0.55 * rise + 0.1 * y, 0, 1);
      color.copy(belly).lerp(shade, THREE.MathUtils.smoothstep(rise, 0, 0.3)).lerp(lit, light * THREE.MathUtils.smoothstep(rise, 0.06, 0.55)).lerp(haze, away);
      positions.push(p.x, p.y, p.z);
      tints.push(color.r, color.g, color.b);
    };
    for (let ring = 0; ring < RINGS; ring++) {
      for (let k = 0; k < SIDES; k++) {
        for (const [i, j] of [[0, 0], [1, 0], [1, 1]] as const) vertex(ring + i, k + j);
        // In the middle the second one would have no area.
        if (ring > 0) for (const [i, j] of [[0, 0], [1, 1], [0, 1]] as const) vertex(ring + i, k + j);
      }
    }
  };

  for (const [azimuth, base, half, height] of BANKS) {
    const away = Math.max(0.04, 0.5 - base * 2.4);
    const peak = rng.range(-0.3, 0.1);
    const heaps: [number, number, number, number][] = [];
    for (let i = 0; i < 12; i++) {
      const x = -0.92 + (i / 11) * 1.84 + rng.range(-0.06, 0.06);
      const envelope = Math.max(0.24, 1 - Math.abs(x - peak) ** 1.6);
      const tall = height * envelope * rng.range(0.42, 0.58);
      // The higher it reaches, the farther the wind has pushed it.
      heaps.push([x * half + lean * tall * 0.6, base + tall * 0.55, half * rng.range(0.2, 0.3), tall]);
    }
    heaps.sort((a, b) => b[3] - a[3]);
    for (const [x, up, wide, tall] of heaps) heap(azimuth + x, up, wide, tall, base, height, away);
    // Rags torn off underneath, all of them in the dark.
    for (let i = 0; i < 3; i++) {
      const [tall, up] = [height * 0.09, base - height * rng.range(0.04, 0.16)];
      heap(azimuth + half * rng.range(-0.7, 0.7), up, half * rng.range(0.14, 0.3), tall, up - tall, 9, away);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
  return geometry;
}
