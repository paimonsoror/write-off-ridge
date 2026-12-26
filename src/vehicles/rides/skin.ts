import * as THREE from 'three';
import type { V3 } from '../mesh/geo.ts';
import type { PartData } from '../mesh/part-builder.ts';

/** Which two bones a point follows, and how far it leans to the second. */
export type Weigh = (p: V3) => readonly [first: number, second: number, share: number];

export interface SkinPart {
  data: PartData;
  /** A bone for the whole part, or a rule per vertex where it bends. */
  bone: number | Weigh;
}

export interface SkinData {
  data: PartData;
  bones: Uint8Array;
  weights: Float32Array;
}

/** Joins parts into one mesh, so a whole machine is a single draw call however many pieces move. */
export function joinParts(parts: readonly SkinPart[]): SkinData {
  const vertices = parts.reduce((n, p) => n + p.data.position.length / 3, 0);
  const indices = parts.reduce((n, p) => n + p.data.index.length, 0);
  const data: PartData = {
    position: new Float32Array(vertices * 3),
    normal: new Float32Array(vertices * 3),
    color: new Float32Array(vertices * 3),
    surf: new Float32Array(vertices * 4),
    uv: new Float32Array(vertices * 2),
    index: new Uint32Array(indices),
    shadowCount: 0,
    pipesFrom: indices,
    coreCount: indices,
    normalGroup: new Uint32Array(vertices),
    groupCount: 0,
  };
  const bones = new Uint8Array(vertices * 4);
  const weights = new Float32Array(vertices * 4);
  const firsts: number[] = [];
  let at = 0;
  for (const { data: d, bone } of parts) {
    firsts.push(at);
    data.position.set(d.position, at * 3);
    data.normal.set(d.normal, at * 3);
    data.color.set(d.color, at * 3);
    data.surf.set(d.surf, at * 4);
    data.uv.set(d.uv, at * 2);
    const count = d.position.length / 3;
    for (let i = 0; i < count; i++) {
      data.normalGroup[at + i] = d.normalGroup[i]! + data.groupCount;
      const [a, b, share] = typeof bone === 'number' ? [bone, bone, 0] : bone([d.position[i * 3]!, d.position[i * 3 + 1]!, d.position[i * 3 + 2]!]);
      bones[(at + i) * 4] = a;
      bones[(at + i) * 4 + 1] = b;
      weights[(at + i) * 4] = 1 - share;
      weights[(at + i) * 4 + 1] = share;
    }
    data.groupCount += d.groupCount;
    at += count;
  }
  // Shadow casters first, as in every part, so the shadow map can stop early.
  let next = 0;
  for (const isCaster of [true, false]) {
    parts.forEach(({ data: d }, k) => {
      const [from, to] = isCaster ? [0, d.shadowCount] : [d.shadowCount, d.index.length];
      for (let i = from; i < to; i++) data.index[next++] = d.index[i]! + firsts[k]!;
    });
    if (isCaster) data.shadowCount = next;
  }
  return { data, bones, weights };
}

/** Geometry for the shared body material. `isLive` gives it its own buffers to dent. */
export function skinGeometry({ data, bones, weights }: SkinData, isLive: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const live = (a: Float32Array): THREE.BufferAttribute => {
    const b = new THREE.BufferAttribute(isLive ? a.slice() : a, 3);
    if (isLive) b.setUsage(THREE.DynamicDrawUsage);
    return b;
  };
  g.setAttribute('position', live(data.position));
  g.setAttribute('normal', live(data.normal));
  g.setAttribute('color', new THREE.BufferAttribute(data.color, 3));
  g.setAttribute('aSurf', new THREE.BufferAttribute(data.surf, 4));
  g.setAttribute('aRest', new THREE.BufferAttribute(data.position, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(data.uv, 2));
  const wear = new THREE.BufferAttribute(new Float32Array(data.position.length / 3), 1);
  if (isLive) wear.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aWear', wear);
  g.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  g.setIndex(new THREE.BufferAttribute(data.index, 1));
  return g;
}

/**
 * Bones as plain matrices, each taking a vertex from where it was modelled to where it is now, in
 * the mesh's own space. three's bone objects would need a scene graph walk to say the same.
 */
export class Palette extends THREE.Skeleton {
  readonly matrices: THREE.Matrix4[];

  constructor(count: number) {
    super(
      Array.from({ length: count }, () => new THREE.Bone()),
      Array.from({ length: count }, () => new THREE.Matrix4()),
    );
    this.matrices = Array.from({ length: count }, () => new THREE.Matrix4());
    this.computeBoneTexture();
  }

  /** Called by the renderer, once a frame. */
  override update(): void {
    this.matrices.forEach((m, i) => m.toArray(this.boneMatrices!, i * 16));
    this.boneTexture!.needsUpdate = true;
  }
}

export function skinnedMesh(geometry: THREE.BufferGeometry, material: THREE.Material, palette: Palette, shadowCount: number): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(palette, new THREE.Matrix4());
  // Loose pieces can be a long way from the rest.
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.onBeforeShadow = () => {
    geometry.drawRange.count = shadowCount;
  };
  mesh.onAfterShadow = () => {
    geometry.drawRange.count = Infinity;
  };
  return mesh;
}
