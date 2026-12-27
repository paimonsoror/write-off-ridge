import * as THREE from 'three';
import type { Quat, Vec3 } from '../../shared/contract.ts';
import { SHEEP_SIZE } from '../hazard-shapes.ts';
import { sceneryMaterial } from '../materials.ts';
import { createRng, hash2 } from '../rng.ts';
import { SHEEP } from './sheep-shape.ts';

/**
 * Sheep, all of them in three draw calls: near ones, far ones, and horns. Everybody has the same body;
 * a dozen numbers each decide whether that is a ram, a lamb, or somebody who was shorn this morning,
 * and where they are looking. Which is at you.
 */

type V3 = readonly [number, number, number];
/** What the vertex shader moves by itself. */
const PART = { body: 0, head: 1, jaw: 2, eye: 3, lid: 4, horn: 5, leg: 6, neck: 7 } as const;
/** Whose colour a vertex takes: its own, the skin's or the wool's. */
const DYE = { own: 0, skin: 1, wool: 2 } as const;

export interface SheepLook {
  /** sRGB hex. */
  skin: number;
  wool: number;
  /** 1 = as modelled. Body size is with the solid bodies, in SHEEP_SIZE. */
  fleece: number;
  eyes: number;
  hasHorns: boolean;
  /** Where the edge of each upper lid rests: radians above the middle of the eye. */
  lids: readonly [number, number];
}

/** Everybody on the moor. */
export const FLOCK = {
  ewe: { skin: 0x4a4341, wool: 0xf8f0e0, fleece: 1, eyes: 1, hasHorns: false, lids: [0.3, 0.3] },
  /** In charge. Of what, nobody has asked. */
  boss: { skin: 0x3a3840, wool: 0xeadcc0, fleece: 1.05, eyes: 0.96, hasHorns: true, lids: [0.1, 0.1] },
  /** One eye shut: a motorbike. */
  winker: { skin: 0x8a6a50, wool: 0xeee0c4, fleece: 1, eyes: 1.04, hasHorns: false, lids: [-1.1, 0.36] },
  /** Low, and close together: something Italian. */
  lamb: { skin: 0xe9d8c0, wool: 0xfff8ec, fleece: 0.94, eyes: 1.2, hasHorns: false, lids: [0.72, 0.72] },
  /** This morning. Would rather not talk about it. */
  shorn: { skin: 0xdfa996, wool: 0xecc9b6, fleece: 0.68, eyes: 1.12, hasHorns: false, lids: [0.5, 0.34] },
} as const satisfies Record<string, SheepLook>;
export type SheepName = keyof typeof FLOCK;

// ------------------------------------------------------------------ modelling

/** Vertices with normals of their own, so that few triangles can look round. */
class Clay {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly part: number[] = [];
  private readonly tuft: number[] = [];
  private readonly index: number[] = [];
  private readonly c = new THREE.Color();

  point(p: THREE.Vector3, n: THREE.Vector3, tone: THREE.Color | number, { part, side = 0, dye = DYE.own }: Paint, tuft: V3 = [0, 0, 0]): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.c.set(tone);
    this.tuft.push(...tuft);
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
    g.setAttribute('aTuft', new THREE.Float32BufferAttribute(this.tuft, 3));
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
function ball(clay: Clay, at: V3, r: V3, angles: readonly number[], sides: number, tone: (n: THREE.Vector3) => number, paint: Paint, axis: V3 = [0, 0, 1]): void {
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), vec(axis).normalize());
  clay.grid(angles.map((a) => Array.from({ length: sides + 1 }, (_, i) => {
    const t = (i / sides) * PI * 2;
    const d = new THREE.Vector3(sin(a) * cos(t), sin(a) * sin(t), cos(a)).applyQuaternion(turn);
    const p = new THREE.Vector3(at[0] + d.x * r[0], at[1] + d.y * r[1], at[2] + d.z * r[2]);
    return clay.point(p, new THREE.Vector3(d.x / r[0], d.y / r[1], d.z / r[2]).normalize(), tone(d), paint);
  })));
}

/** A row of rings along a path. */
function limb(clay: Clay, rings: readonly { at: V3; r: number; flat?: number; tone: number }[], sides: number, paint: Paint, across: V3 = [1, 0, 0]): void {
  const rows = rings.map(({ at, r, flat = 1, tone }, i) => {
    const [p, q] = [rings[Math.max(0, i - 1)]!, rings[Math.min(rings.length - 1, i + 1)]!];
    const t = vec(q.at).sub(vec(p.at)).normalize();
    const u = vec(across);
    if (Math.abs(u.dot(t)) > 0.97) u.set(0, 0, 1);
    u.addScaledVector(t, -u.dot(t)).normalize();
    const v = new THREE.Vector3().crossVectors(t, u);
    const lean = (p.r - q.r) / Math.max(1e-3, vec(q.at).distanceTo(vec(p.at)));
    return Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * PI * 2;
      const n = new THREE.Vector3().addScaledVector(u, cos(a)).addScaledVector(v, sin(a) / flat);
      const at_ = vec(at).addScaledVector(u, cos(a) * r).addScaledVector(v, sin(a) * r * flat);
      return clay.point(at_, n.addScaledVector(t, lean).normalize(), tone, paint);
    });
  });
  clay.grid(rows);
}

