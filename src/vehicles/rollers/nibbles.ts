import * as THREE from 'three';
import { BONE, facing, reach } from '../rides/rider/skeleton.ts';
import { about, inside, Passenger } from './passenger.ts';
import type { PassengerFrame } from './passenger.ts';
import { BALL_FLOOR } from './ball-shell.ts';
import { TAU } from './shell-kit.ts';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const target = new THREE.Vector3();
const pole = new THREE.Vector3();
const up = new THREE.Vector3();
const ahead = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const frame = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);
const HEAD = BONE.head;

/** Has four legs for this, and no opinion. */
export class Nibbles extends Passenger {
  readonly floor = BALL_FLOOR;
  private roll = 0;
  protected override seatHeight = 0.33;

  protected lead(f: PassengerFrame): void {
    const { pose, loose, time, effort, mess } = this;
    const { dt } = f;
    const R = this.floor;
    const { angle } = this;
    const beat = lerp(1.6, 5, effort ** 0.7);
    this.stride += beat * dt * Math.sign(this.pace) * smoothstep(Math.abs(this.pace), 0.05, 0.6);
    const going = smoothstep(Math.abs(this.pace), 0.05, 0.9);
    const beatAt = this.stride * TAU;

    about(angle * lerp(0.6, 1, Math.max(this.cling, smoothstep(Math.abs(angle), 0.5, 1.4))), frame);
    up.set(0, 1, 0).applyQuaternion(frame);
    ahead.set(0, 0, -1).applyQuaternion(frame);
    // A bound: the back arches as the paws come together, and stretches as they part.
    // Holding on, or fresh from a landing: as flat as a hamster goes, a paw in every corner.
    const flat = Math.max(this.cling, this.splat);
    const wide = (x: number): number => x + 0.26 * flat;
    const dome = (x: number): number => Math.sqrt(R * R - x * x);
    const arch = Math.sin(beatAt) * 0.2 * going * (0.4 + 0.6 * effort);
    const hop = Math.max(0, Math.sin(beatAt + 0.8)) * 0.07 * going;
    const breath = Math.sin(time * 2.6) * 0.006 * (1 - going);
    pose.stretch.fill(1);
    pose.stretch[BONE.torso] = 1 + breath * 2 - arch * 0.3;
    inside(angle, R, 0, pose.pelvis).addScaledVector(up, 0.43 - 0.09 * flat + hop + breath).addScaledVector(ahead, -0.31 + arch * 0.1);
    pose.turns[BONE.pelvis]!.copy(frame).multiply(about(-1.18 + arch * 0.7, q1));
    pose.turns[BONE.torso]!.copy(frame).multiply(about(-1.36 - arch * 0.6, q1));
    // The head stays level. The hat has to.
    pose.turns[HEAD]!.copy(frame).multiply(about(-0.12 + arch * 0.25, q1));
    pose.join();
    for (const k of [0, 1] as const) {
      const side = k ? 1 : -1;
      const duty = lerp(0.6, 0.4, effort);
      const reachAhead = clamp((Math.abs(this.pace) * 0.45) / (2 * beat * R), 0, lerp(0.16, 0.34, effort)) * going;
      // Front paws, near enough together.
      const [a1, h1] = this.step(this.stride + k * 0.12, duty, reachAhead, 0.2 * going);
      const paw = pose.turns[BONE.hand + k]!;
      about(angle + 0.36 + a1, paw).multiply(q1.setFromEuler(e1.set(1.2 - h1 * 3, side * -0.15, 0, 'YXZ')));
      inside(angle + 0.36 + a1 + 0.12 * flat, dome(wide(0.2)) - 0.045 - h1, side * wide(0.2), target);
      target.sub(v1.set(0, -0.09, 0).applyQuaternion(paw));
      reach(pose, BONE.upperArm + k, target, pole.copy(ahead).negate().addScaledVector(X, side * 0.7), 1);
      // Hind feet, half a stride later.
      const [a2, h2, kick] = this.step(this.stride + 0.5 + k * 0.1, duty, reachAhead, 0.16 * going);
      const foot = pose.turns[BONE.foot + k]!;
      about(angle - 0.3 + a2, foot).multiply(q1.setFromEuler(e1.set(-kick * 0.8, -side * 0.3, 0, 'YXZ')));
      inside(angle - 0.3 + a2 - 0.1 * flat, dome(wide(0.25)) + 0.02 - h2, side * wide(0.25), target);
      target.sub(v1.set(0, -0.1, -0.05).applyQuaternion(foot));
      reach(pose, BONE.thigh + k, target, pole.copy(ahead).addScaledVector(up, 0.7).addScaledVector(X, side * 0.9), -1);
    }

    if (mess > 0) {
      // A ball in a ball. It turns about as fast as what it rolls on.
      this.roll += clamp((this.pace / 0.55) * dt, -0.7, 0.7) * mess;
      const spin = angle - 1.2 - this.roll;
      const curl = (limb: number, x: number, y = 0, z = 0): void => void about(spin, loose.turns[limb]!).multiply(q1.setFromEuler(e1.set(x, y, z)));
      loose.stretch.fill(1);
      inside(angle, R - 0.44, Math.sin(time * 5.1) * 0.05, loose.pelvis);
      curl(BONE.pelvis, 0.35);
      curl(BONE.torso, -0.3);
      curl(HEAD, 0.05);
      // About the middle of all of him, not of his hips.
      loose.pelvis.addScaledVector(v1.set(0, 1, 0).applyQuaternion(loose.turns[BONE.torso]!), -0.2);
      const flap = Math.sin(time * 15);
      for (const k of [0, 1] as const) {
        const side = k ? 1 : -1;
        curl(BONE.upperArm + k, 1.9 + flap * 0.25 * side, 0, side * 1.15);
        curl(BONE.forearm + k, 2.3 - flap * 0.3, 0, side * 0.9);
        curl(BONE.hand + k, 2.3, 0, side * 0.7);
        curl(BONE.thigh + k, 1.5 - flap * 0.2 * side, 0, side * 0.75);
        curl(BONE.shin + k, 0.7, 0, side * 0.5);
        curl(BONE.foot + k, 0.6);
      }
      loose.join();
      pose.blend(loose, mess).join();
      this.noodles.apply(pose, dt);
    } else {
      this.noodles.reset();
      this.roll = 0;
    }
    if (this.pressed > 0.02) this.flatten();
    this.attend(dt, f, mess < 0.5);
  }

