import RAPIER from '@dimforge/rapier3d-compat';

/** Rapier can limit and drive the angles of ball joints, but only the untyped layer below its API offers it. */
interface RawJoints {
  jointSetLimits(handle: number, axis: number, min: number, max: number): void;
  jointConfigureMotor(handle: number, axis: number, position: number, velocity: number, stiffness: number, damping: number): void;
}

const { AngX, AngY, AngZ } = RAPIER.JointAxis;
const AXES = [AngX, AngY, AngZ] as const;

/**
 * Lets a ball joint turn up to `half` radians either way about axis 0, 1 or 2 (x, y, z) of its first
 * body, pulled back to the middle (1/s^2) and resisting movement (1/s).
 */
export function limitTurn(joint: RAPIER.ImpulseJoint, axis: 0 | 1 | 2, half: number, stiffness: number, damping: number): void {
  const raw = (joint as unknown as { rawSet: RawJoints }).rawSet;
  raw.jointSetLimits(joint.handle, AXES[axis], -half, half);
  raw.jointConfigureMotor(joint.handle, AXES[axis], 0, 0, stiffness, damping);
}