/**
 * A fleece: tufts packed over an egg. Each is a low cone of half a dozen triangles; the shader rounds
 * it, from where in its tuft a pixel lies: how far across, both ways, and how near the crease.
 * Cells of a Voronoi pattern put the few corners there are exactly where the creases run.
 */
function fleece(clay: Clay, at: V3, r: V3, count: number, puff: number, seed: number, paint: Paint, keep = -1): void {
  const rng = createRng(seed);
  const spots = Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.39996 + rng.range(-0.14, 0.14);
    const k = Math.sqrt(1 - y * y);
    return new THREE.Vector3(k * cos(a), y + rng.range(-0.04, 0.04), k * sin(a)).normalize();
  });
  // Corners of the pattern: middles of the circles through three spots with no fourth inside.
  const corners: { at: THREE.Vector3; of: readonly number[] }[] = [];
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) for (let k = j + 1; k < count; k++) {
    const n = spots[j]!.clone().sub(spots[i]!).cross(v0.copy(spots[k]!).sub(spots[i]!)).normalize();
    if (n.dot(spots[i]!) < 0) n.negate();
    const near = n.dot(spots[i]!) + 1e-9;
    if (spots.every((s) => s.dot(n) < near)) corners.push({ at: n, of: [i, j, k] });
  }
  const tone = new THREE.Color();
  const across = new THREE.Vector3();
  spots.forEach((spot, i) => {
    if (spot.y < keep) return;
    const swell = puff * rng.range(0.75, 1.25);
    const normal = new THREE.Vector3(spot.x / r[0], spot.y / r[1], spot.z / r[2]).normalize();
    const u = new THREE.Vector3().crossVectors(normal, vec(GRAIN)).normalize();
    const v = new THREE.Vector3().crossVectors(normal, u);
    const put = (d: THREE.Vector3, h: number, edge: number): number => {
      const p = new THREE.Vector3(d.x * r[0], d.y * r[1], d.z * r[2]);
      across.copy(p).sub(v0.set(spot.x * r[0], spot.y * r[1], spot.z * r[2])).divideScalar(0.2);
      tone.setScalar(0.88 + 0.12 * Math.min(1, d.y + 0.9));
      return clay.point(p.multiplyScalar(h).add(vec(at)), new THREE.Vector3(d.x / r[0], d.y / r[1], d.z / r[2]).normalize(), tone, paint, [across.dot(u), across.dot(v), edge]);
    };
    const around = corners.filter((c) => c.of.includes(i)).map((c) => c.at).sort((a, b) => Math.atan2(a.dot(v), a.dot(u)) - Math.atan2(b.dot(v), b.dot(u)));
    const middle = put(spot, 1 + swell, 0);
    const rim = around.map((c) => put(c, 1, 1));
    rim.forEach((a, k) => clay.tri(middle, a, rim[(k + 1) % rim.length]!));
  });
}
/** Curls are laid out around this direction: out of the way, behind the head. */
const GRAIN: V3 = [0.12, 0.2, 1];

