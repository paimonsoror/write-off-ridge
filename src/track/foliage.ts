import * as THREE from 'three';
import type { CoursePlan } from './course-plan.ts';
import { RAIL_LATERAL } from './course-plan.ts';
import type { PlantSpec } from './course-spec.ts';
import { sceneryMaterial } from './materials.ts';
import { cactusGeometry } from './models/cactus.ts';
import type { Course } from './layout.ts';
import { createRng, hash2, noise1 } from './rng.ts';
import type { Rng } from './rng.ts';
import { InstanceField, mixRgb, rgb, scaleRgb } from './span-mesh.ts';
import type { InstanceItem, Rgb } from './span-mesh.ts';
import {
  CLIFF_LAYERS,
  COLUMN_COUNT,
  COL_CLIFF_BASE,
  COL_LEDGE_MID,
  COL_SLOPE,
  COL_VERGE_TOP,
} from './terrain-grid.ts';
import type { TerrainGrid } from './terrain-grid.ts';

/** Loose triangle soup with per-vertex colour, for the small instanced models. */
class ModelBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];

  /**
   * `lift` 0..1 bends the normal toward straight up, which softens foliage lighting. Those
   * triangles are also wound to face up, so double-sided shading is bright on top, dark below.
   */
  tri(points: readonly THREE.Vector3[], colors: readonly Rgb[], lift = 0): void {
    const [a, b, c] = points;
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    if (lift > 0) {
      if (n.y < 0) {
        this.tri([a, c, b], [colors[0], colors[2], colors[1]], lift);
        return;
      }
      n.multiplyScalar(1 - lift).add(new THREE.Vector3(0, lift, 0)).normalize();
    }
    points.forEach((p, i) => {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      this.colors.push(...colors[i]);
    });
  }

  /** A triangle to be seen from both sides. */
  blade([a, b, c]: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3], [ca, cb, cc]: readonly [Rgb, Rgb, Rgb]): void {
    this.tri([a, b, c], [ca, cb, cc]);
    this.tri([a, c, b], [ca, cc, cb]);
  }

  /**
   * Lumpy balls of leaves with soft shading: normals run smoothly over each, colours from underneath
   * to the top. Whatever would be buried in the next ball is left out.
   */
  puffs(balls: readonly { center: THREE.Vector3; size: THREE.Vector3; key: number }[], under: Rgb, top: Rgb, detail: number): void {
    const source = (detail > 0 ? new THREE.IcosahedronGeometry(1, detail) : new THREE.SphereGeometry(1, 6, 4).toNonIndexed()).getAttribute('position');
    const q = new THREE.Vector3();
    for (const ball of balls) {
      const { center, size, key } = ball;
      for (let i = 0; i < source.count; i += 3) {
        const corners = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(source, i + k));
        const points = corners.map((p) => p.clone().multiplyScalar(1 + 0.13 * Math.sin(p.x * 5 + key) * Math.cos(p.z * 6 + p.y * 4 + key)).multiply(size).add(center));
        // A ball's dents go no deeper than this.
        if (balls.some((other) => other !== ball && points.every((p) => q.copy(p).sub(other.center).divide(other.size).length() < 0.86))) continue;
        corners.forEach((p, k) => {
          const n = new THREE.Vector3(p.x / size.x, p.y / size.y + 0.25 / size.y, p.z / size.z).normalize();
          this.positions.push(points[k].x, points[k].y, points[k].z);
          this.normals.push(n.x, n.y, n.z);
          this.colors.push(...mixRgb(under, top, Math.min(1, Math.max(0, 0.5 + 0.62 * p.y + 0.12 * Math.sin(p.x * 9 + p.z * 7 + key)))));
        });
      }
    }
  }

  /** A round limb between two points, thinner at the far end. */
  limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, sides: number, color: Rgb): void {
    const at = (p: THREE.Vector3, r: number, k: number): THREE.Vector3 => new THREE.Vector3(p.x + Math.cos((k / sides) * Math.PI * 2) * r, p.y, p.z - Math.sin((k / sides) * Math.PI * 2) * r);
    for (let k = 0; k < sides; k++) this.quad(at(from, r0, k), at(from, r0, k + 1), at(to, r1, k + 1), at(to, r1, k), color);
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: Rgb, top: Rgb = color): void {
    this.tri([a, b, c], [color, color, top]);
    this.tri([a, c, d], [color, top, top]);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    return geometry;
  }
}

