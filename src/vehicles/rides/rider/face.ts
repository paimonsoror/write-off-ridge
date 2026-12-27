import * as THREE from 'three';
import { SHUT } from './heads.ts';
import type { EyePlan } from './heads.ts';
import { BONE } from './skeleton.ts';

/** What is going on, as far as a face is concerned. Vectors are in the space the body is posed in. */
export interface Sight {
  /** Whoever is watching. */
  readonly camera: THREE.Vector3;
  hasCamera: boolean;
  /** Which way the body is travelling, of length 1, and how fast. */
  readonly heading: THREE.Vector3;
  speed: number;
  /** m/s, downward. */
  falling: number;
  /** 0 on the ground. */
  airTime: number;
  isThrown: boolean;
  /** Seconds since sitting up after a fall, or -1. */
  satFor: number;
  panic: number;
  /** 0..1: busy with a clipboard. */
  reading: number;
  /** In the garage, with nothing to do but be looked at. */
  isParked: boolean;
  /** Radians that pupils go round in, each its own way. For those who have been round too often. */
  dizzy: number;
}

type Goal = 'ahead' | 'heading' | 'camera' | 'dizzy';

/** How far a pupil can get from the middle of its eye, radians. */
const LIMIT = 0.74;
const WIDE = 1.2;
/** The spring that takes a pupil where it is wanted. It is not a good one. */
const [PULL, DRAG, SLOSH] = [190, 8.5, 3.4];
/** A head can look right back over its shoulder. There is no neck to object. */
const OWL = 2.85;
const QUICK = 0.17;
const SLOW = 0.85;
const DIZZY_S = 0.95;
/** Seconds after sitting up when the stray eye is called to order, and when it wanders off again. */
const [ORDER_S, WANDER_S] = [2.35, 5.2];

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const size = new THREE.Vector3();

class Eye {
  readonly plan: EyePlan;
  readonly frame = new THREE.Matrix4();
  readonly unframe = new THREE.Matrix4();
  /** Undoes the way the eye is set in the head. */
  readonly unaim = new THREE.Quaternion();
  readonly offset: THREE.Vector3;
  /** No two springs are alike. */
  readonly spring: number;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  /** Where it points instead of where it should, and where that error is going. */
  strayX = 0;
  strayY = 0;
  toX = 0;
  toY = 0;
  lid = 0;
  blinkLag = 0;

  constructor(plan: EyePlan, spring: number) {
    this.plan = plan;
    this.spring = spring;
    this.offset = new THREE.Vector3(...plan.center);
    q1.setFromEuler(e1.set(plan.pitch, -plan.yaw, 0, 'YXZ'));
    this.frame.compose(this.offset, q1, size.set(1, 1, 1));
    this.unframe.copy(this.frame).invert();
    this.unaim.copy(q1).invert();
  }
}

/** The mouth has nothing to say. The eyes give everything away. */
export class Face {
  readonly sight: Sight = { camera: new THREE.Vector3(), hasCamera: false, heading: new THREE.Vector3(0, 0, -1), speed: 0, falling: 0, airTime: 0, isThrown: false, satFor: -1, panic: 0, reading: 0, isParked: true, dizzy: 0 };
  /** How far the head is turned toward what the eyes are on: right, and up. */
  yaw = 0;
  pitch = 0;
  private readonly eyes: readonly [Eye, Eye];
  private readonly middle = new THREE.Vector3();
  private readonly aim = new THREE.Vector3(0, 0, -1);
  private goal: Goal = 'ahead';
  private time = 0;
  /** Seconds until it looks at the camera, and for how long it then does. */
  private asideIn = -1;
  private asideFor = 0;
  private cameraFor = 0;
  private nextGlance = 4;
  private awayFor = 0;
  private isPointed = false;
  private hasPeaked = false;
  private wasFlying = 0;
  private hasComeToOrder = false;
  private hasWandered = false;
  private blinkAt = -10;
  private blinkFor = QUICK;
  private nextBlink = 2;
  private pupil = 1;
  private readonly drift = new THREE.Vector2();
  private nextDrift = 1;

