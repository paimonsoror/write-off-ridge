import * as THREE from 'three';
import type { RampPlan } from '../track/course-plan.ts';
import { rampStations } from '../track/hazard-shapes.ts';
import type { Station } from '../track/hazard-shapes.ts';
import type { Course } from '../track/layout.ts';
import { sceneryMaterial } from '../track/materials.ts';
import { createRng, hash2, lerp, smoothstep } from '../track/rng.ts';
import type { Rng } from '../track/rng.ts';
import { SpanBuilder, rgb } from '../track/span-mesh.ts';
import type { Rgb, SpanMesh } from '../track/span-mesh.ts';
import { Powder } from './powder.ts';
import { CRACKLE_S, FALL_S, HANG_S } from './strike-clock.ts';
import type { StrikeClock } from './strike-clock.ts';
import { StrikeSheet } from './strike-sheet.ts';

/** Bottom edge of a sign over the road: the tallest lorry fits under it, with a mattress on top. */
const CLEAR_M = 7.2;
const POST_LATERAL = 10.7;
const SPARKS = 110;
const DUST = 34;
const BOLT_TOP_M = 230;
const SEEN_M = 620;
const PASSED_M = 90;

interface Falling {
  clock: StrikeClock;
  ramp: RampPlan;
  stations: readonly Station[];
  /** The hinge: middle of the ramp's foot, on the road. */
  foot: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  ahead: THREE.Vector3;
  /** Along the road, foot to edge. */
  length: number;
  group: THREE.Group;
  face: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  bolt: THREE.Mesh;
  cells: StrikeSheet['cells'][number];
  shown: number;
}

/**
 * Signs that lightning brings down across the road, each exactly the shape of the ramp that was
 * there all along. Follows from the clocks alone, so a replay can jump to any moment.
 */
export class StrikeView {
  readonly root = new THREE.Group();
  private readonly signs: Falling[];
  private readonly frames: SpanMesh;
  private readonly sparks: THREE.InstancedMesh;
  private readonly dust: Powder;
  private readonly trash: { dispose(): void }[] = [];
  private readonly at = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();

  constructor(course: Course, clocks: readonly StrikeClock[]) {
    const steel = sceneryMaterial({ name: 'landmark', vertexColors: true });
    const white = new THREE.MeshBasicMaterial({ name: 'lamp', color: new THREE.Color(2.4, 2.6, 3.4), side: THREE.DoubleSide, fog: false });
    const sheet = new StrikeSheet(clocks.map((clock) => clock.plan));
    this.trash.push(steel, white, sheet.texture);

    this.signs = clocks.map((clock, i) => {
      const ramp = course.plan.ramps.find((r) => r.isDrawn === false && r.lip === clock.plan.lip);
      if (!ramp) throw new Error(`Nothing solid under the sign at ${clock.plan.lip}`);
      return this.hang(course, clock, ramp, sheet, i, steel, white);
    });
    const out = new SpanBuilder();
    for (const sign of this.signs) addFrame(out, course, sign);
    this.frames = out.build(steel, { shadowRange: 90 });
    this.root.add(this.frames.root);

    const ember = new THREE.BoxGeometry(1, 1, 1);
    const hot = new THREE.MeshBasicMaterial({ name: 'lamp' });
    this.sparks = new THREE.InstancedMesh(ember, hot, SPARKS);
    this.sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparks.frustumCulled = false;
    this.sparks.count = 0;
    const tint = new THREE.Color();
    for (let i = 0; i < SPARKS; i++) this.sparks.setColorAt(i, tint.setRGB(3.2, 1.5 + 1.4 * hash2(i, 1, 3), 0.5 + hash2(i, 2, 3)));
    this.dust = new Powder(course.spec, DUST, { lit: course.spec.light.sun, shade: course.spec.light.below });
    this.root.add(this.sparks, this.dust.mesh);
    this.trash.push(ember, hot, this.sparks, this.dust);
  }