const PALM_HEIGHT = 8.5;
const PALM_BEND = 1.15;

function palmGeometry(detail: 'near' | 'far'): THREE.BufferGeometry {
  const model = new ModelBuilder();
  const rng = createRng(detail === 'near' ? 31 : 32);
  const isNear = detail === 'near';
  const rings = isNear ? 9 : 3;
  const sides = isNear ? 7 : 4;
  const bark = rgb(0xa8845c);
  const barkDark = rgb(0x6f5138);
  const ring = (i: number): { center: THREE.Vector3; radius: number } => {
    const t = i / rings;
    return { center: new THREE.Vector3(PALM_BEND * t * t, PALM_HEIGHT * t, 0), radius: 0.24 - 0.11 * t + (i === 0 ? 0.08 : 0) };
  };
  for (let i = 0; i < rings; i++) {
    const lower = ring(i);
    const upper = ring(i + 1);
    for (let k = 0; k < sides; k++) {
      const at = (r: { center: THREE.Vector3; radius: number }, q: number, flare: number): THREE.Vector3 => {
        const a = (q / sides) * Math.PI * 2;
        return new THREE.Vector3(r.center.x + Math.cos(a) * r.radius * flare, r.center.y, r.center.z - Math.sin(a) * r.radius * flare);
      };
      // Each ring flares at its top: the stacked look of palm bark.
      model.quad(at(lower, k, 0.88), at(lower, k + 1, 0.88), at(upper, k + 1, 1.14), at(upper, k, 1.14), barkDark, bark);
    }
  }
  const crown = new THREE.Vector3(PALM_BEND, PALM_HEIGHT, 0);
  const leafDark = rgb(0x1f7a2e);
  const leafBright = rgb(0x7ccf3a);
  const leafDry = rgb(0xc2a14a);
  const fronds = isNear ? 15 : 8;
  const segments = isNear ? 8 : 4;
  for (let f = 0; f < fronds; f++) {
    const isDry = isNear && f >= fronds - 2;
    const azimuth = f * 2.399 + rng.range(-0.2, 0.2);
    const rise = isDry ? -0.5 : 0.95 - 0.09 * (f % 9) + rng.range(-0.1, 0.1);
    const length = isDry ? 2.3 : rng.range(3.4, 4.3);
    const forward = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
    const side = new THREE.Vector3(-Math.sin(azimuth), 0, Math.cos(azimuth));
    const rib = (u: number): THREE.Vector3 =>
      crown.clone().addScaledVector(forward, length * u * (1 - 0.18 * u)).add(new THREE.Vector3(0, length * (rise * u - 1.15 * u * u * (0.7 + rise * 0.35)), 0));
    for (let i = 0; i < segments; i++) {
      const u0 = i / segments;
      const u1 = (i + 1) / segments;
      const p0 = rib(u0);
      const p1 = rib(u1);
      const middle = (u0 + u1) / 2;
      const width = (isNear ? 0.98 : 1.1) * Math.sin(Math.PI * (0.12 + 0.86 * middle)) ** 0.7;
      const base = isDry ? scaleRgb(leafDry, 0.7) : mixRgb(leafDark, leafBright, middle * 0.35);
      const tip = isDry ? leafDry : mixRgb(leafDark, leafBright, 0.45 + 0.5 * middle);
      for (const hand of [-1, 1]) {
        const end = p0.clone().lerp(p1, 0.5).addScaledVector(side, hand * width).addScaledVector(forward, 0.42 * width);
        end.y -= 0.42 * width;
        model.tri(hand > 0 ? [p0, p1, end] : [p1, p0, end], [base, base, tip], 0.55);
      }
    }
  }
  if (isNear) {
    const nut = rgb(0x7a4a22);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7;
      const c = crown.clone().add(new THREE.Vector3(Math.cos(a) * 0.24, -0.2, Math.sin(a) * 0.24));
      const points = [[0.15, 0, 0], [0, 0, 0.15], [-0.15, 0, 0], [0, 0, -0.15]].map(([x, y, z]) => c.clone().add(new THREE.Vector3(x, y, z)));
      const top = c.clone().add(new THREE.Vector3(0, 0.15, 0));
      const bottom = c.clone().add(new THREE.Vector3(0, -0.17, 0));
      for (let k = 0; k < 4; k++) {
        model.tri([points[k], points[(k + 1) % 4], top], [nut, nut, nut]);
        model.tri([points[(k + 1) % 4], points[k], bottom], [nut, nut, nut]);
      }
    }
  }
  return model.build();
}

