import * as THREE from 'three';
import { sceneryMaterial } from '../track/materials.ts';
import { createRng } from '../track/rng.ts';
import type { Rng } from '../track/rng.ts';
import { rgb } from '../track/span-mesh.ts';
import { PLANK_CELL, SHUTTER_CELL, WINDOWS_CELL } from './atlas.ts';
import type { StageCourse } from './layout.ts';
import { ModelBuilder } from './model-builder.ts';
import type { SettingId } from './plan-types.ts';
import { drawBoat, drawBus, drawCabinet, drawCar, drawCaravan, drawContainer } from './prop-models.ts';
import { BUS, CABINET, CAR, CARAVAN, CONTAINER } from './prop-shapes.ts';

const WHITE = 0xfaf6ea;
const RED = 0xe2251f;
const DARK = 0x2b2f36;
const SHIRTS = [0xe2251f, 0xffc91a, 0x1c7ed6, 0xfaf6ea, 0x2f9e44, 0xff7a1a, 0xd6336c, 0x14807d].map((hex) => rgb(hex));
const PAINTS = [0xd9dde2, 0xc8322a, 0x2f6fb0, 0x3f8f58, 0xe0b23a, 0x8a8f98, 0x5a3f7a, 0xe07b39, 0x7fb6d6, 0x2b2f36] as const;

/** Paint for the nth car or boat of a row. */
export const paintJob = (i: number): number => PAINTS[(i * 7) % PAINTS.length]!;

/** Something with a crowd standing on it or a flag flying from it. */
interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

export interface Dressing {
  root: THREE.Group;
  /** `excitement` 0..1: how high people jump. */
  update(dt: number, excitement: number): void;
  dispose(): void;
}

