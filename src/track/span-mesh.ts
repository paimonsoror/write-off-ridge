import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';

export type Rgb = readonly [number, number, number];
export type Uv = readonly [number, number];

/** sRGB hex to linear RGB, optionally scaled. */
export function rgb(hex: number, scale = 1): Rgb {
  const c = new THREE.Color(hex);
  return [c.r * scale, c.g * scale, c.b * scale];
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scaleRgb(a: Rgb, k: number): Rgb {
  return [a[0] * k, a[1] * k, a[2] * k];
}

const WHITE: Rgb = [1, 1, 1];

interface Block {
  s0: number;
  s1: number;
  start: number;
  count: number;
}

/**
 * Collects static triangles tagged with their stretch of the course. The finished geometry is
 * ordered by distance, so any visible window is one contiguous draw range and one draw call.
 */
export class SpanBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly blocks: Block[] = [];

  /** Everything added until the next call belongs to [s0, s1]. */
  span(s0: number, s1: number): void {
    this.closeBlock();
    this.blocks.push({ s0, s1, start: this.positions.length / 3, count: 0 });
  }

  private closeBlock(): void {
    const last = this.blocks[this.blocks.length - 1];
    if (last) last.count = this.positions.length / 3 - last.start;
  }

  /** Counter-clockwise triangle. Without `normals` it is flat shaded. */
  tri(a: Vec3, b: Vec3, c: Vec3, uvs: readonly [Uv, Uv, Uv], colors: readonly [Rgb, Rgb, Rgb], normals?: readonly [Vec3, Vec3, Vec3]): void {
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const uz = b.z - a.z;
    const vx = c.x - a.x;
    const vy = c.y - a.y;
    const vz = c.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-6) return;
    nx /= length;
    ny /= length;
    nz /= length;
    const corners = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const p = corners[i];
      this.positions.push(p.x, p.y, p.z);
      const n = normals?.[i];
      if (n) this.normals.push(n.x, n.y, n.z);
      else this.normals.push(nx, ny, nz);
      this.uvs.push(uvs[i][0], uvs[i][1]);
      this.colors.push(colors[i][0], colors[i][1], colors[i][2]);
    }
  }

  /** Counter-clockwise quad a-b-c-d with matching corner UVs. */
  quad(
    a: Vec3, b: Vec3, c: Vec3, d: Vec3,
    uvs: readonly [Uv, Uv, Uv, Uv],
    color: Rgb | readonly [Rgb, Rgb, Rgb, Rgb] = WHITE,
    normals?: readonly [Vec3, Vec3, Vec3, Vec3],
  ): void {
    const [ca, cb, cc, cd] = (typeof color[0] === 'number' ? [color, color, color, color] : color) as [Rgb, Rgb, Rgb, Rgb];
    this.tri(a, b, c, [uvs[0], uvs[1], uvs[2]], [ca, cb, cc], normals && [normals[0], normals[1], normals[2]]);
    this.tri(a, c, d, [uvs[0], uvs[2], uvs[3]], [ca, cc, cd], normals && [normals[0], normals[2], normals[3]]);
  }

  /** Untextured box in a local basis: centre, three half-axis vectors. */
  box(center: Vec3, hx: Vec3, hy: Vec3, hz: Vec3, color: Rgb): void {
    const at = (x: number, y: number, z: number): Vec3 => ({
      x: center.x + hx.x * x + hy.x * y + hz.x * z,
      y: center.y + hx.y * x + hy.y * y + hz.y * z,
      z: center.z + hx.z * x + hy.z * y + hz.z * z,
    });
    const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): void => this.quad(a, b, c, d, FLAT_UV, color);
    face(at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1));
    face(at(1, -1, -1), at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1));
    face(at(1, -1, 1), at(1, -1, -1), at(1, 1, -1), at(1, 1, 1));
    face(at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1), at(-1, 1, -1));
    face(at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1));
    face(at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1));
  }

  get isEmpty(): boolean {
    return this.positions.length === 0;
  }

  /** `shadowRange` > 0 splits off a nearby part that casts shadows. */
  build(material: THREE.Material, options: { shadowRange?: number; receive?: boolean } = {}): SpanMesh {
    this.closeBlock();
    const blocks = this.blocks.filter((b) => b.count > 0).sort((a, b) => a.s0 - b.s0);
    const total = this.positions.length / 3;
    const reorder = (source: readonly number[], size: number): Float32Array => {
      const out = new Float32Array(source.length);
      let write = 0;
      for (const block of blocks) {
        for (let i = block.start * size; i < (block.start + block.count) * size; i++) out[write++] = source[i];
      }
      return out;
    };
    const position = reorder(this.positions, 3);
    const normalSource = reorder(this.normals, 3);
    const colorSource = reorder(this.colors, 3);
    const normal = new Int8Array(total * 4);
    const color = new Uint16Array(total * 4);
    for (let i = 0; i < total; i++) {
      for (let k = 0; k < 3; k++) {
        normal[i * 4 + k] = Math.round(normalSource[i * 3 + k] * 127);
        color[i * 4 + k] = Math.min(65535, Math.max(0, Math.round(colorSource[i * 3 + k] * 65535)));
      }
      color[i * 4 + 3] = 65535;
    }
    // Four components each, because GPUs want vertex attributes aligned to four bytes.
    const attributes: Record<string, THREE.BufferAttribute> = {
      position: new THREE.BufferAttribute(position, 3),
      normal: new THREE.BufferAttribute(normal, 4, true),
      uv: new THREE.BufferAttribute(reorder(this.uvs, 2), 2),
      color: new THREE.BufferAttribute(color, 4, true),
    };
    let offset = 0;
    const index = blocks.map((b) => {
      const entry = { s0: b.s0, s1: b.s1, start: offset };
      offset += b.count;
      return entry;
    });
    return new SpanMesh(attributes, index, total, material, options.shadowRange ?? 0, options.receive ?? true);
  }
}

