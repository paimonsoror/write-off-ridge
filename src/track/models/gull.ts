import * as THREE from 'three';
import { merge, painted } from '../props.ts';

/** A gull that has stopped making headway. Looks along +Z, wings out along X, about 2.4 m across: it has eaten well. */
export function gullGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const egg = (x: number, y: number, z: number, rx: number, ry: number, rz: number, tone: number, detail = 10): void => {
    parts.push(painted(new THREE.SphereGeometry(1, detail, Math.ceil(detail * 0.7)).scale(rx, ry, rz).translate(x, y, z), () => tone));
  };
  egg(0, 0, -0.05, 0.25, 0.24, 0.5, 0xffffff);
  egg(0, 0.16, 0.42, 0.21, 0.2, 0.21, 0xffffff);
  parts.push(painted(new THREE.ConeGeometry(0.06, 0.3, 6).rotateX(Math.PI / 2).translate(0, 0.1, 0.72), () => 0xffa51f));
  parts.push(painted(new THREE.BoxGeometry(0.34, 0.03, 0.34).translate(0, 0.04, -0.62), () => 0xe9edf2));
  for (const side of [-1, 1]) {
    egg(side * 0.11, 0.25, 0.54, 0.105, 0.105, 0.09, 0xffffff, 8);
    egg(side * 0.1, 0.24, 0.625, 0.035, 0.04, 0.025, 0x14161c, 6);
    // Wings in two bent pieces, black at the tips.
    const inner = new THREE.BoxGeometry(0.62, 0.045, 0.36).rotateZ(side * 0.32).translate(side * 0.48, 0.17, 0.02);
    const outer = new THREE.BoxGeometry(0.62, 0.035, 0.24, 3, 1, 1).rotateZ(side * -0.2).rotateY(side * 0.3).translate(side * 1.03, 0.2, -0.08);
    parts.push(painted(inner, () => 0xb9c4d2), painted(outer, (p) => (Math.abs(p.x) > 1.12 ? 0x23262e : 0xb9c4d2)));
    // Feet, held out in front as if there were brakes.
    parts.push(painted(new THREE.BoxGeometry(0.03, 0.22, 0.03).rotateX(-0.7).translate(side * 0.09, -0.27, 0.16), () => 0xffa51f));
    parts.push(painted(new THREE.BoxGeometry(0.13, 0.02, 0.14).rotateX(-0.9).translate(side * 0.09, -0.35, 0.26), () => 0xffa51f));
  }
  return merge(parts);
}

/** Bowler hat, white where the instance's colour goes. Origin in the middle, the head hole down. */
export function hatGeometry(): THREE.BufferGeometry {
  // Hollow, with a dark lining: half the time you see one from below.
  const profile = [[0, 0.24], [0.2, 0.2], [0.26, 0.08], [0.27, -0.1], [0.42, -0.09], [0.52, 0], [0.51, 0.02], [0.41, -0.05], [0.3, -0.06], [0.3, 0.04], [0.29, 0.16], [0.24, 0.3], [0.13, 0.38], [0, 0.39]];
  return painted(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 14), (p) => {
    const r = Math.hypot(p.x, p.z);
    const isLining = r < 0.275 && p.y < 0.25 && p.y < 0.25 - 0.5 * Math.max(0, r - 0.2);
    const isBand = r > 0.28 && r < 0.31 && p.y > -0.055 && p.y < 0.1;
    return isLining || isBand ? 0x2a2230 : 0xffffff;
  });
}
