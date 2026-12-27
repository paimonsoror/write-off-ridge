import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';
import type { Centerline } from './centerline.ts';
import { ROAD_HALF } from './course-plan.ts';
import type { ParkedPlan, RampPlan } from './course-plan.ts';
import { PLOUGH, SINK, SNOWED_CAR, TRACTOR, barrierCorners, bumpStations, rampStart, rampStations, washboardStations } from './hazard-shapes.ts';
import type { Station } from './hazard-shapes.ts';
import { sceneryMaterial } from './materials.ts';
import { PILLAR_SINK, RAIL_BOTTOM, RAIL_THICKNESS, RAIL_TOP, pillarRotation, railLateral } from './layout.ts';
import type { Course } from './layout.ts';
import { buildMasonry } from './masonry.ts';
import { createRng, lerp } from './rng.ts';
import { InstanceField, SpanBuilder, rgb, scaleRgb } from './span-mesh.ts';
import type { InstanceItem, Rgb, SpanMesh, Uv } from './span-mesh.ts';
import {
  DECAL,
  RAMP_U,
  barrierTexture,
  bumpTexture,
  decalTexture,
  pillarTexture,
  rampTexture,
} from './textures.ts';

/** Meshes for everything you can hit, built from the same profiles as the colliders. */

export interface HazardMeshes {
  spans: SpanMesh[];
  fields: InstanceField[];
  dispose(): void;
}

const SHADOW_M = 120;
const WHITE: Rgb = [1, 1, 1];

