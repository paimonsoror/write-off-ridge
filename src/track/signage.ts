import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';
import type { Centerline } from './centerline.ts';
import { RAIL_LATERAL, ROAD_HALF } from './course-plan.ts';
import {
  BILLBOARD,
  END_WALL,
  GANTRY,
  GANTRY_BEAM_BOTTOM,
  GANTRY_BEAM_TOP,
  START_WALL_S,
  uprightOf,
  uprightRotation,
} from './layout.ts';
import { sceneryMaterial } from './materials.ts';
import type { Course, GantrySpec } from './layout.ts';
import { SpanBuilder, rgb } from './span-mesh.ts';
import type { Rgb, SpanMesh } from './span-mesh.ts';
import { signTexture, signUv } from './textures.ts';
import type { SignKey } from './textures.ts';

export interface Signage {
  spans: SpanMesh[];
  dispose(): void;
}

const STEEL = rgb(0xd5dbe0);
const STEEL_DARK = rgb(0x7f8a94);
const TIMBER = rgb(0x8a5a34);
const BOARD_BACK = rgb(0x6b747c);
const RED = rgb(0xe2251f);
const WHITE = rgb(0xf8f5ec);

/** Orthogonal axes to build furniture in: x right, y up, z back toward the driver. */
interface Basis {
  origin: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
}

function basisFrom(origin: Vec3, q: { x: number; y: number; z: number; w: number }): Basis {
  const rotation = new THREE.Quaternion(q.x, q.y, q.z, q.w);
  return {
    origin,
    x: new THREE.Vector3(1, 0, 0).applyQuaternion(rotation),
    y: new THREE.Vector3(0, 1, 0).applyQuaternion(rotation),
    z: new THREE.Vector3(0, 0, 1).applyQuaternion(rotation),
  };
}

function local(b: Basis, x: number, y: number, z: number): Vec3 {
  return {
    x: b.origin.x + b.x.x * x + b.y.x * y + b.z.x * z,
    y: b.origin.y + b.x.y * x + b.y.y * y + b.z.y * z,
    z: b.origin.z + b.x.z * x + b.y.z * y + b.z.z * z,
  };
}

function scale(v: Vec3, k: number): Vec3 {
  return { x: v.x * k, y: v.y * k, z: v.z * k };
}

class Furniture {
  readonly steel = new SpanBuilder();
  readonly signs = new SpanBuilder();

  span(s: number): void {
    this.steel.span(s - 1, s + 1);
    this.signs.span(s - 1, s + 1);
  }

  block(b: Basis, x: number, y: number, z: number, hx: number, hy: number, hz: number, color: Rgb): void {
    this.steel.box(local(b, x, y, z), scale(b.x, hx), scale(b.y, hy), scale(b.z, hz), color);
  }

  /** A straight member between two local points. */
  strut(b: Basis, from: readonly [number, number, number], to: readonly [number, number, number], half: number, color: Rgb): void {
    const p = new THREE.Vector3().copy(local(b, ...from) as THREE.Vector3);
    const q = new THREE.Vector3().copy(local(b, ...to) as THREE.Vector3);
    const axis = q.clone().sub(p);
    const length = axis.length();
    axis.normalize();
    const side = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const other = new THREE.Vector3().crossVectors(axis, side);
    this.steel.box(p.add(q).multiplyScalar(0.5), side.multiplyScalar(half), axis.multiplyScalar(length / 2), other.multiplyScalar(half), color);
  }

  /** A board facing the driver with artwork on the front and plain metal behind. */
  board(b: Basis, key: SignKey, x: number, y: number, z: number, halfWidth: number, halfHeight: number): void {
    const [u0, v0, u1, v1] = signUv(key);
    this.signs.quad(
      local(b, x - halfWidth, y - halfHeight, z), local(b, x + halfWidth, y - halfHeight, z),
      local(b, x + halfWidth, y + halfHeight, z), local(b, x - halfWidth, y + halfHeight, z),
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]],
    );
    this.block(b, x, y, z - 0.05, halfWidth, halfHeight, 0.045, BOARD_BACK);
  }
}

