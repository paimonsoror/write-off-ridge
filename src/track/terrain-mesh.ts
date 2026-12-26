import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';
import { ROAD_WIDTH } from './course-plan.ts';
import { sceneryMaterial } from './materials.ts';
import { capRise } from './flank-grid.ts';
import type { FlankRow } from './flank-grid.ts';
import type { Course } from './layout.ts';
import { hash2, lerp, noise1, noise2, smoothstep } from './rng.ts';
import { SpanBuilder, mixRgb, rgb, scaleRgb } from './span-mesh.ts';
import type { InstanceItem, Rgb, SpanMesh, Uv } from './span-mesh.ts';
import {
  CLIFF_LAYERS,
  COLUMN_COUNT,
  COL_CLIFF_BASE,
  COL_LEDGE_EDGE,
  COL_ROAD_LEFT,
  COL_ROAD_RIGHT,
} from './terrain-grid.ts';
import { asphaltTexture, cliffTexture, groundTexture } from './textures.ts';

const ASPHALT_TILE_M = 32;
const GROUND_TILE_M = 7;

const GRASS_COLORS = [rgb(0x5cb531), rgb(0x7ccb3b), rgb(0x46a033)];
const VERGE_DIRT = rgb(0xcfa468);
const PIT_DIRT = rgb(0xa8683c);
const PIT_DARK = rgb(0x5e3823);
const DROP_CONCRETE = rgb(0xbfbab0);
const SLOPE_ROCK = [rgb(0xc78a52), rgb(0xa85f3c), rgb(0xdcab70)];
const STRATA = [0xd99a55, 0xb9583a, 0xefcf9a, 0xc9743f, 0x9a4630, 0xe6b978, 0xb8633c, 0xf0d7a8, 0xcf8347].map((hex) => rgb(hex));

/** Beds dip through the road's own descent, so the wall keeps changing colour on the way down. */
function strataColor(layer: number, s: number, seed: number): Rgb {
  const depth = layer + (seed % 5) + (s + 100) / 330 + hash2(layer, 5, seed + 59) * 0.8;
  const bed = Math.floor(depth);
  const blend = smoothstep((depth - bed - 0.94) / 0.06);
  return mixRgb(STRATA[bed % STRATA.length], STRATA[(bed + 1) % STRATA.length], blend);
}

export interface TerrainMeshes {
  spans: SpanMesh[];
  flank: SpanMesh;
  trees: InstanceItem[];
  /** Bedded-rock material, shared with the arches. */
  rock: THREE.Material;
  dispose(): void;
}