export function buildHazardMeshes(course: Course, anisotropy: number): HazardMeshes {
  const ramps = new SpanBuilder();
  const bumps = new SpanBuilder();
  const barriers = new SpanBuilder();
  const steel = new SpanBuilder();
  const decals = new SpanBuilder();
  const { line, plan } = course;

  for (const ramp of plan.ramps) if (ramp.isDrawn !== false) addRamp(ramps, line, ramp);
  for (const bump of plan.bumps) {
    bumps.span(bump.s, bump.s + bump.length);
    addProfile(bumps, line, bumpStations(bump), bump.lateral - bump.halfWidth, bump.lateral + bump.halfWidth);
  }
  for (const board of plan.washboards) {
    bumps.span(board.s, board.s + board.ridges * board.pitch);
    addProfile(bumps, line, washboardStations(board), board.lateral - board.halfWidth, board.lateral + board.halfWidth, board.pitch);
  }
  for (const barrier of plan.barriers) {
    barriers.span(barrier.s0, barrier.s1);
    addBarrier(barriers, barrierCorners(line, barrier));
  }
  const { masonry } = course.spec.land;
  if (!masonry) addRails(steel, course);
  for (const parked of plan.parked) (parked.kind === 'car' ? addSnowedCar : parked.kind === 'tractor' ? addTractor : addPlough)(steel, line, parked);
  addDecals(decals, course);

  const textures = {
    ramp: rampTexture(anisotropy),
    bump: bumpTexture(anisotropy),
    barrier: barrierTexture(anisotropy),
    pillar: pillarTexture(anisotropy),
    decal: decalTexture(anisotropy),
  };
  const lambert = (name: string, map: THREE.Texture | null): THREE.MeshLambertMaterial => sceneryMaterial({ name, map, vertexColors: true });
  const materials = {
    ramp: lambert('ramp', textures.ramp),
    bump: lambert('bump', textures.bump),
    barrier: lambert('barrier', textures.barrier),
    steel: lambert('steel', null),
    pillar: sceneryMaterial({ name: 'pillar', map: textures.pillar, color: course.spec.paint.column }),
    decal: sceneryMaterial({
      name: 'road-paint',
      map: textures.decal,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetUnits: -4,
    }, onTopOfRoad),
  };

  const old = masonry && buildMasonry(course, masonry);
  return {
    spans: [
      ramps.build(materials.ramp, { shadowRange: SHADOW_M }),
      bumps.build(materials.bump),
      barriers.build(materials.barrier, { shadowRange: SHADOW_M }),
      steel.build(materials.steel, { shadowRange: SHADOW_M }),
      decals.build(materials.decal),
    ],
    fields: old?.fields ?? buildPillars(course, materials.pillar),
    dispose: () => {
      old?.dispose();
      for (const texture of Object.values(textures)) texture.dispose();
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}

// ------------------------------------------------------------------ ramps, bumps, barriers

/** 0 = one chevron, 1 = two, 2 = three. */
export function steepnessClass(ramp: RampPlan): 0 | 1 | 2 {
  return ramp.angle < 7 ? 0 : ramp.angle < 9.5 ? 1 : 2;
}

function addRamp(out: SpanBuilder, line: Centerline, plan: RampPlan): void {
  const stations = rampStations(plan);
  const start = stations[0].s;
  const length = stations[stations.length - 1].s - start;
  const left = plan.lateral - plan.halfWidth;
  const right = plan.lateral + plan.halfWidth;
  const [u0, u1] = RAMP_U.deck[steepnessClass(plan)];
  const [e0, e1] = RAMP_U.side;
  out.span(start, plan.lip);
  for (let i = 1; i < stations.length; i++) {
    const p = stations[i - 1];
    const q = stations[i];
    const v0 = (p.s - start) / length;
    const v1 = (q.s - start) / length;
    const a = line.point(p.s, left, p.h);
    const b = line.point(p.s, right, p.h);
    const c = line.point(q.s, right, q.h);
    const d = line.point(q.s, left, q.h);
    out.quad(a, b, c, d, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], WHITE);
    // Sides: stripes in metres, so they don't stretch.
    const low = { a: line.point(p.s, left, -SINK), b: line.point(p.s, right, -SINK), c: line.point(q.s, right, -SINK), d: line.point(q.s, left, -SINK) };
    const w = (s: number): number => 0.02 + ((s - start) / 16) * 0.96;
    const top = (h: number): number => e0 + ((h + SINK) / 3) * (e1 - e0);
    out.quad(low.d, low.a, a, d, [[e0, w(q.s)], [e0, w(p.s)], [top(p.h), w(p.s)], [top(q.h), w(q.s)]], scaleRgb(WHITE, 0.94));
    out.quad(low.b, low.c, c, b, [[e0, w(p.s)], [e0, w(q.s)], [top(q.h), w(q.s)], [top(p.h), w(p.s)]], scaleRgb(WHITE, 0.94));
  }
  const end = stations[stations.length - 1];
  const a = line.point(end.s, right, -SINK);
  const b = line.point(end.s, left, -SINK);
  const c = line.point(end.s, left, end.h);
  const d = line.point(end.s, right, end.h);
  out.quad(a, b, c, d, [[e0, 0.1], [e0, 0.4], [e1, 0.4], [e1, 0.1]], scaleRgb(WHITE, 0.7));
}

/** Extruded side profile with stripes every 2 m across the road. */
function addProfile(out: SpanBuilder, line: Centerline, stations: readonly Station[], left: number, right: number, repeat = 0): void {
  const start = stations[0].s;
  const length = stations[stations.length - 1].s - start;
  const v = (s: number): number => (repeat > 0 ? (s - start) / repeat : (s - start) / length) * 0.7;
  const normalAt = (i: number): Vec3 => {
    const p = stations[Math.max(0, i - 1)];
    const q = stations[Math.min(stations.length - 1, i + 1)];
    const slope = (q.h - p.h) / (q.s - p.s);
    const f = line.frame(stations[i].s);
    // Exaggerated so a 10 cm bump still catches the light.
    const k = -slope * 1.6;
    const l = Math.hypot(1, k);
    return { x: (f.up.x + f.tangent.x * k) / l, y: (f.up.y + f.tangent.y * k) / l, z: (f.up.z + f.tangent.z * k) / l };
  };
  for (let i = 1; i < stations.length; i++) {
    const p = stations[i - 1];
    const q = stations[i];
    const a = line.point(p.s, left, p.h);
    const b = line.point(p.s, right, p.h);
    const c = line.point(q.s, right, q.h);
    const d = line.point(q.s, left, q.h);
    const n0 = normalAt(i - 1);
    const n1 = normalAt(i);
    out.quad(a, b, c, d, [[left / 2, v(p.s)], [right / 2, v(p.s)], [right / 2, v(q.s)], [left / 2, v(q.s)]], WHITE, [n0, n0, n1, n1]);
    if (Math.max(p.h, q.h) < 0.02) continue;
    const lowA = line.point(p.s, left, -0.03);
    const lowB = line.point(p.s, right, -0.03);
    const lowC = line.point(q.s, right, -0.03);
    const lowD = line.point(q.s, left, -0.03);
    const uv: [Uv, Uv, Uv, Uv] = [[0, v(q.s)], [0, v(p.s)], [0.05, v(p.s)], [0.05, v(q.s)]];
    out.quad(lowD, lowA, a, d, uv, scaleRgb(WHITE, 0.75));
    out.quad(lowB, lowC, c, b, uv, scaleRgb(WHITE, 0.75));
  }
}

function addBarrier(out: SpanBuilder, corners: readonly Vec3[]): void {
  const [bl0, br0, tr0, tl0, bl1, br1, tr1, tl1] = corners;
  const length = Math.hypot(bl1.x - bl0.x, bl1.z - bl0.z);
  // Whole modules, each about 4 m, so joints line up with the ends.
  const modules = Math.max(1, Math.round(length / 4));
  const mix = (p: Vec3, q: Vec3, t: number): Vec3 => ({ x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t), z: lerp(p.z, q.z, t) });
  for (let i = 0; i < modules; i++) {
    const t0 = i / modules;
    const t1 = (i + 1) / modules;
    const uv: [Uv, Uv, Uv, Uv] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    out.quad(mix(bl1, bl0, 1 - t1), mix(bl1, bl0, 1 - t0), mix(tl1, tl0, 1 - t0), mix(tl1, tl0, 1 - t1), uv);
    out.quad(mix(br0, br1, t0), mix(br0, br1, t1), mix(tr0, tr1, t1), mix(tr0, tr1, t0), uv);
    out.quad(mix(tl0, tl1, t0), mix(tr0, tr1, t0), mix(tr0, tr1, t1), mix(tl0, tl1, t1), [[0, 0.95], [0.1, 0.95], [0.1, 0.99], [0, 0.99]]);
  }
  // Squeeze three stripes onto the narrow end: it is the part most worth seeing.
  const end: [Uv, Uv, Uv, Uv] = [[0.03, 0.42], [0.72, 0.42], [0.66, 0.9], [0.09, 0.9]];
  out.quad(bl0, br0, tr0, tl0, end);
  out.quad(br1, bl1, tl1, tr1, end);
}