/** `isFar` is for past where fog and lamps hide the difference: a third of the triangles. */
export function sheepGeometry(isFar = false): THREE.BufferGeometry {
  const clay = new Clay();
  const [middle, half] = SHEEP.body;
  fleece(clay, middle, half, isFar ? 13 : 34, isFar ? 0.14 : 0.11, 7, { part: PART.body, dye: DYE.wool });
  // Legs that were never going to be quick.
  for (const [x, z] of [[-0.19, 0.12], [0.19, 0.12], [-0.19, -0.42], [0.19, -0.42]] as const) {
    const hoof = [{ at: [x * 1.02, -0.55, z + 0.015] as V3, r: 0.078, tone: 0x9a9a9a }, { at: [x * 1.02, -0.551, z + 0.015] as V3, r: 0.001, tone: 0x9a9a9a }];
    limb(clay, [{ at: [x, -0.1, z], r: 0.048, tone: 0xf0f0f0 }, ...(isFar ? [] : [{ at: [x, -0.45, z] as V3, r: 0.058, tone: 0xf0f0f0 }]), ...(isFar ? hoof.slice(0, 1) : hoof)], isFar ? 3 : 5, { part: PART.leg, side: z > 0 ? 1 : -1, dye: DYE.skin });
  }

  // A long face, coming down from the crown to the nose.
  const face: Paint = { part: PART.head, dye: DYE.skin };
  const crown = { at: [0, 0.33, 0.13] as V3, r: 0.001, tone: 0xffffff };
  const nose = { at: [0, 0.085, 0.65] as V3, r: 0.001, tone: 0xdedede };
  limb(clay, isFar ? [crown, { at: [0, 0.34, 0.28], r: 0.13, tone: 0xffffff }, { at: [0, 0.2, 0.47], r: 0.138, tone: 0xffffff }, { at: [0, 0.09, 0.625], r: 0.092, tone: 0xe8e8e8 }, nose] : [
    crown, { at: [0, 0.34, 0.21], r: 0.13, tone: 0xffffff }, { at: [0, 0.31, 0.36], r: 0.16, tone: 0xffffff }, { at: [0, 0.2, 0.47], r: 0.138, tone: 0xffffff },
    { at: [0, 0.115, 0.565], r: 0.116, tone: 0xfcfcfc }, { at: [0, 0.09, 0.625], r: 0.092, tone: 0xe8e8e8 }, nose,
  ], isFar ? 5 : 9, face);
  limb(clay, [{ at: [0, 0.02, 0.08], r: 0.17, tone: 0xc8c8c8 }, { at: [0, 0.31, 0.24], r: 0.115, tone: 0xf0f0f0 }], isFar ? 4 : 7, { part: PART.neck, dye: DYE.skin });
  if (!isFar) {
    ball(clay, [0, 0.14, -0.66], [0.085, 0.14, 0.09], [0, 1.2, 2.4], 5, () => 0xf2f2f2, { part: PART.body, dye: DYE.wool });
    const dark = 0x0c0a0c;
    // The lower lip, and a mouth like a closed door above it.
    ball(clay, [0, -0.012, 0.51], [0.092, 0.055, 0.128], [0, 0.8, 1.6], 7, () => 0xf0f0f0, { part: PART.jaw, dye: DYE.skin });
    ball(clay, [0, 0.022, 0.51], [0.094, 0.022, 0.124], [0, 1.2], 7, () => dark, { part: PART.jaw });
    for (const side of [-1, 1]) ball(clay, [side * 0.04, 0.125, 0.636], [0.018, 0.013, 0.02], [0, 1.3], 4, () => dark, { part: PART.head });
  }
  // Hair, such as it is.
  fleece(clay, [0, 0.42, 0.26], [0.165, 0.135, 0.16], isFar ? 6 : 12, 0.13, 3, { part: PART.head, dye: DYE.wool }, -0.35);

  SHEEP.eyes.forEach((eye, i) => {
    const side = i ? 1 : -1;
    const r = SHEEP.eyeRadius;
    const around = isFar ? 6 : 8;
    ball(clay, eye, [r, r, r], isFar ? [0, 0.8, 1.6] : [0, 0.65, 1.2, 1.7], around, () => 0xfffdf4, { part: PART.eye, side });
    ball(clay, eye, [r, r, r], [isFar ? 1.6 : 1.7, PI], around, () => 0xf0f0f0, { part: PART.eye, side, dye: DYE.skin });
    // The lid is a visor that turns about the line through both ends of the eye. It goes far enough round to cover the top when it is down.
    // Coarse shells dip further inside their round.
    const shell = r * (isFar ? 1.3 : 1.17);
    const across = isFar ? 4 : 7;
    clay.grid((isFar ? [0, 0.95, 1.9, 2.8] : [0, 0.95, 1.95, 2.9]).map((lift) => Array.from({ length: across + 1 }, (_, k) => {
      const a = (k / across - 0.5) * PI * 0.98;
      const d = new THREE.Vector3(sin(a), cos(a) * sin(lift), cos(a) * cos(lift));
      return clay.point(new THREE.Vector3(eye[0] + d.x * shell, eye[1] + d.y * shell, eye[2] + d.z * shell), d, lift ? 0xffffff : 0xd4d4d4, { part: PART.lid, side, dye: DYE.skin });
    })));
    // Ears: held out sideways, waiting for a reason.
    const root = { at: [side * 0.13, 0.25, 0.26] as V3, r: 0.025, tone: 0xffffff };
    const tip = { at: [side * 0.455, 0.155, 0.23] as V3, r: 0.004, tone: 0xd8d8d8 };
    limb(clay, isFar ? [root, { at: [side * 0.31, 0.235, 0.24], r: 0.07, flat: 0.4, tone: 0xffffff }, tip] : [
      root, { at: [side * 0.27, 0.245, 0.245], r: 0.07, flat: 0.4, tone: 0xffffff }, { at: [side * 0.38, 0.205, 0.235], r: 0.055, flat: 0.4, tone: 0xffffff }, tip,
    ], isFar ? 3 : 4, face, [0, 1, 0]);
  });
  return clay.build();
}