/**
 * A fir, under fresh snow unless it has colours of its own: skirts of needles with ragged hems, white wherever the sky can see.
 * As tall as a palm when it stands by the road; `wood` is the small one the mountainside is full of.
 */
function pineGeometry(detail: 'near' | 'far' | 'wood' | 'farWood', crown?: PlantSpec['crown']): THREE.BufferGeometry {
  const model = new ModelBuilder();
  const isWood = detail === 'wood' || detail === 'farWood';
  const [tiers, points] = detail === 'near' ? [6, 9] : detail === 'far' ? [4, 6] : detail === 'wood' ? [3, 4] : [3, 3];
  const height = isWood ? 2.3 : PALM_HEIGHT;
  const width = isWood ? 0.72 : 2;
  const bark = rgb(0x5e3f2c);
  const needle = crown ? mixRgb(rgb(crown[0]), rgb(crown[1]), 0.35) : rgb(0x1f6f5c);
  const under = rgb(crown?.[0] ?? 0x123f46);
  const snow = rgb(crown?.[1] ?? 0xffffff);
  if (!isWood) {
    for (let k = 0; k < 5; k++) {
      const at = (n: number, y: number, r: number): THREE.Vector3 => new THREE.Vector3(Math.cos(n * 1.257) * r, y, -Math.sin(n * 1.257) * r);
      model.quad(at(k, -0.3, 0.26), at(k + 1, -0.3, 0.26), at(k + 1, 2.4, 0.2), at(k, 2.4, 0.2), bark);
    }
  }
  const first = isWood ? 0.02 : 0.15;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const [hem, top] = [height * (first + (1 - first) * t), height * Math.min(1, first + (1 - first) * (t + 1.75 / tiers))];
    const reach = width * (1 - t) ** 0.85 + width * 0.08;
    const peak = new THREE.Vector3(0, top, 0);
    const middle = new THREE.Vector3(0, hem + (top - hem) * 0.16, 0);
    const rim = (n: number, k: number): THREE.Vector3 => {
      const isTip = n % 2 === 0;
      const a = ((n % (points * 2)) / (points * 2)) * Math.PI * 2 + i * 0.7;
      const r = reach * k * (isTip ? 1 : 0.68) * (0.9 + 0.2 * hash2(n % (points * 2), i, 45));
      const drop = (top - hem) * (1 - k) + (isTip ? -0.05 : 0.08) * height * 0.4 * k;
      return new THREE.Vector3(Math.cos(a) * r, hem + drop, -Math.sin(a) * r);
    };
    for (let n = 0; n < points * 2; n++) {
      if (detail === 'farWood') {
        // A few pixels tall: needles running into snow say enough.
        model.tri([rim(n, 1), rim(n + 1, 1), peak], [needle, needle, snow], 0.3);
        continue;
      }
      // Snow to three quarters of the way out, needles showing at the hem.
      const [a, b, c, d] = [rim(n, 1), rim(n + 1, 1), rim(n + 1, 0.74), rim(n, 0.74)];
      model.tri([a, b, c], [needle, needle, needle], 0.3);
      model.tri([a, c, d], [needle, needle, needle], 0.3);
      model.tri([d, c, peak], [snow, snow, snow], 0.3);
      if (detail === 'near') model.tri([b, a, middle], [under, under, under]);
    }
  }
  return model.build();
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** A cherry in full flower, leaning a little over the drop. */
function blossomGeometry(detail: 'near' | 'far', [under, top]: readonly [number, number]): THREE.BufferGeometry {
  const model = new ModelBuilder();
  const isNear = detail === 'near';
  const bark = rgb(0x5a3a48);
  const sides = isNear ? 7 : 4;
  const fork = V(0.55, 2.7, 0);
  model.limb(V(0, -0.3, 0), V(0.2, 1.3, 0.05), 0.42, 0.27, sides, bark);
  model.limb(V(0.2, 1.3, 0.05), fork, 0.27, 0.21, sides, bark);
  const clouds: [number, number, number, number][] = [[0.7, 5.5, 0, 2], [2.4, 4.6, 0.7, 1.5], [-1.1, 4.7, 0.6, 1.55], [0.9, 4.5, -1.7, 1.45], [0.3, 4.4, 1.9, 1.35], [1.7, 6.3, -0.6, 1.25], [-0.4, 6.4, 0.5, 1.2]];
  const [dark, light] = [rgb(under), rgb(top)];
  const k = isNear ? 1 : 1.12;
  const shown = clouds.slice(0, isNear ? 7 : 4);
  if (isNear) for (const [x, y, z, r] of shown.slice(1, 5)) model.limb(fork, V(x, y - r * 0.3, z), 0.15, 0.06, 4, bark);
  model.puffs(shown.map(([x, y, z, r], i) => ({ center: V(x, y, z), size: V(r * k, r * 0.78 * k, r * k), key: i * 2.1 })), dark, light, isNear ? 2 : 0);
  return model.build();
}

