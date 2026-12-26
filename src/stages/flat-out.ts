import type { DriverInput, VehicleState } from '../shared/contract.ts';
import type { StageJudge } from './stage-judge.ts';

export interface FlatOutOptions {
  /** Lateral position to aim for, metres right of the middle. */
  lane?: number;
  /** Distance at which nitrous goes on, until landing or empty. */
  nitrousFrom?: number;
}

/** Drives a stage the way everybody does at first: flat out until it lands, then hard on the brakes. */
export function flatOut(v: VehicleState, judge: StageJudge, input: DriverInput, { lane = 0, nitrousFrom = Infinity }: FlatOutOptions = {}): DriverInput {
  const hasLanded = judge.phase === 'aftermath' || judge.phase === 'over';
  const onGround = v.wheels.some((w) => w.isGrounded);
  input.throttle = hasLanded ? 0 : 1;
  input.brake = hasLanded && onGround && v.forwardSpeed > 0.5 ? 1 : 0;
  input.nitrous = !hasLanded && judge.cursor > nitrousFrom;
  // Where the nose points off straight ahead, + = right.
  const q = v.rotation;
  const nose = -2 * (q.x * q.z + q.w * q.y);
  const want = Math.max(-0.12, Math.min(0.12, (lane - v.position.x) * 0.03));
  input.steer = onGround ? Math.max(-1, Math.min(1, (want - nose) * 6)) : 0;
  return input;
}