/** For those who have them: out over the ears, down, and round again. */
function hornGeometry(): THREE.BufferGeometry {
  const clay = new Clay();
  for (const side of [-1, 1]) {
    limb(clay, Array.from({ length: 11 }, (_, k) => {
      const t = k / 10;
      const a = 2.75 - t * 6.4;
      const w = 0.23 - 0.13 * t;
      return { at: [side * (0.33 + cos(a) * w), 0.35 + sin(a) * w, 0.2 + 0.1 * t] as V3, r: 0.082 * (1 - t) ** 0.6 + 0.006, tone: k % 2 ? 0xa88c60 : 0xd9bf92 };
    }), 6, { part: PART.horn, side }, [0, 0, 1]);
  }
  return clay.build();
}

// ------------------------------------------------------------------ drawing

const at3 = (v: V3): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;
const [EYE_X, EYE_Y, EYE_Z] = SHEEP.eyes[1];
/** To look over its own back, a sheep stretches: metres. */
const NECK_REACH = 0.24;
const VERTEX_PARS = /* glsl */ `
/** What it is, which side it is on, and whose colour it takes. */
attribute vec3 aPart;
/** Where in its tuft of wool, and how near the crease. */
attribute vec3 aTuft;
/** Colour, and how far the legs are stretched out. */
attribute vec4 iSkin;
/** Colour, and how much of it. */
attribute vec4 iWool;
/** Head: turned, bowed, tilted; and the jaw: -1 to 1 chews, 2 is wide open. */
attribute vec4 iHead;
/** Edge of each upper lid, their slant, and the size of the eyes. */
attribute vec4 iEyes;
/** Where the eyes point, sideways and up; a lean, feet in place; how small the pupils are. */
attribute vec4 iGaze;
/** 1 = wool, and where in its tuft. 2 = eye, and where from its middle. */
varying vec4 vFur;
varying vec3 vGrain;
vec3 turned(vec3 p, float a, int axis) {
  float c = cos(a), s = sin(a);
  if (axis == 0) return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  if (axis == 1) return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
  return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
}
vec3 atNeck(vec3 p) { return turned(turned(turned(p, iHead.z, 2), iHead.y, 0), iHead.x, 1); }
/** A point and its normal, both as modelled. */
void pose(inout vec3 p, inout vec3 n) {
  int part = int(aPart.x + 0.5);
  float side = aPart.y;
  vFur = vec4(aTuft, step(1.5, aPart.z));
  float reach = ${NECK_REACH.toFixed(3)} * smoothstep(1.1, 2.2, abs(iHead.x));
  if (part == ${PART.horn}) vFur.w = 0.0;
  if (part == ${PART.body}) {
    vec3 c = ${at3(SHEEP.body[0])};
    p = c + (p - c) * vec3(iWool.w, iWool.w, 0.5 + 0.5 * iWool.w);
    // Skin has no curls.
    vFur.w *= step(0.8, iWool.w);
  } else if (part == ${PART.neck}) {
    p.y += reach * step(0.15, p.y);
  } else if (part == ${PART.leg}) {
    p.xz *= 0.6 + 0.4 * iWool.w;
    // Out in front and out behind.
    vec3 hip = vec3(p.x, -0.12, side > 0.0 ? 0.1 : -0.38);
    float swing = -side * iSkin.w * 1.25;
    p = hip + turned(p - hip, swing, 0);
    n = turned(n, swing, 0);
  } else {
    if (part == ${PART.jaw}) {
      float chew = iHead.w * step(abs(iHead.w), 1.0);
      p += vec3(chew * 0.03, -abs(chew) * 0.014 - max(0.0, iHead.w - 1.0) * 0.06, 0.0);
    } else if (part == ${PART.eye} || part == ${PART.lid}) {
      vec3 c = vec3(side * ${EYE_X}, ${EYE_Y}, ${EYE_Z});
      vec3 q = p - c;
      if (part == ${PART.lid}) {
        float open = side < 0.0 ? iEyes.x : iEyes.y;
        q = turned(turned(q, -open, 0), iEyes.z * side, 2);
        n = turned(turned(n, -open, 0), iEyes.z * side, 2);
      } else {
        vec3 d = turned(turned(q, -iGaze.x, 1), iGaze.y, 0) / ${SHEEP.eyeRadius};
        vFur = vec4(d.xy * iGaze.w, d.z, 2.0 - 2.0 * aPart.z);
      }
      p = c + q * iEyes.w;
    }
    vec3 neck = ${at3(SHEEP.neck)};
    p = neck + atNeck(p - neck);
    p.y += reach;
    n = atNeck(n);
  }
  p.x += iGaze.z * (p.y + ${SHEEP.halfHeight});
}
`;

