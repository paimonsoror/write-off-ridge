import * as THREE from 'three';
import { addBridge } from './bridge-mesh.ts';
import type { Vec3 } from '../shared/contract.ts';
import { sceneryMaterial } from './materials.ts';
import { addIdol, idolSpout } from './idols.ts';
import { START_WALL, START_WALL_S, archRing } from './layout.ts';
import type { Centerline } from './centerline.ts';
import type { Course } from './layout.ts';
import { clamp, createRng, hash2, lerp } from './rng.ts';
import { SpanBuilder, mixRgb, rgb, scaleRgb } from './span-mesh.ts';
import type { Rgb, SpanMesh, Uv } from './span-mesh.ts';
import { COL_CLIFF_BASE } from './terrain-grid.ts';
import { waterfallTexture } from './textures.ts';

/** Things to steer by and look at: rock arches, waterfalls, and life out over the bay. */
export interface Landmarks {
  spans: SpanMesh[];
  group: THREE.Group;
  update(dtSeconds: number): void;
  dispose(): void;
}

const FLAT: readonly [Uv, Uv, Uv, Uv] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const WHITE: Rgb = [1, 1, 1];

export function buildLandmarks(course: Course, seaLevel: number, rockMaterial: THREE.Material): Landmarks {
  const rock = new SpanBuilder();
  for (const arch of course.arches) addArch(rock, course, arch);
  addStartWall(rock, course);
  const water = new SpanBuilder();
  for (const s of course.spec.land.falls) addWaterfall(water, course, s);
  for (const i of course.spec.land.curtains ?? []) addCurtain(water, course, course.arches[i]!);
  for (const idol of course.idols) {
    addIdol(rock, idol, course.spec, rgb);
    addRibbon(water, idol.spec.s, idolSpout(idol, course.line));
  }

  const waterMap = waterfallTexture();
  const waterMaterial = sceneryMaterial({ name: 'waterfall', map: waterMap, vertexColors: true, transparent: true, depthWrite: false, emissive: 0x9fd4e8, emissiveIntensity: 0.18 });

  const group = new THREE.Group();
  const paint = sceneryMaterial({ name: 'landmark', vertexColors: true });
  const boats = (course.spec.land.life === 'bay' || course.spec.land.life === 'sails' ? boatField(course, seaLevel) : new SpanBuilder()).build(paint, { receive: false });
  boats.setWindow(-Infinity, 0, Infinity);
  const stacks = (course.spec.land.stacks ? stackField(course, seaLevel, course.spec.land.stacks) : new SpanBuilder()).build(rockMaterial, { receive: false });
  stacks.setWindow(-Infinity, 0, Infinity);
  const balloons = (course.spec.land.life === 'none' || course.spec.land.life === 'sails' ? new SpanBuilder() : balloonField(course)).build(paint, { receive: false });
  balloons.setWindow(-Infinity, 0, Infinity);
  const { bridge } = course.spec.land;
  const steel = new SpanBuilder();
  if (bridge) addBridge(steel, course, bridge);
  const drift = new THREE.Group();
  drift.add(balloons.root);
  for (const child of balloons.root.children) child.matrixAutoUpdate = true;
  group.add(boats.root, drift, stacks.root);

  let time = 0;
  return {
    spans: [rock.build(rockMaterial, { shadowRange: 120 }), water.build(waterMaterial), ...(bridge ? [steel.build(paint, { shadowRange: 110 })] : [])],
    group,
    update(dtSeconds) {
      time += dtSeconds;
      waterMap.offset.y = (time * 0.55) % 1;
      drift.position.y = Math.sin(time * 0.35) * 2.2;
      drift.position.x = Math.sin(time * 0.12) * 5;
    },
    dispose() {
      boats.dispose();
      balloons.dispose();
      stacks.dispose();
      waterMap.dispose();
      for (const material of [waterMaterial, paint]) material.dispose();
    },
  };
}

/** Radial bands per arch face. */
const ARCH_BANDS = 4;

