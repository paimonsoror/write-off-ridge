import * as THREE from 'three';
import { merge, painted } from '../props.ts';
import { DARK, HEAD_Y, V, box, egg, eyePair, person, rod } from './people.ts';
import type { OpenEye, Part } from './people.ts';

/** They have been leaning into the wind for so long that they still do where there is none, radians. */
const LEAN = 0.44;
/** Which way they face, from straight across the road toward whoever is coming. */
const TURN = 0.55;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

interface Person {
  x: number;
  tall: number;
  wide: number;
  coat: number;
  skin: number;
  scarf?: number;
  /** Upright, like the rest of the person; `y` is the middle of the head. */
  hat: (y: number) => Part[];
  /** Whatever the wind has hold of, from the shoulder, and therefore level. */
  flying?: (shoulder: THREE.Vector3) => Part[];
}

const PEOPLE: readonly Person[] = [
  {
    x: 1.75, tall: 1.12, wide: 0.92, coat: 0x3b4566, skin: 0xf0b98e, scarf: 0xe2382c,
    hat: (y) => [egg(0, y + 0.23, -0.02, 0.36, 0.035, 0.36, DARK, 14), egg(0, y + 0.27, -0.02, 0.23, 0.22, 0.23, DARK, 14)],
    flying: ({ x, y, z }) => [rod(V(x, y, z), V(x, y, z - 0.72), 0.06, 0x3b4566), box(x, y, z - 1.08, 0.05, 0.2, 0.3, 0x8a5a34), box(x, y, z - 0.75, 0.03, 0.06, 0.03, DARK)],
  },
  {
    x: 0.7, tall: 0.86, wide: 1.3, coat: 0xb0528a, skin: 0xe9a985,
    hat: (y) => [egg(0, y + 0.1, -0.08, 0.31, 0.27, 0.27, 0xf4f1ea), egg(0, y + 0.36, -0.12, 0.14, 0.13, 0.14, 0xf4f1ea, 9)],
    // It used to open the other way.
    flying: (p) => {
      const way = V(0, 0.62, -0.78).normalize();
      const top = p.clone().addScaledVector(way, 1.15);
      // Once for the outside, and once inside out.
      const cups = [1, -1].map((side) =>
        painted(new THREE.ConeGeometry(0.62, 0.46, 9, 1, true).rotateX(Math.PI).scale(side, 1, 1).translate(0, 0.2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, way)).translate(top.x, top.y, top.z), () => (side > 0 ? 0x2f7fd6 : 0x5aa0ea)));
      return [rod(p, top, 0.025, DARK), ...cups];
    },
  },
  {
    x: -0.2, tall: 0.62, wide: 1.1, coat: 0xe2382c, skin: 0xf3c39c,
    hat: (y) => [painted(new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, 1.75).rotateX(-0.55).translate(0, y, -0.05), () => 0xe2382c)],
    flying: ({ x, y, z }) => [rod(V(x, y, z), V(x, y + 0.1, z - 1.7), 0.012, 0xf4f1ea), egg(x, y + 0.1, z - 2, 0.27, 0.27, 0.34, 0xffc62e, 14)],
  },
  {
    x: -1.15, tall: 1, wide: 1.18, coat: 0xffc21f, skin: 0xd99a74,
    hat: (y) => [egg(0, y + 0.18, -0.08, 0.38, 0.04, 0.44, 0xe0a512, 14), egg(0, y + 0.2, -0.04, 0.27, 0.2, 0.27, 0xffc21f, 14), egg(0, y - 0.24, 0.1, 0.22, 0.17, 0.19, 0xf7f2e8)],
  },
  {
    x: -2.2, tall: 1.24, wide: 0.78, coat: 0x2f8a80, skin: 0xb9764f, scarf: 0xffd23a,
    hat: (y) => [egg(0, y + 0.09, -0.05, 0.3, 0.26, 0.28, 0x4a2a1c)],
    // Her hair is on its way home.
    flying: ({ x, y, z }) => [-1, 0, 1].map((i) => painted(new THREE.ConeGeometry(0.11, 1.05, 7).rotateX(-Math.PI / 2 + i * 0.07).translate(x + i * 0.1, y + 0.47 + i * 0.05, z - 0.62), () => 0x4a2a1c)),
  },
];
const DOG = { x: -3.1, size: 0.9 } as const;