const FRAGMENT = /* glsl */ `#include <normal_fragment_begin>
#ifdef FILM_LOOK
  filmGloss = vec2(0.0, 0.5);
#endif
if (vFur.w > 1.5) {
  // Wide pupils, like the slot of a letter box, and one small window in each.
  vec2 at = vFur.xy;
  float d = length(at / vec2(0.56, 0.36)) - 1.0;
  float pupil = (1.0 - smoothstep(-0.5, 0.5, d / max(fwidth(d), 1e-3))) * step(0.0, vFur.z);
  float g = length(at - vec2(-0.2, 0.14)) - 0.085;
  pupil *= smoothstep(-0.5, 0.5, g / max(fwidth(g), 1e-3));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.01, 0.014), pupil);
  totalEmissiveRadiance += diffuseColor.rgb * 0.16;
  #ifdef FILM_LOOK
    filmGloss = vec2(0.6, 0.25);
  #endif
} else if (vFur.w > 0.5) {
  // Every tuft is a cushion with a soft crease all round, and wound up like a bun.
  float near = 1.0 - smoothstep(7.0, 22.0, vViewPosition.z);
  vec3 u = normalize(cross(normal, vGrain));
  vec3 v = cross(normal, u);
  vec2 off = vFur.xy;
  float r = length(off) + 1e-4;
  float wind = atan(off.y, off.x) + r * 9.0;
  float groove = sin(wind * 2.0) * smoothstep(0.08, 0.35, r) * near;
  float t = clamp(vFur.z + groove * 0.07, 0.0, 1.0);
  float slope = 1.3 * t * (1.0 - t * t * t * t) + groove * 0.3;
  normal = normalize(normal + (u * off.x + v * off.y) / r * slope);
  float crease = t * t * t * t;
  diffuseColor.rgb *= mix(vec3(1.05), vec3(0.72, 0.66, 0.6), crease) * (1.0 + 0.07 * groove);
  // Light gets into the ends of the wool along the edges.
  float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
  diffuseColor.rgb *= 1.0 + 0.35 * edge * edge;
}`;