  constructor(plans: readonly [EyePlan, EyePlan]) {
    this.eyes = [new Eye(plans[0], PULL * 0.8), new Eye(plans[1], PULL * 1.15)];
    this.middle.addVectors(this.eyes[0].offset, this.eyes[1].offset).multiplyScalar(0.5);
    this.rest();
  }

  /** Composed, looking straight ahead. */
  rest(): void {
    this.yaw = this.pitch = this.time = this.cameraFor = this.asideFor = this.awayFor = this.wasFlying = 0;
    this.asideIn = -1;
    this.nextGlance = 4;
    this.nextBlink = 2;
    this.blinkAt = -10;
    this.pupil = 1;
    this.isPointed = this.hasPeaked = this.hasComeToOrder = this.hasWandered = false;
    this.drift.set(0, 0);
    this.goal = 'ahead';
    for (const e of this.eyes) {
      e.x = clamp(-e.plan.yaw, -LIMIT, LIMIT);
      e.y = -0.06 - e.plan.pitch;
      e.vx = e.vy = e.strayX = e.strayY = e.toX = e.toY = 0;
      e.lid = e.plan.open;
    }
  }

  /** Something hit something. */
  jolt(severity: number): void {
    for (const e of this.eyes) {
      e.vx += rand(severity * 16);
      e.vy += rand(severity * 16);
    }
    if (severity > 0.5) this.stray(Math.random() < 0.5 ? 0 : 1, 0.35 + severity * 0.25);
    // Did you see that?
    if (severity > 0.3) this.turnAside(0.55, 1.9);
  }

  /** One eye stops taking instructions. */
  stray(which: 0 | 1, by: number): void {
    const e = this.eyes[which];
    const up = rand(1) > 0 ? 0.6 : -0.8;
    e.toX = (which ? 1 : -1) * by;
    e.toY = up * by;
  }

  private turnAside(after: number, seconds: number): void {
    this.asideIn = after;
    this.asideFor = seconds;
  }

  /** A long look at the camera, and one slow blink in the middle of it. */
  private meetEyes(seconds: number): void {
    this.cameraFor = seconds;
    this.nextBlink = seconds * 0.55;
    this.isPointed = true;
  }

  private blink(seconds: number): void {
    this.blinkAt = this.time;
    this.blinkFor = seconds;
    // Together, more or less.
    const late = Math.random() < 0.5 ? 0 : 1;
    this.eyes[late].blinkLag = seconds * 0.16 * (Math.random() < 0.3 ? 2.6 : 1);
    this.eyes[1 - late]!.blinkLag = 0;
    this.nextBlink = seconds + 1.4 + Math.random() * 3.4;
  }

  /** Decides what to look at, and turns the head toward it. `base` is where the head would point anyway. */
  think(dt: number, base: THREE.Quaternion, at: THREE.Vector3): void {
    const { sight: s } = this;
    this.time += dt;
    this.choose(dt);

    const { aim, goal } = this;
    q1.copy(base).invert();
    if (goal === 'camera') aim.subVectors(s.camera, at);
    else if (goal === 'heading' || (s.speed > 4 && !s.isParked)) {
      aim.copy(s.heading).multiplyScalar(30);
      if (goal === 'ahead') aim.y -= 2.5;
    } else aim.set(0, -3, -30).applyQuaternion(base);
    if (s.reading > 0 && goal === 'ahead') aim.lerp(v1.set(-6, -26, -22).applyQuaternion(base), s.reading);

    v1.copy(aim).applyQuaternion(q1);
    let yaw = 0;
    let pitch = 0;
    if (goal === 'camera') {
      const reach = s.isParked ? 0.5 : s.satFor >= 0 ? 1.15 : OWL;
      yaw = Math.atan2(v1.x, -v1.z);
      // Straight behind, keep turning the way it was going.
      if (Math.abs(yaw) > 2.2 && yaw * this.yaw < 0) yaw = Math.sign(this.yaw) * OWL;
      yaw = clamp(yaw, -reach, reach);
      pitch = clamp(Math.atan2(v1.y, Math.hypot(v1.x, v1.z)), -0.2, 0.32);
    } else if (goal === 'heading' && !s.isThrown) {
      yaw = clamp(Math.atan2(v1.x, -v1.z), -0.7, 0.7);
      pitch = clamp(Math.atan2(v1.y, Math.hypot(v1.x, v1.z)) * 0.8, -0.5, 0.2);
    }
    const k = ease(s.panic > 0.5 ? 11 : goal === 'camera' ? 4.6 : 6.5, dt);
    this.yaw += (yaw - this.yaw) * k;
    this.pitch += (pitch - this.pitch) * k;
  }

