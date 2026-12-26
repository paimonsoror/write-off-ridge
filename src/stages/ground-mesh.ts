import * as THREE from 'three';
import { sceneryMaterial } from '../track/materials.ts';
import { hash2, noise1, noise2, smoothstep } from '../track/rng.ts';
import { HAZE_COLOR, SUN_DIRECTION } from '../track/sky.ts';
import { mixRgb, rgb, scaleRgb } from '../track/span-mesh.ts';
import type { Rgb } from '../track/span-mesh.ts';
import { cliffTexture, groundTexture } from '../track/textures.ts';
import { slabTexture } from './atlas.ts';
import type { GroundSheet } from './ground-sheet.ts';
import { ModelBuilder } from './model-builder.ts';
import type { Skin, StagePlan } from './plan-types.ts';

type P = readonly [number, number, number];

/** Size of the pieces the outer land and the cliffs are cut into. */
const FAR_PIECE_M = 11;

const GRASS = [0x5cb531, 0x7ccb3b, 0x46a033].map((hex) => rgb(hex));
const MEADOW = [0x4ea23a, 0x6bbb3f, 0x9cc650].map((hex) => rgb(hex));
const SAND = [0xf4dfa6, 0xe9c98a, 0xfaeabf].map((hex) => rgb(hex));
const DIRT = [0xc99257, 0xb87a45, 0xd9a868].map((hex) => rgb(hex));
const STRATA = [0xd99a55, 0xb9583a, 0xefcf9a, 0xc9743f, 0x9a4630, 0xe6b978, 0xb8633c, 0xf0d7a8, 0xcf8347].map((hex) => rgb(hex));
const TARMAC = rgb(0x85868c);
const CONCRETE = rgb(0xd8cfbd);

function pick(colors: readonly Rgb[], x: number, z: number): Rgb {
  const t = Math.min(0.999, Math.max(0, noise2(x / 21, z / 21, 5) * 0.6 + 0.5 + noise2(x / 6, z / 6, 6) * 0.12)) * (colors.length - 1);
  const i = Math.floor(t);
  return mixRgb(colors[i]!, colors[i + 1]!, smoothstep(t - i));
}

/** Beds of rock run level through everything, so faces far apart belong to the same hill. */
function strata(y: number, x: number, z: number): Rgb {
  const bed = Math.floor(y / 5.5 + noise2(x / 70, z / 70, 8) * 0.7 + 90);
  return STRATA[bed % STRATA.length]!;
}

function skinColor(skin: Skin, x: number, y: number, z: number): Rgb {
  switch (skin) {
    case 'tarmac': return TARMAC;
    case 'concrete': return CONCRETE;
    case 'grass': return pick(Math.abs(x) > 30 ? MEADOW : GRASS, x, z);
    case 'sand': return pick(SAND, x, z);
    case 'dirt': return pick(DIRT, x, z);
    default: return strata(y, x, z);
  }
}

export interface GroundMeshes {
  root: THREE.Group;
  dispose(): void;
}