/** Something from before the road: roots like fins, a crown like a table, and creepers hanging off it. */
function jungleGeometry(detail: 'near' | 'far', [under, top]: readonly [number, number]): THREE.BufferGeometry {
  const model = new ModelBuilder();
  const isNear = detail === 'near';
  const bark = rgb(0x5d5a48);
  const [dark, light] = [rgb(under), rgb(top)];
  const sides = isNear ? 8 : 4;
  model.limb(V(0, -0.4, 0), V(0.1, 2.2, 0), 0.5, 0.33, sides, bark);
  model.limb(V(0.1, 2.2, 0), V(0.35, 7.4, 0), 0.33, 0.22, sides, bark);
  if (isNear) {
    for (let k = 0; k < 5; k++) {
      const a = k * 1.257 + 0.3;
      const foot = V(Math.cos(a) * 1.35, -0.4, Math.sin(a) * 1.35);
      const [heel, crest] = [V(Math.cos(a) * 0.2, -0.4, Math.sin(a) * 0.2), V(Math.cos(a) * 0.28, 1.7, Math.sin(a) * 0.28)];
      model.tri([heel, foot, crest], [bark, bark, bark]);
      model.tri([foot, heel, crest], [bark, bark, bark]);
    }
  }
  const clouds: [number, number, number, number][] = [[0.35, 8.3, 0, 2.5], [2.6, 7.6, 0.8, 1.8], [-1.9, 7.7, 0.7, 1.8], [0.8, 7.5, -2.2, 1.7], [-0.2, 7.4, 2.3, 1.7], [0.6, 5.2, 0.9, 1]];
  const shown = clouds.slice(0, isNear ? 6 : 4);
  model.puffs(shown.map(([x, y, z, r], i) => ({ center: V(x, y, z), size: V(r, r * 0.42, r), key: i * 1.7 })), dark, light, isNear ? 2 : 0);
  shown.forEach(([x, y, z, r], i) => {
    if (!isNear) return;
    for (let n = 0; n < 6; n++) {
      const a = n * 1.1 + i;
      const [px, pz] = [x + Math.cos(a) * r * 0.75, z + Math.sin(a) * r * 0.75];
      const long = 1.2 + 2.8 * hash2(i, n, 48);
      const [w, vine] = [0.09, mixRgb(dark, light, 0.3)];
      model.blade([V(px - w, y, pz), V(px + w, y, pz), V(px + 0.05, y - long, pz)], [vine, vine, dark]);
      // A few leaves on the way down, each at its own angle.
      for (let leaf = 1; leaf < 4; leaf++) {
        const [ly, turn] = [y - (long * leaf) / 4, leaf * 2.1 + n];
        const tip = V(px + Math.cos(turn) * 0.26, ly - 0.16, pz + Math.sin(turn) * 0.26);
        model.blade([V(px, ly + 0.09, pz), V(px, ly - 0.09, pz), tip], [vine, vine, light]);
      }
    }
  });
  return model.build();
}