  private choose(dt: number): void {
    const { sight: s } = this;
    this.cameraFor = Math.max(0, this.cameraFor - dt);
    this.awayFor = Math.max(0, this.awayFor - dt);
    if (this.asideIn >= 0) {
      this.asideIn -= dt;
      if (this.asideIn < 0) this.meetEyes(this.asideFor);
    }
    const watched = s.hasCamera ? 'camera' : 'ahead';
    if (s.satFor >= 0) {
      this.goal = s.satFor < DIZZY_S ? 'dizzy' : watched;
      if (s.satFor > ORDER_S && !this.hasComeToOrder) {
        this.hasComeToOrder = true;
        this.blink(0.34);
        for (const e of this.eyes) e.toX = e.toY = 0;
      }
      if (s.satFor > WANDER_S && !this.hasWandered) {
        this.hasWandered = true;
        this.stray(Math.random() < 0.5 ? 0 : 1, 0.5);
      }
      return;
    }
    this.hasComeToOrder = this.hasWandered = false;
    if (s.isThrown) {
      this.goal = s.speed > 1.2 ? 'heading' : watched;
      return;
    }
    if (s.airTime > 0.3) {
      // At the top of a long jump there is time for a slow blink and a word with the camera.
      if (!this.hasPeaked && s.falling > 0 && s.airTime > 0.5) {
        this.hasPeaked = true;
        this.blink(SLOW);
        this.cameraFor = s.airTime > 0.75 ? Math.min(1.3, s.airTime * 0.85) : 0;
      }
      this.wasFlying = s.airTime;
      this.goal = this.cameraFor > 0 ? watched : 'heading';
      return;
    }
    if (this.wasFlying > 0.9) this.turnAside(0.5, 1.9);
    this.wasFlying = 0;
    this.hasPeaked = false;
    if (s.panic > 0.6) this.cameraFor = 0;
    if (s.panic < 0.25) this.nextGlance -= dt;
    if (this.nextGlance < 0) {
      this.nextGlance = 7 + Math.random() * 9;
      if (s.isParked) this.awayFor = 1.8;
      else this.meetEyes(2.4);
    }
    this.goal = s.isParked ? (this.awayFor > 0 ? 'ahead' : watched) : this.cameraFor > 0 ? watched : 'ahead';
  }