export function buildSignage(course: Course, anisotropy: number): Signage {
  const { line, plan, spec } = course;
  const out = new Furniture();

  course.gantries.forEach((gantry, i) => addGantry(out, line, gantry, `gantry-${i}`));

  course.billboards.forEach((board) => {
    out.span(board.s);
    const b = basisFrom(board.position, uprightOf(board.rotation));
    const { halfWidth, halfHeight, centerHeight, postOffset, postHalf } = BILLBOARD;
    out.board(b, `billboard-${board.art}`, 0, centerHeight, 0.1, halfWidth, halfHeight);
    if (course.terrain.isOpen(board.s)) {
      // Nothing to stand on out here, so it hangs off the edge of the deck.
      const root = -5.2 + 0.85;
      out.block(b, root, (centerHeight + halfHeight) / 2 - 0.4, -0.3, postHalf * 1.4, (centerHeight + halfHeight) / 2 + 0.4, postHalf * 1.4, STEEL_DARK);
      for (const [y0, x, y1] of [[-0.6, postOffset, centerHeight], [centerHeight, halfWidth, centerHeight], [centerHeight + halfHeight, postOffset, centerHeight + 0.3]] as const) out.strut(b, [root, y0, -0.3], [x, y1, -0.2], 0.09, STEEL_DARK);
    } else for (const side of [-1, 1]) {
      out.block(b, side * postOffset, (centerHeight + halfHeight - 4) / 2, -0.12, postHalf, (centerHeight + halfHeight + 4) / 2, postHalf, TIMBER);
      out.strut(b, [side * postOffset, centerHeight, -0.2], [side * postOffset, -0.6, -2], 0.09, TIMBER);
    }
    out.block(b, 0, centerHeight - halfHeight - 0.09, 0.02, halfWidth + 0.08, 0.09, 0.12, TIMBER);
    out.block(b, 0, centerHeight + halfHeight + 0.09, 0.02, halfWidth + 0.08, 0.09, 0.12, TIMBER);
  });

  /** Small sign on the verge, just behind the rail. */
  const roadside = (key: SignKey, s: number, size: number, aspect: number, height: number, lateral = course.terrain.isOpen(s) ? RAIL_LATERAL + 0.75 : RAIL_LATERAL + 0.95): void => {
    out.span(s);
    const b = basisFrom(line.point(s, lateral), uprightRotation(line.frame(s)));
    out.board(b, key, 0, height, 0.06, size * aspect, size);
    for (const side of aspect > 1.5 ? [-0.6, 0.6] : [0]) out.block(b, side * size * aspect, height / 2 - 0.3, -0.05, 0.05, height / 2 + 0.3 + size * 0.5, 0.05, STEEL_DARK);
  };

  for (let d = 200; d < plan.lengthM; d += 200) roadside(`distance-${d}`, d + 26, 0.52, 2, 2.3);

  const warn = (key: SignKey, s: number): void => roadside(key, s, 0.78, 1, 2.6);
  for (const [key, s] of spec.signs.warnings) warn(key, s);
  for (const g of plan.gaps) {
    warn('warn-gap', g.s0 - 95);
    warn('warn-gap', g.s0 - 48);
  }
  for (const d of plan.drops) {
    warn('warn-drop', d.s0 - 92);
    warn('warn-drop', d.s0 - 44);
  }
  for (const n of plan.narrows) if (n.length > 5) warn('warn-narrow', n.s - 62);

  // Chevron boards round the outside of each bend.
  for (let s = 20; s < plan.lengthM + 160; s += 15) {
    const curvature = line.curvature(s);
    if (Math.abs(curvature) < 1 / 620) continue;
    if (plan.gaps.some((g) => Math.abs(g.s0 - s) < 24) || plan.zones.some((z) => Math.abs(z.startM - s) < 8)) continue;
    if (curvature > 0 && course.terrain.isOpen(s)) {
      roadside('chevron-right', s, 0.55, 1, 2, -RAIL_LATERAL - 0.75);
    } else if (curvature > 0) {
      // Bolted to the rock, out of the way.
      out.span(s);
      const b = basisFrom(line.point(s, course.terrain.cliffFoot(s) + 0.12), uprightRotation(line.frame(s)));
      out.board(b, 'chevron-right', 0.1, 1.75, 0.05, 0.55, 0.55);
      out.block(b, 0.1, 0.6, -0.03, 0.05, 1.1, 0.05, STEEL_DARK);
    } else if (!plan.railBreaks.some(([a, c]) => s > a - 1 && s < c + 1)) {
      roadside('chevron-left', s, 0.55, 1, 2, RAIL_LATERAL + 0.75);
    }
  }

  // Marker poles either side of every edge.
  for (const edge of [...plan.gaps.flatMap((g) => [g.s0, g.s1]), ...plan.drops.map((d) => d.s0)]) {
    out.span(edge);
    for (const lateral of [course.terrain.cliffFoot(edge) + 0.1, RAIL_LATERAL + 0.45]) {
      const b = basisFrom(line.point(edge - 0.2, lateral), uprightRotation(line.frame(edge)));
      for (let k = 0; k < 6; k++) out.block(b, 0, 0.3 + k * 0.6, 0, 0.06, 0.3, 0.06, k % 2 ? WHITE : RED);
    }
  }

  // Feather flags down to the finish and around the start.
  const flagColors = [rgb(0xffc91a), rgb(0xe2251f), rgb(0x1c7ed6), rgb(0x2f9e44)];
  const flagStations = [-36, -24, -12, 0, 24, ...[-30, -22, -14, -6, 6, 14, 22, 30, 38, 46].map((d) => plan.lengthM + d)];
  flagStations.forEach((s, i) => {
    out.span(s);
    const b = basisFrom(line.point(s, RAIL_LATERAL + 1.15), uprightRotation(line.frame(s)));
    out.block(b, 0, 2.2, 0, 0.035, 2.6, 0.035, STEEL);
    const color = flagColors[i % flagColors.length];
    const sweep = [[0, 1.5, 0.62], [0.62, 2.6, 0.78], [0.78, 3.8, 0.7], [0.7, 4.75, 0]];
    for (const [w0, y, w1] of sweep) {
      const y1 = y === 1.5 ? 2.6 : y === 2.6 ? 3.8 : y === 3.8 ? 4.75 : 4.8;
      for (const z of [0.012, -0.012]) {
        const p = [local(b, 0.03, y, z), local(b, 0.03 + w0, y, z), local(b, 0.03 + w1, y1, z), local(b, 0.03, y1, z)];
        const quad = z > 0 ? p : [p[1], p[0], p[3], p[2]];
        out.steel.quad(quad[0], quad[1], quad[2], quad[3], [[0, 0], [1, 0], [1, 1], [0, 1]], color);
      }
    }
  });

  addStartDoor(out, line);
  addEndWall(out, line, course.endWallS);

  const texture = signTexture(anisotropy, spec.name, spec.signs);
  const signMaterial = sceneryMaterial({ name: 'sign', map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.12 });
  const steelMaterial = sceneryMaterial({ name: 'steel', vertexColors: true });
  return {
    spans: [out.signs.build(signMaterial), out.steel.build(steelMaterial, { shadowRange: 110 })],
    dispose: () => {
      texture.dispose();
      signMaterial.dispose();
      steelMaterial.dispose();
    },
  };
}