function addArch(out: SpanBuilder, course: Course, arch: Course['arches'][number]): void {
  const { front, back } = archRing(course.line, arch);
  const beds = course.spec.paint.arch.map((hex) => rgb(hex));
  out.span(arch.s - arch.halfDepth, arch.s + arch.halfDepth);
  const base = front.inner[0].y;
  const { right, tangent } = course.line.frame(arch.s);
  const mix = (p: Vec3, q: Vec3, t: number): Vec3 => ({ x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t), z: lerp(p.z, q.z, t) });
  /** Beds carry on through the arch at constant heights, darker toward the bottom of each. */
  const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, key: number, shade = 1): void => {
    const y = (a.y + b.y + c.y + d.y) / 4;
    const bed = Math.abs(Math.floor((y - base + 30) / 3.4)) % beds.length;
    const tint = scaleRgb(beds[bed], shade * (0.84 + 0.26 * hash2(key, 4, 93)));
    const uv = (p: Vec3): Uv => [(p.x * (right.x + tangent.x) + p.z * (right.z + tangent.z)) / 12, p.y / 6];
    const at = (p: Vec3): Rgb => scaleRgb(tint, 0.9 + 0.1 * Math.min(1, Math.max(-1, (p.y - y) / 2)));
    out.quad(a, b, c, d, [uv(a), uv(b), uv(c), uv(d)], [at(a), at(b), at(c), at(d)]);
  };
  // Halve each hull edge so the slabs break into cliff-sized facets.
  const halves = front.inner.length * 2 - 1;
  const ringAt = (points: readonly Vec3[], i: number): Vec3 => (i % 2 === 0 ? points[i / 2] : mix(points[(i - 1) / 2], points[(i + 1) / 2], 0.5));
  for (let i = 1; i < halves; i++) {
    for (const [ring, isBack] of [[front, false], [back, true]] as const) {
      for (let k = 0; k < ARCH_BANDS; k++) {
        const [t0, t1] = [k / ARCH_BANDS, (k + 1) / ARCH_BANDS];
        const a = mix(ringAt(ring.inner, i - 1), ringAt(ring.outer, i - 1), t0);
        const b = mix(ringAt(ring.inner, i - 1), ringAt(ring.outer, i - 1), t1);
        const c = mix(ringAt(ring.inner, i), ringAt(ring.outer, i), t1);
        const d = mix(ringAt(ring.inner, i), ringAt(ring.outer, i), t0);
        const key = i * 16 + k + (isBack ? 8 : 0);
        if (isBack) face(d, c, b, a, key);
        else face(a, b, c, d, key);
      }
    }
    for (let k = 0; k < 2; k++) {
      const under = (n: number, t: number): Vec3 => mix(ringAt(front.inner, n), ringAt(back.inner, n), t);
      const over = (n: number, t: number): Vec3 => mix(ringAt(front.outer, n), ringAt(back.outer, n), t);
      face(under(i, k / 2), under(i, (k + 1) / 2), under(i - 1, (k + 1) / 2), under(i - 1, k / 2), i * 16 + 500 + k, 0.74);
      face(over(i - 1, k / 2), over(i - 1, (k + 1) / 2), over(i, (k + 1) / 2), over(i, k / 2), i * 16 + 600 + k);
    }
  }
  if (course.spec.season === 'winter' && arch.seed % 2 === 0) addIcicles(out, course.line, arch, beds);
  // Turf along the crown, spilling over the front.
  const turf = course.spec.paint.archCrown.map((hex) => rgb(hex));
  const lift = (p: Vec3, k: number, forward = 0): Vec3 => ({ x: p.x - tangent.x * forward, y: p.y + k, z: p.z - tangent.z * forward });
  for (let i = 1; i < halves; i++) {
    const [a, b, c, d] = [ringAt(front.outer, i - 1), ringAt(front.outer, i), ringAt(back.outer, i), ringAt(back.outer, i - 1)];
    if (Math.abs(a.y - b.y) > 2.4) continue;
    out.quad(lift(a, 0.15, 0.15), lift(b, 0.15, 0.15), lift(c, 0.15), lift(d, 0.15), FLAT, turf[i % 3]);
    const drop = (n: number): number => -0.4 - 0.8 * hash2(n, 6, arch.seed);
    out.quad(lift(a, drop(i - 1), 0.16), lift(b, drop(i), 0.16), lift(b, 0.15, 0.15), lift(a, 0.15, 0.15), FLAT, scaleRgb(turf[i % 3], 0.8));
  }
}

