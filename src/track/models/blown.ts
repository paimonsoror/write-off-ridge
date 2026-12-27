import * as THREE from 'three';
import { merge, painted } from '../props.ts';
import { TOILET, TRAMPOLINE } from './blown-shapes.ts';

/** A garden trampoline on its edge, on its way to somebody else's garden. */
export function trampolineGeometry(): THREE.BufferGeometry {
  const { radius, tube, bed, leg } = TRAMPOLINE;
  const parts: THREE.BufferGeometry[] = [];
  const put = (geometry: THREE.BufferGeometry, tone: number | ((p: THREE.Vector3) => number)): void => {
    parts.push(painted(geometry, typeof tone === 'number' ? () => tone : tone));
  };
  put(new THREE.TorusGeometry(radius - tube, tube, 6, 26).rotateY(Math.PI / 2), 0xdfe5ea);
  // The padding round the edge, in the two colours it is always in.
  for (const side of [-1, 1]) {
    put(new THREE.RingGeometry(bed, radius - 0.03, 26, 1).rotateY(side * Math.PI / 2).translate(side * 0.05, 0, 0), (p) => (Math.floor((Math.atan2(p.y, p.z) / Math.PI + 1) * 4) % 2 ? 0x2f7fd6 : 0xffc62e));
    put(new THREE.CircleGeometry(bed, 26).rotateY(side * Math.PI / 2).translate(side * 0.02, 0, 0), 0x26242c);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const foot = new THREE.CylinderGeometry(0.035, 0.035, leg, 6).rotateZ(Math.PI / 2).translate(leg / 2, Math.sin(a) * (radius - 0.2), Math.cos(a) * (radius - 0.2));
    put(foot, 0xb9c2ca);
  }
  return merge(parts);
}

/** A portable toilet, with the door the way you find it. Looks along +Z. */
export function toiletGeometry(): THREE.BufferGeometry {
  const { halfWidth: x, halfHeight: y, halfLength: z } = TOILET;
  const parts: THREE.BufferGeometry[] = [];
  const box = (hx: number, hy: number, hz: number, px: number, py: number, pz: number, tone: number): void => {
    parts.push(painted(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2).translate(px, py, pz), () => tone));
  };
  const [blue, deep, pale] = [0x2f8fc4, 0x1f6e9e, 0xf4f1e6];
  box(x, 0.09, z, 0, -y + 0.09, 0, 0x3a3d46);
  box(x - 0.03, y - 0.2, z - 0.03, 0, -0.02, 0, blue);
  for (const side of [-1, 1]) {
    box(0.05, y - 0.18, 0.05, side * (x - 0.05), -0.02, z - 0.05, deep);
    box(0.05, y - 0.18, 0.05, side * (x - 0.05), -0.02, -z + 0.05, deep);
    for (const k of [-0.5, 0, 0.5]) box(0.02, y - 0.42, 0.05, side * (x - 0.02), -0.05, k * z, deep);
  }
  // Door, vents, a moon, and the little sign that says you are too late.
  box(x - 0.13, y - 0.3, 0.02, 0, -0.06, z - 0.02, pale);
  for (const k of [0, 1, 2]) box(x - 0.25, 0.022, 0.03, 0, y - 0.52 - k * 0.09, z - 0.01, deep);
  parts.push(painted(new THREE.CircleGeometry(0.13, 14).translate(0, 0.3, z + 0.012), () => 0xffc62e));
  parts.push(painted(new THREE.CircleGeometry(0.115, 14).translate(0.055, 0.33, z + 0.018), () => pale));
  box(0.05, 0.07, 0.02, x - 0.24, -0.08, z + 0.01, 0xe2382c);
  // Roof, a little domed, and the pipe.
  parts.push(painted(new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(x + 0.05, 0.16, z + 0.05).translate(0, y - 0.18, 0), () => pale));
  box(x + 0.02, 0.04, z + 0.02, 0, y - 0.19, 0, pale);
  parts.push(painted(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8).translate(-x + 0.16, y - 0.22, -z + 0.16), () => 0x3a3d46));
  return merge(parts);
}