// ------------------------------------------------------------------ guard rails

const RAIL_FACE = rgb(0xdfe5ea);
const RAIL_GROOVE = rgb(0x8d979f);
const RAIL_BACK = rgb(0x9aa4ac);
const POST = rgb(0x5f6a73);
const END_CAP = rgb(0xffb01f);

/** Corrugated beams filling the collider's inner face, on posts behind it. */
function addRails(out: SpanBuilder, course: Course): void {
  const { line } = course;
  // [inset from the inner face, height, shade]. Two beams with a dark slot between.
  const profile: readonly (readonly [number, number, Rgb])[] = [
    [0.1, RAIL_BOTTOM + 0.18, RAIL_GROOVE],
    [0, RAIL_BOTTOM + 0.27, RAIL_FACE],
    [0.07, RAIL_BOTTOM + 0.4, RAIL_GROOVE],
    [0, RAIL_BOTTOM + 0.53, RAIL_FACE],
    [0.1, RAIL_BOTTOM + 0.62, RAIL_GROOVE],
    [0.1, RAIL_TOP - 0.34, RAIL_GROOVE],
    [0, RAIL_TOP - 0.25, RAIL_FACE],
    [0, RAIL_TOP - 0.08, RAIL_FACE],
    [0.1, RAIL_TOP, RAIL_FACE],
    [0.2, RAIL_TOP, RAIL_BACK],
  ];
  const uv: [Uv, Uv, Uv, Uv] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const run of course.rails) {
    const lastIndex = run.s.length - 1;
    const { side } = run;
    /** Mirrored, a face has to be wound the other way round. */
    const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: Rgb | readonly [Rgb, Rgb, Rgb, Rgb]): void =>
      side > 0 ? out.quad(a, b, c, d, uv, color) : out.quad(b, a, d, c, uv, typeof color[0] === 'number' ? color : ([color[1], color[0], color[3], color[2]] as [Rgb, Rgb, Rgb, Rgb]));
    for (let i = 0; i <= lastIndex; i++) {
      const s = run.s[i];
      const f = line.frame(s);
      out.span(s, i < lastIndex ? run.s[i + 1] : s + 0.1);
      const post = line.point(s, railLateral(run, s) + side * 0.2, RAIL_TOP / 2 - 0.2);
      const k = (v: Vec3, l: number): Vec3 => ({ x: v.x * l, y: v.y * l, z: v.z * l });
      out.box(post, k(f.right, 0.07), k(f.up, RAIL_TOP / 2 + 0.15), k(f.tangent, -0.06), POST);
      if (i === lastIndex) continue;
      const n = run.s[i + 1];
      for (let j = 1; j < profile.length; j++) {
        const [in0, h0, c0] = profile[j - 1];
        const [in1, h1, c1] = profile[j];
        // The slot between the beams is open.
        if (j === 5) continue;
        const a = line.point(n, railLateral(run, n) + side * in0, h0);
        const b = line.point(s, railLateral(run, s) + side * in0, h0);
        const c = line.point(s, railLateral(run, s) + side * in1, h1);
        const d = line.point(n, railLateral(run, n) + side * in1, h1);
        quad(a, b, c, d, [c0, c0, c1, c1]);
      }
      for (const [low, high] of [[RAIL_BOTTOM + 0.18, RAIL_BOTTOM + 0.62], [RAIL_TOP - 0.34, RAIL_TOP]]) {
        quad(
          line.point(s, railLateral(run, s) + side * 0.11, low), line.point(n, railLateral(run, n) + side * 0.11, low),
          line.point(n, railLateral(run, n) + side * 0.11, high), line.point(s, railLateral(run, s) + side * 0.11, high), RAIL_BACK);
      }
    }
    // Bright terminals wherever a run starts or stops.
    for (const s of [run.s[0], run.s[lastIndex]]) {
      const f = line.frame(s);
      const c = line.point(s, railLateral(run, s) + (side * RAIL_THICKNESS) / 2, (RAIL_TOP + RAIL_BOTTOM) / 2);
      out.span(s, s);
      out.box(
        c,
        { x: (f.right.x * RAIL_THICKNESS) / 2, y: (f.right.y * RAIL_THICKNESS) / 2, z: (f.right.z * RAIL_THICKNESS) / 2 },
        { x: (f.up.x * (RAIL_TOP - RAIL_BOTTOM)) / 2, y: (f.up.y * (RAIL_TOP - RAIL_BOTTOM)) / 2, z: (f.up.z * (RAIL_TOP - RAIL_BOTTOM)) / 2 },
        { x: -f.tangent.x * 0.08, y: -f.tangent.y * 0.08, z: -f.tangent.z * 0.08 },
        END_CAP,
      );
    }
  }
}

