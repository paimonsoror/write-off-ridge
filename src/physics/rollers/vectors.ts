import type { Quat, Vec3 } from '../../shared/contract.ts';

/** Vector sums that write into what they are given, so a step leaves nothing to collect. */

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const quat = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: Vec3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);

export function set(out: Vec3, x: number, y: number, z: number): Vec3 {
  out.x = x; out.y = y; out.z = z;
  return out;
}

export function copy(from: Vec3, out: Vec3): void {
  out.x = from.x; out.y = from.y; out.z = from.z;
}

export function copyQuat(from: Quat, out: Quat): void {
  out.x = from.x; out.y = from.y; out.z = from.z; out.w = from.w;
}

/** out += a * k */
export function add(out: Vec3, a: Vec3, k: number): void {
  out.x += a.x * k; out.y += a.y * k; out.z += a.z * k;
}

export function cross(a: Vec3, b: Vec3, out: Vec3): Vec3 {
  const x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x;
  return set(out, x, y, z);
}

/** a then in the space of a, b. `out` may be either. */
export function multiply(a: Quat, b: Quat, out: Quat): void {
  const { x, y, z, w } = a, { x: bx, y: by, z: bz, w: bw } = b;
  out.x = w * bx + x * bw + y * bz - z * by;
  out.y = w * by - x * bz + y * bw + z * bx;
  out.z = w * bz + x * by - y * bx + z * bw;
  out.w = w * bw - x * bx - y * by - z * bz;
}

export function normalize(q: Quat): void {
  const k = 1 / Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  q.x *= k; q.y *= k; q.z *= k; q.w *= k;
}

const turn = quat();
/** Turns `q` for `dt` at the world rate `w`. */
export function spinBy(q: Quat, w: Vec3, dt: number): void {
  const rate = length(w), half = (rate * dt) / 2;
  if (half < 1e-9) return;
  const k = Math.sin(half) / rate;
  turn.x = w.x * k; turn.y = w.y * k; turn.z = w.z * k; turn.w = Math.cos(half);
  multiply(turn, q, q);
  normalize(q);
}

/** A point of the world in the space of a pose. */
export function toLocal(at: Vec3, q: Quat, world: Vec3, out: Vec3): Vec3 {
  const x = world.x - at.x, y = world.y - at.y, z = world.z - at.z;
  const { x: qx, y: qy, z: qz, w } = q;
  // Rotate by the inverse.
  const tx = 2 * (y * qz - z * qy), ty = 2 * (z * qx - x * qz), tz = 2 * (x * qy - y * qx);
  return set(out, x + w * tx + (ty * qz - tz * qy), y + w * ty + (tz * qx - tx * qz), z + w * tz + (tx * qy - ty * qx));
}

/** -PI..PI */
export function wrap(angle: number): number {
  const turns = Math.round(angle / (Math.PI * 2));
  return angle - turns * Math.PI * 2;
}
