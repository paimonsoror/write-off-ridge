import * as THREE from 'three';
import { RIDER_PARTS } from '../../../shared/contract.ts';
import { JOINTS, RIDER_BODY } from '../../../shared/rider-body.ts';
import type { V3 } from '../../mesh/geo.ts';

export { JOINTS, RIDER_BODY } from '../../../shared/rider-body.ts';
export type { LimbSize } from '../../../shared/rider-body.ts';

const { waist, neck, shoulder, elbow, wrist, hip, knee, ankle } = JOINTS;

/** Middle of a closed fist, and of the ball of the foot on its sole. */
export const FIST: V3 = [0.172, 0.772, 0.005];
export const BALL: V3 = [0.1, 0, -0.1];

/** Bones beyond the physics limbs. Hands and feet are the view's own. */
export const BONE = {
  pelvis: 0, torso: 1, head: 2, upperArm: 3, forearm: 5, thigh: 7, shin: 9,
  hand: 11, foot: 13, thumb: 15,
  /** Cape, tie or coat tails, link by link. */
  tail: 17,
  /** Things carried or worn on the head, which can all be dropped. */
  prop: 21,
  pupil: 32, lid: 34,
  /** Follows the chest, but gets out of the way of the rider's own view. */
  collar: 36,
} as const;
export const TAIL_LINKS = 4;
export const PROP_LIMIT = BONE.pupil - BONE.prop;
export const RIDER_BONES = BONE.collar + 1;
/** Limbs with a rotation of their own: the eleven, hands and feet. */
export const POSED = 15;

const v = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);
const flip = (p: V3, side: number): THREE.Vector3 => new THREE.Vector3(p[0] * side, p[1], p[2]);

const REST: THREE.Vector3[] = RIDER_PARTS.map((part) => v(RIDER_BODY[part].center));
for (const joint of [wrist, ankle] as V3[]) for (const side of [-1, 1]) REST.push(flip(joint, side));

interface Attachment {
  limb: number;
  parent: number;
  /** The shared joint, from the parent's centre and from the limb's own. */
  onParent: THREE.Vector3;
  onLimb: THREE.Vector3;
}

const attach = (limb: number, parent: number, joint: THREE.Vector3): Attachment => ({
  limb,
  parent,
  onParent: joint.clone().sub(REST[parent]!),
  onLimb: joint.clone().sub(REST[limb]!),
});

/** Parents come before the limbs that hang from them. */
const CHAIN: readonly Attachment[] = [
  attach(BONE.torso, BONE.pelvis, v(waist)),
  attach(BONE.head, BONE.torso, v(neck)),
  ...[0, 1].flatMap((k) => {
    const side = k ? 1 : -1;
    return [
      attach(BONE.upperArm + k, BONE.torso, flip(shoulder, side)),
      attach(BONE.forearm + k, BONE.upperArm + k, flip(elbow, side)),
      attach(BONE.hand + k, BONE.forearm + k, flip(wrist, side)),
      attach(BONE.thigh + k, BONE.pelvis, flip(hip, side)),
      attach(BONE.shin + k, BONE.thigh + k, flip(knee, side)),
      attach(BONE.foot + k, BONE.shin + k, flip(ankle, side)),
    ];
  }),
];
/** The attachment of each limb to its parent, and of the first thing that hangs from it. */
const HUNG = Array.from({ length: POSED }, (_, limb) => CHAIN.find((c) => c.limb === limb));
const HANGING = Array.from({ length: POSED }, (_, limb) => CHAIN.find((c) => c.parent === limb));

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const m1 = new THREE.Matrix4();
const one = new THREE.Vector3(1, 1, 1);

/** Where the hips are and which way every limb points; the rest follows, so joints never part. */
export class RiderPose {
  readonly pelvis = new THREE.Vector3();
  readonly turns: THREE.Quaternion[] = Array.from({ length: POSED }, () => new THREE.Quaternion());
  /** Limb centres, filled in by `join`. */
  readonly centers: THREE.Vector3[] = Array.from({ length: POSED }, () => new THREE.Vector3());
  /** Limbs are rubber: longer means thinner. */
  readonly stretch = new Float32Array(POSED).fill(1);

  copy(other: RiderPose): this {
    this.pelvis.copy(other.pelvis);
    this.stretch.set(other.stretch);
    other.turns.forEach((q, i) => this.turns[i]!.copy(q));
    return this;
  }

