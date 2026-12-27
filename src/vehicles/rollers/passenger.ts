import * as THREE from 'three';
import { RIDER_PARTS } from '../../shared/contract.ts';
import type { RiderState } from '../../shared/contract.ts';
import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import type { RollerModelId, RollerMotion } from '../../shared/roller-catalog.ts';
import { Figure } from '../rides/rider/figure.ts';
import type { RoadFrame } from '../rides/rider/figure.ts';
import { BONE, facing, POSED, RiderPose, TAIL_LINKS } from '../rides/rider/skeleton.ts';
import type { Palette } from '../rides/skin.ts';
import { passengerOf } from './people.ts';
import { TAU } from './shell-kit.ts';

/** What a passenger is told each frame. Poses are worked out in the space of the carriage. */
export interface PassengerFrame extends RoadFrame {
  motion: RollerMotion;
  /** The shell in the carriage's space. */
  shell: THREE.Matrix4;
  shellTurn: THREE.Quaternion;
  isInside: boolean;
  isWrecked: boolean;
  /** Runs before this one. */
  runs: number;
}

const { clamp, lerp, smoothstep } = THREE.MathUtils;
export const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const X = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const HEAD = BONE.head;
/** The physics rolls whoever has fallen out down the road as a ball this big, metres. */
const LOOSE_RADIUS: Readonly<Record<RollerModelId, number>> = { hamster_wheel: 0.34, hamster_ball: 0.42, giant_tire: 0.36 };

type Fold = readonly [x: number, y: number, z: number];
/** Curled up and spread out, limb by limb; left limbs, with sideways turns the other way for right ones. */
const CURLED: Readonly<Record<number, Fold>> = {
  [BONE.pelvis]: [0.35, 0, 0], [BONE.torso]: [-0.45, 0, 0], [BONE.head]: [-0.5, 0, 0],
  [BONE.upperArm]: [0.95, 0, -0.45], [BONE.forearm]: [1.75, 0, -0.1], [BONE.hand]: [1.9, 0, 0],
  [BONE.thigh]: [1.75, 0, -0.35], [BONE.shin]: [-0.35, 0, -0.1], [BONE.foot]: [0.1, 0, 0],
};
const SPREAD: Readonly<Record<number, Fold>> = {
  [BONE.pelvis]: [0.05, 0, 0], [BONE.torso]: [0, 0, 0], [BONE.head]: [0.1, 0, 0],
  [BONE.upperArm]: [0.15, 0, -1.95], [BONE.forearm]: [0.3, 0, -2.3], [BONE.hand]: [0.3, 0, -2.3],
  [BONE.thigh]: [0.2, 0, -0.5], [BONE.shin]: [-0.15, 0, -0.3], [BONE.foot]: [0.3, 0, -0.3],
};
const PAIRED = [BONE.upperArm, BONE.forearm, BONE.thigh, BONE.shin, BONE.hand, BONE.foot] as const;
const folds = (from: Readonly<Record<number, Fold>>): THREE.Quaternion[] =>
  Array.from({ length: POSED }, (_, limb) => {
    const left = PAIRED.find((l) => limb === l || limb === l + 1);
    const [x, y, z] = from[left ?? limb]!;
    const side = left !== undefined && limb !== left ? -1 : 1;
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y * side, z * side));
  });
const CURL = folds(CURLED);
const STAR = folds(SPREAD);

/** A point inside the shell: `angle` from its lowest point, `r` from the axle. */
export const inside = (angle: number, r: number, x: number, out: THREE.Vector3): THREE.Vector3 => out.set(x, -Math.cos(angle) * r, -Math.sin(angle) * r);
export const about = (angle: number, out: THREE.Quaternion): THREE.Quaternion => out.setFromAxisAngle(X, angle);
/** The same angle, within half a turn of nothing. */
export const near = (a: number): number => a - TAU * Math.round(a / TAU);