/** Matte, coloured by its vertices, and posed by the numbers above. */
export function sheepMaterial(): THREE.MeshLambertMaterial {
  return sceneryMaterial({ name: 'prop', vertexColors: true }, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb *= aPart.z < 0.5 ? vec3(1.0) : aPart.z < 1.5 ? iSkin.rgb : iWool.rgb;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 posed = position;\npose(posed, objectNormal);')
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>\nvGrain = normalMatrix * mat3(instanceMatrix) * ${at3(GRAIN)};`)
      .replace('#include <begin_vertex>', 'vec3 transformed = posed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vFur;\nvarying vec3 vGrain;')
      .replace('#include <normal_fragment_begin>', FRAGMENT);
  });
}

/** The same for the shadow, or everybody would cast the boss's horns. */
function shadowMaterial(): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position, unused = vec3(0.0);\npose(transformed, unused);');
  };
  material.customProgramCacheKey = () => 'sheep-shadow';
  return material;
}

// ------------------------------------------------------------------ minding you

/** Metres from the car, or from the camera if that is nearer, to where the simple shape takes over, and to where the fog has everybody. */
const NEAR = 42;
const SIGHT = 160;
/** An eyelid all the way down. */
const SHUT = -1.15;
const { min, max, abs, hypot, exp, floor } = Math;
const smooth = (from: number, to: number, x: number): number => {
  const t = min(1, max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const clamp = (x: number, most: number): number => min(most, max(-most, x));

export interface SheepPlan {
  who: SheepName;
  /** Jumps by itself, and is not cross about it afterwards. */
  isLeaper?: boolean;
  /** Starts on somebody's back. */
  isOnTop?: boolean;
  /** At the wheel of something: the only one who is not looking at you. Eyes on the road. */
  isDriving?: boolean;
}

/** One sheep, and what it remembers. Times are the run's own, so that a replay can play them again. */
class Sheep {
  readonly look: SheepLook;
  readonly size: number;
  readonly plan: SheepPlan;
  readonly at = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly home = new THREE.Vector3();
  readonly last = new THREE.Vector3();
  isPlaced = false;
  /** Different for everybody, 0 to 1. */
  readonly own: number;
  hitAt = NaN;
  /** The last moment it was still rolling about. */
  busyAt = NaN;
  baaAt = NaN;
  // What the shader gets.
  yaw = 0;
  bow = 0;
  tilt = 0;
  jaw = 0;
  readonly lids: [number, number] = [0, 0];
  slant = 0;
  readonly gaze: [number, number] = [0, 0];
  lean = 0;
  pupils = 1;
  legs = 0;
  /** How far the drawing is let down into the wool of whoever is underneath. */
  sink = 0;

  constructor(plan: SheepPlan, index: number) {
    this.plan = plan;
    this.look = FLOCK[plan.who];
    this.size = SHEEP_SIZE[plan.who];
    this.own = hash2(index, 17, 5);
  }

  forget(): void {
    this.hitAt = this.busyAt = this.baaAt = NaN;
  }
}

/** Shapes of one kind, with room for everybody. Filled anew each frame with whoever belongs in it. */
class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly numbers: Record<'iSkin' | 'iWool' | 'iHead' | 'iEyes' | 'iGaze', THREE.InstancedBufferAttribute>;
  private readonly all: readonly THREE.BufferAttribute[];

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, room: number, shadow: THREE.Material | null) {
    const four = (name: string): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.numbers = { iSkin: four('iSkin'), iWool: four('iWool'), iHead: four('iHead'), iEyes: four('iEyes'), iGaze: four('iGaze') };
    this.mesh = new THREE.InstancedMesh(geometry, material, room);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.all = [this.mesh.instanceMatrix, ...Object.values(this.numbers)];
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = Boolean(shadow);
    if (shadow) this.mesh.customDepthMaterial = shadow;
    this.clear();
  }

  clear(): void {
    this.mesh.count = 0;
  }

  add(sheep: Sheep, place: THREE.Matrix4, skin: THREE.Color, wool: THREE.Color): void {
    const i = this.mesh.count++;
    const { iSkin, iWool, iHead, iEyes, iGaze } = this.numbers;
    this.mesh.setMatrixAt(i, place);
    iSkin.setXYZW(i, skin.r, skin.g, skin.b, sheep.legs);
    iWool.setXYZW(i, wool.r, wool.g, wool.b, sheep.look.fleece);
    iHead.setXYZW(i, sheep.yaw, sheep.bow, sheep.tilt, sheep.jaw);
    iEyes.setXYZW(i, sheep.lids[0], sheep.lids[1], sheep.slant, sheep.look.eyes);
    iGaze.setXYZW(i, sheep.gaze[0], sheep.gaze[1], sheep.lean, 1 / sheep.pupils);
  }

  /** To the graphics card, if there is anybody. */
  send(): void {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    for (const a of this.all) a.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** Everybody on the moor. They watch the car the whole way, and nothing it does makes any difference. */
export class Flock {
  readonly root = new THREE.Group();
  /** Told once per outburst, half a second after somebody was hit, with where they are by then. */
  onBaa: ((at: THREE.Vector3, who: SheepName) => void) | null = null;
  private readonly sheep: readonly Sheep[];
  private readonly colors: Readonly<Record<SheepName, readonly [THREE.Color, THREE.Color]>>;
  private readonly material = sheepMaterial();
  private readonly shadow = shadowMaterial();
  private readonly near: Crowd;
  private readonly far: Crowd;
  private readonly horns: Crowd | null;
  private now = 0;
  /** Nothing before this moment is news. */
  private known = 0;
  private quietUntil = 0;
  private readonly car = new THREE.Vector3();
  /** Where the last picture was taken from. */
  private readonly camera = new THREE.Vector3(Infinity, 0, 0);
  private readonly velocity = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly scale = new THREE.Vector3();

  constructor(plans: readonly SheepPlan[]) {
    this.sheep = plans.map((plan, i) => new Sheep(plan, i));
    this.colors = Object.fromEntries(Object.entries(FLOCK).map(([who, { skin, wool }]) => [who, [new THREE.Color(skin), new THREE.Color(wool)]])) as unknown as Flock['colors'];
    this.near = new Crowd(sheepGeometry(), this.material, plans.length, this.shadow);
    this.far = new Crowd(sheepGeometry(true), this.material, plans.length, null);
    const rams = this.sheep.filter((s) => s.look.hasHorns).length;
    this.horns = rams ? new Crowd(hornGeometry(), this.material, rams, this.shadow) : null;
    this.near.mesh.onBeforeRender = this.far.mesh.onBeforeRender = (_renderer, _scene, camera) => void this.camera.setFromMatrixPosition(camera.matrixWorld);
    this.root.add(this.near.mesh, this.far.mesh);
    if (this.horns) this.root.add(this.horns.mesh);
  }

  /** A new run. The next `sync` of each sheep says where it starts. */
  reset(): void {
    this.now = this.known = this.quietUntil = 0;
    this.velocity.set(0, 0, 0);
    for (const s of this.sheep) {
      s.forget();
      s.isPlaced = false;
    }
  }

  sync(i: number, position: Vec3, rotation: Quat): void {
    const s = this.sheep[i]!;
    s.at.copy(position);
    s.turn.copy(rotation);
    if (s.isPlaced) return;
    s.isPlaced = true;
    s.home.copy(s.at);
    s.last.copy(s.at);
  }

  /** `seconds` since the run began. It may jump, also backwards; then everybody is at once where they belong. */
  update(seconds: number, car: Vec3): void {
    const dt = seconds - this.now;
    const isLive = dt > 0 && dt < 0.25;
    if (isLive) this.velocity.lerp(this.v.copy(car).sub(this.car).divideScalar(dt), 1 - exp(-12 * dt));
    else if (dt !== 0) this.velocity.set(0, 0, 0);
    this.car.copy(car);
    this.near.clear();
    this.far.clear();
    this.horns?.clear();
    for (const s of this.sheep) {
      const range = s.at.distanceTo(this.car);
      this.remember(s, seconds, dt, isLive, range);
      const seenFrom = min(range, s.at.distanceTo(this.camera));
      if (seenFrom > SIGHT) continue;
      this.mind(s, seconds, dt, isLive);
      const [skin, wool] = this.colors[s.plan.who];
      this.place(s);
      (seenFrom < NEAR ? this.near : this.far).add(s, this.matrix, skin, wool);
      if (s.look.hasHorns) this.horns!.add(s, this.matrix, skin, wool);
    }
    this.near.send();
    this.far.send();
    this.horns?.send();
    this.now = seconds;
    if (isLive) this.known = max(this.known, seconds);
  }

  /**
   * Where the eyes are in the world, for lamps in the fog. Somebody with one eye shut has both in the same place.
   * Answers how far open they are, 0 to 1: a slow blink puts the headlights out.
   */
  eyes(i: number, left: THREE.Vector3, right: THREE.Vector3): number {
    const s = this.sheep[i]!;
    this.place(s);
    this.q.setFromEuler(this.e.set(s.bow, s.yaw, s.tilt));
    for (let k = 0; k < 2; k++) {
      const eye = k ? right : left;
      eye.fromArray(SHEEP.eyes[k]!).sub(this.v.fromArray(SHEEP.neck)).applyQuaternion(this.q).add(this.v);
      eye.y += NECK_REACH * smooth(1.1, 2.2, abs(s.yaw));
      eye.x += s.lean * (eye.y + SHEEP.halfHeight);
      eye.applyMatrix4(this.matrix);
    }
    const [l, r] = [smooth(-0.9, -0.1, s.lids[0]), smooth(-0.9, -0.1, s.lids[1])];
    if (s.look.lids[0] < -0.5) (l > r ? right : left).copy(l > r ? left : right);
    return max(l, r);
  }

  dispose(): void {
    for (const crowd of [this.near, this.far, this.horns]) crowd?.dispose();
    this.material.dispose();
    this.shadow.dispose();
    this.root.removeFromParent();
  }

  private place({ at, turn, size, sink }: Sheep): void {
    this.v.copy(at).setY(at.y - sink);
    this.matrix.compose(this.v, turn, this.scale.setScalar(size));
  }

  /** 0 = upright, 1 = on its side, 2 = on its back. */
  private tippedBy({ turn: { x, z } }: Sheep): number {
    return 2 * (x * x + z * z);
  }

  /** Notes down what happens, when it happens for the first time. */
  private remember(s: Sheep, seconds: number, dt: number, isLive: boolean, range: number): void {
    const { plan, at, home, last } = s;
    const speed = isLive ? at.distanceTo(last) / dt : 0;
    last.copy(at);
    if (isLive && seconds > this.known) {
      const tipped = this.tippedBy(s);
      if (Number.isNaN(s.hitAt)) {
        const isHit = plan.isLeaper ? range < 3.5 && tipped > 0.2 : at.distanceToSquared(home) > 0.04 || tipped > 0.08;
        if (isHit) {
          s.hitAt = s.busyAt = seconds;
          // One will do.
          if (seconds > this.quietUntil) {
            s.baaAt = seconds + 0.5;
            this.quietUntil = seconds + 3;
          }
        }
      } else if (speed > 0.8 || tipped > 0.08) s.busyAt = seconds;
    }
    if (isLive && this.now < s.baaAt && s.baaAt <= seconds) this.onBaa?.(at, plan.who);
  }

  /** What it makes of all this. */
  private mind(s: Sheep, seconds: number, dt: number, isLive: boolean): void {
    const { plan, at, home, own, look, lids, gaze, turn } = s;
    const moved = at.distanceTo(home);
    const tipped = this.tippedBy(s);
    const wasHit = plan.isLeaper ? seconds > s.hitAt : moved > 0.5 || tipped > 0.08;
    const isRolling = wasHit && (tipped > 0.08 || (seconds >= s.hitAt && seconds <= s.busyAt));
    // After it has found its feet: a beat of nothing, then the look. Without having seen it, that was long ago.
    const since = wasHit && !isRolling ? (seconds >= s.busyAt ? seconds - s.busyAt : Infinity) : 0;
    const cross = wasHit ? smooth(0.9, 1.4, since) : 0;
    s.sink = plan.isOnTop ? 0.13 * (1 - smooth(0, 0.3, moved)) : 0;
    const isBusy = Boolean(plan.isDriving) && !wasHit;
    s.legs = isBusy ? 0.85 : smooth(0.15, 0.7, at.y - home.y);

    // Where you are, as seen from its own neck.
    const to = this.v.copy(this.car).sub(at).applyQuaternion(this.q.copy(turn).conjugate());
    to.y += 0.2 - SHEEP.neck[1] * s.size;
    const attention = wasHit ? cross : isBusy ? 0 : 1;
    let yaw = Math.atan2(to.x, to.z) * attention;
    // Right behind it, either shoulder will do: the one it is looking over already.
    if (abs(yaw) > 2.4 && abs(s.yaw) > 1 && yaw * s.yaw < 0) yaw -= Math.sign(yaw) * PI * 2;
    const bow = -Math.atan2(to.y, hypot(to.x, to.z)) * attention;
    // No hurry afterwards. It wants you to see it turning round.
    const ease = isLive ? 1 - exp(-(wasHit && !isRolling ? 3.5 : 14) * dt) : dt === 0 ? 0 : 1;
    s.yaw += (clamp(yaw * 0.88, 2.35) - s.yaw) * ease;
    s.bow += (clamp(bow * 0.8, 0.55) - s.bow) * ease;
    s.tilt = (own - 0.5) * 0.16 * (1 - cross);
    gaze[0] = clamp(yaw - s.yaw, 0.5);
    gaze[1] = clamp(s.bow - bow, 0.35);

    // How long until you are here, at this rate. After that it is negative.
    const speed = this.velocity.length();
    let arrival = Infinity;
    let away = 0;
    let aside = Infinity;
    if (speed > 4 && !wasHit && !isBusy) {
      const along = (this.v.copy(at).sub(this.car)).dot(this.velocity) / speed;
      const off = this.v.addScaledVector(this.velocity, -along / speed);
      aside = off.length();
      if (aside < 14) arrival = along / speed;
      away = off.dot(this.w.set(1, 0, 0).applyQuaternion(turn)) >= 0 ? 1 : -1;
    }
    // One slow blink, just before.
    let blink = smooth(1.25, 0.95, arrival) * smooth(0.4, 0.75, arrival);
    if (speed < 3 && !isRolling && (!wasHit || cross === 1)) {
      // You stopped. Take your time.
      const every = 5 + own * 5;
      const t = (seconds / every + own * 7 - floor(seconds / every + own * 7)) * every;
      blink = smooth(0, 0.3, t) * smooth(1, 0.55, t);
    }
    for (let k = 0; k < 2; k++) {
      const rest = look.lids[k]!;
      const isShut = rest < -0.5;
      // Whoever has one eye shut changes over to the other.
      const other = look.lids[0] < -0.5 ? look.lids[1 - k]! : SHUT;
      lids[k] = rest + (isShut ? 0 : 0.16 * cross) + (other - rest) * blink;
    }
    s.slant = 0.5 * cross;
    s.pupils = 1 - 0.26 * cross - (isRolling ? 0.3 : 0);

    // Too late, and not far enough.
    s.lean = aside < 2.6 ? away * 0.22 * smooth(0.12, -0.4, arrival) * smooth(-2.6, -1.6, arrival) : 0;

    // Chewing, except while something is about to happen.
    const chews = smooth(-0.35, 0.1, sin(seconds * 0.31 + own * 40)) * (wasHit ? 0 : 1 - smooth(1.7, 1.3, arrival) * smooth(-2.6, -1.6, arrival));
    s.jaw = sin(seconds * 7.2 + own * 20) * 0.95 * chews;
    const baa = seconds - s.baaAt;
    if (baa > 0 && baa < 0.65) s.jaw = 1 + smooth(0, 0.08, baa) * smooth(0.65, 0.5, baa);
  }
}
