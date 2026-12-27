import * as THREE from 'three';
import { mixRgb, rgb } from '../span-mesh.ts';

type Point = readonly [x: number, y: number];

/** Everything about it lies in one plane but its thickness: trunk, then two arms, up, because somebody told it to. */
const LIMBS: readonly { path: readonly Point[]; radius: number }[] = [
  { path: [[0, -0.4], [0.02, 1.6], [0.05, 3.6], [0.02, 5.6], [0, 7.3]], radius: 0.56 },
  { path: [[0.3, 2.7], [1.1, 2.75], [1.62, 3.1], [1.78, 3.8], [1.8, 5.5]], radius: 0.36 },
  { path: [[-0.3, 3.7], [-0.95, 3.74], [-1.4, 4.05], [-1.55, 4.7], [-1.52, 6.7]], radius: 0.33 },
];

/** A saguaro with its hands up. Foot at 0, about eight metres tall, ribs dark in the grooves. */
export function cactusGeometry(detail: 'near' | 'far', [under, top]: readonly [number, number]): THREE.BufferGeometry {
  const isNear = detail === 'near';
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const [groove, crest, flower] = [rgb(under), rgb(top), rgb(0xffd6e8)];
  for (const { path, radius } of LIMBS) {
    const ribs = isNear ? (radius > 0.5 ? 9 : 7) : 0;
    const sides = isNear ? ribs * 2 : 5;
    // The path, and then a rounded end.
    const rings: { x: number; y: number; r: number; nx: number; ny: number; tip: number }[] = [];
    const points = isNear ? path : path.filter((_, i) => i === 0 || i === 2 || i === path.length - 1);
    points.forEach(([x, y], i) => {
      const [a, b] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
      const [tx, ty] = [b[0] - a[0], b[1] - a[1]];
      const long = Math.hypot(tx, ty);
      rings.push({ x, y, r: radius * (i === 0 ? 0.86 : 1), nx: -ty / long, ny: tx / long, tip: 0 });
    });
    const last = rings[rings.length - 1]!;
    for (const a of isNear ? [0.5, 1, 1.35] : [0.9]) rings.push({ ...last, y: last.y + Math.sin(a) * radius * 1.15, r: radius * Math.cos(a), tip: a / 1.57 });
    const vertex = (i: number, k: number): void => {
      const ring = rings[i]!;
      const isCrest = ribs === 0 || k % 2 === 0;
      const a = (k / sides) * Math.PI * 2;
      const r = ring.r * (isCrest ? 1.06 : 0.86);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      positions.push(ring.x + ring.nx * c * r, ring.y + ring.ny * c * r, s * r);
      const n = new THREE.Vector3(ring.nx * c, ring.ny * c + ring.tip * 1.4, s).normalize();
      normals.push(n.x, n.y, n.z);
      const shade = (isCrest ? 0.85 : 0.1) * (0.72 + 0.28 * Math.min(1, Math.max(0, ring.y / 5)));
      const color = mixRgb(groove, crest, ribs === 0 ? 0.6 : shade);
      colors.push(...(ring.tip > 0.8 ? mixRgb(color, flower, 0.8) : color));
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let k = 0; k < sides; k++) for (const [u, v] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]] as const) vertex(i + u, k + v);
    }
    // A lid of petals.
    const end = rings.length - 1;
    for (let k = 1; k + 1 < sides; k++) for (const v of [0, k, k + 1]) vertex(end, v);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}
