import * as THREE from 'three';
import type { SkySpec } from './course-spec.ts';
import { createRng } from './rng.ts';

const FACETS = 40;
/** Seas on the moon: place and size on a disc of radius 1. */
const SEAS = [[-0.32, 0.34, 0.3], [0.3, 0.42, 0.2], [0.12, -0.12, 0.26], [-0.42, -0.3, 0.17], [0.5, -0.28, 0.15], [-0.05, -0.62, 0.13]] as const;

/** One big moon and a handful of stars, for the backdrop's tinted material. */
export function nightSkyGeometry({ moon, stars }: NonNullable<SkySpec['night']>): THREE.BufferGeometry {
  const positions: number[] = [];
  const tints: number[] = [];
  const point = (azimuth: number, elevation: number): THREE.Vector3 =>
    new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));
  const disc = (center: THREE.Vector3, x: number, y: number, radius: number, facets: number, tint: readonly [number, number, number]): void => {
    const right = new THREE.Vector3(-center.z, 0, center.x).normalize();
    const up = new THREE.Vector3().crossVectors(right, center).normalize();
    const at = (a: number): THREE.Vector3 => center.clone().addScaledVector(right, x + Math.cos(a) * radius).addScaledVector(up, y + Math.sin(a) * radius);
    for (let k = 0; k < facets; k++) {
      const [p, q, r] = [center.clone().addScaledVector(right, x).addScaledVector(up, y), at((k / facets) * Math.PI * 2), at(((k + 1) / facets) * Math.PI * 2)];
      positions.push(...p.toArray(), ...q.toArray(), ...r.toArray());
      for (let n = 0; n < 3; n++) tints.push(...tint);
    }
  };
  const rng = createRng(505);
  for (let i = 0; i < stars; i++) {
    const elevation = 0.12 + 1.2 * rng.next() ** 1.3;
    const bright = 0.5 + 1.3 * rng.next() ** 3;
    disc(point(rng.range(-Math.PI, Math.PI), elevation), 0, 0, 0.0011 + 0.0012 * bright, 4, [0.95 * bright, 0.97 * bright, 1.1 * bright]);
  }
  const [azimuth, elevation, radius] = moon;
  const middle = point(azimuth, elevation);
  // A ring of haze, then the thing itself.
  disc(middle, 0, 0, radius * 1.07, FACETS, [0.62, 0.55, 0.72]);
  disc(middle, 0, 0, radius, FACETS, [1.5, 1.42, 1.22]);
  for (const [x, y, r] of SEAS) disc(middle, x * radius, y * radius, r * radius, 18, [1.22, 1.14, 1.02]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
  return geometry;
}
