import * as THREE from 'three';
import { merge, painted } from '../props.ts';

/** Where the waving arm turns, from the middle of the balloon, in metres. */
export const SHOULDER = [0.95, -11.9, 0.7] as const;

const egg = (x: number, y: number, z: number, rx: number, ry: number, rz: number, tone: number, sides = 12): THREE.BufferGeometry =>
  painted(new THREE.SphereGeometry(1, sides, Math.ceil(sides * 0.7)).scale(rx, ry, rz).translate(x, y, z), () => tone);

/** A hot-air balloon that has somewhere else to be, with somebody in it who is being very brave. Looks along +Z. */
export function balloonGeometry(): THREE.BufferGeometry {
  const gores = 16;
  const profile = [[0, -9.4], [1.5, -9.2], [3.6, -6.2], [5.9, -2.6], [6.8, 0.8], [6.2, 3.9], [3.9, 6.2], [0, 7]].map(([x, y]) => new THREE.Vector2(x, y));
  const parts: THREE.BufferGeometry[] = [
    painted(new THREE.LatheGeometry(profile, gores), (p) => {
      if (Math.abs(p.y + 0.8) < 1.8) return 0xffc62e;
      return Math.floor(((Math.atan2(p.z, p.x) / (Math.PI * 2) + 1) * gores)) % 2 ? 0xe2382c : 0xfbf4e4;
    }),
    painted(new THREE.BoxGeometry(2.9, 1.7, 2.9).translate(0, -14, 0), () => 0xb07a42),
    painted(new THREE.BoxGeometry(3.2, 0.28, 3.2).translate(0, -13.1, 0), () => 0x7c4f2a),
    painted(new THREE.CylinderGeometry(0.72, 0.8, 1.9, 10).translate(0, -12.9, 0.3), () => 0x3aa6a0),
    egg(0, -11.1, 0.35, 0.86, 0.9, 0.8, 0xf0b98e, 14),
    egg(0, -11.25, 1.12, 0.17, 0.15, 0.2, 0xe08a68, 8),
    egg(0, -11.62, 1.0, 0.16, 0.05, 0.08, 0x6a2a2c, 8),
  ];
  for (const side of [-1, 1]) {
    parts.push(egg(side * 0.37, -10.88, 0.93, 0.38, 0.38, 0.32, 0xffffff, 12), egg(side * 0.35, -10.9, 1.22, 0.13, 0.14, 0.07, 0x14161c, 8));
    // Hair, all to one side.
    parts.push(painted(new THREE.ConeGeometry(0.3, 1.1, 7).rotateZ(-1.2).translate(0.35 + side * 0.3, -10.2 + side * 0.08, 0.2), () => 0x7a3f22));
    for (const z of [-1, 1]) {
      const rope = new THREE.CylinderGeometry(0.05, 0.05, 4.3, 5).rotateZ(side * -0.02).translate(side * 1.38, -11.1, z * 1.38);
      parts.push(painted(rope, () => 0x5a4a3a));
    }
  }
  return merge(parts);
}

/** Up from the shoulder, with a hand that means it. */
export function wavingArmGeometry(): THREE.BufferGeometry {
  return merge([
    painted(new THREE.CylinderGeometry(0.17, 0.2, 1.5, 8).translate(0, 0.75, 0), () => 0x3aa6a0),
    egg(0, 1.68, 0, 0.3, 0.34, 0.16, 0xf0b98e, 10),
  ]);
}