function treeGeometry({ tree, crown: ownCrown }: PlantSpec, detail: 'near' | 'far'): THREE.BufferGeometry {
  if (tree === 'pine') return pineGeometry(detail, ownCrown);
  const crown = ownCrown ?? [0x2c7a34, 0x86cc4a];
  if (tree === 'palm') return palmGeometry(detail);
  if (tree === 'cactus') return cactusGeometry(detail, crown);
  return tree === 'blossom' ? blossomGeometry(detail, crown) : jungleGeometry(detail, crown);
}

/** A few squashed blobs, dark underneath and bright on top. */
function bushGeometry(detail: 'near' | 'far' | 'tree' | 'farTree'): THREE.BufferGeometry {
  const model = new ModelBuilder();
  const rng = createRng(33);
  const source = new THREE.IcosahedronGeometry(1, detail.startsWith('far') ? 0 : 1).getAttribute('position');
  const low = rgb(0x8a8a8a);
  const high = rgb(0xffffff);
  const blobs =
    detail === 'near' ? [[0, 0, 0.72], [0.62, 0.18, 0.5], [-0.5, 0.3, 0.55], [0.08, -0.5, 0.48]]
      : detail === 'far' ? [[0.1, 0, 0.84], [-0.52, 0.2, 0.6]]
        : [[0, 0, 0.8]];
  for (const [x, z, r] of blobs) {
    const wobble = rng.range(0, 50);
    for (let i = 0; i < source.count; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const p = new THREE.Vector3().fromBufferAttribute(source, i + k);
        const bump = 1 + 0.2 * Math.sin(p.x * 5 + wobble) * Math.cos(p.z * 6 + p.y * 4);
        return p.multiplyScalar(r * bump).add(new THREE.Vector3(x, r * 0.62, z));
      });
      if (corners.every((c) => c.y < 0)) continue;
      model.tri(corners, corners.map((c) => mixRgb(low, high, Math.min(1, Math.max(0, c.y / 1.1)))));
    }
  }
  return model.build();
}

function rockGeometry(): THREE.BufferGeometry {
  const model = new ModelBuilder();
  const source = new THREE.IcosahedronGeometry(1, 1).getAttribute('position');
  const white: Rgb = [1, 1, 1];
  for (let i = 0; i < source.count; i += 3) {
    const corners = [0, 1, 2].map((k) => {
      const p = new THREE.Vector3().fromBufferAttribute(source, i + k);
      const key = Math.round(p.x * 50) * 7919 + Math.round(p.y * 50) * 104729 + Math.round(p.z * 50);
      const r = 0.72 + 0.42 * hash2(key, 3, 5);
      return new THREE.Vector3(p.x * r, p.y * r * 0.72, p.z * r);
    });
    model.tri(corners, [white, white, white]);
  }
  return model.build();
}

function tuftGeometry(rootColor: number, tipColor: number): THREE.BufferGeometry {
  const model = new ModelBuilder();
  const rng = createRng(34);
  const root = rgb(rootColor);
  const tip = rgb(tipColor);
  for (let i = 0; i < 9; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0.02, 0.24);
    const base = new THREE.Vector3(Math.cos(a) * r, -0.03, Math.sin(a) * r);
    const w = 0.045;
    const across = new THREE.Vector3(Math.cos(a + 1.4) * w, 0, Math.sin(a + 1.4) * w);
    const top = base.clone().add(new THREE.Vector3(Math.cos(a) * 0.17, rng.range(0.3, 0.55), Math.sin(a) * 0.17));
    model.tri([base.clone().sub(across), base.clone().add(across), top], [root, root, tip], 0.85);
  }
  return model.build();
}

