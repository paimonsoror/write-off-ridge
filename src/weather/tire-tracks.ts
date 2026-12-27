import * as THREE from 'three';
import type { SurfaceKind, Vec3, VehicleState } from '../shared/contract.ts';
import { sceneryMaterial } from '../track/materials.ts';

const SEGMENTS = 640;
/** Metres between the cross-cuts of a track, and the longest hop still drawn as one piece. */
const STEP = 0.45;
const LONGEST = 3;
const HALF_WIDTH = 0.13;
const LIFT = 0.024;
const SOFT: ReadonlySet<SurfaceKind> = new Set(['asphalt', 'grass', 'bump']);

/** What the tires press into the snow: a ring of quads per wheel, oldest replaced first. One draw call. */
export class TireTracks {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.Material;
  private readonly position: THREE.BufferAttribute;
  /** Last cross-cut of each wheel: left x y z, right x y z. */
  private readonly edges = new Float64Array(4 * 6);
  private readonly lastX = new Float64Array(4).fill(NaN);
  private readonly lastZ = new Float64Array(4);
  private next = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(SEGMENTS * 12), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    const normals = new Float32Array(SEGMENTS * 12).map((_, i) => (i % 3 === 1 ? 1 : 0));
    const index = new Uint16Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.material = sceneryMaterial({ name: 'tire-tracks', color: 0x4a5272, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -5 });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
  }

  update({ wheels, linearVelocity: v }: VehicleState): void {
    const speed = Math.hypot(v.x, v.z);
    for (let i = 0; i < 4; i++) {
      const wheel = wheels[i]!;
      if (!wheel.isGrounded || wheel.isDetached || !SOFT.has(wheel.surface) || speed < 0.4) {
        this.lastX[i] = NaN;
        continue;
      }
      const p = wheel.contactPoint;
      const hop = Math.hypot(p.x - this.lastX[i]!, p.z - this.lastZ[i]!);
      if (hop < STEP) continue;
      // Sideways, a tire leaves a scrape as broad as the slide.
      const half = HALF_WIDTH * (1 + Math.min(1.4, wheel.slip));
      this.cut(i, p, (-v.z / speed) * half, (v.x / speed) * half, hop < LONGEST);
    }
  }

  private cut(wheel: number, p: Vec3, sideX: number, sideZ: number, isJoined: boolean): void {
    const { edges } = this;
    const o = wheel * 6;
    const y = p.y + LIFT;
    if (isJoined) {
      const out = this.position.array as Float32Array;
      const at = this.next * 12;
      for (let k = 0; k < 6; k++) out[at + k] = edges[o + k]!;
      out[at + 6] = p.x + sideX; out[at + 7] = y; out[at + 8] = p.z + sideZ;
      out[at + 9] = p.x - sideX; out[at + 10] = y; out[at + 11] = p.z - sideZ;
      this.position.needsUpdate = true;
      this.next = (this.next + 1) % SEGMENTS;
    }
    edges[o] = p.x - sideX; edges[o + 1] = y; edges[o + 2] = p.z - sideZ;
    edges[o + 3] = p.x + sideX; edges[o + 4] = y; edges[o + 5] = p.z + sideZ;
    this.lastX[wheel] = p.x;
    this.lastZ[wheel] = p.z;
  }

  reset(): void {
    this.lastX.fill(NaN);
    (this.position.array as Float32Array).fill(0);
    this.position.needsUpdate = true;
    this.next = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
