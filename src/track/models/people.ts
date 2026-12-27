import * as THREE from 'three';
import { painted } from '../props.ts';

/** An eye without its pupil, which moves. */
export interface OpenEye {
  at: THREE.Vector3;
  radius: number;
}

export type Part = THREE.BufferGeometry;
export const DARK = 0x22252e;
export const HEAD_Y = 1.55;
const Y = new THREE.Vector3(0, 1, 0);

export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
export const egg = (x: number, y: number, z: number, rx: number, ry: number, rz: number, tone: number, sides = 12): Part =>
  painted(new THREE.SphereGeometry(1, sides, Math.ceil(sides * 0.7)).scale(rx, ry, rz).translate(x, y, z), () => tone);
export const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, tone: number): Part =>
  painted(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2).translate(x, y, z), () => tone);
/** Round, from one point to another; `tip` is how thick it is at the far end. */
export const rod = (from: THREE.Vector3, to: THREE.Vector3, radius: number, tone: number, tip = radius): Part => {
  const way = to.clone().sub(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(Y, way.clone().normalize());
  return painted(new THREE.CylinderGeometry(tip, radius, way.length(), 7).applyQuaternion(turn).translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2), () => tone);
};
export const mixed = (a: number, b: number, t: number): number => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

/** Two eyes side by side. `lid` is how far the lids come down, radians from the top; none for whoever has just seen something. */
export function eyePair(y: number, z: number, skin: number, size: number, lid = 1.3): { parts: Part[]; eyes: OpenEye[] } {
  const parts: Part[] = [];
  const eyes: OpenEye[] = [];
  for (const side of [-1, 1]) {
    const [x, r] = [side * 0.155 * size, 0.165 * size];
    eyes.push({ at: V(x, y, z), radius: r });
    parts.push(egg(x, y, z, r, r, r, 0xffffff, 14));
    if (lid > 0) parts.push(painted(new THREE.SphereGeometry(r * 1.05, 14, 6, 0, Math.PI * 2, 0, lid).translate(x, y, z), () => mixed(skin, 0x000000, 0.16)));
  }
  return { parts, eyes };
}

/** Somebody from the neighbourhood, bald and without arms: feet at the origin, looking toward +Z, the head at `HEAD_Y`. */
export function person({ wide, coat, skin, lid }: { wide: number; coat: number; skin: number; lid?: number }): { parts: Part[]; eyes: OpenEye[] } {
  const profile = [[0, 0.12], [0.33 * wide, 0.13], [0.35 * wide, 0.32], [0.27 * wide, 0.85], [0.21 * wide, 1.17], [0.1, 1.33], [0, 1.34]] as const;
  const { parts, eyes } = eyePair(HEAD_Y + 0.03, 0.2, skin, 1, lid);
  return {
    parts: [
      painted(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 14), () => coat),
      egg(-0.13, 0.07, 0.08, 0.11, 0.08, 0.19, DARK, 8),
      egg(0.13, 0.07, 0.08, 0.11, 0.08, 0.19, DARK, 8),
      egg(0, HEAD_Y, 0, 0.29, 0.3, 0.27, skin, 16),
      egg(0, HEAD_Y - 0.08, 0.3, 0.06, 0.055, 0.07, mixed(skin, 0xe2553c, 0.4), 8),
      box(0, HEAD_Y - 0.19, 0.245, 0.075, 0.012, 0.02, 0x6a2a2c),
      ...parts,
    ],
    eyes,
  };
}
