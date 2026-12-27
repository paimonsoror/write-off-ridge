import * as THREE from 'three';
import { sceneryMaterial } from '../materials.ts';
import { createRng } from '../rng.ts';
import { SHEEP } from './sheep-shape.ts';

/**
 * Sheep, all of them in one draw call. Everybody has the same body; a dozen numbers each decide
 * whether that is a ram, a lamb, or somebody who was shorn this morning, and where they are looking.
 */

type V3 = readonly [number, number, number];
/** What the vertex shader moves by itself. */
const PART = { body: 0, head: 1, jaw: 2, ball: 3, pupil: 4, lid: 5, horn: 6, leg: 7 } as const;
/** Whose colour a vertex takes: its own, the skin's or the wool's. */
const DYE = { own: 0, skin: 1, wool: 2 } as const;

export interface SheepLook {
  /** sRGB hex. */
  skin: number;
  wool: number;
  /** 1 = as modelled. */
  size: number;
  fleece: number;
  eyes: number;
  /** 0 = none. */
  horns: number;
  /** Where the edge of each upper lid rests: radians above the middle of the eye. */
  lids: readonly [number, number];
}

/** Everybody on the moor. */
export const FLOCK = {
  /** In charge. Of what, nobody has asked. */
  boss: { skin: 0x2b2a2f, wool: 0xefe5cf, size: 1.2, fleece: 1.06, eyes: 0.94, horns: 1, lids: [0.12, 0.12] },
  ewe: { skin: 0x33302f, wool: 0xf6eedd, size: 1, fleece: 1, eyes: 1, horns: 0, lids: [0.3, 0.3] },
  /** One eye shut: a motorbike. */
  winker: { skin: 0x7a5a44, wool: 0xf1e6cd, size: 1, fleece: 1, eyes: 1.04, horns: 0, lids: [-1.2, 0.34] },
  /** Low, and close together: something Italian. */
  lamb: { skin: 0xeadbc4, wool: 0xfffaf0, size: 0.66, fleece: 0.94, eyes: 1.22, horns: 0, lids: [0.75, 0.75] },
  /** This morning. Would rather not talk about it. */
  shorn: { skin: 0xe3b3a2, wool: 0xf0d2c0, size: 0.98, fleece: 0.7, eyes: 1.1, horns: 0, lids: [0.5, 0.36] },
} as const satisfies Record<string, SheepLook>;
export type SheepName = keyof typeof FLOCK;

// ------------------------------------------------------------------ modelling

/** Vertices with normals of their own, so that few triangles can look round. */
class Clay {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly part: number[] = [];
  private readonly index: number[] = [];
  private readonly c = new THREE.Color();

  point(p: THREE.Vector3, n: THREE.Vector3, tone: number, part: number, side: number, dye: number): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.c.set(tone);
    this.color.push(this.c.r, this.c.g, this.c.b);
    this.part.push(part, side, dye);
    return this.position.length / 3 - 1;
  }

  /** Turned to face the way its corners' normals do. */
  tri(a: number, b: number, c: number): void {
    const at = (i: number, from: number[], out: THREE.Vector3): THREE.Vector3 => out.fromArray(from, i * 3);
    const [p, q, r] = [at(a, this.position, v0), at(b, this.position, v1), at(c, this.position, v2)];
    const face = q.sub(p).cross(r.sub(p));
    if (face.lengthSq() < 1e-14) return;
    const out = at(a, this.normal, v3).add(at(b, this.normal, v4)).add(at(c, this.normal, v5));
    if (face.dot(out) < 0) this.index.push(a, c, b);
    else this.index.push(a, b, c);
  }

  grid(rows: readonly (readonly number[])[]): void {
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j + 1 < rows[i]!.length; j++) {
        const [a, b, c, d] = [rows[i]![j]!, rows[i]![j + 1]!, rows[i + 1]![j + 1]!, rows[i + 1]![j]!];
        this.tri(a, b, c);
        this.tri(a, c, d);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 3));
    g.setIndex(this.index);
    return g;
  }
}
const [v0, v1, v2, v3, v4, v5] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const vec = ([x, y, z]: V3): THREE.Vector3 => new THREE.Vector3(x, y, z);
const { sin, cos, PI } = Math;