/** The lattice physics drives on, dressed, plus the cliffs that carry it down to the sea. */
export function buildGround(plan: StagePlan, sheet: GroundSheet, anisotropy: number): GroundMeshes {
  const builders = { soil: new ModelBuilder(), slab: new ModelBuilder(), rock: new ModelBuilder() };
  /** `middle` is that of the piece this is half of, so both halves are the same bed of rock. */
  const put = (a: P, b: P, c: P, kind: Skin, [x, y, z]: P): void => {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const rise = ny / (Math.hypot(nx, ny, nz) || 1);
    const isFlat = rise > 0.72;
    const isPaved = kind === 'concrete' || kind === 'tarmac';
    // Clifftops grow grass, and a steep cut through anything soft shows the rock under it.
    const skin = kind === 'cliff' && isFlat ? 'grass' : !isPaved && rise < 0.45 ? 'rock' : kind;
    if (skin === 'rock' || skin === 'cliff') {
      const uv = (p: P): [number, number] => (isFlat ? [p[0] / 9, p[2] / 9] : [(Math.abs(nx) > Math.abs(nz) ? p[2] : p[0]) / 12, p[1] / 6]);
      const shade = Math.min(1, 0.9 + 0.12 * hash2(Math.round(x * 3), Math.round(z * 3), 4));
      builders.rock.tri(a, b, c, [...uv(a), ...uv(b), ...uv(c)], scaleRgb(skinColor('rock', x, y, z), shade));
      return;
    }
    const isSlab = skin === 'tarmac' || skin === 'concrete';
    const tile = isSlab ? 8 : 7;
    const uv = (p: P): [number, number] => (isFlat || !isSlab ? [p[0] / tile, p[2] / tile] : [(Math.abs(nx) > Math.abs(nz) ? p[2] : p[0]) / tile, p[1] / tile]);
    builders[isSlab ? 'slab' : 'soil'].tri(a, b, c, [...uv(a), ...uv(b), ...uv(c)], [a, b, c].map((p) => skinColor(skin, p[0], p[1], p[2])) as [Rgb, Rgb, Rgb]);
  };
  const quad = (a: P, b: P, c: P, d: P, skin: Skin): void => {
    const middle: P = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4];
    put(a, b, c, skin, middle);
    put(a, c, d, skin, middle);
  };
  const { positions, rowCount, columnCount } = sheet;
  const at = (row: number, column: number): P => {
    const o = sheet.vertex(row, column) * 3;
    return [positions[o]!, positions[o + 1]!, positions[o + 2]!];
  };
  for (let row = 0; row < rowCount - 1; row++) {
    for (let c = 1; c < columnCount - 2; c++) quad(at(row, c), at(row, c + 1), at(row + 1, c + 1), at(row + 1, c), sheet.cell(row, c).skin);
  }

  // Beyond the banks, where only the eye goes: bigger, even pieces, sewn to the edge of the lattice point by point.
  const from = sheet.stations[0]!;
  const to = sheet.stations[rowCount - 1]!;
  const steps = Math.round((to - from) / FAR_PIECE_M);
  const rows = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
  // Every corner of a sudden drop, or the big pieces would cut across it and leave a hole.
  plan.ground.points.forEach((p, i, all) => {
    const [before, after] = [all[i - 1], all[i + 1]];
    if (!before || !after) return;
    if (Math.abs((after.y - p.y) / (after.s - p.s) - (p.y - before.y) / (p.s - before.s)) > 0.5) rows.push(p.s);
  });
  rows.sort((a, b) => a - b);
  /** Fill between two lines of points running the same way, however many each has. */
  const sew = (a: readonly P[], b: readonly P[], skin: Skin): void => {
    let [i, j] = [0, 0];
    while (i < a.length - 1 || j < b.length - 1) {
      const nextA = i < a.length - 1 ? (i + 1) / (a.length - 1) : Infinity;
      const nextB = j < b.length - 1 ? (j + 1) / (b.length - 1) : Infinity;
      const [p, n] = [a[i]!, b[j]!];
      if (nextA <= nextB + 1e-6) i++;
      if (nextB <= nextA + 1e-6) j++;
      const [q, m] = [a[i]!, b[j]!];
      // Land is never overhung, so whichever way round faces up is the right one.
      const isUp = (q[2] - p[2]) * (m[0] - p[0]) - (q[0] - p[0]) * (m[2] - p[2]) + (m[2] - p[2]) * (n[0] - p[0]) - (m[0] - p[0]) * (n[2] - p[2]) > 0;
      if (isUp) quad(p, q, m, n, skin);
      else quad(n, m, q, p, skin);
    }
  };
  const farEdge = (side: number): P[] => {
    const [edgeColumn, outerColumn] = side < 0 ? [1, 0] : [columnCount - 2, columnCount - 1];
    const edgeAt = (s: number): P => [sheet.columnAt(s, edgeColumn), sheet.heightAt(s, sheet.columnAt(s, edgeColumn)), -s];
    let previous: P[] | null = null;
    return rows.map((s, i) => {
      const [edge, outer] = [sheet.columnAt(s, edgeColumn), sheet.columnAt(s, outerColumn)];
      const pieces = Math.max(1, Math.round(Math.abs(outer - edge) / FAR_PIECE_M));
      const line: P[] = [];
      for (let k = 1; k <= pieces; k++) {
        const x = edge + ((outer - edge) * k) / pieces;
        line.push([x, sheet.heightAt(s, x), -s]);
      }
      if (previous) {
        const before = rows[i - 1]!;
        const { skin } = sheet.cell(Math.min(rowCount - 2, sheet.rowAt((before + s) / 2)), side < 0 ? 0 : columnCount - 2);
        const between: P[] = [];
        for (let row = 0; row < rowCount; row++) if (sheet.stations[row]! > before + 1e-4 && sheet.stations[row]! < s - 1e-4) between.push(at(row, edgeColumn));
        sew([edgeAt(before), ...between, edgeAt(s)], [previous[0]!, line[0]!], skin);
        sew(previous, line, skin);
      }
      previous = line;
      return line[line.length - 1]!;
    });
  };
  const [leftCoast, rightCoast] = [farEdge(-1), farEdge(1)];

  // Coast: all the way round, in ragged steps down to the water.
  const bottom = plan.seaLevel - 4;
  const ring: { p: P; nx: number; nz: number }[] = [];
  const across = (row: number): P[] => Array.from({ length: columnCount - 2 }, (_, c) => at(row, c + 1));
  for (const p of across(0)) ring.push({ p, nx: 0, nz: 1 });
  for (const p of rightCoast) ring.push({ p, nx: 1, nz: 0 });
  for (const p of across(rowCount - 1).reverse()) ring.push({ p, nx: 0, nz: -1 });
  for (const p of leftCoast.reverse()) ring.push({ p, nx: -1, nz: 0 });
  const highest = Math.max(...ring.map(({ p }) => p[1] - bottom));
  const levels = Math.max(2, Math.min(6, Math.round(highest / 9)));
  const drop = ({ p, nx, nz }: (typeof ring)[number], level: number, i: number): P => {
    const t = level / levels;
    const fall = Math.max(0, p[1] - bottom);
    // Ledges, then sheer faces, then ledges.
    const out = t * (2 + fall * 0.36) + (level > 0 ? (noise1(i * 0.45, 20 + level) + noise1(i * 0.21, 9)) * Math.min(6, fall * 0.13) : 0);
    return [p[0] + nx * out, p[1] - fall * t, p[2] + nz * out];
  };
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
    const next = (i + 1) % ring.length;
    for (let level = 0; level < levels; level++) quad(drop(a, level + 1, i), drop(b, level + 1, next), drop(b, level, next), drop(a, level, i), 'cliff');
  }

  const root = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const textures = { soil: groundTexture, slab: slabTexture, rock: cliffTexture };
  for (const key of ['soil', 'slab', 'rock'] as const) {
    if (!builders[key].triangleCount) continue;
    const map = textures[key](anisotropy);
    const material = sceneryMaterial({ map, vertexColors: true });
    const mesh = new THREE.Mesh(builders[key].build(), material);
    mesh.receiveShadow = true;
    mesh.castShadow = key === 'rock';
    mesh.frustumCulled = false;
    mesh.name = `ground ${key}`;
    root.add(mesh);
    owned.push(map, material, mesh.geometry);
  }
  return { root, dispose: () => owned.forEach((o) => o.dispose()) };
}

