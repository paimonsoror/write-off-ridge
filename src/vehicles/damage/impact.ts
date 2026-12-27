import type * as THREE from 'three';
import type { DamageZone, Vec3 } from '../../shared/contract.ts';
import type { Dent } from './dents.ts';

/** Which way each zone caves in, for contacts whose normal is ambiguous. */
const INWARD: Record<DamageZone, readonly [number, number, number]> = {
  front: [0, 0, 1],
  rear: [0, 0, -1],
  left: [1, 0, 0],
  right: [-1, 0, 0],
  roof: [0, -1, 0],
  wheels: [0, 1, 0],
};

/** Which way metal moves when hit at a point: square to the box near it, eased toward the zone's own way in. */
export function pushFrom({ x, y, z }: Vec3, p: Vec3, zone: DamageZone, bias: number, out: THREE.Vector3): void {
  const face = (v: number, half: number): number => -Math.sign(v) * Math.min(1.1, Math.abs(v) / half) ** 6;
  const inward = INWARD[zone];
  out.set(face(p.x, x) + inward[0] * bias, face(p.y, y) + inward[1] * bias, face(p.z, z) + inward[2] * bias);
  if (out.lengthSq() < 1e-4) out.set(...inward);
  out.normalize();
}

/** The dent that this many points of damage leave. `bite` is how much of the blow went into the metal. */
export function dentFor(point: Vec3, push: Vec3, points: number, severity: number, bite: number, seed: number): Dent {
  return {
    point: { x: point.x, y: point.y, z: point.z },
    push: { x: push.x, y: push.y, z: push.z },
    depth: (0.5 * (1 - Math.exp(-points / 20)) + 0.012 * severity) * bite,
    radius: 0.3 + 0.95 * (1 - Math.exp(-points / 18)) + 0.12 * severity,
    wear: (0.3 + 0.62 * (1 - Math.exp(-points / 10))) * (bite < 0.4 ? 0.6 : 1),
    seed,
  };
}