interface Paint {
  part: number;
  side?: number;
  dye?: number;
}

/** Part of a ball round `axis`, from `angles[0]` radians off it to the last. */
function ball(clay: Clay, at: V3, r: V3, angles: readonly number[], sides: number, tone: (n: THREE.Vector3) => number, { part, side = 0, dye = DYE.own }: Paint, axis: V3 = [0, 0, 1], stretch: V3 = [1, 1, 1]): void {
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), vec(axis).normalize());
  clay.grid(angles.map((a) => Array.from({ length: sides + 1 }, (_, i) => {
    const t = (i / sides) * PI * 2;
    const d = new THREE.Vector3(sin(a * stretch[0]) * cos(t), sin(a * stretch[1]) * sin(t), 0);
    d.z = cos(a) >= 0 ? Math.sqrt(Math.max(0, 1 - d.x * d.x - d.y * d.y)) : -Math.sqrt(Math.max(0, 1 - d.x * d.x - d.y * d.y));
    d.applyQuaternion(turn);
    const p = new THREE.Vector3(at[0] + d.x * r[0], at[1] + d.y * r[1], at[2] + d.z * r[2]);
    return clay.point(p, new THREE.Vector3(d.x / r[0], d.y / r[1], d.z / r[2]).normalize(), tone(d), part, side, dye);
  })));
}

/** A row of rings along a path. */
function limb(clay: Clay, rings: readonly { at: V3; r: number; flat?: number; tone: number }[], sides: number, { part, side = 0, dye = DYE.own }: Paint): void {
  const rows = rings.map(({ at, r, flat = 1, tone }, i) => {
    const [p, q] = [rings[Math.max(0, i - 1)]!, rings[Math.min(rings.length - 1, i + 1)]!];
    const t = vec(q.at).sub(vec(p.at)).normalize();
    const u = new THREE.Vector3(1, 0, 0).addScaledVector(t, -t.x);
    if (u.lengthSq() < 0.05) u.set(0, 0, 1).addScaledVector(t, -t.z);
    u.normalize();
    const v = new THREE.Vector3().crossVectors(t, u);
    const lean = (p.r - q.r) / Math.max(1e-3, vec(q.at).distanceTo(vec(p.at)));
    return Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * PI * 2;
      const n = new THREE.Vector3().addScaledVector(u, cos(a)).addScaledVector(v, sin(a) / flat);
      const at_ = vec(at).addScaledVector(u, cos(a) * r).addScaledVector(v, sin(a) * r * flat);
      return clay.point(at_, n.addScaledVector(t, lean).normalize(), tone, part, side, dye);
    });
  });
  clay.grid(rows);
}

/**
 * A fleece: tufts packed over an egg, each a small cushion with a crease all round. Cells of a
 * Voronoi pattern put the few corners there are exactly where the creases run.
 */