  /** Moves the pupils and lids. `turn` is the head as it is held now, `shake` its acceleration in its own space. */
  look(dt: number, turn: THREE.Quaternion, shake: THREE.Vector3): void {
    const { sight: s, goal, time, drift } = this;
    const isScared = s.satFor < 0 && goal !== 'camera';
    const dread = isScared ? Math.max(s.airTime > 0.3 || s.isThrown ? smoothstep(s.falling, 2.5, 9) : 0, s.isThrown ? smoothstep(s.speed, 2, 11) * 0.85 : 0, s.panic * 0.6) : 0;
    const wanted = goal === 'camera' ? 1.12 : 1 - 0.66 * dread;
    this.pupil = lerp(this.pupil, wanted, ease(wanted < this.pupil ? 15 : 4, dt));

    this.nextBlink -= dt * (1 - 0.9 * dread);
    if (this.nextBlink < 0) {
      this.blink(this.isPointed || s.satFor >= 0 ? 0.55 : QUICK);
      this.isPointed = false;
    }
    this.nextDrift -= dt;
    if (this.nextDrift < 0) {
      this.nextDrift = 0.5 + Math.random() * 1.6;
      if (goal === 'camera') drift.set(0, 0);
      else drift.set(rand(0.16), rand(0.07));
    }

    q1.copy(turn).invert();
    v2.copy(this.aim).applyQuaternion(q1);
    for (let k = 0; k < 2; k++) {
      const e = this.eyes[k]!;
      const { plan } = e;
      let x: number;
      let y: number;
      if (goal === 'dizzy') {
        const a = s.satFor * 13 * (k ? 1 : -1) + k * 2;
        x = Math.cos(a) * 0.5;
        y = Math.sin(a) * 0.5;
      } else {
        v1.copy(v2);
        if (goal === 'camera') v1.sub(e.offset).add(this.middle);
        v1.applyQuaternion(e.unaim);
        x = Math.atan2(v1.x, -v1.z);
        y = Math.atan2(v1.y, Math.hypot(v1.x, v1.z));
        x += drift.x + Math.sin(time * 31 + k * 2.2) * s.panic * 0.16;
        y += drift.y + Math.sin(time * 27 + k * 1.3) * s.panic * 0.12;
      }
      if (s.dizzy > 0) {
        const a = time * (k ? 3.1 : -2.6);
        x += Math.cos(a) * s.dizzy;
        y += Math.sin(a) * s.dizzy;
      }
      const home = ease(s.satFor < 0 && !s.isThrown ? 0.3 : 0, dt);
      e.toX -= e.toX * home;
      e.toY -= e.toY * home;
      const wander = ease(this.hasWandered ? 0.9 : 9, dt);
      e.strayX += (e.toX - e.strayX) * wander;
      e.strayY += (e.toY - e.strayY) * wander;
      const far = Math.max(1, Math.hypot(x, y) / LIMIT);
      x = x / far + e.strayX;
      y = y / far + e.strayY;
      this.rattle(e, dt, x, y, shake);

      const lid = lerp(goal === 'camera' && !s.isThrown && s.satFor < 0 ? plan.open * 0.85 - 0.05 : plan.open, WIDE, Math.max(dread, s.panic * 0.8, s.isThrown && s.satFor < 0 ? 0.6 : 0));
      e.lid += (lid - e.lid) * ease(12, dt);
    }
  }

  /** Loose pupils: they arrive late, overshoot, and bounce off the rim. */
  private rattle(e: Eye, dt: number, x: number, y: number, shake: THREE.Vector3): void {
    const steps = Math.min(6, Math.ceil(dt * 120));
    const h = Math.min(dt, 0.05) / Math.max(1, steps);
    for (let i = 0; i < steps; i++) {
      e.vx += ((x - e.x) * e.spring - e.vx * DRAG - shake.x * SLOSH) * h;
      e.vy += ((y - e.y) * e.spring - e.vy * DRAG - shake.y * SLOSH) * h;
      e.x += e.vx * h;
      e.y += e.vy * h;
      const r = Math.hypot(e.x, e.y);
      if (r <= LIMIT) continue;
      const nx = e.x / r;
      const ny = e.y / r;
      e.x = nx * LIMIT;
      e.y = ny * LIMIT;
      const out = e.vx * nx + e.vy * ny;
      if (out <= 0) continue;
      e.vx -= nx * out * 1.6;
      e.vy -= ny * out * 1.6;
    }
  }

  /** Bone matrices for pupils and lids, given the head's. */
  write(matrices: readonly THREE.Matrix4[], head: THREE.Matrix4): void {
    for (let k = 0; k < 2; k++) {
      const e = this.eyes[k]!;
      const { plan } = e;
      const p = this.pupil;
      q1.setFromEuler(e1.set(e.y, -e.x, 0, 'YXZ'));
      // Shrunk about its own middle, and flattened to go on fitting the ball.
      v1.set(0, 0, -plan.front * (1 - p * p)).applyQuaternion(q1);
      matrices[BONE.pupil + k]!.multiplyMatrices(head, e.frame).multiply(m1.compose(v1, q1, size.set(p, p, p * p))).multiply(e.unframe);

      const t = (this.time - this.blinkAt - e.blinkLag) / this.blinkFor;
      const shut = t <= 0 || t >= 1 ? 0 : t < 0.36 ? smoothstep(t, 0, 0.36) : 1 - smoothstep(t, 0.56, 1);
      q1.setFromEuler(e1.set((e.lid - SHUT) * (1 - shut), 0, plan.slant * (1 - shut), 'ZYX'));
      matrices[BONE.lid + k]!.multiplyMatrices(head, e.frame).multiply(m1.makeRotationFromQuaternion(q1)).multiply(e.unframe);
    }
  }
}
