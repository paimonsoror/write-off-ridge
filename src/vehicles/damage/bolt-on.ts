import * as THREE from 'three';
import type { LostPartEvent } from '../../shared/contract.ts';
import type { FittedPart } from '../../mods/index.ts';
import { LooseBody } from '../effects/loose-bodies.ts';
import type { DentableMesh } from './dents.ts';

/** How far a part's foot may be above or below the top of a lid and still be standing on it, metres. */
const FOOT_ABOVE = 0.12;
const FOOT_BELOW = 0.35;

/** A modification bolted to the car. It dents with the rest, and physics says when it comes off. */
export class BoltOn {
  readonly part: FittedPart;
  readonly dent: DentableMesh;
  readonly body = new LooseBody();
  /** Torn off, or gone with the lid it stood on. */
  isGone = false;

  constructor(part: FittedPart, dent: DentableMesh) {
    this.part = part;
    this.dent = dent;
  }

  get mesh(): THREE.Mesh {
    return this.dent.mesh;
  }

  reset(): void {
    this.isGone = this.body.active = false;
    this.mesh.position.set(0, 0, 0);
    this.mesh.quaternion.identity();
  }
}

/** Wings, bottles and stacks can stand on the boot lid, and then swing and leave with it. */
export function standsOn({ position: p, halfExtents: h }: FittedPart, lid: DentableMesh): boolean {
  const foot = p.y - h.y;
  return p.z > lid.min[2] - 0.04 && p.z < lid.max[2] + 0.04 && foot > lid.max[1] - FOOT_BELOW && foot < lid.max[1] + FOOT_ABOVE;
}

/** Spin for a piece that has just come off. Depends on the event alone, so a replay throws it the same way. */
export function tearSpin(event: LostPartEvent, out: THREE.Vector3): THREE.Vector3 {
  const { partId, velocity: v, blast01 = 0 } = event;
  let seed = v.x * 3.7 + v.y * 5.3 + v.z * 1.9;
  for (let i = 0; i < partId.length; i++) seed = (seed * 31 + partId.charCodeAt(i)) % 997;
  const swing = (k: number): number => Math.sin(seed * 12.9898 + k * 78.233);
  // Forward motion rolls it end over end; the rest is chance.
  const tumble = Math.min(9, Math.hypot(v.x, v.z) * 0.3);
  return out.set(-tumble - 2 * swing(1), 3.5 * swing(2), 5 * swing(3)).multiplyScalar(1 + blast01);
}