function fleece(clay: Clay, at: V3, r: V3, count: number, puff: number, seed: number): void {
  const rng = createRng(seed);
  const spots = Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.39996 + rng.range(-0.16, 0.16);
    const k = Math.sqrt(1 - y * y);
    return new THREE.Vector3(k * cos(a), y + rng.range(-0.05, 0.05), k * sin(a)).normalize();
  });
  // Corners of the pattern: middles of the circles through three spots with no fourth inside.
  const corners: { at: THREE.Vector3; of: [number, number, number] }[] = [];
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) for (let k = j + 1; k < count; k++) {
    const n = spots[j]!.clone().sub(spots[i]!).cross(v0.copy(spots[k]!).sub(spots[i]!)).normalize();
    if (n.dot(spots[i]!) < 0) n.negate();
    const near = n.dot(spots[i]!);
    if (spots.every((s, m) => m === i || m === j || m === k || s.dot(n) < near + 1e-9)) corners.push({ at: n, of: [i, j, k] });
  }
  const put = (d: THREE.Vector3, h: number, n: THREE.Vector3, shade: number): number => {
    const p = new THREE.Vector3(at[0] + d.x * r[0] * h, at[1] + d.y * r[1] * h, at[2] + d.z * r[2] * h);
    // Darker in the creases and underneath, and a little warmer.
    const k = shade * (0.86 + 0.14 * Math.min(1, d.y + 0.9));
    const tone = new THREE.Color(k, k * (0.94 + 0.06 * shade), k * (0.86 + 0.14 * shade)).getHex(THREE.LinearSRGBColorSpace);
    return clay.point(p, new THREE.Vector3(n.x / r[0], n.y / r[1], n.z / r[2]).normalize(), new THREE.Color().setHex(tone, THREE.LinearSRGBColorSpace).getHex(), PART.body, 0, DYE.wool);
  };
  spots.forEach((spot, i) => {
    const swell = puff * rng.range(0.8, 1.2);
    const u = new THREE.Vector3().crossVectors(Math.abs(spot.y) < 0.9 ? v0.set(0, 1, 0) : v0.set(1, 0, 0), spot).normalize();
    const v = new THREE.Vector3().crossVectors(spot, u);
    const around = corners.filter((c) => c.of.includes(i)).map((c) => c.at).sort((a, b) => Math.atan2(a.dot(v), a.dot(u)) - Math.atan2(b.dot(v), b.dot(u)));
    const heart = spot.clone().multiplyScalar(0.55);
    const middle = put(spot, 1 + swell, spot, 1);
    const inner = around.map((c) => {
      const d = spot.clone().lerp(c, 0.62).normalize();
      return put(d, 1 + swell * 0.6, d.clone().multiplyScalar(1 + swell * 0.6).sub(heart).normalize(), 0.98);
    });
    const outer = around.map((c) => put(c, 1 - swell * 0.55, c.clone().multiplyScalar(1 - swell * 0.55).sub(heart).normalize(), 0.62));
    around.forEach((_, k) => {
      const next = (k + 1) % around.length;
      clay.tri(middle, inner[k]!, inner[next]!);
      clay.tri(inner[k]!, outer[k]!, outer[next]!);
      clay.tri(inner[k]!, outer[next]!, inner[next]!);
    });
  });
}