const up = new THREE.Vector3(0, 1, 0);

/** Point inside terrain cell (row, column), so scenery sits exactly on the ground. */
function cellPoint(terrain: TerrainGrid, row: number, column: number, u: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  const p = terrain.positions;
  const a = terrain.vertex(row, column) * 3;
  const b = a + 3;
  const d = a + COLUMN_COUNT * 3;
  const c = d + 3;
  const mix = (k: number): number => (p[a + k] * (1 - u) + p[b + k] * u) * (1 - t) + (p[d + k] * (1 - u) + p[c + k] * u) * t;
  return out.set(mix(0), mix(1), mix(2));
}

function placed(position: THREE.Vector3, rng: Rng, scale: number, tilt = 0): THREE.Matrix4 {
  const rotation = new THREE.Quaternion().setFromAxisAngle(up, rng.range(0, Math.PI * 2));
  if (tilt > 0) rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rng.range(-tilt, tilt)));
  return new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(scale, scale, scale));
}

const NEAR_PALMS_M = 150;
/** A fir is all needles and a round crown all bumps: far more of them to draw, and they look the same from further off. */
const NEAR_FIRS_M = 85;
const NEAR_BUSHES_M = 95;
const NEAR_TREES_M = 190;

export class Foliage {
  readonly root = new THREE.Group();
  private readonly materials: THREE.Material[];
  private readonly nearPalms: InstanceField;
  private readonly farPalms: InstanceField;
  private readonly nearBushes: InstanceField;
  private readonly farBushes: InstanceField;
  private readonly nearTrees: InstanceField;
  private readonly farTrees: InstanceField;
  private readonly rocks: InstanceField;
  private readonly tufts: InstanceField;
  private readonly time = { value: 0 };
  private readonly nearPalmsM: number;

  constructor(course: Course, trees: readonly InstanceItem[]) {
    const { terrain, plan } = course;
    const { plants } = course.spec;
    const swaying = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
      shader.uniforms.windTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float windTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float windPhase = instanceMatrix[3][0] * 0.21 + instanceMatrix[3][2] * 0.17;
            float bend = position.y * position.y * 0.0022;
            transformed.x += (sin(windTime * 1.3 + windPhase) + 0.5 * sin(windTime * 3.1 + windPhase + position.z)) * bend;
            transformed.z += cos(windTime * 1.1 + windPhase + position.x * 0.7) * bend * 0.7;
          #endif`,
        );
    };
    const leaf = sceneryMaterial({ name: 'leaf', vertexColors: true, side: THREE.DoubleSide }, swaying);
    // Round, closed crowns, and not a frond among them.
    const crown = sceneryMaterial({ name: 'crown', vertexColors: true }, swaying);
    const solid = sceneryMaterial({ name: 'plant', vertexColors: true });
    this.materials = [leaf, crown, solid];
    const wood = plants.tree === 'palm' || plants.tree === 'pine' ? leaf : crown;

    const palms = palmItems(course);
    this.nearPalmsM = plants.tree === 'palm' ? NEAR_PALMS_M : NEAR_FIRS_M;
    this.nearPalms = new InstanceField(treeGeometry(plants, 'near'), wood, palms, { cast: true, receive: false });
    this.farPalms = new InstanceField(treeGeometry(plants, 'far'), wood, palms);
    const bushes = bushItems(terrain, plan, plants);
    this.nearBushes = new InstanceField(bushGeometry('near'), solid, bushes, { receive: true });
    this.farBushes = new InstanceField(bushGeometry('far'), solid, bushes);
    const isFir = plants.woods === 'pine';
    this.nearTrees = new InstanceField(isFir ? pineGeometry('wood', plants.crown) : bushGeometry('tree'), solid, trees);
    this.farTrees = new InstanceField(isFir ? pineGeometry('farWood', plants.crown) : bushGeometry('farTree'), solid, trees);
    this.rocks = new InstanceField(rockGeometry(), solid, rockItems(terrain, plan, plants), { receive: true });
    this.tufts = new InstanceField(tuftGeometry(...plants.tufts), leaf, tuftItems(terrain, plan), { receive: true });
    for (const field of this.fields()) this.root.add(field.mesh);
  }

  private fields(): InstanceField[] {
    return [this.nearPalms, this.farPalms, this.nearBushes, this.farBushes, this.nearTrees, this.farTrees, this.rocks, this.tufts];
  }

  update(dtSeconds: number): void {
    this.time.value += dtSeconds;
  }

  setWindow(from: number, focus: number, to: number): void {
    this.nearPalms.setWindow(from, focus + this.nearPalmsM);
    this.farPalms.setWindow(focus + this.nearPalmsM, focus + 1400);
    this.nearBushes.setWindow(from, focus + NEAR_BUSHES_M);
    this.farBushes.setWindow(focus + NEAR_BUSHES_M, focus + 1100);
    this.nearTrees.setWindow(from, focus + NEAR_TREES_M);
    this.farTrees.setWindow(focus + NEAR_TREES_M, to);
    this.rocks.setWindow(from, focus + 260);
    this.tufts.setWindow(focus - 30, focus + 130);
  }

  dispose(): void {
    for (const field of this.fields()) field.dispose();
    for (const material of this.materials) material.dispose();
  }
}

