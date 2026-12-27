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
import { snowGroundTexture, snowRoadTexture } from '../weather/textures.ts';
import { snowSparkle, wetFilm, wetnessOf } from '../weather/wet.ts';
import { asphaltTexture, cliffTexture, groundTexture } from './textures.ts';

const ASPHALT_TILE_M = 32;
const GROUND_TILE_M = 7;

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
  const { terrain, line, plan, spec } = course;
  const { rows, positions } = terrain;
  const { seed, lengthM } = plan;
  const { paint } = spec;
  const isWinter = spec.season === 'winter';
  const cover = paint.cover.map((hex) => rgb(hex));
  const verge = rgb(paint.verge);
  const pitWall = rgb(paint.pitWall);
  const pitFloor = rgb(paint.pitFloor);
  const dropFace = rgb(paint.dropFace);
  const slope = paint.slope.map((hex) => rgb(hex));
  const strata = paint.strata.map((hex) => rgb(hex));
  const turf = spec.land.turf && rgb(spec.land.turf.cut);
  /** Beds dip through the road's own descent, so the wall keeps changing colour on the way down. */
  const strataColor = (layer: number, s: number): Rgb => {
    const depth = layer + (seed % 5) + (s + 100) / 330 + hash2(layer, 5, seed + 59) * 0.8;
    const bed = Math.floor(depth);
    const blend = smoothstep((depth - bed - 0.94) / 0.06);
    return mixRgb(strata[bed % strata.length], strata[(bed + 1) % strata.length], blend);
  };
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
    let color = mixRgb(mixRgb(cover[2], cover[0], Math.min(1, t * 2)), cover[1], Math.max(0, t * 2 - 1));
    // Dusty strip along the asphalt and at the cliff foot.
    const dust = 0.5 + 0.5 * noise1(s / 6 + column * 9, seed + 52);
    if (column === COL_ROAD_LEFT || column === COL_ROAD_RIGHT) color = mixRgb(color, verge, 0.45 + 0.5 * dust);
    else if (column === COL_CLIFF_BASE) color = mixRgb(color, verge, 0.25 + 0.7 * dust);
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
            return [k * paint.road[0], k * paint.road[1], k * paint.road[2]];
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
          const shade = (sink: number): Rgb => mixRgb(pitWall, pitFloor, Math.min(1, sink / 2.4));
          const near = shade(row.sink);
          const far = shade(next.sink);
          const isSideWall = column === COL_ROAD_RIGHT + 1;
          ground.quad(a, b, c, d, [uv(a), uv(b), uv(c), uv(d)], [near, isSideWall ? pitWall : near, isSideWall ? pitWall : far, far]);
          break;
        }
        case 'concrete':
          ground.quad(a, b, c, d, [wallUv(a), wallUv(b), wallUv(c), wallUv(d)], dropFace);
          break;
        case 'slope': {
          const base = slope[Math.floor(hash2(i, column, seed + 54) * 3)];
          const grassy = column === COL_LEDGE_EDGE && hash2(i, 9, seed + 55) < paint.slopeCover ? 0.6 : 0.1;
          ground.quad(a, b, c, d, [wallUv(a), wallUv(b), wallUv(c), wallUv(d)], mixRgb(base, cover[2], grassy));
          break;
        }
        case 'cliff': {
          // Even columns are the tops of beds: the cell below them is a face, otherwise a ledge.
          const isFace = column % 2 === 0;
          const layer = CLIFF_LAYERS - 1 - Math.floor(column / 2);
          const v = (p: Vec3): number => (p.y - frames[i].position.y) / 6 + layer * 0.37;
          const u0 = row.s / 12;
          const u1 = next.s / 12;
          if (isFace && turf && layer === 0) {
            // Peat where the road was cut through, and the turf hanging over it.
            const tone = (r: number): Rgb => mixRgb(turf, cover[2], 0.12 + 0.2 * noise1(rows[r].s / 9, seed + 60));
            const [near, far] = [tone(i), tone(i + 1)];
            cliff.quad(a, b, c, d, [[u0, v(a)], [u0, v(b)], [u1, v(c)], [u1, v(d)]], [near, scaleRgb(near, 0.6), scaleRgb(far, 0.6), far]);
            const hang = (p: Vec3, r: number): Vec3 => ({ x: p.x + frames[r].right.x * 0.16, y: p.y - 0.25 - 0.65 * hash2(r, 3, seed), z: p.z + frames[r].right.z * 0.16 });
            const [low, lowNext] = [hang(a, i), hang(d, i + 1)];
            ground.quad(a, low, lowNext, d, [wallUv(a), wallUv(low), wallUv(lowNext), wallUv(d)], [grassColor(i, column), scaleRgb(cover[0], 0.7), scaleRgb(cover[0], 0.7), grassColor(i + 1, column)]);
          } else if (isFace && turf) {
            ground.quad(a, b, c, d, [wallUv(a), wallUv(b), wallUv(c), wallUv(d)], [grassColor(i, column), scaleRgb(grassColor(i, column + 1), 0.8), scaleRgb(grassColor(i + 1, column + 1), 0.8), grassColor(i + 1, column)]);
          } else if (isFace) {
            const base = strataColor(layer, row.s);
            const tint = scaleRgb(base, 0.9 + 0.2 * hash2(i, layer, seed + 56));
            const foot = scaleRgb(tint, 0.68);
            const footNext = foot;
            cliff.quad(a, b, c, d, [[u0, v(a)], [u0, v(b)], [u1, v(c)], [u1, v(d)]], [tint, foot, footNext, tint]);
            if (isWinter && column > 0) addSnowLip(ground, a, d, frames[i].right, frames[i + 1].right, i * 16 + layer);
          } else if (turf) {
            ground.quad(a, b, c, d, [groundUv(a), groundUv(b), groundUv(c), groundUv(d)], [grassColor(i, column), grassColor(i, column + 1), grassColor(i + 1, column + 1), grassColor(i + 1, column)]);
          } else {
            const isGrassy = hash2(Math.floor(i / 3), layer, seed + 57) < paint.ledgeCover;
            const base = isGrassy ? cover[Math.floor(hash2(i, layer, 3) * 3)] : scaleRgb(strataColor(layer + 2, row.s), 1.05);
            ground.quad(a, b, c, d, [groundUv(a), groundUv(b), groundUv(c), groundUv(d)], base);
          }
          break;
        }
      }
    }
    if (terrain.isOpen(row.s) || terrain.isOpen(next.s)) continue;
    // Turf spilling over the top edge, hiding the seam with the mountainside.
    const near = at(i, 0);
    const far = at(i + 1, 0);
    const back = (p: Vec3, f: (typeof frames)[number], k: number): Vec3 => ({
      x: p.x - f.right.x * k,
      y: p.y + k * 0.32 * capRise(row.s, lengthM),
      z: p.z - f.right.z * k,
    });
    const nearBack = back(near, frames[i], 9);
    const farBack = back(far, frames[i + 1], 9);
    const brink = turf ? grassColor(i, 0) : cover[Math.floor(hash2(i, 1, seed + 58) * 3)];
    ground.quad(nearBack, near, far, farBack, [groundUv(nearBack), groundUv(near), groundUv(far), groundUv(farBack)], brink);
    const lipNear = { ...near, y: near.y - 0.5 - 0.7 * hash2(i, 2, seed) };
    const lipFar = { ...far, y: far.y - 0.5 - 0.7 * hash2(i + 1, 2, seed) };
    const outward = 0.22;
    lipNear.x += frames[i].right.x * outward;
    lipNear.z += frames[i].right.z * outward;
    lipFar.x += frames[i + 1].right.x * outward;
    lipFar.z += frames[i + 1].right.z * outward;
    ground.quad(near, lipNear, lipFar, far, [wallUv(near), wallUv(lipNear), wallUv(lipFar), wallUv(far)], scaleRgb(brink, 0.85));
  }

  const asphalt = isWinter ? snowRoadTexture(anisotropy) : asphaltTexture(anisotropy);
  const groundMap = (isWinter ? snowGroundTexture : groundTexture)(Math.min(4, anisotropy));
  const cliffMap = cliffTexture(Math.min(4, anisotropy));
  const snow = isWinter ? snowSparkle(course.spec) : undefined;
  const wetness = wetnessOf(course.spec);
  const roadMaterial = sceneryMaterial({ name: 'road', map: asphalt, vertexColors: true }, wetness > 0 ? wetFilm(course.spec, wetness) : snow);
  const groundMaterial = sceneryMaterial({ name: 'ground', map: groundMap, vertexColors: true }, snow);
  const cliffMaterial = sceneryMaterial({ name: 'cliff', map: cliffMap, vertexColors: true });

  const flankMaterial = sceneryMaterial({ name: 'mountain', vertexColors: true });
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