  /** `share` may differ per limb: a body can sit up hips first. */
  blend(to: RiderPose, share: number | ((limb: number) => number)): this {
    const at = typeof share === 'number' ? (): number => share : share;
    this.pelvis.lerp(to.pelvis, at(BONE.pelvis));
    this.turns.forEach((q, i) => q.slerp(to.turns[i]!, at(i)));
    this.stretch.forEach((s, i) => (this.stretch[i] = s + (to.stretch[i]! - s) * at(i)));
    return this;
  }

  join(): this {
    this.centers[0]!.copy(this.pelvis);
    for (const { limb, parent, onParent, onLimb } of CHAIN) {
      v1.copy(onParent);
      v1.y *= this.stretch[parent]!;
      v1.applyQuaternion(this.turns[parent]!).add(this.centers[parent]!);
      v2.copy(onLimb);
      v2.y *= this.stretch[limb]!;
      this.centers[limb]!.copy(v1).sub(v2.applyQuaternion(this.turns[limb]!));
    }
    return this;
  }

  /** Where a point of the standing figure is now, if it belongs to `limb`. */
  locate(limb: number, point: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(point).sub(REST[limb]!);
    out.y *= this.stretch[limb]!;
    return out.applyQuaternion(this.turns[limb]!).add(this.centers[limb]!);
  }

  /** Matrix taking the standing limb to its place. */
  matrix(limb: number, out: THREE.Matrix4): THREE.Matrix4 {
    const long = this.stretch[limb]!;
    const wide = 1 / Math.sqrt(long);
    out.compose(this.centers[limb]!, this.turns[limb]!, v1.set(wide, long, wide));
    return out.multiply(m1.makeTranslation(v2.copy(REST[limb]!).negate()));
  }
}

const y1 = new THREE.Vector3();
const x1 = new THREE.Vector3();
const z1 = new THREE.Vector3();
const basis = new THREE.Matrix4();

/** Limb turn from the way its top end points and the way its back faces. */
export function facing(top: THREE.Vector3, back: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  y1.copy(top).normalize();
  z1.copy(back).addScaledVector(y1, -back.dot(y1));
  if (z1.lengthSq() < 1e-6) z1.set(0, 0, 1).addScaledVector(y1, -y1.z);
  z1.normalize();
  x1.crossVectors(y1, z1);
  return out.setFromRotationMatrix(basis.makeBasis(x1, y1, z1));
}

const root = new THREE.Vector3();
const mid = new THREE.Vector3();
const line = new THREE.Vector3();
const bend = new THREE.Vector3();

/**
 * Bends an arm or leg so that its end meets `target`. `pole` is where the elbow or knee would like
 * to go; `hinge` is +1 where that is the back of the joint (elbows) and -1 where it is the front.
 */
export function reach(pose: RiderPose, upper: number, target: THREE.Vector3, pole: THREE.Vector3, hinge: 1 | -1): void {
  const lower = upper + 2;
  const link = HUNG[upper]!;
  const next = HUNG[lower]!;
  const end = HANGING[lower]!;
  root.copy(link.onParent).applyQuaternion(pose.turns[link.parent]!).add(pose.centers[link.parent]!);
  const a = link.onLimb.y - next.onParent.y;
  const b = next.onLimb.y - end.onParent.y;
  line.subVectors(target, root);
  const far = line.length() || 1e-4;
  line.divideScalar(far);
  const k = Math.min(1.12, Math.max(1, far / ((a + b) * 0.995)));
  pose.stretch[upper] = pose.stretch[lower] = k;
  const d = THREE.MathUtils.clamp(far, Math.abs(a - b) * k + 0.02, (a + b) * k * 0.9995);
  const cosine = (a * a * k * k + d * d - b * b * k * k) / (2 * a * k * d);
  bend.copy(pole).addScaledVector(line, -pole.dot(line)).normalize();
  mid.copy(root).addScaledVector(line, a * k * cosine).addScaledVector(bend, a * k * Math.sqrt(Math.max(0, 1 - cosine * cosine)));
  pole = bend.multiplyScalar(hinge);
  facing(v1.subVectors(root, mid), pole, pose.turns[upper]!);
  facing(v1.subVectors(mid, v2.copy(root).addScaledVector(line, d)), pole, pose.turns[lower]!);
  pose.join();
}

export { REST, one };