export function buildTerrainMeshes(course: Course, anisotropy: number): TerrainMeshes {
  const road = new SpanBuilder();
  const ground = new SpanBuilder();
  const cliff = new SpanBuilder();
  const { terrain, line, plan } = course;
  const { rows, positions } = terrain;
  const seed = plan.seed;
  const at = (row: number, column: number): Vec3 => {
    const o = terrain.vertex(row, column) * 3;
    return { x: positions[o], y: positions[o + 1], z: positions[o + 2] };
  };
  const frames = rows.map((row) => line.frame(row.s));
  const groundUv = (p: Vec3): Uv => [p.x / GROUND_TILE_M, p.z / GROUND_TILE_M];
  // Vertical faces have no useful plan position.
  const wallUv = (p: Vec3): Uv => [(p.x + p.z) / GROUND_TILE_M, p.y / GROUND_TILE_M];

  const grassColor = (row: number, column: number): Rgb => {
    const { s } = rows[row];
    const t = 0.5 + 0.5 * noise2(s / 11, column * 1.7, seed + 51);
    let color = mixRgb(mixRgb(GRASS_COLORS[2], GRASS_COLORS[0], Math.min(1, t * 2)), GRASS_COLORS[1], Math.max(0, t * 2 - 1));
    // Dusty strip along the asphalt and at the cliff foot.
    const dust = 0.5 + 0.5 * noise1(s / 6 + column * 9, seed + 52);
    if (column === COL_ROAD_LEFT || column === COL_ROAD_RIGHT) color = mixRgb(color, VERGE_DIRT, 0.45 + 0.5 * dust);
    else if (column === COL_CLIFF_BASE) color = mixRgb(color, VERGE_DIRT, 0.25 + 0.7 * dust);
    return color;
  };

  for (let i = 0; i < rows.length - 1; i++) {
    const row = rows[i];
    const next = rows[i + 1];
    road.span(row.s, next.s);
    ground.span(row.s, next.s);
    cliff.span(row.s, next.s);
    for (let column = 0; column < COLUMN_COUNT - 1; column++) {
      const cell = terrain.cell(i, column);
      if (!cell) continue;
      const a = at(i, column);
      const b = at(i, column + 1);
      const c = at(i + 1, column + 1);
      const d = at(i + 1, column);
      switch (cell.skin) {
        case 'asphalt': {
          const u0 = (column - COL_ROAD_LEFT) / 4;
          const u1 = u0 + 4 / ROAD_WIDTH;
          const v0 = row.s / ASPHALT_TILE_M;
          const v1 = next.s / ASPHALT_TILE_M;
          const tone = (r: number, col: number): Rgb => {
            const k = 0.93 + 0.1 * noise2(rows[r].s / 37, col * 0.8, seed + 53);
            return [k, k * 0.995, k * 0.985];
          };
          const n0 = frames[i].up;
          const n1 = frames[i + 1].up;
          road.quad(a, b, c, d, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [tone(i, column), tone(i, column + 1), tone(i + 1, column + 1), tone(i + 1, column)], [n0, n0, n1, n1]);
          break;
        }
        case 'grass': {
          const n0 = frames[i].up;
          const n1 = frames[i + 1].up;
          ground.quad(a, b, c, d, [groundUv(a), groundUv(b), groundUv(c), groundUv(d)], [grassColor(i, column), grassColor(i, column + 1), grassColor(i + 1, column + 1), grassColor(i + 1, column)], [n0, n0, n1, n1]);
          break;
        }
        case 'dirt': {
          const isFlat = row.s !== next.s && column < COL_ROAD_RIGHT + 1;
          const uv = isFlat ? groundUv : wallUv;
          // Darker toward the bottom: cheap occlusion, and the pit reads as deep.
          const shade = (sink: number): Rgb => mixRgb(PIT_DIRT, PIT_DARK, Math.min(1, sink / 2.4));
          const near = shade(row.sink);
          const far = shade(next.sink);
          const isSideWall = column === COL_ROAD_RIGHT + 1;
          ground.quad(a, b, c, d, [uv(a), uv(b), uv(c), uv(d)], [near, isSideWall ? PIT_DIRT : near, isSideWall ? PIT_DIRT : far, far]);
          break;
        }
        case 'concrete':
          ground.quad(a, b, c, d, [wallUv(a), wallUv(b), wallUv(c), wallUv(d)], DROP_CONCRETE);
          break;
        case 'slope': {
          const base = SLOPE_ROCK[Math.floor(hash2(i, column, seed + 54) * 3)];
          const grassy = column === COL_LEDGE_EDGE && hash2(i, 9, seed + 55) < 0.55 ? 0.6 : 0.1;
          ground.quad(a, b, c, d, [wallUv(a), wallUv(b), wallUv(c), wallUv(d)], mixRgb(base, GRASS_COLORS[2], grassy));
          break;
        }
        case 'cliff': {
          // Even columns are the tops of beds: the cell below them is a face, otherwise a ledge.
          const isFace = column % 2 === 0;
          const layer = CLIFF_LAYERS - 1 - Math.floor(column / 2);
          const v = (p: Vec3): number => (p.y - frames[i].position.y) / 6 + layer * 0.37;
          const u0 = row.s / 12;
          const u1 = next.s / 12;
          if (isFace) {
            const base = strataColor(layer, row.s, seed);
            const tint = scaleRgb(base, 0.9 + 0.2 * hash2(i, layer, seed + 56));
            const foot = scaleRgb(tint, 0.68);
            const footNext = foot;
            cliff.quad(a, b, c, d, [[u0, v(a)], [u0, v(b)], [u1, v(c)], [u1, v(d)]], [tint, foot, footNext, tint]);
          } else {
            const isGrassy = hash2(Math.floor(i / 3), layer, seed + 57) < 0.5;
            const base = isGrassy ? GRASS_COLORS[Math.floor(hash2(i, layer, 3) * 3)] : scaleRgb(strataColor(layer + 2, row.s, seed), 1.05);
            ground.quad(a, b, c, d, [groundUv(a), groundUv(b), groundUv(c), groundUv(d)], base);
          }
          break;
        }
      }
    }
    // Turf spilling over the top edge, hiding the seam with the mountainside.
    const near = at(i, 0);
    const far = at(i + 1, 0);
    const back = (p: Vec3, f: (typeof frames)[number], k: number): Vec3 => ({
      x: p.x - f.right.x * k,
      y: p.y + k * 0.32 * capRise(row.s),
      z: p.z - f.right.z * k,
    });
    const nearBack = back(near, frames[i], 9);
    const farBack = back(far, frames[i + 1], 9);
    const turf = GRASS_COLORS[Math.floor(hash2(i, 1, seed + 58) * 3)];
    ground.quad(nearBack, near, far, farBack, [groundUv(nearBack), groundUv(near), groundUv(far), groundUv(farBack)], turf);
    const lipNear = { ...near, y: near.y - 0.5 - 0.7 * hash2(i, 2, seed) };
    const lipFar = { ...far, y: far.y - 0.5 - 0.7 * hash2(i + 1, 2, seed) };
    const outward = 0.22;
    lipNear.x += frames[i].right.x * outward;
    lipNear.z += frames[i].right.z * outward;
    lipFar.x += frames[i + 1].right.x * outward;
    lipFar.z += frames[i + 1].right.z * outward;
    ground.quad(near, lipNear, lipFar, far, [wallUv(near), wallUv(lipNear), wallUv(lipFar), wallUv(far)], scaleRgb(turf, 0.85));
  }

  const asphalt = asphaltTexture(anisotropy);
  const groundMap = groundTexture(Math.min(4, anisotropy));
  const cliffMap = cliffTexture(Math.min(4, anisotropy));
  const roadMaterial = sceneryMaterial({ map: asphalt, vertexColors: true });
  const groundMaterial = sceneryMaterial({ map: groundMap, vertexColors: true });
  const cliffMaterial = sceneryMaterial({ map: cliffMap, vertexColors: true });

  const flankMaterial = sceneryMaterial({ vertexColors: true });
  const { mesh: flank, trees } = buildFlank(course, flankMaterial);
  return {
    spans: [road.build(roadMaterial), ground.build(groundMaterial), cliff.build(cliffMaterial)],
    flank,
    trees,
    rock: cliffMaterial,
    dispose: () => {
      for (const item of [asphalt, groundMap, cliffMap, roadMaterial, groundMaterial, cliffMaterial]) item.dispose();
      flank.dispose();
      flankMaterial.dispose();
    },
  };
}

