import * as THREE from 'three';
import type { V3 } from '../mesh/geo.ts';
import type { PartData } from '../mesh/part-builder.ts';
import { LooseBody } from './loose-bodies.ts';

/** One thing carried, and what keeps it in. */
export interface Stowed {
  /** Panel or fixture that has to open first. */
  gate: string;
  at: V3;
  turn: number;
  /** Which way it leaves. */
  out: V3;
  size?: V3;
}

/** Things on board that fall out, all of one kind. */
export interface LoadDef {
  mesh: PartData;
  half: V3;
  bounce: number;
  items: readonly Stowed[];
}

/** How far a gate has opened: things drop out one by one while it swings, and in a rush once it is gone. */
export type Gate = 'shut' | 'ajar' | 'gone';

/** Where the vehicle is and how it moves, world space. */
export interface Carrier {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
}

const RUSH_SECONDS = 0.09;
const DRIP_SECONDS = 0.4;

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const size = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);
const q1 = new THREE.Quaternion();
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

/** Speed of the point `at` of a moving, turning vehicle. */
export function speedAt(c: Carrier, at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return out.subVectors(at, c.position).cross(c.spin).negate().add(c.velocity);
}

export class Load {
  readonly mesh: THREE.InstancedMesh;
  private readonly def: LoadDef;
  private readonly bodies: LooseBody[];
  private readonly isOut: boolean[];
  private timer = 0;

  /** `mesh` has an instance per item and sits in world space. */
  constructor(def: LoadDef, mesh: THREE.InstancedMesh) {
    this.def = def;
    this.mesh = mesh;
    mesh.visible = false;
    this.isOut = def.items.map(() => false);
    this.bodies = def.items.map((item) => {
      const b = new LooseBody();
      const [x, y, z] = item.size ?? [1, 1, 1];
      b.half.set(def.half[0] * x, def.half[1] * y, def.half[2] * z);
      b.bounce = def.bounce;
      return b;
    });
  }

  /** Lost before anybody was looking. */
  forget(gate: string): void {
    this.def.items.forEach((item, i) => {
      if (item.gate === gate) this.isOut[i] = true;
    });
  }

  update(dt: number, carrier: Carrier, gateOf: (gate: string) => Gate, copyGround: (b: LooseBody) => void, step: (mesh: THREE.InstancedMesh, bodies: LooseBody[], dt: number) => void): void {
    const { items } = this.def;
    this.timer -= dt;
    for (let i = 0; i < items.length; i++) {
      if (this.isOut[i]) continue;
      const gate = gateOf(items[i]!.gate);
      if (gate === 'shut') continue;
      this.mesh.visible = true;
      if (this.timer > 0) break;
      if (gate === 'ajar' && carrier.velocity.lengthSq() < 4) continue;
      this.isOut[i] = true;
      this.throwOut(items[i]!, this.bodies[i]!, carrier);
      copyGround(this.bodies[i]!);
      this.timer = gate === 'gone' ? RUSH_SECONDS : DRIP_SECONDS;
    }
    if (!this.mesh.visible) return;
    step(this.mesh, this.bodies, dt);
    m2.compose(carrier.position, carrier.rotation, one);
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const b = this.bodies[i]!;
      if (item.size) size.set(...item.size);
      else size.copy(one);
      if (!this.isOut[i]) this.mesh.setMatrixAt(i, m1.compose(v1.set(...item.at), q1.setFromAxisAngle(Y, item.turn), size).premultiply(m2));
      else if (!b.active) this.mesh.setMatrixAt(i, ZERO);
      else if (item.size) this.mesh.setMatrixAt(i, m1.compose(b.position, b.rotation, size));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private throwOut(item: Stowed, b: LooseBody, carrier: Carrier): void {
    b.position.set(...item.at).applyQuaternion(carrier.rotation).add(carrier.position);
    b.rotation.copy(carrier.rotation).multiply(q1.setFromAxisAngle(Y, item.turn));
    speedAt(carrier, b.position, b.velocity).multiplyScalar(0.88);
    v2.set(...item.out).applyQuaternion(carrier.rotation);
    b.velocity.addScaledVector(v2, 2.5 + Math.random() * 3.5);
    b.spin.set(rand(8), rand(8), rand(8));
    b.launch();
  }

  reset(): void {
    this.timer = 0;
    this.isOut.fill(false);
    for (const b of this.bodies) b.active = false;
    this.mesh.visible = false;
  }
}
