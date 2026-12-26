import * as THREE from 'three';
import type { DynamicPropSpec, PropState, TrackLayout, Vec3 } from '../shared/contract.ts';
import type { TrackView } from '../shared/view-contract.ts';
import { sceneryMaterial } from './materials.ts';
import { Foliage } from './foliage.ts';
import { buildHazardMeshes } from './hazard-mesh.ts';
import { BARREL_HALF_HEIGHT, BARREL_RADIUS, CONE_HALF_BASE, CONE_HALF_HEIGHT, CRATE_HALF } from './hazard-shapes.ts';
import type { CourseLayout } from './layout.ts';
import { buildLandmarks } from './landmarks.ts';
import { buildSignage } from './signage.ts';
import { HAZE_COLOR, SUN_DIRECTION, Sky } from './sky.ts';
import type { InstanceField, SpanMesh } from './span-mesh.ts';
import { buildTerrainMeshes } from './terrain-mesh.ts';

/** Metres of course kept drawable behind and ahead of the car. */
const WINDOW_BACK_M = 90;
const WINDOW_AHEAD_M = 1900;
/** Re-cut the draw windows after this much travel. */
const WINDOW_STEP_M = 8;

/** Shadow box in light space: wide enough for the road, long enough for what's coming. */
const SHADOW = { halfWidth: 42, behind: 34, ahead: 104, mapWidth: 1024, mapHeight: 2048, distance: 130 } as const;

export function createTrackView(layout: TrackLayout, renderer: THREE.WebGLRenderer): TrackView {
  const { course } = layout as CourseLayout;
  if (!course) throw new Error('createTrackView needs a layout made by createTrackLayout');

  const root = new THREE.Group();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const { sea } = course.flank;
  const sky = new Sky(renderer, sea);
  const terrain = buildTerrainMeshes(course, anisotropy);
  const hazards = buildHazardMeshes(course, anisotropy);
  const signage = buildSignage(course, anisotropy);
  const landmarks = buildLandmarks(course, sea, terrain.rock);
  const foliage = new Foliage(course, terrain.trees);
  const props = new Props(layout.props);
  const sun = new Sun();

  const spans: SpanMesh[] = [...terrain.spans, ...hazards.spans, ...signage.spans, ...landmarks.spans];
  const fields: InstanceField[] = hazards.fields;
  root.add(sky.root, terrain.flank.root, landmarks.group, foliage.root, props.root, sun.root);
  for (const span of spans) root.add(span.root);
  for (const field of fields) root.add(field.mesh);

  let windowAt = NaN;
  const setWindow = (distance: number): void => {
    windowAt = distance;
    const from = distance - WINDOW_BACK_M;
    const to = distance + WINDOW_AHEAD_M;
    for (const span of spans) span.setWindow(from, distance, to);
    for (const field of fields) field.setWindow(from, to);
    foliage.setWindow(from, distance, to);
  };

  const start = layout.spawn.position;
  setWindow(0);
  sun.follow(start, layout.frameAt(0).tangent);
  sky.update(0, start);

  return {
    root,
    environment: sky.environment,
    fog: { color: HAZE_COLOR, near: 160, far: 2300 },
    update(dtSeconds, focus, distanceMeters) {
      if (!(Math.abs(distanceMeters - windowAt) < WINDOW_STEP_M)) setWindow(distanceMeters);
      sun.follow(focus, layout.frameAt(distanceMeters).tangent);
      sky.update(dtSeconds, focus);
      foliage.update(dtSeconds);
      landmarks.update(dtSeconds);
    },
    syncProps: (moved) => props.sync(moved),
    resetProps: () => props.reset(),
    dispose() {
      sky.dispose();
      terrain.dispose();
      hazards.dispose();
      signage.dispose();
      landmarks.dispose();
      foliage.dispose();
      props.dispose();
      sun.dispose();
      for (const span of spans) span.dispose();
      for (const field of fields) field.dispose();
      root.removeFromParent();
      root.clear();
    },
  };
}

class Sun {
  readonly root = new THREE.Group();
  private readonly light = new THREE.DirectionalLight(0xfff3df, 3.9);
  private readonly fill = new THREE.HemisphereLight(0xdcebfb, 0xc7a578, 1.7);
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly center = new THREE.Vector3();

  constructor() {
    const { light } = this;
    light.castShadow = true;
    light.shadow.mapSize.set(SHADOW.mapWidth, SHADOW.mapHeight);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.035;
    const camera = light.shadow.camera;
    camera.left = -SHADOW.halfWidth;
    camera.right = SHADOW.halfWidth;
    const halfLength = (SHADOW.behind + SHADOW.ahead) / 2;
    camera.bottom = -halfLength;
    camera.top = halfLength;
    camera.near = 1;
    camera.far = SHADOW.distance * 2;
    // Long axis of the map lies along the course, which never turns far from -Z.
    camera.up.set(0, 0, -1);
    camera.updateProjectionMatrix();
    this.right.crossVectors(camera.up, SUN_DIRECTION).normalize();
    this.up.crossVectors(SUN_DIRECTION, this.right).normalize();
    this.root.add(light, light.target, this.fill);
  }

  /** Centre the shadow box ahead of the car, moving only in whole texels so edges don't crawl. */
  follow(focus: Vec3, tangent: Vec3): void {
    const { center, light } = this;
    const lead = (SHADOW.ahead - SHADOW.behind) / 2;
    center.set(focus.x + tangent.x * lead, focus.y + tangent.y * lead, focus.z + tangent.z * lead);
    const texelX = (SHADOW.halfWidth * 2) / SHADOW.mapWidth;
    const texelY = (SHADOW.behind + SHADOW.ahead) / SHADOW.mapHeight;
    const x = center.dot(this.right);
    const y = center.dot(this.up);
    center.addScaledVector(this.right, Math.round(x / texelX) * texelX - x);
    center.addScaledVector(this.up, Math.round(y / texelY) * texelY - y);
    light.target.position.copy(center);
    light.position.copy(center).addScaledVector(SUN_DIRECTION, SHADOW.distance);
    light.target.updateMatrixWorld();
    light.updateMatrixWorld();
  }

  dispose(): void {
    this.light.dispose();
    this.fill.dispose();
  }
}

/** Barrels, cones and crates: one instanced mesh per kind, moved by the physics engine. */
class Props {
  readonly root = new THREE.Group();
  private readonly specs: readonly DynamicPropSpec[];
  private readonly slots = new Map<number, { mesh: THREE.InstancedMesh; index: number }>();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly material = sceneryMaterial({ vertexColors: true });
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly unit = new THREE.Vector3(1, 1, 1);

  constructor(specs: readonly DynamicPropSpec[]) {
    this.specs = specs;
    for (const [kind, geometry] of [['barrel', barrelGeometry()], ['cone', coneGeometry()], ['crate', crateGeometry()]] as const) {
      const members = specs.filter((spec) => spec.kind === kind);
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