/** Somebody inside a roller: what is left of their composure while it moves, and `Figure` for afterwards. */
export abstract class Passenger extends Figure {
  /** 0 in control, 1 laundry. */
  protected mess = 0;
  /** From the bottom of the shell, forward and up. */
  protected angle = 0;
  protected stride = 0;
  /** How hard the legs are working, 0..1. */
  protected effort = 0;
  /** Speed of the floor under them, m/s. */
  protected pace = 0;
  protected readonly loose = new RiderPose();
  protected readonly turnBack = new THREE.Quaternion();
  protected readonly gravity = new THREE.Vector3(0, -1, 0);
  /** Holding on to the shell and going round with it, 0..1. */
  protected cling = 0;
  /** Flat on the floor from a landing, 0..1. */
  protected splat = 0;
  /** Pressed against the shell, 0..1, and which way that is. */
  protected pressed = 0;
  protected readonly press = new THREE.Vector3(0, 0, -1);
  private hasVelocity = false;
  private lastAngle = 0;

  /** Out on the road: limb by limb what the physics tells as one ball. */
  private readonly out: RiderState = { isThrown: true, isSettled: false, parts: RIDER_PARTS.map(() => ({ position: new THREE.Vector3(), rotation: new THREE.Quaternion() })) };
  private readonly outAt = new THREE.Vector3();
  private readonly ballAt = new THREE.Vector3();
  private readonly going = new THREE.Vector3();
  private readonly turning = new THREE.Vector3();
  private readonly tumble = new THREE.Quaternion();
  /** The road where they last touched it. */
  readonly touched = new THREE.Vector3();
  readonly touchedNormal = new THREE.Vector3(0, 1, 0);
  private air = 1;
  private spread = 1;

  protected readonly id: RollerModelId;

  constructor(id: RollerModelId, palette: Palette) {
    super(passengerOf(id), palette);
    this.id = id;
  }

  reset(): void {
    this.standUp();
    this.hasVelocity = false;
    this.mess = this.angle = this.stride = this.effort = this.pace = this.pressed = this.cling = this.splat = 0;
    this.noodles.reset();
  }

  /** A blow to the shell. `push` is the way it was shoved, in the carriage's space. */
  jolt(severity: number, push: THREE.Vector3): void {
    if (this.isThrown) return;
    this.face.jolt(severity * 0.6);
    this.squashSpeed -= severity * 5;
    if (push.y > 0.7) this.splat = Math.max(this.splat, clamp(severity * 1.5, 0, 1));
    else if (severity > 0.3) {
      // Whoever is inside carries on the way they were going.
      this.pressed = Math.min(1, 0.35 + severity);
      this.press.copy(push).negate().normalize();
    }
  }

  /** On show, or waiting at the start. */
  idle(f: PassengerFrame): void {
    this.time += f.dt;
    this.face.sight.isParked = true;
    this.lead(f);
    this.hang(f.dt || 1, f.root, false);
    this.pack(f, false);
  }

  update(f: PassengerFrame): void {
    const { dt, state, root, motion } = f;
    this.time += dt;
    this.face.sight.isParked = false;
    const isOut = motion.passenger === 'out' && motion.outside !== undefined;
    this.sense(f, isOut);
    if (isOut) {
      state.rider = this.out;
      this.flail(f);
      if (!this.isThrown) this.leave(f);
      this.isThrown = true;
      this.fall(f);
    } else {
      if (this.isThrown) this.reset();
      this.lead(f);
    }
    this.hang(dt, root, isOut);
    this.carry(f, isOut);
    this.pack(f, isOut);
  }