/** Spectators, flags and trees, plus whatever belongs in this kind of place (drawn into `solid`). */
export function buildDressing(solid: ModelBuilder, stage: StageCourse, atlas: THREE.Texture): Dressing {
  const { plan, sheet, lipMeters: lip, landingMeters: landing } = stage;
  const rng = createRng(stage.stage.id.length * 31 + 7);
  const people: Spot[] = [];
  const flags: Spot[] = [];
  const trees: Spot[] = [];
  const edge = plan.stripHalf;
  const land = (s: number, x: number): number => sheet.heightAt(s, x);
  const isDry = (s: number, x: number): boolean => land(s, x) > plan.seaLevel + 0.6;
  const stand = (s: number, side: -1 | 1, length: number): void => grandstand(solid, people, rng, side * (edge + 26), s, length, land(s + length / 2, side * (edge + 26)), side);

  const span = landing - lip;
  const isHarbour = plan.setting === 'harbour';
  if (plan.setting !== 'gorge') {
    stand(lip + span * 0.45, isHarbour ? 1 : -1, 34);
    stand(landing + 8, 1, 34);
  }
  if (!isHarbour) stand(landing + 26, -1, 26);
  // A line of people along the ropes on both sides of the landing.
  for (let i = 0; i < 90; i++) {
    const side = i % 2 ? 1 : -1;
    const s = landing + rng.range(-span * 0.5, 80);
    const x = side * (edge + (isHarbour && side < 0 ? 12.5 : 25.2) + rng.range(0, 1.6));
    if (isDry(s, x) && land(s, x) > stage.frameAt(landing + 60).position.y - 6) people.push({ x, y: land(s, x), z: -s, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2, scale: rng.range(0.92, 1.1) });
  }
  // Flags at the lip and down the landing.
  for (const side of [-1, 1] as const) {
    flags.push({ x: side * (plan.inRun.half + 0.15), y: plan.lip.y, z: -lip + 0.6, yaw: 0, scale: 1.1 });
    for (let s = landing + 12; s < Math.min(stage.lengthMeters, landing + 170); s += 25) {
      const x = side * (edge + 5.5);
      if (isDry(s, x)) flags.push({ x, y: land(s, x), z: -s, yaw: rng.range(-0.2, 0.2), scale: 1.25 });
    }
  }
  DECOR[plan.setting]({ solid, stage, rng, land, isDry, people, flags, edge });

  const wanted = TREES[plan.setting];
  for (let i = 0; i < 900 && trees.length < wanted.count; i++) {
    const s = rng.range(-66, plan.ground.end.s - 3);
    const x = rng.sign() * rng.range(edge + 27, edge + 78);
    const y = land(s, x);
    const slope = Math.abs(land(s, x + 1.5) - y) + Math.abs(land(s + 1.5, x) - y);
    const isBlocked = (s > lip + span * 0.4 && s < landing + 66 && Math.abs(x) < edge + 40) || (s > -12 && s < lip && Math.abs(x) < edge + 30);
    if (y < plan.seaLevel + 1.5 || slope > 1.6 || isBlocked || (wanted.avoid && wanted.avoid(s - lip, x))) continue;
    trees.push({ x, y: y - 0.15, z: -s, yaw: rng.range(0, 6.3), scale: rng.range(0.75, 1.35) });
  }

  const time = { value: 0 };
  const cheer = { value: 0.2 };
  const material = sceneryMaterial({ map: atlas, vertexColors: true, side: THREE.DoubleSide }, (shader) => {
    Object.assign(shader.uniforms, { uTime: time, uCheer: cheer });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute float aSway;\nattribute vec4 aTint;\nuniform float uTime;\nuniform float uCheer;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (aPart > 2.5) vColor.rgb *= aTint.rgb;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aSway > 0.0) transformed.y += abs(sin(uTime * (4.5 + 2.0 * aTint.w) + aTint.w * 40.0)) * (0.05 + 0.5 * uCheer) * step(0.25, aTint.w + uCheer);
        else transformed.z += sin(uTime * 6.0 + aSway * 2.4 + aTint.w * 9.0) * aSway * 0.13;`);
  });
  const root = new THREE.Group();
  const owned: { dispose(): void }[] = [material];
  const field = (name: string, geometry: THREE.BufferGeometry, spots: readonly Spot[], tint: (i: number) => readonly [number, number, number], casts: boolean): void => {
    if (!spots.length) return geometry.dispose();
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    const tints = new Float32Array(spots.length * 4);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    spots.forEach((spot, i) => {
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(spot.x, spot.y, spot.z), q.setFromAxisAngle(up, spot.yaw), new THREE.Vector3(spot.scale, spot.scale, spot.scale)));
      tints.set([...tint(i), rng.next()], i * 4);
    });
    geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 4));
    mesh.frustumCulled = false;
    mesh.castShadow = casts;
    mesh.name = name;
    root.add(mesh);
    owned.push(geometry, mesh);
  };
  field('crowd', personGeometry(), people, () => rng.pick(SHIRTS), false);
  field('flags', flagGeometry(), flags, (i) => SHIRTS[[0, 1, 3, 2][i % 4]!]!, false);
  field('trees', treeGeometry(wanted.kind), trees, () => { const k = rng.range(0.82, 1.12); return [k, k, k * rng.range(0.85, 1)]; }, true);

  return {
    root,
    update(dt, excitement) {
      time.value += dt;
      cheer.value += (excitement - cheer.value) * Math.min(1, dt * 3);
    },
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}

// ------------------------------------------------------------------ small models

function withSway(b: ModelBuilder, sway: (x: number, y: number) => number): THREE.BufferGeometry {
  const geometry = b.build(true);
  const at = geometry.getAttribute('position');
  geometry.setAttribute('aSway', new THREE.Float32BufferAttribute(Float32Array.from({ length: at.count }, (_, i) => sway(at.getX(i), at.getY(i))), 1));
  return geometry;
}

function personGeometry(): THREE.BufferGeometry {
  const b = new ModelBuilder();
  const none = { bottom: null } as const;
  b.box([0, 0.42, 0], [0.17, 0.42, 0.11], 0x33415a, { ...none, top: null });
  b.box([0, 1.08, 0], [0.22, 0.28, 0.13], { part: 3 }, none);
  b.box([0, 1.5, 0], [0.12, 0.14, 0.12], 0xd9a27a, none);
  for (const side of [-1, 1]) b.beam([side * 0.24, 1.26, 0], [side * 0.36, 1.82, 0.04], 0.055, 0xd9a27a);
  return withSway(b, () => 1);
}

function flagGeometry(): THREE.BufferGeometry {
  const b = new ModelBuilder();
  b.beam([0, 0, 0], [0, 4.6, 0], 0.05, 0xd9d6cc);
  const pieces = 5;
  for (let i = 0; i < pieces; i++) {
    const [x0, x1] = [(1.9 * i) / pieces, (1.9 * (i + 1)) / pieces];
    const drop = (x: number): number => x * 0.06;
    b.quad([x0, 3.35 + drop(x0), 0], [x1, 3.35 + drop(x1), 0], [x1, 4.5 - drop(x1), 0], [x0, 4.5 - drop(x0), 0], { part: 3 });
  }
  return withSway(b, (x) => -Math.max(0, x));
}

type TreeKind = 'leafy' | 'pine' | 'palm';

const TREES: Readonly<Record<SettingId, { kind: TreeKind; count: number; avoid?: (fromLip: number, x: number) => boolean }>> = {
  car_park: { kind: 'leafy', count: 90, avoid: (s) => s > -60 && s < 110 },
  harbour: { kind: 'palm', count: 26 },
  beach: { kind: 'palm', count: 70 },
  quarry: { kind: 'pine', count: 80 },
  gorge: { kind: 'pine', count: 110 },
  depot: { kind: 'leafy', count: 80, avoid: (s) => s > -40 && s < 150 },
  caravans: { kind: 'leafy', count: 110 },
  railway: { kind: 'pine', count: 110 },
};

function treeGeometry(kind: TreeKind): THREE.BufferGeometry {
  const b = new ModelBuilder();
  if (kind === 'leafy') {
    b.drum([0, 1.1, 0], 0.26, 1.2, 6, 0x7a5638, { top: 0.18 });
    b.blob([0, 3.7, 0], [2.1, 1.9, 2], 0x6cc23a, 0x1f6b35).blob([1.1, 2.9, 0.5], [1.3, 1.1, 1.3], 0x5cb531, 0x1f6b35).blob([-1, 3, -0.5], [1.4, 1.1, 1.3], 0x7ccb3b, 0x256f38);
  } else if (kind === 'pine') {
    b.drum([0, 0.7, 0], 0.22, 0.8, 6, 0x6f4c32);
    for (let i = 0; i < 4; i++) b.drum([0, 1.9 + i * 1.35, 0], 1.9 - i * 0.42, 0.95, 7, [0x1f6b3d, 0x2a7d44, 0x35904c, 0x46a555][i]!, { top: 0.12, cap: 0x17502f });
  } else {
    for (let i = 0; i < 5; i++) b.drum([0.05 * i * i, 0.7 + i * 1.35, 0], 0.26 - i * 0.025, 0.72, 6, i % 2 ? 0xa8845c : 0x937049, { top: 0.23 - i * 0.025 });
    for (let k = 0; k < 9; k++) {
      const a = k * 2.399;
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      const at = (r: number, side: number, y: number): [number, number, number] => [0.9 + dx * r - dz * side, 7 + y, dz * r + dx * side];
      const [mid, tip] = [0.75 - (k % 3) * 0.25, -0.3 - (k % 3) * 0.55];
      for (const hand of [-1, 1]) {
        b.quad(at(0, 0, 0.1), at(1.7, hand * 0.55, mid - 0.25), at(1.8, 0, mid), at(0, 0, 0.12), { color: 0x3c9a3a });
        b.quad(at(1.8, 0, mid), at(1.7, hand * 0.55, mid - 0.25), at(3.3, hand * 0.2, tip), at(3.4, 0, tip), { color: hand > 0 ? 0x7ccf3a : 0x4fae3c });
      }
    }
    b.blob([0.9, 6.85, 0], [0.32, 0.3, 0.32], 0x9c6a35, 0x5a3a1c, 0);
  }
  return withSway(b, () => 0);
}

/** Stepped seating facing the course, filled with people. `side` is the side of the course it is on. */
function grandstand(b: ModelBuilder, people: Spot[], rng: Rng, x: number, s: number, length: number, floor: number, side: -1 | 1): void {
  const rows = 6;
  const [rise, depth] = [0.75, 1.15];
  const z = -(s + length / 2);
  for (let r = 0; r < rows; r++) {
    const h = 1.1 + r * rise;
    b.box([x + side * (r + 0.5) * depth, floor + h / 2 - 1, z], [depth / 2, h / 2 + 1, length / 2], r % 2 ? 0xdfe3e6 : 0xc9ced4, { bottom: null });
    b.box([x + side * (r + 0.72) * depth, floor + h + 0.2, z], [0.2, 0.05, length / 2 - 0.3], r % 2 ? 0x1c7ed6 : RED, { bottom: null });
    for (let i = 0; i < length / 0.85 - 1; i++) {
      if (rng.chance(0.3)) continue;
      people.push({ x: x + side * (r + 0.35) * depth, y: floor + h, z: z - length / 2 + 0.8 + i * 0.85 + rng.range(-0.15, 0.15), yaw: side * (Math.PI / 2), scale: rng.range(0.9, 1.08) });
    }
  }
  // Roof on poles, and bunting-coloured boards along the front.
  const back = x + side * rows * depth;
  const top = floor + 1.1 + rows * rise + 2.6;
  for (let i = 0; i <= 4; i++) {
    const pz = z - length / 2 + 0.3 + (i * (length - 0.6)) / 4;
    b.beam([back, floor - 1, pz], [back, top, pz], 0.14, DARK);
    b.beam([back, top, pz], [x + side * 0.6, top + 0.9, pz], 0.1, DARK);
  }
  b.quad([side > 0 ? x : back + side * 0.4, side > 0 ? top + 1 : top, z + length / 2], [side > 0 ? back + side * 0.4 : x, side > 0 ? top : top + 1, z + length / 2], [side > 0 ? back + side * 0.4 : x, side > 0 ? top : top + 1, z - length / 2], [side > 0 ? x : back + side * 0.4, side > 0 ? top + 1 : top, z - length / 2], { color: WHITE });
  b.quad([side > 0 ? back + side * 0.4 : x, (side > 0 ? top : top + 1) - 0.1, z + length / 2], [side > 0 ? x : back + side * 0.4, (side > 0 ? top + 1 : top) - 0.1, z + length / 2], [side > 0 ? x : back + side * 0.4, (side > 0 ? top + 1 : top) - 0.1, z - length / 2], [side > 0 ? back + side * 0.4 : x, (side > 0 ? top : top + 1) - 0.1, z - length / 2], { color: 0x9fb4c6 });
  for (let i = 0; i < length / 2; i++) b.box([x - side * 0.1, floor + 0.55, z - length / 2 + 1 + i * 2], [0.08, 0.55, 0.98], i % 2 ? WHITE : RED, { bottom: null });
}

// ------------------------------------------------------------------ places

interface Scene {
  solid: ModelBuilder;
  stage: StageCourse;
  rng: Rng;
  land(s: number, x: number): number;
  isDry(s: number, x: number): boolean;
  people: Spot[];
  flags: Spot[];
  edge: number;
}

function lamp(b: ModelBuilder, x: number, y: number, s: number, side: number): void {
  b.beam([x, y, -s], [x, y + 7.5, -s], 0.09, 0x8c929b).beam([x, y + 7.4, -s], [x - side * 2, y + 7.8, -s], 0.07, 0x8c929b);
  b.box([x - side * 2.2, y + 7.75, -s], [0.42, 0.09, 0.2], 0xfff1b8);
}

/** Pitched-roof building with its long side to the course. */
function house(b: ModelBuilder, x: number, y: number, s: number, [w, h, l]: readonly [number, number, number], wall: number, roof: number, windows = true): void {
  const face = windows ? { uv: WINDOWS_CELL, color: wall } : { color: wall };
  b.box([x, y + h / 2 - 0.5, -s], [w / 2, h / 2 + 0.5, l / 2], wall, { bottom: null, top: null });
  if (windows) for (const side of [-1, 1]) {
    const px = x + side * (w / 2 + 0.03);
    b.quad([px, y + h * 0.35, -s + side * l * 0.45], [px, y + h * 0.35, -s - side * l * 0.45], [px, y + h * 0.8, -s - side * l * 0.45], [px, y + h * 0.8, -s + side * l * 0.45], face);
  }
  const peak = y + h + w * 0.32;
  const [z0, z1, e] = [-s + l / 2 + 0.4, -s - l / 2 - 0.4, w / 2 + 0.4];
  b.quad([x + e, y + h - 0.2, z0], [x + e, y + h - 0.2, z1], [x, peak, z1], [x, peak, z0], { color: roof });
  b.quad([x - e, y + h - 0.2, z1], [x - e, y + h - 0.2, z0], [x, peak, z0], [x, peak, z1], { color: roof });
  for (const [z, turn] of [[-s + l / 2, 1], [-s - l / 2, -1]] as const) b.quad([x - (turn * w) / 2, y + h, z], [x + (turn * w) / 2, y + h, z], [x, peak - 0.1, z], [x, peak - 0.1, z], { color: wall });
}

function lighthouse(b: ModelBuilder, x: number, y: number, s: number): void {
  b.drum([x, y + 1, -s], 4, 1.6, 12, 0xb9b4a8);
  for (let i = 0; i < 5; i++) b.drum([x, y + 4.6 + i * 4, -s], 2.7 - i * 0.26, 2, 14, i % 2 ? RED : WHITE, { top: 2.44 - i * 0.26 });
  b.drum([x, y + 23, -s], 2.1, 0.18, 14, DARK).drum([x, y + 24.5, -s], 1.05, 1.3, 10, 0xfff1b8).drum([x, y + 26.6, -s], 1.5, 0.8, 12, RED, { top: 0.1 });
}

function crane(b: ModelBuilder, x: number, y: number, s: number, reach: number, color: number): void {
  // Ship-to-shore gantry: portal legs, a tall mast and a boom out over the water.
  for (const dx of [-7, 7]) for (const dz of [-6, 6]) b.beam([x + dx, y, -s + dz], [x + dx * 0.8, y + 26, -s + dz * 0.8], 0.6, color);
  for (const dz of [-1, 1]) b.beam([x - 6, y + 12, -s + dz * 5.4], [x + 6, y + 12, -s + dz * 5.4], 0.45, color).beam([x - 6.6, y + 1, -s + dz * 5.9], [x + 6, y + 12, -s + dz * 5.4], 0.25, color);
  b.box([x, y + 26.8, -s], [6.4, 0.9, 5.4], color);
  for (const dz of [-1.6, 1.6]) b.beam([x + 14, y + 28.4, -s + dz], [x - reach, y + 28.4, -s + dz], 0.45, color);
  b.beam([x, y + 27, -s], [x + 1, y + 42, -s], 0.55, color).beam([x + 1, y + 42, -s], [x - reach * 0.75, y + 28.8, -s], 0.16, DARK).beam([x + 1, y + 42, -s], [x + 13, y + 28.8, -s], 0.16, DARK);
  b.box([x - reach * 0.4, y + 26.9, -s], [1.6, 1.1, 1.8], WHITE);
  b.box([x + 11, y + 30, -s], [3, 1.6, 2.4], WHITE);
}

const DECOR: Readonly<Record<SettingId, (scene: Scene) => void>> = {
  car_park({ solid: b, stage, rng, land, edge }) {
    const { lipMeters: lip, landingMeters: landing } = stage;
    // Overflow parking, further out than any car can get.
    for (let row = 0; row < 3; row++) for (let i = 0; i < 17; i++) for (const side of [-1, 1]) {
      const [s, x] = [lip - 34 + i * 4.4 + rng.range(-0.3, 0.3), side * (edge + 30 + row * 9)];
      if (rng.chance(0.25) || (side < 0 && s > lip + (landing - lip) * 0.45 - 4)) continue;
      b.at(x, land(s, x) + CAR.height / 2, -s, Math.PI / 2 + (rng.chance(0.5) ? Math.PI : 0));
      drawCar(b, { livery: 0, paint: paintJob(i + row * 5 + side) });
    }
    b.at(0, 0, 0);
    for (let s = -30; s < landing; s += 30) for (const side of [-1, 1]) lamp(b, side * (edge + 25.5), land(s, side * (edge + 25)), s, side);
    const kiosk = lip + 2;
    house(b, edge + 34, land(kiosk, edge + 34), kiosk + 60, [7, 3.4, 9], 0xf3ead6, RED);
    b.box([edge + 6, land(kiosk, edge + 6) + 1, -kiosk], [0.5, 1, 0.4], 0xffc91a, { back: { uv: SHUTTER_CELL } });
  },

  harbour({ solid: b, stage, land, edge }) {
    const { lipMeters: lip, landingMeters: landing, plan } = stage;
    const sea = plan.seaLevel;
    const quay = land(lip + 40, edge + 20);
    for (const s of [lip + 20, lip + 150]) crane(b, edge + 42, quay + 1, s, 24, s < lip + 60 ? 0xd9542b : 0xffc91a);
    // Stacks waiting for the lorry, well back from the course.
    for (let i = 0; i < 16; i++) for (let level = 0; level < 1 + ((i * 7) % 4); level++) {
      const s = lip - 90 + (i % 8) * 13.4;
      const x = edge + 34 + Math.floor(i / 8) * 4;
      b.at(x, land(s, x) + CONTAINER.halfHeight * (2 * level + 1), -s);
      drawContainer(b, { livery: i * 5 + level * 2 });
    }
    b.at(0, 0, 0);
    // Ferry moored along the other side.
    const [fx, fz] = [-(edge + 15.5 + 11), -(landing - 20)];
    const hull = (y0: number, y1: number, w0: number, w1: number, l0: number, l1: number, color: number): void => {
      const ring = (y: number, w: number, l: number): [number, number, number][] => [[-w, y, l], [w, y, l], [w, y, -l * 0.7], [0, y, -l], [-w, y, -l * 0.7]].map(([x, py, z]) => [fx + x!, py!, fz + z!]);
      const [low, high] = [ring(y0, w0, l0), ring(y1, w1, l1)];
      low.forEach((p, k) => b.quad(p, low[(k + 1) % 5]!, high[(k + 1) % 5]!, high[k]!, { color }));
      b.quad(high[0]!, high[1]!, high[2]!, high[4]!, { color: 0xc9b48a });
      b.quad(high[4]!, high[2]!, high[3]!, high[3]!, { color: 0xc9b48a });
    };
    hull(sea - 3, sea + 1.2, 7.4, 8.4, 50, 53, 0x9d3a2c);
    hull(sea + 1.2, sea + 8, 8.4, 9.4, 53, 57, 0x1d3f66);
    for (let i = 0; i < 3; i++) {
      const [w, l] = [8 - i * 1.1, 40 - i * 8];
      b.box([fx, sea + 9.6 + i * 3.1, fz + 4 + i * 3], [w, 1.55, l], WHITE, { left: { uv: WINDOWS_CELL }, right: { uv: WINDOWS_CELL }, front: { uv: WINDOWS_CELL }, bottom: null });
    }
    b.drum([fx, sea + 21, fz + 22], 2.6, 3.6, 14, RED, { top: 2.2, cap: DARK }).drum([fx, sea + 23.4, fz + 22], 2.42, 0.6, 14, WHITE, { top: 2.35 });
    // Bollards and the harbour light.
    for (let s = -40; s < landing + 100; s += 16) b.drum([-(edge + 14.2), quay + 0.4, -s], 0.34, 0.5, 8, DARK, { top: 0.42 });
    house(b, edge + 58, land(landing + 40, edge + 40), landing + 40, [16, 8, 60], 0xc4633b, 0x8b8f96);
    lighthouse(b, edge + 22, land(plan.ground.end.s - 110, edge + 22), lip + 200);
  },

  beach({ solid: b, stage, land, edge, rng, flags }) {
    const { lipMeters: lip, landingMeters: landing } = stage;
    const colors = [0xe2251f, 0x1c7ed6, 0xffc91a, 0x2f9e44, 0xff7a1a];
    for (let i = 0; i < 14; i++) {
      const [s, x] = [lip + 30 + i * 6.2, edge + 29];
      if (s > lip + (landing - lip) * 0.45 && s < landing + 46) house(b, x + 9, land(s, x + 9), s, [4, 3, 4], colors[i % 5]!, WHITE, false);
      else house(b, x, land(s, x), s, [4, 3, 4], colors[i % 5]!, WHITE, false);
    }
    // Boats nobody has to jump.
    for (let i = 0; i < 9; i++) {
      const [s, x] = [lip + 24 + i * 17 + rng.range(-4, 4), (i % 2 ? 1 : -1) * (edge + 46 + rng.range(0, 14))];
      b.at(x, land(s, x) + 1.1, -s, rng.range(0, 6));
      drawBoat(b, { livery: 0, paint: paintJob(i + 3) });
    }
    b.at(0, 0, 0);
    lighthouse(b, -(edge + 48), land(lip - 30, -(edge + 48)), lip - 30);
    // Parasols.
    for (let i = 0; i < 26; i++) {
      const [s, x] = [landing + 90 + rng.range(0, 110), rng.sign() * rng.range(edge + 26, edge + 52)];
      const y = land(s, x);
      b.beam([x, y, -s], [x, y + 2.3, -s], 0.05, WHITE).drum([x, y + 2.35, -s], 1.5, 0.3, 8, colors[i % 5]!, { top: 0.05, cap: WHITE });
    }
    flags.push({ x: -(edge + 48), y: land(lip - 30, -(edge + 48)) + 27, z: -(lip - 30), yaw: 0, scale: 1 });
  },

  quarry({ solid: b, stage, land, edge, rng }) {
    const { lipMeters: lip, landingMeters: landing } = stage;
    // Decades of paperwork, tipped wherever there was room.
    for (let heap = 0; heap < 5; heap++) {
      const [s0, x0] = [lip - 60 + heap * 22, (heap % 2 ? 1 : -1) * (edge + 32 + (heap % 3) * 5)];
      for (let i = 0; i < 12; i++) {
        const [s, x] = [s0 + rng.range(-6, 6), x0 + rng.range(-5, 5)];
        b.at(x, land(s, x) + CABINET.halfHeight * (i % 3 === 2 ? 2.6 : 0.8), -s, rng.range(0, 6));
        drawCabinet(b);
      }
    }
    b.at(0, 0, 0);
    // Conveyor up to a hopper on the rim, and a site office.
    const [hx, hs] = [edge + 36, landing - 24];
    const top = land(hs, hx) + 14;
    for (const dx of [-3, 3]) for (const dz of [-3, 3]) b.beam([hx + dx, land(hs, hx) - 2, -hs + dz], [hx + dx, top - 3, -hs + dz], 0.25, 0xe5a823);
    b.drum([hx, top - 1, -hs], 1.2, 2.6, 4, 0xe5a823, { top: 4.6, cap: DARK });
    const foot = lip + 6;
    for (const dx of [-1, 1]) b.beam([hx + dx, land(foot, hx) + 1, -foot], [hx + dx, top + 2, -hs + 1], 0.22, 0xe5a823);
    b.beam([hx, land(foot, hx) + 1.4, -foot], [hx, top + 2.4, -hs + 1], 0.75, DARK);
    house(b, -(edge + 36), land(lip - 40, -(edge + 36)), lip - 40, [7, 3.2, 14], 0xffc91a, 0x8b8f96);
  },

  gorge({ solid: b, stage, land, edge, flags }) {
    const { lipMeters: lip, landingMeters: landing, plan } = stage;
    const deck = plan.landingDeck!;
    // The towers are still up; it's only the bridge that has gone.
    for (const [s, y] of [[lip - 20, plan.inRun.line.y(lip - 20)], [landing + 44, deck.line.y(landing + 44)]] as const) {
      for (const side of [-1, 1]) {
        const x = side * 7.2;
        const feet = land(s, x) - 1;
        b.box([x, (feet + y + 24) / 2, -s], [1, (y + 24 - feet) / 2, 1.3], RED);
        b.box([x, y + 24.4, -s], [1.3, 0.5, 1.6], WHITE);
        flags.push({ x, y: y + 24.8, z: -s, yaw: 0, scale: 1 });
        // Cables hanging loose over the gap.
        const out = s < lip ? 1 : -1;
        let [px, py] = [y + 23, s];
        for (let k = 1; k <= 5; k++) {
          const [ny, ns] = [y + 23 - k * k * 0.95, s + out * k * (3.4 - k * 0.2)];
          b.beam([x, px, -py], [x, ny, -ns], 0.11, DARK);
          [px, py] = [ny, ns];
        }
        b.beam([x, y + 23, -s], [x, Math.max(land(s - out * 48, x), y - 18) + 1, -(s - out * 48)], 0.13, DARK);
      }
      b.box([0, y + 17, -s], [6.4, 1, 0.8], RED).box([0, y + 23, -s], [6.4, 0.7, 0.8], RED);
    }
    for (let i = 0; i < 12; i++) {
      const [s, x] = [lip + 8 + ((i * 37) % 118), (i % 2 ? 1 : -1) * (edge + 4 + ((i * 13) % 30))];
      b.blob([x, land(s, x) + 0.4, -s], [2 + (i % 3), 1.5 + (i % 2), 2.2], 0xdcab70, 0x7a4a30, 1);
    }
  },

  depot({ solid: b, stage, land, edge }) {
    const { lipMeters: lip, landingMeters: landing } = stage;
    for (let i = 0; i < 26; i++) for (const side of [-1, 1]) {
      const [s, x] = [lip - 50 + i * 4.3, side * (edge + 38)];
      if (side < 0 && s > lip + (landing - lip) * 0.45 - 4 && s < landing + 60) continue;
      if (side > 0 && s > landing - 2 && s < landing + 48) continue;
      b.at(x, land(s, x) + BUS.halfHeight, -s, Math.PI / 2);
      drawBus(b, { livery: i * 5 + (side > 0 ? 2 : 0) });
    }
    b.at(0, 0, 0);
    for (let s = -20; s < landing + 180; s += 32) for (const side of [-1, 1]) lamp(b, side * (edge + 26.6), land(s, side * (edge + 26)), s, side);
    // A stack of parking decks beside the tower the in-run stands on.
    const base = land(20, edge + 40);
    for (let i = 0; i < 9; i++) {
      b.box([edge + 44, base + 3.4 + i * 3.6, -28], [13, 0.3, 26], 0xd8cfbd);
      b.box([edge + 31.2, base + 4.2 + i * 3.6, -28], [0.15, 0.55, 26], i % 2 ? 0xffc91a : WHITE);
      for (const z of [-24, -8, 8, 24]) for (const x of [-11, 11]) b.box([edge + 44 + x, base + 1.6 + i * 3.6, -28 + z], [0.4, 1.8, 0.4], 0xb9b4a8, { top: null, bottom: null });
    }
  },

  caravans({ solid: b, stage, land, edge, rng }) {
    const { lipMeters: lip, landingMeters: landing } = stage;
    for (let i = 0; i < 34; i++) {
      const [s, x] = [lip - 70 + (i % 17) * 14, (i % 2 ? 1 : -1) * (edge + 29 + (i % 4) * 8)];
      const isStand = s > lip + (landing - lip) * 0.4 && s < landing + 62 && Math.abs(x) < edge + 40;
      if (isStand) continue;
      b.at(x, land(s, x) + CARAVAN.halfHeight, -s, rng.range(-0.4, 0.4) + Math.PI / 2);
      drawCaravan(b, { livery: i * 5 });
      b.at(0, 0, 0);
      // Awning and a pair of deckchairs.
      const y = land(s, x);
      b.box([x + 1.5, y + 2, -s + 2.4], [2, 0.06, 1.2], i % 3 ? 0x5fb8c9 : 0xe4804a);
      for (const dx of [0, 3]) b.beam([x + dx, y, -s + 3.5], [x + dx, y + 2, -s + 3.5], 0.05, WHITE);
    }
    // Hedge along each step.
    for (let row = 0; row < 12; row++) for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
      const [s, x] = [lip + 21 + row * 15, side * (edge + 11 + k * 2.6)];
      b.blob([x, land(s, x) + 0.5, -s], [1.6, 1, 1], 0x5cb531, 0x1f6b35, 0);
    }
    house(b, edge + 40, land(lip - 30, edge + 40), lip - 30, [9, 4, 18], 0xf3ead6, 0xb5532f);
  },

  railway({ solid: b, stage, land, edge }) {
    const { plan, lipMeters: lip, landingMeters: landing } = stage;
    const y = plan.ground.y(lip + 20);
    const [from, to] = [lip - 12, landing - 4];
    // Ballast is the ground itself; sleepers and rails on top.
    for (let s = from; s < to; s += 1.5) b.box([0, y + 0.03, -s], [1.35, 0.05, 0.16], 0x6f4c32, { bottom: null });
    for (const x of [-0.78, 0.78]) b.box([x, y + 0.13, -(from + to) / 2], [0.05, 0.08, (to - from) / 2], 0x9aa0a8, { bottom: null });
    // Buffer stop where the line gives up.
    b.box([0, y + 1.1, -to - 1], [1.5, 0.3, 0.3], RED).beam([-1, y, -to + 1], [-1, y + 1.2, -to - 1], 0.14, DARK).beam([1, y, -to + 1], [1, y + 1.2, -to - 1], 0.14, DARK);
    // Telegraph poles, signals, a platform nobody is waiting on for long.
    let last: [number, number, number] | null = null;
    for (let s = lip - 60; s < landing + 40; s += 36) {
      const x = edge + 25;
      const top: [number, number, number] = [x, land(s, x) + 8.6, -s];
      b.beam([x, top[1] - 9, -s], [x, top[1] + 0.5, -s], 0.14, 0x7a5638).beam([x - 1.2, top[1], -s], [x + 1.2, top[1], -s], 0.08, 0x7a5638);
      if (last) for (const dx of [-1, 1]) {
        const mid: [number, number, number] = [x + dx, (top[1] + last[1]) / 2 - 1.1, (top[2] + last[2]) / 2];
        b.beam([last[0] + dx, last[1] + 0.1, last[2]], mid, 0.025, DARK).beam(mid, [top[0] + dx, top[1] + 0.1, top[2]], 0.025, DARK);
      }
      last = top;
    }
    for (const s of [lip + 60, lip + 190]) {
      const x = -(edge + 1.2);
      const base = land(s, x);
      b.beam([x, base, -s], [x, base + 5.4, -s], 0.1, WHITE).box([x, base + 5.6, -s], [0.4, 0.75, 0.2], DARK);
      b.drum([x, base + 5.95, -s + 0.22], 0.2, 0.05, 10, RED, { axis: 'z' }).drum([x, base + 5.35, -s + 0.22], 0.2, 0.05, 10, 0x2f5f3a, { axis: 'z' });
    }
    const [ps, px] = [lip + 70, edge + 31];
    b.box([px, land(ps, px) + 0.2, -ps], [3, 1, 30], { uv: PLANK_CELL }, { bottom: null });
    house(b, px + 8, land(ps, px + 8), ps, [8, 4.5, 24], 0xc4633b, 0x5a6470);
  },
};