// ------------------------------------------------------------------ the plough

type PlaceBox = (x: number, y: number, ahead: number, hx: number, hy: number, hz: number, color: Rgb) => void;

/** Boxes in a road frame: metres right, up and ahead of `base`, then half sizes. */
function boxesAt(out: SpanBuilder, f: ReturnType<Centerline['frame']>, base: Vec3): PlaceBox {
  return (x, y, ahead, hx, hy, hz, color) =>
    out.box(
      {
        x: base.x + f.right.x * x + f.up.x * y + f.tangent.x * ahead,
        y: base.y + f.right.y * x + f.up.y * y + f.tangent.y * ahead,
        z: base.z + f.right.z * x + f.up.z * y + f.tangent.z * ahead,
      },
      { x: f.right.x * hx, y: f.right.y * hx, z: f.right.z * hx },
      { x: f.up.x * hy, y: f.up.y * hy, z: f.up.z * hy },
      { x: -f.tangent.x * hz, y: -f.tangent.y * hz, z: -f.tangent.z * hz },
      color,
    );
}

/** Mostly snow by now, with a parking ticket. */
function addSnowedCar(out: SpanBuilder, line: Centerline, { s, lateral }: ParkedPlan): void {
  const { halfWidth: w, halfHeight, halfLength: l } = SNOWED_CAR;
  const box = boxesAt(out, line.frame(s), line.point(s, lateral));
  const paint = rgb([0xe2251f, 0x12a37f, 0xffc91a, 0x8e3bd1, 0xff7a14][Math.round(s) % 5]!);
  const [snow, shade, dark, red] = [WHITE, rgb(0xd3e0ff), rgb(0x26305a), rgb(0xff3b30)];
  const top = halfHeight * 2;
  out.span(s - l, s + l);
  box(0, 0.5, 0, w, 0.3, l, paint);
  box(0, 0.98, -0.15, w * 0.86, 0.22, l * 0.56, dark);
  for (const x of [-w * 0.8, w * 0.8]) for (const ahead of [-1.3, 1.3]) box(x, 0.24, ahead, 0.13, 0.26, 0.32, dark);
  for (const x of [-w * 0.74, w * 0.74]) box(x, 0.62, -l, 0.14, 0.09, 0.03, red);
  box(0, 0.42, -l, 0.26, 0.08, 0.03, snow);
  // Snow: on the roof, the bonnet and the boot, sagging a little at the edges.
  box(0, top - 0.14, -0.15, w * 0.92, 0.16, l * 0.6, snow);
  box(0, top + 0.06, -0.15, w * 0.74, 0.12, l * 0.46, snow);
  box(0, 0.88, 1.45, w * 0.98, 0.1, 0.72, snow);
  box(0, 0.88, -1.68, w * 0.98, 0.1, 0.44, snow);
  for (const x of [-w, w]) box(x * 1.02, 0.1, 0, 0.16, 0.14, l * 0.96, shade);
  box(w * 0.36, 1.0, -l * 0.7, 0.13, 0.09, 0.04, rgb(0xffe14a));
}