function palmItems(course: Course): InstanceItem[] {
  const rng = createRng(course.plan.seed + 600);
  // Palms bend over the drop. Everything else stands up straight, more or less.
  const isPine = course.spec.plants.tree !== 'palm';
  const items: InstanceItem[] = course.palms.map((palm) => {
    const scale = palm.height / PALM_HEIGHT;
    const yaw = new THREE.Quaternion().setFromAxisAngle(up, palm.leanYaw);
    const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), isPine ? 0 : -Math.max(0, palm.lean - PALM_BEND) / palm.height);
    return {
      s: palm.s,
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(palm.position.x, palm.position.y, palm.position.z), yaw.multiply(tilt), new THREE.Vector3(scale, scale, scale)),
      color: scaleRgb([1, 1, 0.94], rng.range(0.82, 1.08)),
    };
  });
  // More on the outer slope and along the cliff tops, out of reach.
  const { terrain } = course;
  const p = new THREE.Vector3();
  for (let row = 2; row < terrain.rows.length - 2; row++) {
    if (terrain.isOpen(terrain.rows[row].s)) continue;
    const { s } = terrain.rows[row];
    const onSlope = hash2(row, 60, course.plan.seed) < 0.24;
    const onTop = hash2(row, 61, course.plan.seed) < 0.16;
    if (!onSlope && !onTop) continue;
    if (onSlope) cellPoint(terrain, row, COL_SLOPE, rng.range(0, 0.8), rng.next(), p);
    else cellPoint(terrain, row, 0, 0, rng.next(), p);
    p.y -= 0.3;
    const lean = -course.line.heading(s) + rng.range(-1, 1) + (onSlope ? 0 : Math.PI * rng.range(-0.4, 0.4));
    const scale = rng.range(0.85, 1.35);
    const rotation = new THREE.Quaternion().setFromAxisAngle(up, lean).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -rng.range(0, isPine ? 0.05 : 0.22)));
    items.push({ s, matrix: new THREE.Matrix4().compose(p.clone(), rotation, new THREE.Vector3(scale, scale, scale)), color: scaleRgb([1, 1, 0.94], rng.range(0.78, 1.05)) });
  }
  const { trees = 1 } = course.spec.plants;
  return trees < 1 ? items.filter((_, i) => i < course.palms.length || hash2(i, 62, course.plan.seed) < trees) : items;
}