function addGantry(out: Furniture, line: Centerline, gantry: GantrySpec, board: SignKey): void {
  const { s } = gantry;
  const f = line.frame(s);
  const b = basisFrom(line.point(s, 0), uprightRotation(f));
  const { right, postHalf, beamHalfDepth: depth } = GANTRY;
  const { left } = gantry;
  const isGate = gantry.kind !== 'zone';
  const main = isGate ? RED : STEEL;
  out.span(s);
  // The road is banked, so each post finds its own ground.
  for (const x of [left, right]) {
    const ground = line.point(s, x).y - b.origin.y;
    out.block(b, x, (GANTRY_BEAM_TOP + ground - 0.5) / 2, 0, postHalf, (GANTRY_BEAM_TOP - ground + 0.5) / 2, postHalf, main);
    // The cliff-side post comes straight out of the rock, so only the other one has a footing.
    if (x === right) out.block(b, x, ground + 0.1, 0, postHalf + 0.12, 0.35, postHalf + 0.12, STEEL_DARK);
    if (isGate) for (let k = 0; k < 5; k++) out.block(b, x, ground + 1 + k * 1.2, 0, postHalf + 0.012, 0.3, postHalf + 0.012, WHITE);
  }
  const x0 = left - 0.4;
  const x1 = right + 0.4;
  const middle = (x0 + x1) / 2;
  const span = (x1 - x0) / 2;
  for (const y of [GANTRY_BEAM_BOTTOM + 0.07, GANTRY_BEAM_TOP - 0.07]) {
    for (const z of [-depth + 0.07, depth - 0.07]) out.block(b, middle, y, z, span, 0.07, 0.07, main);
  }
  const bays = 14;
  for (let i = 0; i < bays; i++) {
    const a = x0 + ((x1 - x0) * i) / bays;
    const c = x0 + ((x1 - x0) * (i + 1)) / bays;
    const [y0, y1] = i % 2 ? [GANTRY_BEAM_BOTTOM + 0.07, GANTRY_BEAM_TOP - 0.07] : [GANTRY_BEAM_TOP - 0.07, GANTRY_BEAM_BOTTOM + 0.07];
    out.strut(b, [a, y0, -depth + 0.07], [c, y1, -depth + 0.07], 0.04, STEEL_DARK);
    if (Math.abs((a + c) / 2) > 5.9) out.strut(b, [a, y0, depth - 0.07], [c, y1, depth - 0.07], 0.04, STEEL_DARK);
  }
  out.board(b, board, 0, (GANTRY_BEAM_BOTTOM + GANTRY_BEAM_TOP) / 2, depth + 0.03, 5.7, 0.98);
}

