import * as THREE from 'three';
import type { DynamicPropSpec, PropState } from '../shared/contract.ts';
import type { PropPlan } from './course-plan.ts';
import { BARREL_HALF_HEIGHT, BARREL_RADIUS, CONE_HALF_BASE, CONE_HALF_HEIGHT, CRATE_HALF, POLE, SNOWBALL_RADIUS, SNOWMAN, SNOWMAN_HALF_HEIGHT } from './hazard-shapes.ts';
import { sceneryMaterial } from './materials.ts';
import { hash2 } from './rng.ts';

type Kind = PropPlan['kind'];
const MODELS: Readonly<Record<Kind, () => THREE.BufferGeometry>> = {
  barrel: barrelGeometry,
  cone: coneGeometry,
  crate: crateGeometry,
  snowman: snowmanGeometry,
  snowball: snowballGeometry,
  gate_pole: poleGeometry,
};
/** Drawn even when a course has none, so that every course costs the same to switch to. */
const ALWAYS: readonly Kind[] = ['barrel', 'cone', 'crate'];

/** Everything loose on the road: one instanced mesh per kind, moved by the physics engine. */
export class Props {
  readonly root = new THREE.Group();
  private readonly specs: readonly DynamicPropSpec[];
  private readonly slots = new Map<number, { mesh: THREE.InstancedMesh; index: number }>();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly material = sceneryMaterial({ name: 'prop', vertexColors: true });
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly unit = new THREE.Vector3(1, 1, 1);

  /** `plan` runs parallel to `specs` and knows what each really is. */
  constructor(specs: readonly DynamicPropSpec[], plan: readonly PropPlan[]) {
    this.specs = specs;
    for (const [kind, model] of Object.entries(MODELS) as [Kind, () => THREE.BufferGeometry][]) {
      const members = specs.filter((_, i) => plan[i]!.kind === kind);
      if (members.length === 0 && !ALWAYS.includes(kind)) continue;
      const geometry = model();
      const mesh = new THREE.InstancedMesh(geometry, this.material, Math.max(1, members.length));
      mesh.count = members.length;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      members.forEach((spec, index) => this.slots.set(spec.id, { mesh, index }));
      this.meshes.push(mesh);
      this.root.add(mesh);
    }
    this.reset();
  }

