import * as THREE from 'three';
import { BONE, JOINTS } from './skeleton.ts';
import type { RiderPose } from './skeleton.ts';

const { upperArm, forearm, thigh, shin, hand, foot } = BONE;
/** From the body outward: each hangs from one that has already been moved. */
const LIMBS = [upperArm, upperArm + 1, thigh, thigh + 1, forearm, forearm + 1, shin, shin + 1, hand, hand + 1, foot, foot + 1] as const;

/** Each arm and leg, with its middle joint and its end on the standing figure. */
interface Hose {
  upper: number;
  middle: THREE.Vector3;
  end: THREE.Vector3;
}
const HOSES = [upperArm, upperArm + 1, thigh, thigh + 1].map((upper, i): Hose => {
  const [middle, end] = upper < thigh ? [JOINTS.elbow, JOINTS.wrist] : [JOINTS.knee, JOINTS.ankle];
  const side = i % 2 ? 1 : -1;
  return { upper, middle: new THREE.Vector3(middle[0] * side, middle[1], middle[2]), end: new THREE.Vector3(end[0] * side, end[1], end[2]) };
});

const at = new THREE.Vector3();
const want = new THREE.Vector3();
const push = new THREE.Vector3();
const turn = new THREE.Quaternion();
const lag = new THREE.Quaternion();
const euler = new THREE.Euler();
/** Height of the lower of the two joints, with some room for a hand or a heel. */
const lowEnd = (p: RiderPose, { upper, middle, end }: Hose, up: THREE.Vector3): number =>
  Math.min(p.locate(upper, middle, at).dot(up), p.locate(upper + 2, end, at).dot(up) - (upper < thigh ? 0.05 : 0.1));

/** Arms and legs that nobody is using: they follow the ragdoll late, overshoot, and stretch as they swing. */
export class Noodles {
  private readonly tips = LIMBS.map(() => new THREE.Vector3(0, -1, 0));
  private readonly speeds = LIMBS.map(() => new THREE.Vector3());
  private isFresh = true;

  reset(): void {
    this.isFresh = true;
  }

  apply(pose: RiderPose, dt: number): void {
    const steps = Math.ceil(dt * 90);
    const h = dt / Math.max(1, steps);
    for (let i = 0; i < LIMBS.length; i++) {
      const limb = LIMBS[i]!;
      const q = pose.turns[limb]!;
      const isEnd = limb >= hand;
      const isFoot = limb >= foot;
      if (isEnd) {
        // Nobody is steering hands and feet either.
        const right = (limb - hand) % 2;
        q.copy(pose.turns[(isFoot ? shin : forearm) + right]!);
        q.multiply(turn.setFromEuler(isFoot ? euler.set(-0.55, right ? -0.25 : 0.25, 0) : euler.set(0.35, 0, right ? -0.2 : 0.2)));
      }
      want.set(0, isFoot ? 0 : -1, isFoot ? -1 : 0).applyQuaternion(q);
      const tip = this.tips[i]!;
      const speed = this.speeds[i]!;
      if (this.isFresh) {
        tip.copy(want);
        speed.set(0, 0, 0);
      }
      const pull = isEnd ? 150 : 230;
      const drag = isEnd ? 4 : 6.5;
      for (let k = 0; k < steps; k++) {
        speed.addScaledVector(push.subVectors(want, tip), pull * h).multiplyScalar(1 - drag * h);
        tip.addScaledVector(speed, h).normalize();
        speed.addScaledVector(tip, -speed.dot(tip));
      }
      q.premultiply(lag.setFromUnitVectors(want, tip));
      if (!isEnd) pose.stretch[limb] = 1 + Math.min(0.4, speed.length() * 0.03);
    }
    this.isFresh = false;
    pose.join();
  }

  /** The body the pose was copied from stays out of the road; the swing and stretch added to it must too. */
  keepOut(pose: RiderPose, body: RiderPose, up: THREE.Vector3, floor: number): void {
    for (const hose of HOSES) {
      const { upper } = hose;
      const lower = upper + 2;
      const now = lowEnd(pose, hose, up) - floor;
      if (now >= 0) continue;
      const before = lowEnd(body, hose, up) - floor;
      const share = before > now ? Math.min(1, -now / (before - now)) : 1;
      for (let limb = upper; limb <= lower; limb += 2) {
        pose.turns[limb]!.slerp(body.turns[limb]!, share);
        pose.stretch[limb] = 1 + (pose.stretch[limb]! - 1) * (1 - share);
      }
    }
    pose.join();
  }
}