  /**
   * The physics lets a ball roll. What people make of that: arms and legs out in the air, tucked in on the way down,
   * over and over at a speed one can follow, and flat out at the end of it.
   */
  private flail({ dt, motion, state, root, groundPoint, groundNormal }: PassengerFrame): void {
    const { ragdoll, outAt, going, turning, tumble, touched, touchedNormal, ground, time, out } = this;
    const at = this.ballAt.copy(motion.outside!.position as THREE.Vector3);
    const radius = LOOSE_RADIUS[this.id];
    if (!this.isThrown) {
      outAt.copy(at);
      going.copy(state.linearVelocity as THREE.Vector3);
      tumble.copy(root.quaternion).multiply(this.pose.turns[BONE.torso]!);
      ground.copy(groundNormal);
      touched.copy(groundPoint);
      touchedNormal.copy(groundNormal);
      this.air = this.spread = 1;
      turning.crossVectors(UP, going).setLength(clamp(going.length() * 0.5, 0.01, 8));
    } else if (dt > 0) {
      v1.subVectors(at, outAt).divideScalar(dt).clampLength(0, 90);
      const falls = (v1.y - going.y) / dt < -5.5;
      this.air = lerp(this.air, falls ? 1 : 0, ease(falls ? 9 : 24, dt));
      going.copy(v1);
      // Sitting down by now, unless something has come along.
      if (this.upFor >= 0 && outAt.distanceToSquared(at) < 0.3) return;
      outAt.copy(at);
    }
    const { air } = this;
    const speed = going.length();
    const rest = (1 - smoothstep(speed, 0.7, 2.8)) * (1 - air);
    v1.crossVectors(UP, going);
    if (v1.lengthSq() > 1e-4) turning.lerp(v1.setLength(Math.min(this.id === 'hamster_ball' ? 15 : 11, Math.hypot(going.x, going.z) / 0.62)), ease(lerp(6, 0.7, air), dt));
    turning.multiplyScalar(Math.exp(-9 * rest * dt));
    const rate = turning.length();
    if (rate > 1e-3) tumble.premultiply(q1.setFromAxisAngle(v1.copy(turning).divideScalar(rate), rate * dt)).normalize();
    if (rest > 0) {
      // On their back for preference: it is easier to look unimpressed from there.
      v1.set(0, 1, 0).applyQuaternion(tumble).addScaledVector(ground, -v1.dot(ground));
      if (v1.lengthSq() < 0.04) v1.copy(this.course).addScaledVector(ground, -this.course.dot(ground));
      const isProne = v2.set(0, 0, 1).applyQuaternion(tumble).dot(ground) > 0.35;
      facing(v1, v2.copy(ground).multiplyScalar(isProne ? 1 : -1), q1);
      tumble.slerp(q1, ease(8 * rest, dt));
    }

    const wanted = lerp(lerp(0.22, 1, rest), 1 - 0.7 * smoothstep(-going.y, 2, 6), air);
    this.spread = lerp(this.spread, wanted, ease(9, dt));
    const wild = smoothstep(speed, 1.5, 8) * 0.55;
    ragdoll.stretch.fill(1);
    for (let i = 0; i < POSED; i++) {
      const turn = ragdoll.turns[i]!.copy(CURL[i]!).slerp(STAR[i]!, this.spread);
      if (i >= BONE.upperArm) turn.premultiply(about(Math.sin(time * (8.5 + (i % 4) * 1.3) + i * 2.1) * wild, q1));
      turn.premultiply(tumble);
    }
    ragdoll.pelvis.copy(at).sub(v1.set(0, 0.16, -0.12 * (1 - this.spread)).applyQuaternion(tumble));
    ragdoll.join();
    // On the road the lowest part of them is where the ball touches; in the air it only stays out of what they last touched.
    const low = this.lowest(ground);
    const bottom = at.dot(ground) - radius;
    if (air < 0.3) {
      touched.copy(at).addScaledVector(ground, -radius);
      touchedNormal.copy(ground);
    }
    const isNear = touched.distanceToSquared(at) < 40;
    const inAir = isNear ? Math.max(0, Math.min(bottom, touched.dot(ground)) - low) : 0;
    ragdoll.pelvis.addScaledVector(ground, lerp(bottom - low, inAir, smoothstep(air, 0.1, 0.8)));
    ragdoll.join();
    out.parts.forEach((p, i) => {
      (p.position as THREE.Vector3).copy(ragdoll.centers[i]!);
      (p.rotation as THREE.Quaternion).copy(ragdoll.turns[i]!);
    });
  }

  private sense({ dt, state, root, motion, isWrecked, isInside }: PassengerFrame, isOut: boolean): void {
    v1.copy(state.linearVelocity as THREE.Vector3);
    if (Math.hypot(v1.x, v1.z) > 3 && !isOut) this.course.set(v1.x, 0, v1.z).normalize();
    v2.subVectors(v1, this.lastVelocity).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 60);
    this.lastVelocity.copy(v1);
    if (!this.hasVelocity) v2.set(0, 0, 0);
    this.hasVelocity = true;
    this.turnBack.copy(root.quaternion).invert();
    this.gravity.set(0, -1, 0).applyQuaternion(this.turnBack);
    this.shake.copy(v2.applyQuaternion(this.turnBack));
    this.wreckedFor = isWrecked && !isOut && v1.length() < 1.2 ? this.wreckedFor + dt : 0;
    this.pressed *= Math.exp(-3.2 * dt);
    this.splat *= Math.exp(-4.5 * dt);