export function sheepGeometry(): THREE.BufferGeometry {
  const clay = new Clay();
  const [middle, half] = SHEEP.body;
  fleece(clay, middle, half, 18, 0.13, 7);
  // Legs that were never going to be quick.
  for (const [x, z] of [[-0.19, 0.12], [0.19, 0.12], [-0.19, -0.42], [0.19, -0.42]] as const) {
    limb(clay, [{ at: [x, -0.2, z], r: 0.066, tone: 0xe8e8e8 }, { at: [x, -0.47, z], r: 0.058, tone: 0xe8e8e8 }, { at: [x * 1.02, -0.55, z + 0.015], r: 0.076, tone: 0x8a8a8a }], 6, { part: PART.leg, side: (x < 0 ? 0 : 1) + (z < 0 ? 2 : 0), dye: DYE.skin });
  }
  ball(clay, [0, 0.16, -0.66], [0.085, 0.13, 0.085], [0, 0.9, 1.9, 2.9], 6, (d) => (d.y < -0.2 ? 0xe6dccb : 0xffffff), { part: PART.body, dye: DYE.wool });

  // A long face, coming down from the crown to the nose.
  const face = { part: PART.head, dye: DYE.skin };
  limb(clay, [
    { at: [0, 0.36, 0.2], r: 0.03, tone: 0xffffff }, { at: [0, 0.35, 0.25], r: 0.13, tone: 0xffffff }, { at: [0, 0.3, 0.36], r: 0.165, tone: 0xffffff }, { at: [0, 0.2, 0.47], r: 0.145, tone: 0xffffff },
    { at: [0, 0.1, 0.56], r: 0.122, tone: 0xf4f4f4 }, { at: [0, 0.06, 0.615], r: 0.1, tone: 0xd9d9d9 }, { at: [0, 0.045, 0.645], r: 0.02, tone: 0xd0d0d0 },
  ], 10, face);
  ball(clay, [0, 0.005, 0.5], [0.1, 0.07, 0.12], [0, 0.7, 1.4, 2.2], 8, () => 0xe0e0e0, { part: PART.jaw, dye: DYE.skin });
  // A mouth like a closed door, and two nostrils.
  const dark = 0x0c0a0c;
  ball(clay, [0, 0.052, 0.56], [0.1, 0.012, 0.085], [0, 0.8, 1.5], 8, () => dark, { part: PART.jaw });
  for (const side of [-1, 1]) ball(clay, [side * 0.04, 0.095, 0.63], [0.017, 0.012, 0.02], [0, 1.4], 5, () => dark, { part: PART.head });

  // Hair, such as it is.
  ball(clay, [0, 0.42, 0.29], [0.15, 0.1, 0.14], [0, 0.55, 1.1, 1.7], 9, (d) => (d.y < 0.3 ? 0xd8ccb8 : 0xffffff), { part: PART.head, dye: DYE.wool }, [0, 1, 0.2]);

  SHEEP.eyes.forEach((eye, i) => {
    const side = i ? 1 : -1;
    const r = SHEEP.eyeRadius;
    ball(clay, eye, [r, r, r], [0, 0.45, 0.9, 1.35, 1.9], 11, () => 0xfffdf4, { part: PART.ball, side });
    // Wide pupils, like the slot of a letter box.
    const [slotX, slotY] = [1, 0.56];
    ball(clay, eye, [r * 1.035, r * 1.035, r * 1.035], [0, 0.3, 0.56], 12, () => 0x100e12, { part: PART.pupil, side }, [0, 0, 1], [slotX, slotY, 1]);
    ball(clay, [eye[0] - 0.3 * r, eye[1] + 0.2 * r, eye[2] + 0.035 * r], [r, r, r], [0, 0.1], 6, () => 0xffffff, { part: PART.pupil, side });
    // The lid is a visor that turns about the line through both ends of the eye.
    const shell = r * 1.09;
    const rows = [0, 0.7, 1.45, 2.3].map((lift) => Array.from({ length: 9 }, (_, k) => {
      const a = (k / 8 - 0.5) * PI * 0.98;
      const d = new THREE.Vector3(sin(a), cos(a) * sin(lift), cos(a) * cos(lift));
      return clay.point(new THREE.Vector3(eye[0] + d.x * shell, eye[1] + d.y * shell, eye[2] + d.z * shell), d, lift === 0 ? 0xc4c4c4 : 0xffffff, PART.lid, side, DYE.skin);
    }));
    clay.grid(rows);
    // Ears: held out sideways, waiting for a reason.
    limb(clay, [
      { at: [side * 0.13, 0.27, 0.27], r: 0.02, tone: 0xffffff }, { at: [side * 0.24, 0.265, 0.25], r: 0.062, flat: 0.4, tone: 0xffffff }, { at: [side * 0.34, 0.235, 0.24], r: 0.05, flat: 0.4, tone: 0xffffff }, { at: [side * 0.41, 0.2, 0.235], r: 0.008, tone: 0xd8d8d8 },
    ], 6, face);
    // Horns, for those who have them: once round, and out.
    const horn = Array.from({ length: 9 }, (_, k) => {
      const t = k / 8;
      const a = 1.35 + t * 5.6;
      const w = 0.135 - 0.03 * t;
      return { at: [side * (0.1 + 0.17 * t), 0.34 + sin(a) * w, 0.2 + cos(a) * w] as V3, r: 0.058 * (1 - t) ** 0.7 + 0.004, tone: k % 2 ? 0xb59a6c : 0xd2b988 };
    });
    limb(clay, horn, 6, { part: PART.horn, side });
  });
  return clay.build();
}