/** Ice hanging from the front edge of an arch, longest over the middle of the road. */
function addIcicles(out: SpanBuilder, line: Centerline, arch: Course['arches'][number], colors: readonly Rgb[]): void {
  const { front } = archRing(line, arch);
  const { tangent } = line.frame(arch.s);
  for (let i = 1; i < front.inner.length; i++) {
    const [a, b] = [front.inner[i - 1]!, front.inner[i]!];
    if (Math.abs(a.y - b.y) > Math.abs(a.x - b.x) * 1.2) continue;
    const count = Math.round(Math.hypot(a.x - b.x, a.z - b.z) / 0.75);
    for (let k = 0; k < count; k++) {
      const roll = hash2(i * 16 + k, 3, arch.seed + 11);
      const t = (k + roll) / count;
      const length = 0.5 + 2.6 * hash2(i * 16 + k, 7, arch.seed + 12) ** 3;
      const r = 0.1 + 0.07 * length;
      const top = { x: lerp(a.x, b.x, t) - tangent.x * 0.1, y: lerp(a.y, b.y, t) + 0.25, z: lerp(a.z, b.z, t) - tangent.z * 0.1 };
      const tip = { ...top, y: top.y - length - 0.25 };
      const rim = (n: number): Vec3 => ({ x: top.x + Math.cos(n * 1.571) * r, y: top.y, z: top.z - Math.sin(n * 1.571) * r });
      const [pale, tint] = [rgb(0xffffff), mixRgb(colors[(i + k) % colors.length]!, rgb(0xffffff), 0.7)];
      for (let n = 0; n < 4; n++) out.tri(rim(n + 1), rim(n), tip, [FLAT[0], FLAT[1], FLAT[2]], [tint, tint, pale]);
    }
  }
}

/** Rock face closing off the road behind the start. Facets only ever recede from the collider's front plane. */
function addStartWall(out: SpanBuilder, course: Course): void {
  const { line, plan, spec } = course;
  const beds = spec.paint.arch.map((hex) => rgb(hex));
  const f = line.frame(START_WALL_S);
  const flat = Math.hypot(f.tangent.x, f.tangent.z);
  const forward = { x: f.tangent.x / flat, z: f.tangent.z / flat };
  const { halfWidth, halfHeight } = START_WALL;
  out.span(START_WALL_S - 2, START_WALL_S);
  const columns = 13;
  const levels = 7;
  const at = (i: number, j: number, inset = 0): Vec3 => {
    const lateral = halfWidth - (2 * halfWidth * i) / columns;
    const depth = inset + (j / levels) * 1.1 + 0.5 * hash2(i, j, plan.seed + 91);
    const wobble = j === 0 || j === levels ? 0 : (hash2(i, j, plan.seed + 93) - 0.5) * 0.9;
    return {
      x: f.position.x - forward.z * lateral - forward.x * depth,
      y: f.position.y - 1 + (2 * halfHeight * j) / levels + wobble,
      z: f.position.z + forward.x * lateral - forward.z * depth,
    };
  };
  const uv = (i: number, j: number): Uv => [(i * 4) / 12, (j * 3.1) / 6];
  for (let j = 0; j < levels; j++) {
    for (let i = 0; i < columns; i++) {
      const tint = scaleRgb(beds[(j + 1) % beds.length], 0.86 + 0.26 * hash2(i, j, plan.seed + 92));
      const foot = scaleRgb(tint, 0.76);
      out.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), [uv(i, j), uv(i + 1, j), uv(i + 1, j + 1), uv(i, j + 1)], [foot, foot, tint, tint]);
    }
  }
  for (let i = 0; i < columns; i++) {
    out.quad(at(i, levels), at(i + 1, levels), at(i + 1, levels, 9), at(i, levels, 9), FLAT, rgb(spec.paint.wallCrown[i % 2]));
  }
}