    const { sight } = this.face;
    // Nothing in here is a surprise to anybody.
    sight.falling = sight.airTime = sight.panic = sight.reading = 0;
    sight.isThrown = false;
    sight.satFor = -1;
    sight.speed = v1.length();
    if (sight.speed > 0.5) sight.heading.copy(v1).divideScalar(sight.speed).applyQuaternion(this.turnBack);

    const angle = motion.passengerAngle;
    const moved = dt > 0 ? near(angle - this.lastAngle) / dt : 0;
    // The carriage can change ends from one frame to the next. That is nobody's running.
    const own = Math.abs(moved) > 40 ? 0 : moved;
    this.lastAngle = angle;
    this.pace = (motion.spin + own) * this.floor;
    const top = ROLLER_CATALOG[this.id].topSpeedKmh / 3.6;
    this.effort = lerp(this.effort, clamp(Math.abs(this.pace) / (top * 0.6), 0, 1), ease(6, dt));
    this.mess = lerp(this.mess, motion.passenger === 'tumbling' ? 1 : 0, ease(motion.passenger === 'tumbling' ? 11 : 5, dt));
    if (this.mess < 0.001) this.mess = 0;
    this.cling = lerp(this.cling, motion.passenger === 'wedged' ? 1 : 0, ease(14, dt));
    if (this.cling < 0.001) this.cling = 0;
    this.angle = near(angle);
    if (!isInside) return;
    // Limbs flying past the lens are what makes people ill. From in here it is only the shell that goes round.
    if (this.mess + this.cling > 0) this.angle = 0;
    this.mess = this.cling = 0;
  }

  /** From the axle to what is under their feet. */
  abstract readonly floor: number;
  /** Puts them where they are inside. */
  protected abstract lead(f: PassengerFrame): void;
  /** Set for one frame, when something has been poured over somebody. */
  spilledAt: THREE.Vector3 | null = null;

  /** Head last: it bobs, looks about and gets squashed on its own account. */
  protected attend(dt: number, f: PassengerFrame, turnsHead: boolean): void {
    const { pose, face } = this;
    const head = pose.turns[HEAD]!;
    this.squeeze(dt);
    face.sight.camera.copy(this.watcher).sub(f.root.position).applyQuaternion(this.turnBack.copy(f.root.quaternion).invert());
    face.think(dt, head, pose.centers[HEAD]!);
    if (turnsHead) head.multiply(q1.setFromEuler(e1.set(face.pitch, -face.yaw, 0, 'YXZ')));
    face.look(dt, head, v1.copy(this.shake).applyQuaternion(q2.copy(head).invert()));
  }

  /** Matrices for the shader. Seen from inside, whoever is looking is not in the way. */
  protected pack(f: PassengerFrame, isWorld: boolean): void {
    this.write(f.root, isWorld);
    if (!f.isInside || isWorld) return;
    const { matrices } = this.palette;
    for (const limb of [BONE.pelvis, BONE.torso, HEAD]) matrices[limb]!.copy(HIDDEN);
    for (let i = BONE.pupil; i <= BONE.collar; i++) matrices[i]!.copy(HIDDEN);
    for (let i = 0; i < TAIL_LINKS; i++) matrices[BONE.tail + i]!.copy(HIDDEN);
    this.model.props.forEach((p, i) => {
      if (!this.isDropped[i] && p.limb <= HEAD) matrices[BONE.prop + i]!.copy(HIDDEN);
    });
  }

  /** Where a foot or paw is in its stride: how far ahead along the floor, and how high above it. */
  protected step(phase: number, duty: number, reachAhead: number, lift: number): readonly [along: number, high: number, kick: number] {
    const u = phase - Math.floor(phase);
    if (u < duty) return [lerp(reachAhead, -reachAhead, u / duty), 0, 0];
    const t = (u - duty) / (1 - duty);
    return [lerp(-reachAhead, reachAhead, t * t * (3 - 2 * t)), Math.sin(t * Math.PI) * lift, Math.sin(Math.min(1, t * 1.5) * Math.PI)];
  }
}