// ------------------------------------------------------------------ drawing

const at3 = (v: V3): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;
const VERTEX_PARS = /* glsl */ `
attribute vec3 aPart;
/** Colour, and how much horn. */
attribute vec4 iSkin;
/** Colour, and how much of it. */
attribute vec4 iWool;
/** Head: turned, bowed, tilted; and the jaw, -1 to 1. */
attribute vec4 iHead;
/** Edge of each upper lid, their slant, and the size of the eyes. */
attribute vec4 iEyes;
/** Where the eyes point, sideways and up; legs; how wide the pupils are. */
attribute vec4 iGaze;
varying vec4 vWool;
vec3 turned(vec3 p, float a, int axis) {
  float c = cos(a), s = sin(a);
  if (axis == 0) return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  if (axis == 1) return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
  return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
}
/** \`p\` is a point and \`n\` its normal, both as modelled. */
void pose(inout vec3 p, inout vec3 n) {
  int part = int(aPart.x + 0.5);
  float side = aPart.y;
  if (part == ${PART.body}) {
    vec3 c = ${at3(SHEEP.body[0])};
    p = c + (p - c) * vec3(iWool.w, iWool.w, 0.5 + 0.5 * iWool.w);
    return;
  }
  if (part == ${PART.leg}) {
    float swing = iGaze.z * (mod(side, 3.0) < 0.5 ? 1.0 : -1.0);
    p.z += swing * (-0.2 - p.y);
    p.y += max(0.0, swing) * 0.3 * (-0.2 - p.y);
    return;
  }
  if (part == ${PART.horn}) {
    vec3 root = vec3(side * 0.09, 0.4, 0.2);
    p = root + (p - root) * iSkin.w;
  } else if (part == ${PART.jaw}) {
    p += vec3(iHead.w * 0.028, -abs(iHead.w) * 0.012, 0.0);
  } else if (part >= ${PART.ball} && part <= ${PART.lid}) {
    vec3 c = vec3(side * ${SHEEP.eyes[1][0].toFixed(4)}, ${SHEEP.eyes[1][1].toFixed(4)}, ${SHEEP.eyes[1][2].toFixed(4)});
    vec3 q = p - c;
    if (part == ${PART.pupil}) {
      q.xy *= mix(1.0, iGaze.w, step(0.0, q.z));
      q.z = sqrt(max(0.0, dot(p - c, p - c) - dot(q.xy, q.xy)));
      q = turned(turned(q, -iGaze.y, 0), iGaze.x, 1);
      n = turned(turned(n, -iGaze.y, 0), iGaze.x, 1);
    } else if (part == ${PART.lid}) {
      float open = side < 0.0 ? iEyes.x : iEyes.y;
      q = turned(turned(q, -open, 0), iEyes.z * side, 2);
      n = turned(turned(n, -open, 0), iEyes.z * side, 2);
    }
    p = c + q * iEyes.w;
  }
  vec3 neck = ${at3(SHEEP.neck)};
  p = neck + turned(turned(turned(p - neck, iHead.z, 2), iHead.y, 0), iHead.x, 1);
  n = turned(turned(turned(n, iHead.z, 2), iHead.y, 0), iHead.x, 1);
}
`;

