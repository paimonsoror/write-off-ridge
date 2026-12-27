import * as THREE from 'three';
import { HEAD, besideRoad } from '../track/bridge.ts';
import type { Course } from '../track/layout.ts';
import { sceneryMaterial } from '../track/materials.ts';
import { SHOULDER, balloonGeometry, wavingArmGeometry } from '../track/models/balloon.ts';
import { clamp, lerp, smoothstep } from '../track/rng.ts';
import type { GustClock } from './gust-clock.ts';

const PUPIL = 1.2;
/** The balloon goes by with the hardest gust but one, this long after the socks go up. */
const LATE_S = 0.5;
const CROSSING_S = 6.5;
const FROM_M = -150;
const TO_M = 230;

/** How far the one who can't look opens an eye, once you are over the last hole before him. */
const PEEK = 0.74;

interface Eye {
  s: number;
  middle: THREE.Vector3;
  /** Shut until the car has come this far. */
  opensAt: number;
}

/** The giants who hold up a bridge watch you come, and look round when they feel a gust. Now and then a balloon has lost its grip. */
export class Onlookers {
  readonly root = new THREE.Group();
  private readonly course: Course;
  private readonly clocks: readonly GustClock[];
  private readonly eyes: Eye[] = [];
  private readonly pupils: THREE.InstancedMesh;
  private readonly balloon = new THREE.Group();
  private readonly arm: THREE.Mesh;
  private readonly ride: { clock: GustClock; from: THREE.Vector3; across: THREE.Vector3; heading: number } | null = null;
  private readonly trash: { dispose(): void }[] = [];
  private readonly at = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();

  constructor(course: Course, clocks: readonly GustClock[]) {
    this.course = course;
    this.clocks = clocks;
    const { line, spec } = course;
    const { eye } = HEAD;
    (spec.land.bridge?.towers ?? []).forEach((s, who) => {
      const isShut = who % 3 === 2;
      const hole = course.plan.gaps.filter((gap) => gap.s1 < s).at(-1);
      if (isShut && !hole) return;
      const h = line.heading(s);
      for (const side of isShut ? [1] : [-1, 1]) {
        const p = besideRoad(line, s, side * eye.lateral, eye.up);
        this.eyes.push({ s, opensAt: isShut ? hole!.s1 + 8 : -Infinity, middle: new THREE.Vector3(p.x + Math.sin(h) * eye.ahead, p.y, p.z - Math.cos(h) * eye.ahead) });
      }
    });
    const paint = sceneryMaterial({ name: 'landmark', vertexColors: true });
    const ball = new THREE.SphereGeometry(1, 18, 12);
    ball.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ball.getAttribute('position').count * 3).fill(1), 3));
    // A pupil each, and then the white of any eye that opens.
    this.pupils = new THREE.InstancedMesh(ball, paint, Math.max(1, this.eyes.length * 2));
    this.pupils.count = this.eyes.length * 2;
    const tint = new THREE.Color();
    this.eyes.forEach((_, i) => {
      this.pupils.setColorAt(i, tint.setRGB(0.012, 0.012, 0.012));
      this.pupils.setColorAt(i + this.eyes.length, tint.setRGB(1, 1, 1));
    });
    this.pupils.frustumCulled = false;
    this.root.add(this.pupils);
    this.trash.push(paint, ball, this.pupils);

    const shapes = [balloonGeometry(), wavingArmGeometry()] as const;
    this.arm = new THREE.Mesh(shapes[1], paint);
    this.arm.position.set(...SHOULDER);
    this.balloon.add(new THREE.Mesh(shapes[0], paint), this.arm);
    this.balloon.visible = false;
    this.root.add(this.balloon);
    this.trash.push(...shapes);
    const clock = clocks.toSorted((a, b) => Math.abs(b.plan.push) - Math.abs(a.plan.push))[1];
    if (clock) {
      const s = clock.plan.s + 62;
      const p = besideRoad(line, s, 0, 0);
      const h = line.heading(s);
      this.ride = { clock, from: new THREE.Vector3(p.x, p.y, p.z), across: new THREE.Vector3(Math.cos(h), 0, Math.sin(h)), heading: h };
    }
  }

  show(carS: number, seconds: number): void {
    let glance = 0;
    for (const clock of this.clocks) {
      const blow = clock.time < 0 ? 0 : clamp(clock.time / 0.35, 0, 1) * Math.max(clock.blow, clock.time < 1 ? 1 : 0);
      if (Math.abs(clock.plan.s - carS) < 200) glance -= Math.sign(clock.plan.push) * blow;
    }
    const { line } = this.course;
    const deck = line.surfaceY(carS);
    const { radius } = HEAD.eye;
    this.eyes.forEach(({ s, middle, opensAt }, i) => {
      const h = line.heading(s);
      const near = Math.max(s - carS, 16);
      const down = deck + 1.5 - middle.y;
      const aside = clamp(glance, -1, 1) * near * 1.1;
      this.look.set(-Math.sin(h) * near + Math.cos(h) * aside, down, Math.cos(h) * near + Math.sin(h) * aside).normalize();
      const canShut = opensAt > 0;
      const open = canShut ? PEEK * smoothstep((carS - opensAt) / 16) : 1;
      this.at.copy(middle).addScaledVector(this.look, canShut ? radius + 0.2 : radius - 0.12);
      this.rotation.setFromUnitVectors(Z, this.look);
      this.size.set(PUPIL, PUPIL * open, 0.36).multiplyScalar(open < 0.3 ? 0 : 1);
      this.pupils.setMatrixAt(i, this.matrix.compose(this.at, this.rotation, this.size));
      // Flattened, all of it is inside the lid but a slit; the rounder it gets, the wider the slit.
      const white = canShut && open > 0.02 ? radius + 0.3 : 0;
      this.rotation.setFromAxisAngle(UP, -h);
      this.pupils.setMatrixAt(i + this.eyes.length, this.matrix.compose(middle, this.rotation, this.size.set(white, white * open, white)));
    });
    this.pupils.instanceMatrix.needsUpdate = true;
    this.pupils.visible = this.eyes.length > 0;
    this.drift(seconds);
  }

  private drift(seconds: number): void {
    const { ride, balloon } = this;
    const t = ride ? (ride.clock.time - LATE_S) / CROSSING_S : -1;
    balloon.visible = t > 0 && t < 1;
    if (!ride || !balloon.visible) return;
    const side = Math.sign(ride.clock.plan.push);
    const across = lerp(FROM_M, TO_M, t * (0.55 + 0.45 * t)) * side;
    // Dips as it passes, so that you get a good look at each other.
    const up = 27 - 6 * Math.sin(t * Math.PI) + 1.2 * Math.sin(seconds * 2.3);
    balloon.position.copy(ride.from).addScaledVector(ride.across, across);
    balloon.position.y += up;
    balloon.rotation.set(0.1 * Math.sin(seconds * 1.9), -ride.heading, -side * (0.42 + 0.1 * Math.sin(seconds * 3.1)), 'YXZ');
    this.arm.rotation.z = -0.35 + 0.75 * Math.sin(seconds * 9);
  }

  dispose(): void {
    for (const item of this.trash) item.dispose();
    this.root.clear();
  }
}

const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