/** Paint the mountain and plant its woods. */
function buildFlank(course: Course, material: THREE.Material): { mesh: SpanMesh; trees: InstanceItem[] } {
  const { rows: flankRows, lefts, rights, sea } = course.flank;
  const { seed } = course.plan;
  const leftSteps = lefts[0]!;
  const rightSteps = rights[0]!;

  const builder = new SpanBuilder();
  const meadow = [rgb(0x4ea23a), rgb(0x6bbb3f), rgb(0x3b8c3c), rgb(0x9cc650)];
  const forest = rgb(0x2c7440);
  const scree = [rgb(0xcf9558), rgb(0xb06a42), rgb(0xe0b67e)];
  const sand = rgb(0xf4e2b0);
  const uv: Uv = [0, 0];
  const paint = (a: Vec3, b: Vec3, c: Vec3, key: number): Rgb => {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const steep = 1 - ny / Math.max(1e-6, Math.hypot(nx, ny, nz));
    const height = Math.max(a.y, b.y, c.y) - sea;
    const roll = hash2(key, 7, seed + 65);
    const wood = noise2(a.x / 60, a.z / 60, seed + 66);
    if (height < 3.5) return sand;
    let color = meadow[Math.floor(roll * 4)];
    if (wood > 0.1) color = mixRgb(color, forest, 0.7);
    return mixRgb(color, scree[Math.floor(roll * 3)], smoothstep((steep - 0.2) / 0.22));
  };
  const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, key: number): void => {
    for (const [k, [p, q, r]] of [[a, b, c], [a, c, d]].entries()) {
      const color = paint(p, q, r, key * 2 + k);
      builder.tri(p, q, r, [uv, uv, uv], [color, color, color]);
    }
  };
  builder.span(0, 0);
  for (let i = 0; i < flankRows.length - 1; i++) {
    for (let k = 0; k < leftSteps.length - 1; k++) face(lefts[i][k + 1], lefts[i][k], lefts[i + 1][k], lefts[i + 1][k + 1], i * 64 + k);
    for (let k = 0; k < rightSteps.length - 1; k++) face(rights[i][k], rights[i][k + 1], rights[i + 1][k + 1], rights[i + 1][k], i * 64 + k + 32);
    if (flankRows[i].isBeyond && flankRows[i + 1].isBeyond) {
      face(lefts[i][0], flankRows[i].center, flankRows[i + 1].center, lefts[i + 1][0], i * 64 + 60);
      face(flankRows[i].center, rights[i][0], rights[i + 1][0], flankRows[i + 1].center, i * 64 + 61);
    }
  }

  const trees = scatterTrees(flankRows, lefts, rights, sea, seed);
  const mesh = builder.build(material, { receive: false });
  mesh.setWindow(-Infinity, 0, Infinity);
  return { mesh, trees };
}