const FLEECE = /* glsl */ `#include <normal_fragment_begin>
if (vWool.w > 0.5) {
  // Curls, for as long as anybody is close enough to see them.
  float close = 1.0 - smoothstep(5.0, 16.0, vViewPosition.z);
  vec3 q = vWool.xyz * 46.0;
  vec3 curl = sin(q.yzx + 2.1 * sin(q.zxy * 0.7)) + 0.6 * sin(q.zxy * 2.3 + 1.7 * sin(q.yzx * 1.6));
  normal = normalize(normal + curl * 0.2 * close);
  // Light gets into the ends of the wool, most of all along the edges.
  float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
  diffuseColor.rgb *= 1.0 + 0.3 * edge * edge + (curl.x + curl.y) * 0.03 * close;
}`;

/** Matte, coloured by its vertices, and posed by the numbers above. */
export function sheepMaterial(): THREE.MeshLambertMaterial {
  return sceneryMaterial({ name: 'prop', vertexColors: true }, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <color_vertex>', `#include <color_vertex>
vColor.rgb *= aPart.z < 0.5 ? vec3(1.0) : aPart.z < 1.5 ? iSkin.rgb : iWool.rgb;
vWool = vec4(position, step(1.5, aPart.z));`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 posed = position;\npose(posed, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = posed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vWool;')
      .replace('#include <normal_fragment_begin>', FLEECE);
  });
}

export interface SheepPose {
  /** Head turned, bowed and tilted, radians. */
  head: V3;
  jaw: number;
  gaze: readonly [number, number];
  /** Added to where the lids rest. */
  lids: number;
  /** Positive is cross. */
  slant: number;
  stride: number;
  /** 1 = as modelled. */
  pupils: number;
}
export const AT_REST: SheepPose = { head: [0, 0, 0], jaw: 0, gaze: [0, 0], lids: 0, slant: 0, stride: 0, pupils: 1 };

const ROOM = ['iSkin', 'iWool', 'iHead', 'iEyes', 'iGaze'] as const;

/** Any number of sheep. */
export class Flock {
  readonly mesh: THREE.InstancedMesh;
  private readonly looks: SheepLook[] = [];
  private readonly numbers: Record<(typeof ROOM)[number], THREE.InstancedBufferAttribute>;
  private readonly color = new THREE.Color();

  constructor(room: number) {
    const geometry = sheepGeometry();
    this.numbers = Object.fromEntries(ROOM.map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
      geometry.setAttribute(name, a);
      return [name, a];
    })) as Flock['numbers'];
    this.mesh = new THREE.InstancedMesh(geometry, sheepMaterial(), room);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  /** `place` puts the middle of an ordinary sheep; its size is seen to here. */
  add(name: SheepName, place: THREE.Matrix4, pose: SheepPose = AT_REST): number {
    const look = FLOCK[name];
    const i = this.mesh.count++;
    this.looks.push(look);
    const { iSkin, iWool } = this.numbers;
    this.color.set(look.skin);
    iSkin.setXYZW(i, this.color.r, this.color.g, this.color.b, look.horns);
    this.color.set(look.wool);
    iWool.setXYZW(i, this.color.r, this.color.g, this.color.b, look.fleece);
    this.mesh.setMatrixAt(i, new THREE.Matrix4().copy(place).multiply(new THREE.Matrix4().makeTranslation(0, SHEEP.halfHeight * (look.size - 1), 0)).scale(new THREE.Vector3(look.size, look.size, look.size)));
    this.pose(i, pose);
    return i;
  }

  pose(i: number, { head, jaw, gaze, lids, slant, stride, pupils }: SheepPose): void {
    const look = this.looks[i]!;
    const { iHead, iEyes, iGaze } = this.numbers;
    iHead.setXYZW(i, head[0], head[1], head[2], jaw);
    iEyes.setXYZW(i, look.lids[0] + lids, look.lids[1] + lids, slant, look.eyes);
    iGaze.setXYZW(i, gaze[0], gaze[1], stride, pupils);
    iHead.needsUpdate = iEyes.needsUpdate = iGaze.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