function bushItems(terrain: TerrainGrid, plan: CoursePlan, plants: PlantSpec): InstanceItem[] {
  const rng = createRng(plan.seed + 700);
  const items: InstanceItem[] = [];
  const p = new THREE.Vector3();
  const add = (row: number, column: number, u: number, minScale: number, maxScale: number): void => {
    cellPoint(terrain, row, column, u, rng.next(), p);
    const isFlowering = rng.chance(0.13);
    const color = rgb(isFlowering ? rng.pick(plants.flowers) : rng.pick(plants.bushes), rng.range(0.85, 1.1));
    const size = isFlowering ? rng.range(0.45, 0.8) : rng.range(minScale, maxScale);
    items.push({ s: terrain.rows[row].s, matrix: placed(p, rng, size, 0.15), color });
  };
  for (let row = 1; row < terrain.rows.length - 2; row++) {
    if (terrain.isOpen(terrain.rows[row].s)) continue;
    const { s, strip } = terrain.rows[row];
    if (strip === 'drop') continue;
    const density = 0.5 + 0.5 * noise1(s / 31, plan.seed + 71);
    if (rng.next() < density * 0.55 && terrain.ledgeEdge(s) > RAIL_LATERAL + 3) add(row, COL_LEDGE_MID, rng.range(0.1, 1), 0.7, 1.5);
    if (rng.next() < 0.2) add(row, COL_SLOPE, rng.next(), 1, 2.2);
    // Clinging to the cliff's ledges.
    for (let layer = 0; layer < CLIFF_LAYERS - 1; layer++) {
      if (rng.next() < 0.09) add(row, COL_CLIFF_BASE - (layer + 1) * 2, rng.range(0.2, 0.7), 0.6, 1.6);
    }
    if (rng.next() < 0.4) add(row, 0, 0, 1.2, 2.8);
  }
  return items;
}

function rockItems(terrain: TerrainGrid, plan: CoursePlan, plants: PlantSpec): InstanceItem[] {
  const rng = createRng(plan.seed + 800);
  const items: InstanceItem[] = [];
  const p = new THREE.Vector3();
  for (let row = 1; row < terrain.rows.length - 2; row++) {
    if (terrain.isOpen(terrain.rows[row].s)) continue;
    const { s, strip } = terrain.rows[row];
    if (strip !== 'road') continue;
    // Small stones at the foot of the cliff: too low to matter to a car.
    if (rng.next() < 0.5) {
      cellPoint(terrain, row, COL_CLIFF_BASE, rng.range(0, 0.35), rng.next(), p);
      items.push({ s, matrix: placed(p, rng, rng.range(0.12, 0.3), 0.6), color: rgb(rng.pick(plants.rocks), rng.range(0.8, 1.1)) });
    }
    if (rng.next() < 0.22) {
      cellPoint(terrain, row, COL_LEDGE_MID, rng.next(), rng.next(), p);
      items.push({ s, matrix: placed(p, rng, rng.range(0.3, 0.9), 0.6), color: rgb(rng.pick(plants.rocks), rng.range(0.8, 1.1)) });
    }
  }
  return items;
}

function tuftItems(terrain: TerrainGrid, plan: CoursePlan): InstanceItem[] {
  const rng = createRng(plan.seed + 900);
  const items: InstanceItem[] = [];
  const p = new THREE.Vector3();
  for (let row = 1; row < terrain.rows.length - 2; row++) {
    if (terrain.isOpen(terrain.rows[row].s)) continue;
    const { s, strip } = terrain.rows[row];
    if (strip === 'pit' || strip === 'drop') continue;
    for (let i = 0; i < 9; i++) {
      const column = rng.chance(0.4) ? COL_CLIFF_BASE : rng.chance(0.5) ? COL_VERGE_TOP - 2 : COL_VERGE_TOP;
      cellPoint(terrain, row, column, rng.range(0.12, 0.95), rng.next(), p);
      items.push({ s, matrix: placed(p, rng, rng.range(0.6, 1.3), 0.1), color: scaleRgb([1, 1, 1], rng.range(0.75, 1.1)) });
    }
  }
  return items;
}