/** Coming the other way, very slowly: it stopped some time ago. Whoever drives it sits on the seat. */
function addTractor(out: SpanBuilder, line: Centerline, { s, lateral }: ParkedPlan): void {
  const { halfWidth: w, halfLength: l, lights } = TRACTOR;
  const box = boxesAt(out, line.frame(s), line.point(s, lateral));
  const [red, dark, tire, cream, lamp, steel] = [rgb(0xd8341f), rgb(0x2c2f36), rgb(0x23252b), rgb(0xf3e6c4), rgb(0xfffbe0), rgb(0x9aa0a6)];
  out.span(s - l, s + l);
  // Its nose points up the course, so ahead is behind.
  box(0, 0.95, -0.75, 0.42, 0.36, 0.95, red);
  box(0, 0.9, -l + 0.06, 0.36, 0.3, 0.05, cream);
  for (let i = -2; i <= 2; i++) box(i * 0.13, 0.9, -l + 0.02, 0.02, 0.28, 0.03, dark);
  box(0, 0.62, 0.1, 0.3, 0.2, 1.5, dark);
  for (const side of [-1, 1]) {
    // Two boxes, tall and long, pass for a wheel at this distance.
    for (const [ry, rz] of [[0.86, 0.5], [0.5, 0.86]] as const) {
      box(side * (w - 0.2), 0.88, 0.95, 0.2, ry * 0.95, rz * 0.95, tire);
      box(side * (w - 0.32), 0.44, -1.15, 0.13, ry * 0.5, rz * 0.5, tire);
    }
    box(side * (w - 0.2), 1.72, 0.95, 0.24, 0.06, 0.82, red);
    box(side * (w - 0.01), 0.88, 0.95, 0.03, 0.26, 0.26, cream);
  }
  for (const [x, y] of lights) {
    box(x, y, -l + 0.14, 0.17, 0.17, 0.16, red);
    box(x, y, -l - 0.03, 0.14, 0.14, 0.03, lamp);
  }
  box(0.2, 1.72, -1.05, 0.05, 0.42, 0.05, steel);
  box(0, 1.28, 0.55, 0.34, 0.06, 0.4, dark);
  box(0, 1.5, 0.98, 0.34, 0.28, 0.06, dark);
  box(0, 1.42, -0.02, 0.24, 0.24, 0.03, dark);
}