  private hang(course: Course, clock: StrikeClock, ramp: RampPlan, sheet: StrikeSheet, i: number, steel: THREE.Material, white: THREE.Material): Falling {
    const { line } = course;
    const stations = rampStations(ramp);
    const first = stations[0]!.s;
    const rows = stations.length;
    const frame = line.frame(first);
    const foot = new THREE.Vector3().copy(line.point(first, ramp.lateral));
    const right = new THREE.Vector3().copy(frame.right);
    const up = new THREE.Vector3().copy(frame.up);
    const ahead = new THREE.Vector3().crossVectors(up, right).normalize();
    const length = stations[rows - 1]!.s - first;
    const edge = (s: number, side: number, h: number): THREE.Vector3 => new THREE.Vector3().copy(line.point(s, ramp.lateral + side * ramp.halfWidth, h)).sub(foot);
    // The face is the ramp's own surface, a finger's breadth above the solid one.
    const top = stations.flatMap(({ s, h }) => [edge(s, -1, h + 0.02), edge(s, 1, h + 0.02)]);
    const base = stations.flatMap(({ s }) => [edge(s, -1, -0.06), edge(s, 1, -0.06)]);

    const faceGeometry = new THREE.BufferGeometry();
    faceGeometry.setAttribute('position', new THREE.Float32BufferAttribute(top.flatMap((p) => p.toArray()), 3));
    faceGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(top.length * 2), 2));
    faceGeometry.setIndex(Array.from({ length: rows - 1 }, (_, k) => [0, 1, 3, 0, 3, 2].map((n) => k * 2 + n)).flat());

    // Behind it a steel box, deep at the top.
    const body: number[] = [];
    const colors: number[] = [];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, shade: number): void => {
      for (const p of [a, b, c, a, c, d]) {
        body.push(p.x, p.y, p.z);
        colors.push(...rgb(0x6d7690, shade));
      }
    };
    for (let k = 0; k < (rows - 1) * 2; k += 2) {
      const shade = k % 4 ? 0.8 : 1;
      quad(base[k + 2]!, base[k]!, top[k]!, top[k + 2]!, shade);
      quad(base[k + 1]!, base[k + 3]!, top[k + 3]!, top[k + 1]!, shade);
    }
    const e = (rows - 1) * 2;
    quad(base[e + 1]!, base[e]!, top[e]!, top[e + 1]!, 0.9);
    quad(base[1]!, base[0]!, base[e]!, base[e + 1]!, 0.55);
    const bodyGeometry = new THREE.BufferGeometry();
    bodyGeometry.setAttribute('position', new THREE.Float32BufferAttribute(body, 3));
    bodyGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    bodyGeometry.computeVertexNormals();

    const lit = new THREE.MeshBasicMaterial({ name: 'lamp', map: sheet.texture });
    const face = new THREE.Mesh(faceGeometry, lit);
    const box = new THREE.Mesh(bodyGeometry, steel);
    box.castShadow = true;
    const group = new THREE.Group();
    group.add(face, box);

    const boltGeometry = new THREE.BufferGeometry();
    boltGeometry.setAttribute('position', new THREE.Float32BufferAttribute(boltShape(createRng(course.plan.seed + 700 + i)), 3));
    const bolt = new THREE.Mesh(boltGeometry, white);
    bolt.position.copy(foot).addScaledVector(up, CLEAR_M + length);
    bolt.rotation.y = -line.heading(first);
    this.root.add(group, bolt);
    this.trash.push(faceGeometry, bodyGeometry, boltGeometry, lit);
    return { clock, ramp, stations, foot, right, up, ahead, length, group, face, bolt, cells: sheet.cells[i]!, shown: -1 };
  }

  show(carS: number, seconds: number): void {
    let sparks = 0;
    let dust = 0;
    for (const sign of this.signs) {
      const { clock, group, bolt } = sign;
      const ahead = clock.plan.lip - carS;
      const isNear = ahead < SEEN_M && ahead > -PASSED_M;
      group.visible = isNear;
      bolt.visible = isNear && clock.flash > 0.14;
      if (!isNear) continue;
      this.pose(sign, seconds);
      this.light(sign, seconds);
      if (sparks === 0) sparks = this.fly(sign);
      if (dust === 0) dust = this.puff(sign);
    }
    this.sparks.count = sparks;
    this.sparks.visible = sparks > 0;
    if (sparks > 0) this.sparks.instanceMatrix.needsUpdate = true;
    this.dust.mesh.visible = dust > 0;
    if (dust > 0) this.dust.commit(seconds);
    this.frames.setWindow(carS - PASSED_M, carS, carS + 1200);
  }

  private pose({ clock, foot, right, up, ahead, group, ramp, bolt }: Falling, seconds: number): void {
    const { down, lean } = clock;
    const shudder = Math.abs(clock.shudder);
    // It rocks a little in the wind while it still can. Then one corner lets go, then all of it.
    const sway = down === 0 ? 0.012 * Math.sin(seconds * 1.7 + foot.x) : 0;
    this.turn.setFromAxisAngle(right, (Math.PI / 2) * (1 - down ** 1.35) + sway + shudder * 0.03);
    const tilt = lean * 0.11 * (hash2(Math.round(clock.plan.lip), 1, 4) < 0.5 ? -1 : 1);
    group.quaternion.setFromAxisAngle(ahead, tilt).multiply(this.turn);
    const lift = CLEAR_M * (1 - smoothstep(down * 1.25)) + shudder * 0.1;
    group.position.copy(foot).addScaledVector(up, lift - Math.abs(tilt) * ramp.halfWidth * 0.6);
    // The second beat comes down another way.
    bolt.scale.x = clock.struck > 0.13 ? -1 : 1;
  }

  /** Buzzing before, blinding at the stroke, half broken after, and then bright enough to drive on. */
  private light(sign: Falling, seconds: number): void {
    const { clock, face, stations, length } = sign;
    const { struck, count } = clock;
    const noise = hash2(Math.floor(seconds * 24), Math.round(clock.plan.lip), 6);
    let power = 0.94 + 0.06 * Math.sin(seconds * 9);
    if (struck > -CRACKLE_S && struck < 0) power = noise < 0.45 ? 0.25 : 1.35;
    else if (struck >= 0 && struck < 0.3) power = 3.2 - 6 * struck;
    else if (struck >= 0.3 && struck < HANG_S + FALL_S + 0.7) power = noise < 0.3 ? 0.35 : 1;
    face.material.color.setScalar(power);
    if (count === sign.shown) return;
    sign.shown = count;
    const [x, y, w, h] = sign.cells[count]!;
    const uv = face.geometry.getAttribute('uv') as THREE.BufferAttribute;
    stations.forEach(({ s }, k) => {
      const v = 1 - (y + h * (1 - (s - stations[0]!.s) / length));
      uv.setXY(k * 2, x, v);
      uv.setXY(k * 2 + 1, x + w, v);
    });
    uv.needsUpdate = true;
  }

  /** Off the hangers when it is hit, and from under both sides when it lands. */
  private fly({ clock, foot, right, up, ahead, length, ramp }: Falling): number {
    const { struck } = clock;
    if (struck < -CRACKLE_S || struck > HANG_S + FALL_S + 2) return 0;
    const landed = struck - HANG_S - FALL_S;
    let n = 0;
    for (let i = 0; i < SPARKS; i++) {
      const [a, b, c, d] = [hash2(i, 3, 3), hash2(i, 4, 3), hash2(i, 5, 3), hash2(i, 6, 3)];
      const isTop = i < SPARKS * 0.45;
      // A few spit out during the crackle, one after another.
      const age = isTop ? (i < 14 ? struck + CRACKLE_S * (1 - i / 16) : struck - a * 0.05) : landed - a * 0.06;
      const life = 0.7 + 0.9 * b;
      if (age < 0 || age > life) continue;
      const side = c < 0.5 ? -1 : 1;
      this.at.copy(foot);
      if (isTop) this.at.addScaledVector(up, CLEAR_M + length + 0.4).addScaledVector(right, side * ramp.halfWidth * (0.3 + 0.7 * d));
      else this.at.addScaledVector(ahead, length * d).addScaledVector(right, side * ramp.halfWidth).addScaledVector(up, 0.15);
      const out = side * (isTop ? 1 + 7 * a : 3 + 9 * a);
      const rise = 2 + 6 * (isTop ? d : c);
      const along = isTop ? -7 * b : 6 * (b - 0.4);
      this.at.addScaledVector(right, out * age).addScaledVector(ahead, along * age);
      this.at.y += rise * age - 4.9 * age * age;
      const thick = 0.1 * (1 - age / life);
      this.way.copy(right).multiplyScalar(out).addScaledVector(ahead, along);
      this.way.y += rise - 9.8 * age;
      this.turn.setFromUnitVectors(UP, this.way.normalize());
      this.sparks.setMatrixAt(n++, this.matrix.compose(this.at, this.turn, this.size.set(thick, thick * 4, thick)));
    }
    return n;
  }

  /** Sand, pushed out from under it on both sides. */
  private puff({ clock, foot, right, up, ahead, length, ramp }: Falling): number {
    const age = clock.struck - HANG_S - FALL_S;
    if (age < 0 || age > 2.6) return 0;
    const t = age / 2.6;
    for (let i = 0; i < DUST; i++) {
      const [a, b, along] = [hash2(i, 7, 3), hash2(i, 8, 3), length * 1.08 * (i / DUST)];
      const out = ramp.halfWidth + 0.4 + (1 - Math.exp(-age * 3)) * (1.5 + 3.5 * a);
      this.at.copy(foot).addScaledVector(right, (i % 2 ? 1 : -1) * out).addScaledVector(ahead, along);
      const ground = this.at.y;
      this.at.addScaledVector(up, 0.3 + (0.7 + b) * t);
      this.dust.place(i, this.at.x, this.at.y, this.at.z, lerp(0.7, 2.2 + a, Math.sqrt(t)), ground - 0.2, 0.62 * (1 - t) ** 1.5, a);
    }
    return DUST;
  }

  dispose(): void {
    this.frames.dispose();
    for (const item of this.trash) item.dispose();
    this.root.clear();
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Two posts and the beam it hangs from, which are still there afterwards. */
function addFrame(out: SpanBuilder, course: Course, { ramp, stations, length }: Falling): void {
  const s = stations[0]!.s - 0.3;
  const { right, position } = course.line.frame(s);
  const k = 1 / Math.hypot(right.x, right.z);
  const [x, z] = [right.x * k, right.z * k];
  const box = (lateral: number, bottom: number, top: number, half: number, deep: number, color: Rgb): void =>
    out.box(
      { x: position.x + x * lateral, y: position.y + (bottom + top) / 2, z: position.z + z * lateral },
      { x: x * half, y: 0, z: z * half }, { x: 0, y: (top - bottom) / 2, z: 0 }, { x: -z * deep, y: 0, z: x * deep }, color,
    );
  const [steel, yellow] = [rgb(0x3b4460), rgb(0xe8b23a)];
  const beam = CLEAR_M + length + 1.1;
  out.span(s - 1, s + length);
  for (const side of [-1, 1]) {
    box(side * POST_LATERAL, -3, beam + 0.3, 0.34, 0.34, steel);
    box(side * (POST_LATERAL + 0.9), -3, 3.6, 0.2, 0.2, steel);
    for (let y = 1; y < beam; y += 3.4) box(side * POST_LATERAL, y, y + 0.35, 0.46, 0.46, yellow);
    // What it hung by.
    box(ramp.lateral + side * ramp.halfWidth * 0.8, beam - 1.2, beam - 0.3, 0.1, 0.1, rgb(0xd8dee2));
  }
  box(0, beam - 0.35, beam + 0.35, POST_LATERAL + 0.3, 0.3, steel);
  box(0, CLEAR_M - 1, CLEAR_M - 0.7, POST_LATERAL, 0.12, steel);
}

/** From the sign's top edge up into the cloud: two crossed ribbons, crooked, with forks. */
function boltShape(rng: Rng): number[] {
  const out: number[] = [];
  const strip = (from: THREE.Vector3, up: number, width: number, isFork: boolean): void => {
    const steps = Math.max(3, Math.round(Math.abs(up) / 13));
    let a = from;
    for (let i = 1; i <= steps; i++) {
      const b = new THREE.Vector3(a.x + rng.range(-7, 7), from.y + (up * i) / steps, a.z + rng.range(-5, 5));
      const thick = (k: number): number => width * (1 + (isFork ? -0.8 : 0.9) * (k / steps));
      for (const [x, z] of [[1, 0], [0, 1]] as const) {
        const corners = ([[a, -thick(i - 1)], [a, thick(i - 1)], [b, thick(i)], [b, -thick(i)]] as const).map(([p, w]) => [p.x + x * w, p.y, p.z + z * w] as const);
        for (const k of [0, 1, 2, 0, 2, 3]) out.push(...corners[k]!);
      }
      if (!isFork && i > 3 && rng.chance(0.35)) strip(b, rng.range(-45, -20), width * 0.6, true);
      a = b;
    }
  };
  strip(new THREE.Vector3(), BOLT_TOP_M, 0.42, false);
  return out;
}