/** The shutter everyone drove in through, set into the rock behind the start line. */
function addStartDoor(out: Furniture, line: Centerline): void {
  // Seen from the start line looking back, so this one faces down the course.
  const facing = uprightRotation(line.frame(START_WALL_S));
  const b = basisFrom(line.point(START_WALL_S, 0), { x: -facing.z, y: facing.w, z: facing.x, w: -facing.y });
  out.span(START_WALL_S);
  const frame = rgb(0xe2dccf);
  out.block(b, 0, 6.7, -0.46, 8.8, 0.7, 0.5, frame);
  for (const side of [-1, 1]) out.block(b, side * 8.1, 2.9, -0.46, 0.7, 3.5, 0.5, frame);
  for (let i = -4; i <= 4; i++) out.block(b, i * 1.9, 6.7, 0.045, 0.45, 0.32, 0.01, i % 2 ? RED : rgb(0xffc91a));
  out.board(b, 'billboard-11', 0, 3, -0.08, 7.4, 3);
}

/** Water-filled blocks across the end of the road. */
function addEndWall(out: Furniture, line: Centerline, endWallS: number): void {
  const center = (RAIL_LATERAL - ROAD_HALF - 2) / 2;
  const half = (RAIL_LATERAL + ROAD_HALF + 2) / 2;
  const b = basisFrom(line.point(endWallS, center), uprightRotation(line.frame(endWallS)));
  out.span(endWallS);
  const blocks = 10;
  for (let i = 0; i < blocks; i++) {
    const x = -half + ((i + 0.5) * 2 * half) / blocks;
    out.block(b, x, END_WALL.halfHeight - 0.2, 0, half / blocks - 0.02, END_WALL.halfHeight, END_WALL.halfDepth, i % 2 ? WHITE : RED);
  }
}