  /** The whole of him goes to where the blow came from, and the face gets there first. */
  private flatten(): void {
    const { pose, press } = this;
    const k = smoothstep(this.pressed, 0.05, 0.7);
    const head = pose.turns[HEAD]!;
    facing(v1.copy(up), v2.copy(press).negate(), q1);
    head.slerp(q1, k * 0.9);
    pose.join();
    // As far as the shell lets him: the front of the head on the inside of the plastic.
    const at = pose.centers[HEAD]!;
    const room = this.floor - 0.2 - at.dot(press);
    pose.pelvis.addScaledVector(press, clamp(room, -0.3, 0.55) * k);
    pose.join();
  }

  protected override pack(f: PassengerFrame, isWorld: boolean): void {
    super.pack(f, isWorld);
    if (isWorld || f.isInside) return;
    // Cheeks on glass: shallow, wide, and unmoved.
    const k = smoothstep(this.pressed, 0.1, 0.7);
    if (k <= 0) return;
    const { matrices } = this.palette;
    const deep = 1 - 0.42 * k;
    const wide = 1 + 0.22 * k;
    m1.makeTranslation(0, 1.56, -0.34).scale(v1.set(wide, 1 + 0.08 * k, deep)).multiply(m2.makeTranslation(0, -1.56, 0.34));
    for (const i of [HEAD, BONE.pupil, BONE.pupil + 1, BONE.lid, BONE.lid + 1]) matrices[i]!.multiply(m1);
  }

  /** Hips and chest are wider than anybody the ragdoll was made for. */
  protected override finishFall(): void {
    const { pose, ground } = this;
    const low = this.lowest(ground);
    const belly = Math.min(pose.centers[BONE.pelvis]!.dot(ground), pose.centers[BONE.torso]!.dot(ground)) - low;
    if (belly < this.seatHeight) pose.pelvis.addScaledVector(ground, this.seatHeight - belly);
  }
}