/** Snow hanging over the brink of a ledge between two stations, in two or three rounded tongues. */
function addSnowLip(out: SpanBuilder, near: Vec3, far: Vec3, rightNear: Vec3, rightFar: Vec3, key: number): void {
  const parts = 2;
  const at = (t: number, down: number, forward: number): Vec3 => ({
    x: lerp(near.x, far.x, t) + lerp(rightNear.x, rightFar.x, t) * forward,
    y: lerp(near.y, far.y, t) - down,
    z: lerp(near.z, far.z, t) + lerp(rightNear.z, rightFar.z, t) * forward,
  });
  const uv: readonly [Uv, Uv, Uv, Uv] = [[0, 0], [0.2, 0], [0.2, 0.2], [0, 0.2]];
  const hang = (n: number): number => 0.35 + 1.15 * hash2(key + n * 16, n % parts, 97) ** 2;
  for (let n = 0; n < parts; n++) {
    const [t0, t1] = [n / parts, (n + 1) / parts];
    // Ends of neighbouring pieces meet because the next station's key is this one's plus 16.
    const [d0, d1] = [n === 0 ? hang(0) : 1.5 * hang(0) * 0.6 + 0.2, n === 0 ? 1.5 * hang(0) * 0.6 + 0.2 : 0.35 + 1.15 * hash2(key + 16, 0, 97) ** 2];
    out.quad(at(t0, d0, 0.16), at(t1, d1, 0.16), at(t1, -0.12, 0.2), at(t0, -0.12, 0.2), uv, SNOW_LIP);
  }
}
const SNOW_LIP: Rgb = [0.92, 0.96, 1];

