import * as THREE from 'three';
import type { RoadFrame } from '../rides/rider/figure.ts';
import type { PropPlan } from '../rides/rider/rider-kit.ts';
import { BONE, facing, FIST, JOINTS, POSED, reach, RiderPose } from '../rides/rider/skeleton.ts';
import { about, inside, Passenger } from './passenger.ts';
import type { PassengerFrame } from './passenger.ts';
import { COLIN, MUG } from './people.ts';
import { TAU } from './shell-kit.ts';
import { WHEEL_FLOOR } from './wheel-shell.ts';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const v4 = new THREE.Vector3();
const target = new THREE.Vector3();
const pole = new THREE.Vector3();
const up = new THREE.Vector3();
const ahead = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const frame = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const HEAD = BONE.head;
const vec = (p: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(...p);
const GRIP_FROM_WRIST = vec(FIST).sub(vec(JOINTS.wrist));
const SOLE_FROM_ANKLE = new THREE.Vector3(0.0, -0.1, -0.06);
/** Faster than this over the ground when it all ends, m/s, and not even Colin can save the coffee. */
const SPILL_SPEED = 15;
/** Seconds after sitting up until it comes down again. */
const MUG_LANDS = 1.75;

/** An arm as long as it has to be, straight to where it holds on. */
function strain(pose: RiderPose, side: 0 | 1, to: THREE.Vector3): void {
  const from = pose.locate(BONE.torso, v1.set(side ? JOINTS.shoulder[0] : -JOINTS.shoulder[0], JOINTS.shoulder[1], JOINTS.shoulder[2]), v4);
  v2.subVectors(from, to);
  const long = v2.length() / (JOINTS.shoulder[1] - JOINTS.wrist[1]);
  facing(v2, v3.set(0, 0, 1).applyQuaternion(pose.turns[BONE.torso]!), q1);
  for (const limb of [BONE.upperArm + side, BONE.forearm + side]) {
    pose.turns[limb]!.copy(q1);
    pose.stretch[limb] = clamp(long, 0.8, 1.7);
  }
  pose.turns[BONE.hand + side]!.copy(q1);
  pose.join();
}

/** Runs because it turns. It turns because he runs. */
export class Colin extends Passenger {
  readonly floor = WHEEL_FLOOR;
  private readonly cup = new THREE.Vector3();
  private readonly cupSpeed = new THREE.Vector3();
  private hasCup = false;
  private mug: 'held' | 'gone' | 'landed' = 'held';

  override reset(): void {
    super.reset();
    this.hasCup = false;
    this.mug = 'held';
  }

  protected override leave(f: PassengerFrame): void {
    super.leave(f);
    if (this.lastVelocity.length() > SPILL_SPEED) this.mug = 'gone';
  }

  protected lead(f: PassengerFrame): void {
    const { pose, loose, time, effort, mess } = this;
    const { dt } = f;
    const R = this.floor;
    const { angle } = this;
    const beat = lerp(1.3, 5.4, effort ** 0.7);
    this.stride += beat * dt * Math.sign(this.pace) * smoothstep(Math.abs(this.pace), 0.05, 0.6);
    const going = smoothstep(Math.abs(this.pace), 0.05, 0.9);

    // Down is wherever his feet are; but he stands up straight as long as he can.
    const slope = angle * lerp(0.35, 1, smoothstep(Math.abs(angle), 0.5, 1.4));
    about(slope, frame);
    up.set(0, 1, 0).applyQuaternion(frame);
    ahead.set(0, 0, -1).applyQuaternion(frame);
    const bounce = Math.abs(Math.sin(this.stride * TAU)) * 0.055 * going;
    const lean = lerp(0.02, 0.5, effort) * going;
    pose.stretch.fill(1);
    inside(angle, R, 0, pose.pelvis).addScaledVector(up, 0.965 - 0.11 * effort * going - 0.3 * this.splat + bounce + Math.sin(time * 2.1) * 0.003 * (1 - going)).addScaledVector(ahead, -0.02 - lean * 0.12);
    const twist = Math.sin(this.stride * TAU) * 0.2 * going;
    pose.turns[BONE.pelvis]!.copy(frame).multiply(q1.setFromEuler(e1.set(-lean * 0.5, twist, 0, 'YXZ')));
    pose.turns[BONE.torso]!.copy(frame).multiply(q1.setFromEuler(e1.set(-lean, -twist * 0.9, 0, 'YXZ')));
    // The head has not been told about any of this.
    pose.turns[HEAD]!.setFromEuler(e1.set(0.03 + slope * 0.35, 0, 0));
    pose.join();
    for (const k of [0, 1] as const) {
      const side = k ? 1 : -1;
      const reachAhead = clamp((Math.abs(this.pace) * 0.4) / (2 * beat * R), 0, lerp(0.3, 0.5, effort)) * going;
      const [along, high, kick] = this.step(this.stride + k * 0.5, lerp(0.6, 0.34, effort), reachAhead, lerp(0.12, 0.34, effort) * going);
      const foot = pose.turns[BONE.foot + k]!;
      about(angle + along, foot).multiply(q1.setFromEuler(e1.set(-kick * lerp(0.5, 1.3, effort) + (along > 0 ? along * 0.7 : along * 0.4), -side * 0.12, 0, 'YXZ')));
      inside(angle + along - 0.035, R - high, side * lerp(0.115, 0.07, effort), target);
      target.sub(v1.copy(SOLE_FROM_ANKLE).applyQuaternion(foot));
      reach(pose, BONE.thigh + k, target, pole.copy(ahead).addScaledVector(up, 0.25).addScaledVector(X, side * 0.16), -1);
    }
    // One arm does the running for both.
    const swing = Math.sin(this.stride * TAU) * lerp(0.1, 0.34, effort) * going;
    pose.locate(BONE.torso, v1.set(0.27, lerp(0.92, 1.12, going) + Math.max(0, -swing) * 0.5, -0.12 * going + swing), target);
    const hand = pose.turns[BONE.hand + 1]!;
    hand.copy(pose.turns[BONE.torso]!).multiply(q1.setFromEuler(e1.set(going * (1.45 + swing), 0, 0)));
    reach(pose, BONE.upperArm + 1, target, pole.copy(ahead).negate().addScaledVector(X, 0.35).addScaledVector(up, -0.3), 1);

    if (this.cling > 0) {
      // Wedged across the whole of it, heels to one side and one hand to the other, like a famous drawing.
      about(angle, frame);
      up.set(0, 1, 0).applyQuaternion(frame);
      loose.stretch.fill(1);
      inside(angle, R - 0.965, 0, loose.pelvis);
      for (let i = 0; i < POSED; i++) loose.turns[i]!.copy(frame);
      loose.join();
      for (const k of [0, 1] as const) {
        const side = k ? 1 : -1;
        loose.turns[BONE.foot + k]!.multiply(q1.setFromEuler(e1.set(0, -side * 0.5, 0)));
        inside(angle, R, side * 0.3, target).sub(v1.copy(SOLE_FROM_ANKLE).applyQuaternion(loose.turns[BONE.foot + k]!));
        reach(loose, BONE.thigh + k, target, pole.set(0, 0, -1).applyQuaternion(frame).addScaledVector(X, side * 0.4), -1);
      }
      strain(loose, 1, inside(angle + Math.PI, R - 0.1, 0.24, target));
      pose.blend(loose, this.cling).join();
    }
    if (mess > 0) {
      // On his back, feet first, round and round, as flat against the rungs as they are to him.
      const flop = (limb: number, by: number, x = 0, z = 0): void => void about(angle + by + Math.PI / 2, loose.turns[limb]!).multiply(q1.setFromEuler(e1.set(x, 0, z)));
      const wild = Math.sin(time * 13) * 0.12;
      loose.stretch.fill(1);
      inside(angle, R - 0.17, 0, loose.pelvis);
      flop(BONE.pelvis, 0);
      flop(BONE.torso, -0.32);
      flop(HEAD, -0.62, 0.05);
      for (const k of [0, 1] as const) {
        const side = k ? 1 : -1;
        flop(BONE.thigh + k, 0.36, wild * side, -side * 0.24);
        flop(BONE.shin + k, 0.85, -wild * side * 1.5, -side * 0.1);
        flop(BONE.foot + k, 1.0, 0.3);
        flop(BONE.upperArm + k, -0.5, 2.5 + wild * side, -side * 0.5);
        flop(BONE.forearm + k, -0.6, 2.7 - wild, -side * 0.3);
        flop(BONE.hand + k, -0.6, 2.7);
      }
      loose.join();
      pose.blend(loose, mess).join();
      this.noodles.apply(pose, dt);
    } else this.noodles.reset();
    this.attend(dt, f, mess < 0.5);
    this.holdCup(f.dt, false, f.isInside);
    if (this.wreckedFor > 0.7) this.signal(smoothstep(this.wreckedFor, 0.7, 1.05), v3.set(0, 0, -1), v4.set(0, 1, 0));
  }

  /** Whatever happens to the arm, the cup stays the right way up. */
  private holdCup(dt: number, isWorld: boolean, isInside = false): void {
    const { pose, cup, cupSpeed } = this;
    const level = up.set(0, 1, 0);
    if (!isWorld) level.copy(this.gravity).negate();
    // Out in front of the shoulder, wherever that has got to, and never lower than it has to be.
    const torso = pose.turns[BONE.torso]!;
    const shoulder = pose.locate(BONE.torso, v1.set(-JOINTS.shoulder[0], JOINTS.shoulder[1], JOINTS.shoulder[2]), v4);
    // Beside his head, where it is safe, and where everybody behind him can see that it is.
    target.set(-0.1, 0, -0.12).applyQuaternion(torso).addScaledVector(level, 0.3).add(shoulder);
    // Seen by himself: low, to one side, and full.
    if (isInside) target.set(-0.33, 0.14, -0.42);
    if (!this.hasCup || dt <= 0) {
      cup.copy(target);
      cupSpeed.set(0, 0, 0);
      this.hasCup = true;
    }
    const steps = Math.max(1, Math.ceil(dt * 120));
    for (let i = 0; i < steps; i++) {
      const h = dt / steps;
      cupSpeed.addScaledVector(v2.subVectors(target, cup), 260 * h).multiplyScalar(1 - Math.min(0.9, 24 * h));
      cup.addScaledVector(cupSpeed, h);
    }
    // No further than an arm.
    v2.subVectors(cup, shoulder);
    if (v2.length() > 0.56) cup.copy(shoulder).addScaledVector(v2.normalize(), 0.56);
    // The fist stays on the outside of it, whichever way the arm comes.
    v2.set(0, 0, 1).applyQuaternion(torso);
    v2.addScaledVector(level, -v2.dot(level));
    if (v2.lengthSq() < 0.02) v2.set(0, 1, 0).applyQuaternion(torso).addScaledVector(level, -v1.set(0, 1, 0).applyQuaternion(torso).dot(level));
    v2.normalize();
    v3.copy(level).negate();
    const hand = pose.turns[BONE.hand]!;
    hand.setFromRotationMatrix(m1.makeBasis(v1.crossVectors(v2, v3), v2, v3));
    target.copy(cup).sub(v1.set(-GRIP_FROM_WRIST.x, GRIP_FROM_WRIST.y, GRIP_FROM_WRIST.z).applyQuaternion(hand));
    reach(pose, BONE.upperArm, target, pole.copy(level).negate().addScaledVector(v1.set(-1, 0, 0.2).applyQuaternion(torso), 1.1), 1);
  }

  /** The mug never leaves him. When it does, that is something else. */
  protected override keeps(p: PropPlan): boolean {
    return p.limb !== HEAD;
  }

  protected override finishFall(f: RoadFrame): void {
    if (this.mug === 'held') this.holdCup(f.dt, true);
    if (this.mug === 'gone' && this.upFor > MUG_LANDS) {
      this.mug = 'landed';
      this.squashSpeed -= 7;
      this.spilledAt = this.pose.locate(HEAD, v1.set(0, 1.9, 0), new THREE.Vector3());
    }
  }

  /** It went up with the rest of them. What goes up comes down, bottom up, and on whom is no longer a question. */
  protected override pack(f: PassengerFrame, isWorld: boolean): void {
    super.pack(f, isWorld);
    if (this.mug === 'held') return;
    const { matrices } = this.palette;
    const [mug, coffee, stain] = [COLIN.mug, COLIN.coffee, COLIN.stain].map((i) => matrices[BONE.prop + i]!) as [THREE.Matrix4, THREE.Matrix4, THREE.Matrix4];
    coffee.copy(HIDDEN);
    stain.copy(this.mug === 'landed' ? matrices[BONE.torso]! : HIDDEN);
    const fall = this.upFor >= 0 ? Math.max(0, MUG_LANDS - this.upFor) : 9;
    if (fall > 1.2) {
      mug.copy(HIDDEN);
      return;
    }
    const high = fall * 4 + fall * fall * 4.9;
    mug.copy(matrices[HEAD]!).multiply(m1.makeTranslation(0.012, 1.945 + high, 0.006)).multiply(m1.makeRotationFromEuler(e1.set(-Math.PI / 2 + 0.12 + fall * 9, 0.1, 0))).multiply(m1.makeTranslation(-MUG.at[0], -MUG.at[1], -MUG.at[2]));
  }
}