/** Where water comes down the cliff: its two edges from the top to the verge, and at which of those steps it strikes rock. */
export interface Fall {
  steps: (readonly [Vec3, Vec3])[];
  strikes: number[];
}

/**
 * Down the cliff between a row and the next. Water leaves every brink level and falls clear of the rock. A ledge too deep
 * to clear catches it, and it runs on to the next brink from there.
 */
export function fallAt({ terrain, line }: Pick<Course, 'terrain' | 'line'>, row: number): Fall {
  const { positions } = terrain;
  const { right } = line.frame(terrain.rows[row].s);
  const mix = (a: Vec3, b: Vec3, t: number, down = t): Vec3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, down), z: lerp(a.z, b.z, t) });
  const on = (r: number, column: number): Vec3 => {
    const o = terrain.vertex(r, column) * 3;
    // A hand's breadth proud of the rock.
    return { x: positions[o] + right.x * 0.22, y: positions[o + 1] + 0.12, z: positions[o + 2] + right.z * 0.22 };
  };
  const edges = (column: number): [Vec3, Vec3] => {
    const [a, b] = [on(row, column), on(row + 1, column)];
    // Narrow at the brink, spreading as it falls.
    const inward = lerp(0.3, 0.12, column / COL_CLIFF_BASE);
    return [mix(a, b, inward), mix(a, b, 1 - inward)];
  };
  const outward = ([a, b]: readonly [Vec3, Vec3], [c, d]: readonly [Vec3, Vec3]): number => ((c.x + d.x - a.x - b.x) * right.x + (c.z + d.z - a.z - b.z) * right.z) / 2;
  const steps: Fall['steps'] = [edges(0)];
  const strikes: number[] = [];
  // Even columns are brinks; the odd one after each is the foot of its face, at the back of the next ledge.
  for (let column = 0; column < COL_CLIFF_BASE; column += 2) {
    const [brink, foot] = [edges(column), edges(column + 1)];
    const isVerge = column + 1 === COL_CLIFF_BASE;
    const next = isVerge ? (foot.map((p) => ({ x: p.x + right.x * 1.3, y: p.y, z: p.z + right.z * 1.3 })) as [Vec3, Vec3]) : edges(column + 2);
    const reach = 0.75 * Math.sqrt(Math.max(0, brink[0].y - foot[0].y));
    const across = clamp((reach - outward(brink, foot)) / Math.max(0.01, outward(foot, next)), 0.15, isVerge ? 0.6 : 1);
    const landing = [mix(foot[0], next[0], across), mix(foot[1], next[1], across)] as const;
    for (const t of [0.12, 0.4, 0.7, 1]) steps.push([mix(brink[0], landing[0], Math.sqrt(t), t), mix(brink[1], landing[1], Math.sqrt(t), t)]);
    if (across === 1) continue;
    strikes.push(steps.length - 1);
    steps.push(next);
  }
  return { steps, strikes };
}