/** Seen mostly from behind, in the last second before you join it. Stays inside its two colliders. */
function addPlough(out: SpanBuilder, line: Centerline, { s, lateral }: ParkedPlan): void {
  const f = line.frame(s);
  const { halfWidth: w, halfLength: l, blade, bladeHalfWidth } = PLOUGH;
  const orange = rgb(0xff7a14);
  const [dark, tire, glass, cream, yellow, red] = [rgb(0x2a3350), rgb(0x1c2233), rgb(0x9fe0ff), rgb(0xf8f5ec), rgb(0xffc91a), rgb(0xe2251f)];
  const box = boxesAt(out, f, line.point(s, lateral));
  out.span(s - l, s + l + blade);
  box(0, 0.72, 0, w * 0.86, 0.2, l * 0.98, dark);
  for (const side of [-1, 1]) for (const ahead of [-2.5, -1.2, 2.3]) box(side * (w - 0.18), 0.5, ahead, 0.18, 0.5, 0.52, tire);
  // Grit hopper, with the stripes that were supposed to prevent this.
  box(0, 1.78, -1.35, w, 0.86, 2.2, orange);
  box(0, 2.68, -1.35, w * 0.88, 0.08, 2.05, dark);
  for (let i = 0; i < 8; i++) box(-w + (w / 4) * (i + 0.5), 1.16, -l + 0.12, w / 8, 0.17, 0.1, i % 2 ? red : cream);
  for (const side of [-1, 1]) box(side * w * 0.72, 1.62, -l + 0.12, 0.2, 0.13, 0.06, red);
  box(0, 2.1, -l + 0.13, w * 0.5, 0.26, 0.05, yellow);
  // Cab.
  box(0, 1.5, 2.2, w * 0.94, 0.7, 1.25, orange);
  box(0, 2.4, 2, w * 0.86, 0.32, 0.95, glass);
  box(0, 2.8, 2, w * 0.92, 0.1, 1.05, orange);
  for (const side of [-1, 1]) box(side * 0.7, 2.94, 2, 0.16, 0.06, 0.16, yellow);
  // Blade, set over to one side.
  for (let i = 0; i < 6; i++) box(-bladeHalfWidth + (bladeHalfWidth / 3) * (i + 0.5), 0.62, l + 0.35 + i * 0.1, bladeHalfWidth / 6, 0.58, 0.12, i % 2 ? yellow : dark);
}

// ------------------------------------------------------------------ pillars

function buildPillars(course: Course, material: THREE.Material): InstanceField[] {
  const { line, plan } = course;
  const round = new THREE.CylinderGeometry(1, 1, 1, 20, 1);
  const square = new THREE.BoxGeometry(2, 1, 2);
  // Caps sample the plain concrete near the top of the sheet.
  for (const geometry of [round, square]) {
    const normal = geometry.getAttribute('normal');
    const uvs = geometry.getAttribute('uv');
    for (let i = 0; i < normal.count; i++) if (Math.abs(normal.getY(i)) > 0.9) uvs.setXY(i, uvs.getX(i) * 0.1, 0.9 + uvs.getY(i) * 0.02);
  }
  const items = (isRound: boolean): InstanceItem[] =>
    plan.pillars.filter((p) => p.round === isRound).map((p) => {
      const base = line.point(p.s, p.lateral);
      const q = isRound ? { x: 0, y: 0, z: 0, w: 1 } : pillarRotation(line, p.s);
      return {
        s: p.s,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(base.x, base.y + p.height / 2 - PILLAR_SINK, base.z),
          new THREE.Quaternion(q.x, q.y, q.z, q.w),
          new THREE.Vector3(p.size, p.height, p.size),
        ),
      };
    });
  return [
    new InstanceField(round, material, items(true), { cast: true, receive: true }),
    new InstanceField(square, material, items(false), { cast: true, receive: true }),
  ];
}

// ------------------------------------------------------------------ road decals

/**
 * Paint counts as 0.3% nearer than it is, enough for the few millimetres it dips under a curved road. An offset by slope has no limit: with the camera close to
 * the ground it would lift paint in front of the barrier that stands before it.
 */
function onTopOfRoad(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  gl_Position.z += projectionMatrix[3][2] * 0.003;');
}

type DecalKey = keyof typeof DECAL;