/** Woods on the mountainside, thickest where the flank is painted dark green. */
function scatterTrees(rows: readonly FlankRow[], lefts: readonly Vec3[][], rights: readonly Vec3[][], sea: number, seed: number): InstanceItem[] {
  const items: InstanceItem[] = [];
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const greens = [0x4a9a3e, 0x5fb044, 0x3b8a44, 0x7cbf4a].map((hex) => rgb(hex));
  for (let i = 0; i < rows.length - 1; i++) {
    for (const [sideKey, columns] of [lefts, rights].entries()) {
      const steps = columns[i].length - 1;
      for (let n = 0; n < 5; n++) {
        const key = i * 16 + n + sideKey * 8;
        const k = Math.floor(hash2(key, 1, seed + 67) * Math.min(steps, 9));
        const u = hash2(key, 2, seed + 67);
        const t = hash2(key, 3, seed + 67);
        const [a, b, c, d] = [columns[i][k], columns[i][k + 1], columns[i + 1][k + 1], columns[i + 1][k]];
        position.set(
          lerp(lerp(a.x, b.x, u), lerp(d.x, c.x, u), t),
          lerp(lerp(a.y, b.y, u), lerp(d.y, c.y, u), t),
          lerp(lerp(a.z, b.z, u), lerp(d.z, c.z, u), t),
        );
        if (position.y < sea + 5 || (k === 0 && sideKey === 1 && u < 0.4)) continue;
        if (noise2(position.x / 60, position.z / 60, seed + 66) < -0.15) continue;
        const size = lerp(2.6, 5.4, hash2(key, 4, seed + 67));
        rotation.setFromAxisAngle(up, hash2(key, 5, seed) * 6.28);
        items.push({
          s: rows[i].s,
          matrix: new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(size, size * 1.35, size)),
          color: scaleRgb(greens[Math.floor(hash2(key, 6, seed) * 4)], 0.85 + 0.3 * hash2(key, 8, seed)),
        });
      }
    }
  }
  return items;
}
