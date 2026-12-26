import type { RiderPart } from './contract.ts';

type V3 = readonly [x: number, y: number, z: number];

/**
 * The rider stands at attention when modelled: feet at y = 0, facing -Z, arms straight down. Every
 * limb is upright, so an unrotated limb is a vertical one with its top end up.
 */
export const JOINTS = {
  waist: [0, 1.06, 0],
  neck: [0, 1.46, 0.01],
  shoulder: [0.2, 1.41, 0.005],
  elbow: [0.2, 1.12, 0.005],
  wrist: [0.2, 0.86, 0.005],
  hip: [0.095, 0.94, 0],
  knee: [0.095, 0.51, 0],
  ankle: [0.095, 0.1, 0],
} as const satisfies Record<string, V3>;

export interface LimbSize {
  /** Centre when standing. */
  center: V3;
  /** Joint to joint along Y, and how thick it is there. */
  length: number;
  radius: number;
}

const between = (a: V3, b: V3, radius: number): LimbSize => ({ center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], length: Math.abs(a[1] - b[1]), radius });
const left = (s: LimbSize): LimbSize => ({ ...s, center: [-s.center[0], s.center[1], s.center[2]] });
const { waist, neck, shoulder, elbow, wrist, hip, knee, ankle } = JOINTS;
const upperArm = between(shoulder, elbow, 0.055);
const forearm = between(elbow, [wrist[0], 0.76, wrist[2]], 0.045);
const thigh = between(hip, knee, 0.085);
const shin = between(knee, [ankle[0], 0, ankle[2]], 0.06);

/** The body a ragdoll has to match for hands to meet arms and feet to meet the ground. */
export const RIDER_BODY: Readonly<Record<RiderPart, LimbSize>> = {
  pelvis: { center: [0, 0.98, 0], length: 0.16, radius: 0.14 },
  torso: between(waist, neck, 0.15),
  head: { center: [0, 1.625, -0.01], length: 0.32, radius: 0.155 },
  upper_arm_l: left(upperArm),
  upper_arm_r: upperArm,
  forearm_l: left(forearm),
  forearm_r: forearm,
  thigh_l: left(thigh),
  thigh_r: thigh,
  shin_l: left(shin),
  shin_r: shin,
};
