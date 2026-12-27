import type { Quat, VehicleState } from '../shared/contract.ts';

export const TURN = Math.PI * 2;

/** Adds up how far something has turned about its own axes, in radians. */
export class SpinMeter {
  /** Nose up is positive. */
  pitch = 0;
  roll = 0;
  yaw = 0;
  /** Whichever way it went, for tumbles that change direction. */
  turned = 0;

  reset(): void {
    this.pitch = this.roll = this.yaw = this.turned = 0;
  }

  add(dt: number, v: VehicleState): void {
    const { x, y, z } = v.angularVelocity;
    const q = v.rotation;
    // World angular velocity projected on the car's right (+X), up (+Y) and back (+Z) axes.
    const rx = 1 - 2 * (q.y * q.y + q.z * q.z), ry = 2 * (q.x * q.y + q.w * q.z), rz = 2 * (q.x * q.z - q.w * q.y);
    const ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x);
    const bx = 2 * (q.x * q.z + q.w * q.y), by = 2 * (q.y * q.z - q.w * q.x), bz = 1 - 2 * (q.x * q.x + q.y * q.y);
    this.pitch += (x * rx + y * ry + z * rz) * dt;
    this.yaw += (x * ux + y * uy + z * uz) * dt;
    this.roll += (x * bx + y * by + z * bz) * dt;
    this.turned += Math.hypot(x, y, z) * dt;
  }
}

/** How far up the roof points: 1 on its wheels, 0 on its side, -1 on its roof. */
export function upY({ rotation: q }: { rotation: Quat }): number {
  return 1 - 2 * (q.x * q.x + q.z * q.z);
}

/** How far up the nose points, -1..1. */
export function noseY({ rotation: q }: { rotation: Quat }): number {
  return -2 * (q.y * q.z - q.w * q.x);
}

/** 1 when both point the same way along the ground, 0 at a right angle. */
export function headingDot(a: Quat, b: Quat): number {
  const ax = 2 * (a.x * a.z + a.w * a.y), az = 1 - 2 * (a.x * a.x + a.y * a.y);
  const bx = 2 * (b.x * b.z + b.w * b.y), bz = 1 - 2 * (b.x * b.x + b.y * b.y);
  return (ax * bx + az * bz) / Math.max(1e-6, Math.hypot(ax, az) * Math.hypot(bx, bz));
}
