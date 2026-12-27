import * as THREE from 'three';
import type { RollerModelId } from '../../shared/roller-catalog.ts';
import type { Palette } from '../rides/skin.ts';
import { BONE, POSED, reach, RiderPose } from '../rides/rider/skeleton.ts';
import { ease, Passenger } from './passenger.ts';
import type { PassengerFrame } from './passenger.ts';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const target = new THREE.Vector3();
const pole = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const HEAD = BONE.head;

/** Part of the wheel now. */
export class Walt extends Passenger {
  readonly floor = 1;
  private readonly folded = new RiderPose();
  /** Pushed through the hole by the road, 0..1. */
  private cork = 0;

  constructor(id: RollerModelId, palette: Palette) {
    super(id, palette);
    this.fold();
  }

  /** How he fits: the seat of his trousers is the plug, and both ends of him stick out in front. He faces out of the right-hand side, and a little ahead. */
  private fold(): void {
    const { folded } = this;
    const seat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2 + 0.3);
    const turn = (limb: number, x: number, y = 0, z = 0): void => void folded.turns[limb]!.copy(seat).multiply(q1.setFromEuler(e1.set(x, y, z, 'YXZ')));
    const at = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => out.set(x, y, z).applyQuaternion(seat);
    at(0, -0.12, 0.02, folded.pelvis);
    turn(BONE.pelvis, -0.35);
    turn(BONE.torso, -1.2);
    turn(HEAD, 0.05);
    folded.join();
    for (const k of [0, 1] as const) {
      const side = k ? 1 : -1;
      turn(BONE.foot + k, 0.35, -side * 0.35);
      at(side * 0.3, -0.24, -0.6, target);
      reach(folded, BONE.thigh + k, target, at(side * 0.55, 1, -0.25, pole), -1);
      turn(BONE.hand + k, 1.1, 0, side * 0.9);
      at(side * 0.56, 0.02, -0.46, target);
      reach(folded, BONE.upperArm + k, target, at(side * 0.4, 1, -0.3, pole), 1);
    }
  }

  protected lead(f: PassengerFrame): void {
    const { pose, folded } = this;
    const { dt, motion, shell, shellTurn } = f;
    // Which side is down? If it is his, he goes back through the hole.
    v1.set(1, 0, 0).applyQuaternion(shellTurn);
    const isUnder = smoothstep(v1.dot(this.gravity), 0.55, 0.95) * smoothstep(motion.toppled01, 0.4, 0.95);
    this.cork = lerp(this.cork, isUnder, ease(9, dt || 1));
    pose.copy(folded);
    // Whatever hangs over the edge gets there a little after the rest of him.
    v2.copy(this.gravity).applyQuaternion(q2.copy(shellTurn).invert());
    const swing = clamp(motion.spin * 0.02, -0.3, 0.3);
    for (const k of [0, 1] as const) {
      const shin = pose.turns[BONE.shin + k]!;
      shin.premultiply(q1.setFromEuler(e1.set(v2.z * 0.16 + swing, v2.y * 0.1, 0)));
      pose.turns[BONE.foot + k]!.premultiply(q1);
    }
    pose.pelvis.x -= this.cork * 0.52;
    for (let i = 0; i < POSED; i++) pose.turns[i]!.premultiply(shellTurn);
    pose.pelvis.applyMatrix4(shell);
    pose.join();
    // Gravity comes from a new direction every time he looks. His pupils have given up following it.
    this.shake.addScaledVector(this.gravity, -9.81 * smoothstep(Math.abs(motion.spin), 0.3, 2));
    this.face.sight.dizzy = Math.min(0.42, f.runs * 0.06);
    this.attend(dt, f, false);
  }

  /** His boots would come past the lens four times a second. */
  protected override pack(f: PassengerFrame, isWorld: boolean): void {
    super.pack(f, isWorld);
    if (f.isInside && !isWorld) for (const m of this.palette.matrices) m.makeScale(0, 0, 0);
  }
}