const FLAT_UV: readonly [Uv, Uv, Uv, Uv] = [[0, 0], [1, 0], [1, 1], [0, 1]];

export class SpanMesh {
  readonly root = new THREE.Group();
  private readonly near: THREE.Mesh | null;
  private readonly far: THREE.Mesh;
  private readonly blocks: readonly { s0: number; s1: number; start: number }[];
  private readonly total: number;
  private readonly shadowRange: number;

  constructor(
    attributes: Record<string, THREE.BufferAttribute>,
    blocks: readonly { s0: number; s1: number; start: number }[],
    total: number,
    material: THREE.Material,
    shadowRange: number,
    receive: boolean,
  ) {
    this.blocks = blocks;
    this.total = total;
    this.shadowRange = shadowRange;
    // Both halves share one set of GPU buffers and differ only in draw range.
    const make = (cast: boolean): THREE.Mesh => {
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      this.root.add(mesh);
      return mesh;
    };
    this.near = shadowRange > 0 ? make(true) : null;
    this.far = make(false);
  }

  private offsetAt(s: number): number {
    // First block that ends past `s`.
    for (const block of this.blocks) if (block.s1 >= s) return block.start;
    return this.total;
  }

  private offsetAfter(s: number): number {
    let lo = 0;
    let hi = this.blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.blocks[mid].s0 <= s) lo = mid + 1;
      else hi = mid;
    }
    return lo < this.blocks.length ? this.blocks[lo].start : this.total;
  }

  setWindow(from: number, focus: number, to: number): void {
    const start = this.offsetAt(from);
    const end = Math.max(start, this.offsetAfter(to));
    const split = this.near ? Math.min(end, Math.max(start, this.offsetAfter(focus + this.shadowRange))) : start;
    if (this.near) setRange(this.near, start, split);
    setRange(this.far, split, end);
  }

  dispose(): void {
    this.near?.geometry.dispose();
    this.far.geometry.dispose();
  }
}

function setRange(mesh: THREE.Mesh, start: number, end: number): void {
  mesh.geometry.setDrawRange(start, end - start);
  mesh.visible = end > start;
}

export interface InstanceItem {
  s: number;
  matrix: THREE.Matrix4;
  color?: Rgb;
}

/** Instances sorted along the course; only those inside the window are uploaded and drawn. */
export class InstanceField {
  readonly mesh: THREE.InstancedMesh;
  private readonly stations: Float32Array;
  private readonly matrices: Float32Array;
  private readonly tints: Float32Array | null;
  private first = -1;
  private last = -1;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, items: readonly InstanceItem[], options: { cast?: boolean; receive?: boolean } = {}) {
    const sorted = [...items].sort((a, b) => a.s - b.s);
    this.mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, sorted.length));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = options.cast ?? false;
    this.mesh.receiveShadow = options.receive ?? false;
    this.mesh.matrixAutoUpdate = false;
    this.stations = Float32Array.from(sorted, (item) => item.s);
    this.matrices = new Float32Array(sorted.length * 16);
    sorted.forEach((item, i) => item.matrix.toArray(this.matrices, i * 16));
    this.tints = sorted.some((item) => item.color) ? new Float32Array(sorted.length * 3) : null;
    if (this.tints) {
      sorted.forEach((item, i) => this.tints?.set(item.color ?? WHITE, i * 3));
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.tints.length), 3);
    }
    this.mesh.count = 0;
  }

  private lowerBound(s: number): number {
    let lo = 0;
    let hi = this.stations.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.stations[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  setWindow(from: number, to: number): void {
    const first = this.lowerBound(from);
    const last = Math.max(first, this.lowerBound(to));
    if (first === this.first && last === this.last) return;
    this.first = first;
    this.last = last;
    this.mesh.count = last - first;
    this.mesh.visible = last > first;
    (this.mesh.instanceMatrix.array as Float32Array).set(this.matrices.subarray(first * 16, last * 16));
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.tints && this.mesh.instanceColor) {
      (this.mesh.instanceColor.array as Float32Array).set(this.tints.subarray(first * 3, last * 3));
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
