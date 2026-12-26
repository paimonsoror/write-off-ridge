import type { VehicleState } from '../shared/contract.ts';
import { createReplayState } from './replay.ts';

/** Where the pelvis and torso are in `RIDER_PARTS`. */
const TORSO = 1;
const MIN_HEADING_SPEED = 2;

/**
 * Who the cameras and the score follow: the machine, until it throws its rider. From then on it is
 * the rider, dressed up as a vehicle that points wherever it is flying.
 */
export class Subject {
  private readonly body = createReplayState().vehicle;
  private isRider = false;

  reset(): void {
    this.isRider = false;
  }

  follow(dt: number, vehicle: VehicleState): VehicleState {
    if (!vehicle.rider?.isThrown) {
      this.isRider = false;
      return vehicle;
    }
    const { body } = this;
    const { position: at } = vehicle.rider.parts[TORSO]!;
    const { position: p, linearVelocity: v, rotation: q } = body;
    if (!this.isRider) {
      this.isRider = true;
      Object.assign(p, at);
      Object.assign(v, vehicle.linearVelocity);
      Object.assign(q, vehicle.rotation);
    } else if (dt > 0) {
      const k = 1 - Math.exp(-20 * dt);
      v.x += ((at.x - p.x) / dt - v.x) * k;
      v.y += ((at.y - p.y) / dt - v.y) * k;
      v.z += ((at.z - p.z) / dt - v.z) * k;
      Object.assign(p, at);
    }
    // Level, facing along its path; a body that has nearly stopped keeps its last heading.
    if (Math.hypot(v.x, v.z) > MIN_HEADING_SPEED) {
      const half = Math.atan2(-v.x, -v.z) / 2;
      q.x = q.z = 0;
      q.y = Math.sin(half);
      q.w = Math.cos(half);
    }
    body.speedKmh = Math.hypot(v.x, v.y, v.z) * 3.6;
    body.forwardSpeed = body.speedKmh / 3.6;
    body.isAirborne = true;
    return body;
  }
}