const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Sea with real depth. The sky's own sea is drawn behind everything, so a car going under it would
 * show through; this one swallows it. The look module knows it by its uniforms, like the other.
 */
export class Water {
  readonly mesh: THREE.Mesh;
  private readonly time = { value: 0 };
  private readonly material: THREE.ShaderMaterial;

  constructor(level: number, middle: number) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      uniforms: {
        deep: { value: new THREE.Color(0x0a6fae) },
        shallow: { value: new THREE.Color(0x22b8c4) },
        haze: { value: new THREE.Color(HAZE_COLOR) },
        sunDirection: { value: SUN_DIRECTION },
        time: this.time,
      },
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2600, 3200, 8, 8).rotateX(-Math.PI / 2), this.material);
    this.mesh.position.set(0, level, -middle);
    this.mesh.name = 'water';
  }

  update(dt: number): void {
    this.time.value += dt;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

const WATER_FRAGMENT = /* glsl */ `
  uniform vec3 deep;
  uniform vec3 shallow;
  uniform vec3 haze;
  uniform vec3 sunDirection;
  uniform float time;
  varying vec3 vWorld;
  float wave(vec2 p) {
    return sin(p.x * 0.031 + time * 0.5) * sin(p.y * 0.043 - time * 0.4)
      + 0.6 * sin(p.x * 0.083 + p.y * 0.06 + time * 0.8) * sin(p.y * 0.11 - p.x * 0.05);
  }
  void main() {
    vec3 view = vWorld - cameraPosition;
    float range = length(view);
    float w = wave(vWorld.xz) + 0.5 * wave(vWorld.zx * 3.1);
    vec3 color = mix(deep, shallow, clamp(0.5 + 0.18 * w - range / 9000.0, 0.0, 1.0));
    vec3 reflected = reflect(view / range, normalize(vec3(w * 0.03, 1.0, w * 0.025)));
    float glint = pow(max(dot(reflected, sunDirection), 0.0), 60.0);
    color += vec3(1.0, 0.9, 0.7) * glint * 0.7 * step(0.45, w);
    color = mix(color, haze, 1.0 - exp(-range / 3600.0));
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