/** Paint the mountain and plant its woods. */
function buildFlank(course: Course, material: THREE.Material): { mesh: SpanMesh; trees: InstanceItem[] } {
  const { rows: flankRows, lefts, rights, sea } = course.flank;
  const { seed } = course.plan;
  const { paint, plants } = course.spec;
  const leftSteps = lefts[0]!;
  const rightSteps = rights[0]!;

  const builder = new SpanBuilder();
  const meadow = paint.meadow.map((hex) => rgb(hex));
  const forest = rgb(paint.forest);
  const scree = paint.scree.map((hex) => rgb(hex));
  const shore = rgb(paint.shore);
  const uv: Uv = [0, 0];
  const colorOf = (a: Vec3, b: Vec3, c: Vec3, key: number): Rgb => {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const steep = 1 - ny / Math.max(1e-6, Math.hypot(nx, ny, nz));
    const height = Math.max(a.y, b.y, c.y) - sea;
    const roll = hash2(key, 7, seed + 65);
    const wood = noise2(a.x / 60, a.z / 60, seed + 66);
    if (height < 3.5) return shore;
    let color = meadow[Math.floor(roll * 4)];
    if (wood > 0.1) color = mixRgb(color, forest, 0.7);
    return mixRgb(color, scree[Math.floor(roll * 3)], smoothstep((steep - paint.bareFrom) / 0.22));
  };
  const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, key: number): void => {
    for (const [k, [p, q, r]] of [[a, b, c], [a, c, d]].entries()) {
      const color = colorOf(p, q, r, key * 2 + k);
      builder.tri(p, q, r, [uv, uv, uv], [color, color, color]);
    }
  };
  builder.span(0, 0);
  for (let i = 0; i < flankRows.length - 1; i++) {
    if (flankRows[i].isOpen && flankRows[i + 1].isOpen) continue;
    for (let k = 0; k < leftSteps.length - 1; k++) face(lefts[i][k + 1], lefts[i][k], lefts[i + 1][k], lefts[i + 1][k + 1], i * 64 + k);
    for (let k = 0; k < rightSteps.length - 1; k++) face(rights[i][k], rights[i][k + 1], rights[i + 1][k + 1], rights[i + 1][k], i * 64 + k + 32);
    if (flankRows[i].isBeyond && flankRows[i + 1].isBeyond) {
      face(lefts[i][0], flankRows[i].center, flankRows[i + 1].center, lefts[i + 1][0], i * 64 + 60);
      face(flankRows[i].center, rights[i][0], rights[i + 1][0], flankRows[i + 1].center, i * 64 + 61);
    }
  }

  const trees = scatterTrees(flankRows, lefts, rights, sea, seed, plants.woodColors);
  const mesh = builder.build(material, { receive: false });
  mesh.setWindow(-Infinity, 0, Infinity);
  return { mesh, trees };
}

/** Woods on the mountainside, thickest where the flank is painted dark green. */
function scatterTrees(rows: readonly FlankRow[], lefts: readonly Vec3[][], rights: readonly Vec3[][], sea: number, seed: number, colors: readonly number[]): InstanceItem[] {
  const items: InstanceItem[] = [];
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const greens = colors.map((hex) => rgb(hex));
  for (let i = 0; i < rows.length - 1; i++) {
    if (rows[i].isOpen || rows[i + 1].isOpen) continue;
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