function addWaterfall(out: SpanBuilder, course: Course, s: number): void {
  const row = course.terrain.rows.findIndex((r) => r.s >= s);
  const at = course.terrain.rows[row].s;
  const { steps, strikes } = fallAt(course, row);
  addRibbon(out, at + 2, steps);
  // Spray, in half a disc that faces the road. Its rim is the clear edge of the sheet, squeezed until its streaks are drops.
  const { right } = course.line.frame(at);
  for (const i of strikes) {
    const [a, b] = steps[i];
    const [x, y, z] = [(a.x + b.x) / 2, (a.y + b.y) / 2 - 0.1, (a.z + b.z) / 2];
    const rim = (k: number): Vec3 => {
      const angle = (k / 8) * Math.PI;
      const [side, up] = [Math.cos(angle) * 0.85, Math.sin(angle) * (1.1 + 0.35 * hash2(i, k, 23))];
      return { x: x + (b.x - a.x) * side + right.x * 0.3, y: y + up, z: z + (b.z - a.z) * side + right.z * 0.3 };
    };
    for (let k = 0; k < 8; k++) out.tri({ x, y, z }, rim(k), rim(k + 1), [[0.5, i * 0.3], [0.99, i * 0.3 + k * 0.7], [0.99, i * 0.3 + (k + 1) * 0.7]], [WHITE, WHITE, WHITE]);
  }
}

/** Water coming down over the front of an arch, right across the road. */
function addCurtain(out: SpanBuilder, course: Course, arch: Course['arches'][number]): void {
  const { front } = archRing(course.line, arch);
  const { tangent } = course.line.frame(arch.s);
  out.span(arch.s - arch.halfDepth - 1, arch.s - arch.halfDepth + 1);
  const ring = front.inner.slice(1, -1);
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1]!, ring[i]!];
    const edge = (p: Vec3, down: number, t: number): Vec3 => ({ x: p.x - tangent.x * (0.35 + 0.5 * t), y: p.y + 0.5 - down, z: p.z - tangent.z * (0.35 + 0.5 * t) });
    const floor = (p: Vec3): number => p.y + 0.5 - course.line.surfaceY(arch.s - arch.halfDepth);
    const parts = 3;
    for (let k = 0; k < parts; k++) {
      const [t0, t1] = [k / parts, (k + 1) / parts];
      const [l0, l1] = [floor(a), floor(b)];
      const v = (l: number, t: number): number => -(l * t) / 7 - i * 0.21;
      const u = [i * 1.3, i * 1.3 + 1] as const;
      out.quad(edge(a, l0 * t1, t1), edge(b, l1 * t1, t1), edge(b, l1 * t0, t0), edge(a, l0 * t0, t0), [[u[0], v(l0, t1)], [u[1], v(l1, t1)], [u[1], v(l1, t0)], [u[0], v(l0, t0)]], [1, 1, 1]);
    }
  }
}

/** Falling water between two edges, from the top down. */
function addRibbon(out: SpanBuilder, s: number, steps: readonly (readonly [Vec3, Vec3])[]): void {
  out.span(s - 4, s + 4);
  let run = 0;
  for (let i = 1; i < steps.length; i++) {
    const [[a, b], [d, c]] = [steps[i - 1]!, steps[i]!];
    const length = Math.hypot(a.x - d.x, a.y - d.y, a.z - d.z) / 7;
    out.quad(a, d, c, b, [[0, -run], [0, -run - length], [1, -run - length], [1, -run]], [1, 1, 1]);
    run += length;
  }
}