/** The last bus stop before the end of the world, with its queue. Origin on the pavement; the road is toward +Z, and whoever is coming comes from +X. */
export function busQueue(): { geometry: THREE.BufferGeometry; eyes: OpenEye[] } {
  const parts: Part[] = [];
  const eyes: OpenEye[] = [];
  const place = (list: readonly Part[], x: number, size: number, turn = TURN): void => {
    for (const part of list) parts.push(part.scale(size, size, size).rotateY(turn).rotateX(LEAN).translate(x, 0, 0));
  };
  /** Where a point of somebody upright ends up. */
  const leaning = (p: THREE.Vector3, x: number, size: number): THREE.Vector3 => {
    p.multiplyScalar(size).applyAxisAngle(Y, TURN).applyAxisAngle(X, LEAN).x += x;
    return p;
  };
  const watch = (found: readonly OpenEye[], x: number, size: number): void => {
    for (const { at, radius } of found) eyes.push({ at: leaning(at, x, size), radius: radius * size });
  };

  for (const { x, tall, wide, coat, skin, scarf, hat, flying } of PEOPLE) {
    const body = person({ wide, coat, skin });
    place([...body.parts, ...hat(HEAD_Y)], x, tall);
    watch(body.eyes, x, tall);
    if (flying) parts.push(...flying(leaning(V(0, 1.12, 0), x, tall)));
    if (!scarf) continue;
    const neck = leaning(V(0, 1.32, 0), x, tall);
    parts.push(painted(new THREE.TorusGeometry(0.13 * tall, 0.06, 6, 12).rotateX(Math.PI / 2 + LEAN).translate(neck.x, neck.y, neck.z), () => scarf));
    for (let i = 0; i < 5; i++) parts.push(box(neck.x + 0.08, neck.y + 0.05 * Math.sin(i * 1.9), neck.z - 0.24 - i * 0.2, 0.02, 0.085, 0.115, i % 2 ? 0xfaf6ea : scarf));
  }

  // The dog as well.
  const fur = 0xf2e6cf;
  const stare = eyePair(0.73, 0.25, 0xd9c5a0, 0.62);
  place([
    egg(0, 0.36, -0.12, 0.17, 0.17, 0.32, fur), egg(0, 0.62, 0.16, 0.19, 0.17, 0.19, fur), egg(0, 0.56, 0.36, 0.09, 0.07, 0.11, fur, 8), egg(0, 0.6, 0.46, 0.04, 0.035, 0.035, DARK, 8),
    ...[-0.1, 0.1].flatMap((side) => [-0.3, 0.08].map((z) => box(side, 0.12, z, 0.035, 0.13, 0.035, 0xd9c5a0))),
    ...stare.parts,
  ], DOG.x, DOG.size);
  watch(stare.eyes, DOG.x, DOG.size);
  const ears = leaning(V(0, 0.76, 0.1), DOG.x, DOG.size);
  for (const side of [-1, 1]) parts.push(box(ears.x + side * 0.15, ears.y, ears.z - 0.2, 0.05, 0.015, 0.17, 0xa8763e));
  parts.push(rod(leaning(V(0.1, 0.75, 0.1), -2.2, 1.24), leaning(V(0, 0.5, 0.05), DOG.x, DOG.size), 0.014, 0xe2382c));

  // The stop has been standing there longest.
  const disc = (r: number, z: number, tone: number): Part => painted(new THREE.CylinderGeometry(r, r, 0.06, 20).rotateX(Math.PI / 2).translate(0, 3, z), () => tone);
  place([
    rod(V(0, -0.1, 0), V(0, 3.1, 0), 0.055, 0xd8dee2), disc(0.46, 0.04, 0xffc62e), disc(0.4, 0.06, 0x1f4f8a),
    // A bus, from the front.
    box(0, 3.03, 0.1, 0.2, 0.18, 0.015, 0xfaf6ea), box(0, 3.08, 0.12, 0.15, 0.08, 0.012, 0x1f4f8a), box(-0.13, 2.82, 0.1, 0.04, 0.05, 0.015, 0xfaf6ea), box(0.13, 2.82, 0.1, 0.04, 0.05, 0.015, 0xfaf6ea),
    box(0, 1.65, 0.07, 0.2, 0.28, 0.02, 0xfaf6ea),
  ], 2.95, 1, 0.75);
  parts.push(box(-0.1, -0.55, 0, 4.2, 0.55, 0.85, 0xc9c0b6), box(-0.1, -0.06, 0.87, 4.2, 0.062, 0.06, 0xe9e2d6));
  return { geometry: merge(parts), eyes };
}