  sync(moved: readonly PropState[]): void {
    for (const state of moved) {
      const slot = this.slots.get(state.id);
      if (!slot) continue;
      this.matrix.compose(this.position.copy(state.position), this.rotation.copy(state.rotation), this.unit);
      slot.mesh.setMatrixAt(slot.index, this.matrix);
      slot.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  reset(): void {
    this.sync(this.specs);
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}

/** Paint each triangle by its centre, so colour bands must change at a ring of vertices. */
function painted(geometry: THREE.BufferGeometry, color: (p: THREE.Vector3) => number): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  const positions = flat.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const p = new THREE.Vector3();
  const center = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < positions.count; i += 3) {
    center.set(0, 0, 0);
    for (let k = 0; k < 3; k++) center.add(p.fromBufferAttribute(positions, i + k));
    c.set(color(center.divideScalar(3)));
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  flat.deleteAttribute('uv');
  return flat;
}

function barrelGeometry(): THREE.BufferGeometry {
  const r = BARREL_RADIUS;
  const h = BARREL_HALF_HEIGHT;
  // Two rolled hoops split the drum into bands.
  const profile = [
    [0, -h], [r * 0.95, -h], [r, -h + 0.03], [r * 0.95, -h + 0.06], [r * 0.95, -h * 0.4], [r, -h * 0.33], [r * 0.95, -h * 0.26],
    [r * 0.95, h * 0.26], [r, h * 0.33], [r * 0.95, h * 0.4], [r * 0.95, h - 0.06], [r, h - 0.03], [r * 0.95, h], [r * 0.88, h - 0.03], [0, h - 0.03],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return painted(new THREE.LatheGeometry(profile, 16), (p) => {
    if (Math.abs(p.y) > h - 0.035 && Math.hypot(p.x, p.z) < r * 0.8) return 0xc8501a;
    return Math.abs(p.y) < h * 0.345 ? 0xfaf6ea : 0xff6d1a;
  });
}

function coneGeometry(): THREE.BufferGeometry {
  const h = CONE_HALF_HEIGHT;
  const body = new THREE.LatheGeometry(
    [[0.19, -h + 0.06], [0.155, -h + 0.22], [0.12, -h + 0.38], [0.085, -h + 0.54], [0.06, h - 0.1], [0.04, h - 0.01], [0, h]].map(([x, y]) => new THREE.Vector2(x, y)),
    14,
  );
  const base = new THREE.BoxGeometry(CONE_HALF_BASE * 2, 0.06, CONE_HALF_BASE * 2).translate(0, -h + 0.03, 0);
  return merge([
    painted(body, (p) => ((p.y > -h + 0.22 && p.y < -h + 0.38) || p.y > h - 0.1 ? 0xfaf6ea : 0xff5a14)),
    painted(base, () => 0x24262b),
  ]);
}

function crateGeometry(): THREE.BufferGeometry {
  const e = CRATE_HALF;
  const parts: THREE.BufferGeometry[] = [painted(new THREE.BoxGeometry(e * 1.88, e * 1.88, e * 1.88), () => 0xa9743c)];
  const w = 0.055;
  const frame = (x: number, y: number, z: number, hx: number, hy: number, hz: number, tone: number): void => {
    parts.push(painted(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2).translate(x, y, z), () => tone));
  };
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    frame(a * (e - w), 0, b * (e - w), w, e, w, 0xdba760);
    frame(0, a * (e - w), b * (e - w), e, w, w, 0xe2b06a);
    frame(a * (e - w), b * (e - w), 0, w, w, e, 0xe2b06a);
  }
  for (const side of [-1, 1]) {
    const depth = 0.02;
    for (const axis of [0, 1]) {
      const brace = new THREE.BoxGeometry(e * 2.45, 0.1, depth * 2).rotateZ(Math.PI / 4).translate(0, 0, side * (e - depth));
      if (axis === 1) brace.rotateY(Math.PI / 2);
      parts.push(painted(brace, () => 0xcf9850));
    }
  }
  return merge(parts);
}

function snowmanGeometry(): THREE.BufferGeometry {
  const h = SNOWMAN_HALF_HEIGHT;
  const parts = SNOWMAN.map(([y, r]) => painted(new THREE.IcosahedronGeometry(r, 2).translate(0, y - h, 0), () => 0xffffff));
  const put = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, tone: number): void => {
    parts.push(painted(geometry.translate(x, y - h, z), () => tone));
  };
  const [, belly, head] = SNOWMAN;
  // Faces up the course, at whoever is coming.
  put(new THREE.CylinderGeometry(0.31, 0.31, 0.04, 12), 0, head[0] + 0.17, 0, 0x26305a);
  put(new THREE.CylinderGeometry(0.17, 0.19, 0.3, 12), 0, head[0] + 0.33, 0, 0x26305a);
  put(new THREE.CylinderGeometry(0.195, 0.195, 0.07, 12), 0, head[0] + 0.23, 0, 0xe2251f);
  put(new THREE.ConeGeometry(0.055, 0.34, 6).rotateX(Math.PI / 2), 0, head[0], head[1] + 0.13, 0xff7a14);
  for (const x of [-0.08, 0.08]) put(new THREE.IcosahedronGeometry(0.036, 0), x, head[0] + 0.07, head[1] - 0.02, 0x141b36);
  for (const y of [-0.1, 0.03, 0.16]) put(new THREE.IcosahedronGeometry(0.035, 0), 0, belly[0] + y, belly[1] - 0.01, 0x141b36);
  put(new THREE.TorusGeometry(0.215, 0.06, 5, 12).rotateX(Math.PI / 2), 0, 1.24, 0, 0xffc91a);
  put(new THREE.BoxGeometry(0.11, 0.34, 0.05), 0.13, 1.06, 0.29, 0xffc91a);
  for (const side of [-1, 1]) put(new THREE.CylinderGeometry(0.018, 0.03, 0.62, 5).rotateZ(side * -1.05), side * 0.52, belly[0] + 0.2, 0, 0x6b4528);
  return merge(parts);
}

/** Big, lumpy, with a dent or two where it has picked things up. */
function snowballGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(SNOWBALL_RADIUS, 3);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const k = 0.98 + 0.05 * Math.sin(x * 5 + y * 3) * Math.cos(z * 5 - y * 2);
    position.setXYZ(i, x * k, y * k, z * k);
  }
  geometry.computeVertexNormals();
  return painted(geometry, (p) => (hash2(Math.round(p.x * 4), Math.round(p.y * 4) * 31 + Math.round(p.z * 4), 5) < 0.12 ? 0xbcd2ff : 0xffffff));
}

function poleGeometry(): THREE.BufferGeometry {
  const { half, halfHeight: h } = POLE;
  const parts = [painted(new THREE.CylinderGeometry(half * 0.8, half, h * 2, 8, 6), (p) => (Math.floor((p.y + h) / (h / 3)) % 2 ? 0xf8f5ec : 0xe2251f))];
  for (const side of [1, -1]) {
    const flag = new THREE.BufferGeometry();
    flag.setAttribute('position', new THREE.Float32BufferAttribute([0, h * 0.95, 0, 0, h * 0.42, 0, side * 0, h * 0.7, 0.01, ...(side > 0 ? [0, h * 0.95, 0.02, 0, h * 0.4, 0.02, 0.62, h * 0.68, 0.02] : [0, h * 0.4, 0, 0, h * 0.95, 0, 0.62, h * 0.68, 0])], 3));
    flag.computeVertexNormals();
    parts.push(painted(flag, () => 0xe2251f));
  }
  return merge(parts);
}

function merge(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((part) => part.getAttribute(name).array as Float32Array);
    const joined = new Float32Array(arrays.reduce((sum, array) => sum + array.length, 0));
    let offset = 0;
    for (const array of arrays) {
      joined.set(array, offset);
      offset += array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(joined, 3));
  }
  for (const part of parts) part.dispose();
  return out;
}