/** Towers the sea has not got round to: banded like the cliff, green on top, taller than they have any right to be. */
function stackField(course: Course, sea: number, count: number): SpanBuilder {
  const out = new SpanBuilder();
  out.span(0, 0);
  const { seed, lengthM } = course.plan;
  const rng = createRng(seed + 1200);
  const { paint } = course.spec;
  const beds = paint.strata.map((hex) => rgb(hex));
  const turf = paint.cover.map((hex) => rgb(hex));
  const sides = 11;
  for (let n = 0; n < count; n++) {
    const s = lerp(180, lengthM + 420, (n + rng.range(0.2, 0.8)) / count);
    const f = course.line.frame(Math.min(s, lengthM + 190));
    const lateral = rng.range(105, 330) * (n % 3 === 0 ? 1.6 : 1);
    const beyond = Math.max(0, s - lengthM - 190);
    const middle = { x: f.position.x + lateral, z: f.position.z - beyond };
    const top = Math.max(sea + 34, f.position.y + rng.range(-34, 26));
    const radius = rng.range(9, 19) * (n % 3 === 0 ? 1.5 : 1);
    const levels = Math.max(6, Math.round((top - sea) / 11));
    const at = (k: number, j: number): Vec3 => {
      const a = ((k % sides) / sides) * Math.PI * 2 + n;
      const t = j / levels;
      // Waisted near the water, and stepped where a hard bed sticks out.
      const r = radius * (0.72 + 0.34 * t ** 2 + 0.5 * (1 - t) ** 3) * (0.86 + 0.28 * hash2(k % sides, n, seed + 81)) * (1 + 0.1 * (hash2(j, n, seed + 82) - 0.5) + 0.07 * (hash2(k % sides, j + n * 40, seed + 83) - 0.5));
      return { x: middle.x + Math.cos(a) * r, y: lerp(sea - 2, top, t), z: middle.z - Math.sin(a) * r };
    };
    const uv = (k: number, j: number): Uv => [(k * radius * 0.57) / 12, (j * 11) / 6];
    for (let j = 0; j < levels; j++) {
      const tint = scaleRgb(beds[(j + n) % beds.length]!, 0.94);
      for (let k = 0; k < sides; k++) {
        const foot = scaleRgb(tint, 0.8);
        out.quad(at(k, j), at(k + 1, j), at(k + 1, j + 1), at(k, j + 1), [uv(k, j), uv(k + 1, j), uv(k + 1, j + 1), uv(k, j + 1)], [foot, foot, tint, tint]);
      }
    }
    // A cushion of turf with a ragged fringe.
    const crest = { x: middle.x, y: top + radius * 0.3, z: middle.z };
    for (let k = 0; k < sides; k++) {
      const [a, b] = [at(k, levels), at(k + 1, levels)];
      const inner = (p: Vec3): Vec3 => ({ x: lerp(p.x, middle.x, 0.35), y: top + radius * 0.22, z: lerp(p.z, middle.z, 0.35) });
      const hang = (p: Vec3, i: number): Vec3 => ({ x: lerp(middle.x, p.x, 1.03), y: top - 1.2 - 3 * hash2(i % sides, n, seed + 84), z: lerp(middle.z, p.z, 1.03) });
      const [c0, c1, c2] = [turf[0]!, turf[1]!, turf[2]!];
      out.quad(a, b, inner(b), inner(a), FLAT, [c0, c0, c1, c1]);
      out.tri(inner(a), inner(b), crest, [FLAT[0], FLAT[1], FLAT[2]], [c1, c1, c1]);
      out.quad(hang(a, k), hang(b, k + 1), { ...b, y: b.y + 0.1 }, { ...a, y: a.y + 0.1 }, FLAT, [c2, c2, c0, c0]);
    }
  }
  return out;
}