function addDecals(out: SpanBuilder, course: Course): void {
  const { line, plan } = course;
  const rng = createRng(plan.seed + 1000);

  /** A strip of road-hugging quads along `path`, split so it follows the surface. */
  const strip = (key: DecalKey, s0: number, s1: number, lateral: (t: number) => number, halfWidth: number, options: { step?: number; color?: Rgb; lift?: number } = {}): void => {
    const [u0, v0, u1, v1] = DECAL[key];
    const count = Math.max(1, Math.ceil((s1 - s0) / (options.step ?? 4)));
    const lift = options.lift ?? 0.012;
    out.span(s0, s1);
    for (let i = 0; i < count; i++) {
      const t0 = i / count;
      const t1 = (i + 1) / count;
      const p = lerp(s0, s1, t0);
      const q = lerp(s0, s1, t1);
      const l0 = lateral(t0);
      const l1 = lateral(t1);
      const n0 = line.frame(p).up;
      const n1 = line.frame(q).up;
      out.quad(
        line.point(p, l0 - halfWidth, lift), line.point(p, l0 + halfWidth, lift),
        line.point(q, l1 + halfWidth, lift), line.point(q, l1 - halfWidth, lift),
        [[u0, lerp(v0, v1, t0)], [u1, lerp(v0, v1, t0)], [u1, lerp(v0, v1, t1)], [u0, lerp(v0, v1, t1)]],
        options.color ?? WHITE,
        [n0, n0, n1, n1],
      );
    }
  };
  const at = (value: number) => (): number => value;

  // Rumble strips on both edges through every real bend.
  for (let s = -40; s < plan.lengthM + 180; s += 4) {
    if (Math.abs(line.curvature(s + 2)) < 1 / 1100) continue;
    if (plan.gaps.some((g) => s + 4 > g.s0 && s < g.s1) || plan.drops.some((d) => s + 4 > d.s0 && s < d.s1)) continue;
    for (const side of [-1, 1]) strip('rumble', s, s + 4, at(side * 7.76), 0.26, { lift: 0.018 });
  }

  // Panic braking ahead of hazards: two wheels each, wandering toward where people aimed.
  const skid = (end: number, target: number, length: number): void => {
    const start = target + rng.range(-2.4, 2.4);
    const bend = rng.range(-0.8, 0.8);
    const path = (t: number): number => lerp(start, target, t * t) + bend * Math.sin(t * Math.PI);
    for (const wheel of [-0.75, 0.75]) strip('skid', end - length, end, (t) => path(t) + wheel, 0.15);
  };
  for (const b of plan.bumps) if (b.halfWidth > 3 && rng.chance(0.7)) skid(b.s - rng.range(0, 3), b.lateral + rng.range(-2.5, 2.5), rng.range(14, 30));
  for (const g of plan.gaps) for (let i = 0; i < 2; i++) skid(g.s0 - 17 - i * 4, rng.range(-5, 5), rng.range(22, 36));
  for (const d of plan.drops) for (let i = 0; i < 2; i++) skid(d.s0 - 1.5, rng.range(-5, 5), rng.range(18, 34));
  for (const p of plan.pillars) if (Math.abs(p.lateral) < 7 && rng.chance(0.42)) skid(p.s - p.size, p.lateral, rng.range(14, 28));
  for (const n of plan.narrows) skid(n.s - 4, n.lateral + rng.range(-1, 1), rng.range(18, 30));
  // Landing marks.
  for (const r of plan.ramps) if (r.isDrawn !== false) skid(r.lip + rng.range(36, 60), r.lateral + rng.range(-0.6, 0.6), rng.range(10, 18));

  // Black and yellow along every edge the road falls away from, with bars that close up toward it:
  // from the driver's seat the void itself is hidden until far too late.
  const countdown = [5.2, 9.6, 15.2, 22.2];
  for (const g of plan.gaps) {
    strip('lip', g.s0 - 2.4, g.s0, at(0), ROAD_HALF, { lift: 0.014 });
    strip('lip', g.s1 + 0.05, g.s1 + 0.8, at(0), ROAD_HALF);
    countdown.forEach((back) => strip('lip', g.s0 - back, g.s0 - back + 1, at(0), ROAD_HALF, { lift: 0.014 }));
  }
  for (const d of plan.drops) {
    strip('lip', d.s0 - 2.4, d.s0, at(0), ROAD_HALF);
    countdown.forEach((back) => strip('lip', d.s0 - back, d.s0 - back + 1, at(0), ROAD_HALF));
  }

  // Painted instructions: white on asphalt, dark on snow.
  const color = course.spec.season === 'winter' ? rgb(0x1f3f9e) : WHITE;
  for (const m of plan.roadMarks) if (m.text === 'slow') strip(m.text, m.s, m.s + m.length, at(m.lateral), m.halfWidth, { color });
  for (const r of plan.ramps) {
    const start = rampStart(r);
    if (r.isDrawn === false) continue;
    for (const back of [15, 27]) {
      if (plan.ramps.some((o) => o !== r && Math.abs(o.lateral - r.lateral) < 3 && o.lip > start - back - 6 && o.lip < start)) continue;
      strip('arrow', start - back, start - back + 5.5, at(r.lateral), 0.8, { color });
    }
  }
  for (const d of plan.drops) for (const lateral of [-4, 4]) strip('brace', d.s0 - 34, d.s0 - 25, at(lateral), 2.1, { color });
  for (const m of plan.roadMarks) if (m.text !== 'slow') strip(m.text, m.s, m.s + m.length, at(m.lateral), m.halfWidth, { color });

  // Contact shading: grounds everything, including what is beyond the shadow map.
  for (const p of plan.pillars) strip('shadow', p.s - p.size * 2.1, p.s + p.size * 2.1, at(p.lateral), p.size * 2.1, { step: 9 });
  for (const b of plan.barriers) {
    const long = b.s1 - b.s0;
    const middle = DECAL.shadow;
    const v = (middle[1] + middle[3]) / 2;
    out.span(b.s0, b.s1);
    const count = Math.ceil(long / 4);
    for (let i = 0; i < count; i++) {
      const s0 = b.s0 + (long * i) / count;
      const s1 = b.s0 + (long * (i + 1)) / count;
      const l0 = lerp(b.lateral0, b.lateral1, i / count);
      const l1 = lerp(b.lateral0, b.lateral1, (i + 1) / count);
      const w = 1.1 * Math.hypot(1, (b.lateral1 - b.lateral0) / long);
      const n = line.frame(s0).up;
      out.quad(
        line.point(s0, l0 - w, 0.011), line.point(s0, l0 + w, 0.011), line.point(s1, l1 + w, 0.011), line.point(s1, l1 - w, 0.011),
        [[middle[0], v], [middle[2], v], [middle[2], v], [middle[0], v]], WHITE, [n, n, n, n]);
    }
  }
  strip('checker', plan.lengthM, plan.lengthM + 3, at(0), ROAD_HALF);
  strip('checker', 2, 3.6, at(0), ROAD_HALF);

  // Wear and repairs, placed at random so the asphalt never visibly repeats.
  const isBroken = (s0: number, s1: number): boolean =>
    plan.gaps.some((g) => s1 > g.s0 - 1.2 && s0 < g.s1 + 1) || plan.drops.some((d) => s1 > d.s0 - 1.7 && s0 < d.s1 + 0.2);
  const wear = course.spec.season === 'winter' ? 0 : Math.round((190 * plan.lengthM) / 3200);
  for (let i = 0; i < wear; i++) {
    const s = rng.range(-30, plan.lengthM + 185);
    const kind = rng.next();
    const [key, length, halfWidth, lateral]: [DecalKey, number, number, number] =
      kind < 0.36 ? ['crack', rng.range(4, 9), rng.range(0.45, 0.8), rng.range(-6.8, 6.8)]
        : kind < 0.56 ? ['crackWide', rng.range(4, 8), rng.range(1.2, 1.9), rng.range(-5.8, 5.8)]
          : kind < 0.8 ? ['resurfaced', rng.range(5, 16), 1.7, rng.pick([-6, -2, 2, 6])]
            : ['patch', rng.range(1.4, 3.6), rng.range(0.6, 1.4), rng.range(-6, 6)];
    if (!isBroken(s, s + length)) strip(key, s, s + length, at(lateral), halfWidth, { lift: 0.008 });
  }
}