function boatField(course: Course, sea: number): SpanBuilder {
  const out = new SpanBuilder();
  out.span(0, 0);
  const { seed, lengthM } = course.plan;
  const rng = createRng(seed + 1100);
  const hull = rgb(0xf8f5ec);
  const sails = [rgb(0xffffff), rgb(0xffe9c4), rgb(0xff7a4a), rgb(0xffd23c), rgb(0x57c4e5)];
  for (let i = 0; i < 22; i++) {
    const s = rng.range(100, lengthM + 900);
    const p = course.line.frame(Math.min(s, lengthM + 190)).position;
    const reach = lerp(1050, 260, Math.min(1, s / (lengthM + 200)));
    const x = p.x + reach + rng.range(60, 760);
    const z = p.z - Math.max(0, s - lengthM - 190);
    const yaw = rng.range(-0.5, 0.5);
    const k = rng.range(7, 13);
    const color = rng.pick(sails);
    const at = (along: number, y: number, across: number): Vec3 => ({
      x: x + (Math.sin(yaw) * along + Math.cos(yaw) * across) * k,
      y: sea + y * k,
      z: z + (-Math.cos(yaw) * along + Math.sin(yaw) * across) * k,
    });
    const both = (a: Vec3, b: Vec3, c: Vec3, tint: Rgb): void => {
      out.tri(a, b, c, [[0, 0], [0, 0], [0, 0]], [tint, tint, tint]);
      out.tri(a, c, b, [[0, 0], [0, 0], [0, 0]], [scaleRgb(tint, 0.82), scaleRgb(tint, 0.82), scaleRgb(tint, 0.82)]);
    };
    for (const side of [-1, 1]) {
      both(at(1.1, 0.28, 0), at(-0.8, 0.24, 0.26 * side), at(-0.7, -0.05, 0.16 * side), hull);
      both(at(1.1, 0.28, 0), at(-0.7, -0.05, 0.16 * side), at(0.8, -0.05, 0), scaleRgb(hull, 0.85));
    }
    both(at(1.1, 0.28, 0), at(-0.8, 0.24, 0.26), at(-0.8, 0.24, -0.26), rgb(0xc98f55));
    both(at(0.12, 0.36, 0), at(0.05, 2.7, 0), at(-0.85, 0.42, 0.2), color);
    both(at(1.05, 0.4, 0), at(0.1, 2.35, 0), at(0.2, 0.42, 0.14), scaleRgb(color, 0.95));
    // Wake.
    both(at(0.9, 0.01, 0), at(-3.4, 0.01, 0.9), at(-3.1, 0.01, -0.9), mixRgb(rgb(0xffffff), rgb(0x55b9d8), 0.45));
  }
  return out;
}

function balloonField(course: Course): SpanBuilder {
  const out = new SpanBuilder();
  out.span(0, 0);
  const schemes = [
    [0xe2251f, 0xf8f5ec], [0xffc91a, 0xff6d1a], [0x1c7ed6, 0xf8f5ec], [0x8e3bd1, 0xffc91a], [0x12a37f, 0xf8f5ec], [0xff4f8b, 0xffe08a],
  ];
  const places: [number, number, number, number][] = [
    [420, 150, 34, 13], [760, 330, 90, 15], [1330, 120, 46, 12], [1900, 260, 70, 15], [2450, 140, 44, 12], [3150, 240, 80, 14],
  ];
  places.forEach(([s, lateral, lift, radius], n) => {
    const f = course.line.frame(s);
    const center = { x: f.position.x + lateral, y: f.position.y + lift, z: f.position.z };
    const gores = 14;
    const profile = [[0, 1.02], [0.5, 0.88], [0.86, 0.5], [1, 0.05], [0.88, -0.45], [0.55, -0.92], [0.24, -1.24]];
    const at = (g: number, k: number): Vec3 => {
      const a = (g / gores) * Math.PI * 2;
      return { x: center.x + Math.cos(a) * profile[k][0] * radius, y: center.y + profile[k][1] * radius, z: center.z - Math.sin(a) * profile[k][0] * radius };
    };
    for (let g = 0; g < gores; g++) {
      for (let k = 1; k < profile.length; k++) {
        const color = rgb(k === 3 ? 0xf8f5ec : schemes[n % schemes.length][g % 2]);
        out.quad(at(g, k), at(g + 1, k), at(g + 1, k - 1), at(g, k - 1), FLAT, color);
      }
    }
    const basket = { ...center, y: center.y - radius * 1.52 };
    const unit = radius * 0.13;
    out.box(basket, { x: unit, y: 0, z: 0 }, { x: 0, y: unit * 0.8, z: 0 }, { x: 0, y: 0, z: unit }, rgb(0x8a5a34));
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      out.box({ x: basket.x + a * unit * 1.2, y: basket.y + radius * 0.2, z: basket.z + b * unit * 1.2 }, { x: 0.06, y: 0, z: 0 }, { x: a * 0.5, y: radius * 0.12, z: b * 0.5 }, { x: 0, y: 0, z: 0.06 }, rgb(0x5a4a3a));
    }
  });
  return out;
}

