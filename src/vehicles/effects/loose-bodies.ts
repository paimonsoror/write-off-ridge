import * as THREE from 'three';

/** A thrown panel, wheel or scrap: ballistic, bounces on a plane, then lies where it stopped. */
export class LooseBody {
  active = false;
  isWheel = false;
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  readonly half = new THREE.Vector3(0.05, 0.02, 0.05);
  /** Share of its falling speed that it comes back up with. */
  bounce = 0.32;
  readonly planePoint = new THREE.Vector3();
  readonly planeNormal = new THREE.Vector3(0, 1, 0);
  /** At rest on the road for good: no more stepping. */
  isAsleep = false;
  age = 0;
  private stillFor = 0;
  /** Set on hard ground contact this step, for sparks and dust. */
  hit = 0;

  launch(): void {
    this.active = true;
    this.isAsleep = false;
    this.stillFor = this.age = 0;
  }

  /** Half a second on the ground without moving is as good as parked. */
  rest(dt: number): void {
    const isStill = this.velocity.lengthSq() < 0.03 && this.spin.lengthSq() < 0.09;
    this.stillFor = isStill ? this.stillFor + dt : 0;
    if (this.stillFor > 0.5) this.isAsleep = true;
  }
}

const axis = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
const turn = new THREE.Quaternion();
const tmp = new THREE.Vector3();
const slide = new THREE.Vector3();

const GRAVITY = 9.81;

/** Sliding friction on `slide`, enough to hold a panel on the hill. */
function drag(grip: number, dt: number): void {
  const v = slide.length();
  slide.multiplyScalar(v > 1e-5 ? Math.max(0, 1 - (grip * GRAVITY * dt) / v) : 0);
}

export function stepLooseBody(b: LooseBody, dt: number): void {
  b.hit = 0;
  b.age += dt;
  b.velocity.y -= GRAVITY * dt;
  b.velocity.multiplyScalar(1 - Math.min(0.9, (b.isWheel ? 0.03 : 0.22) * dt));
  b.position.addScaledVector(b.velocity, dt);
  const w = b.spin.length();
  if (w > 1e-4) {
    turn.setFromAxisAngle(tmp.copy(b.spin).multiplyScalar(1 / w), w * dt);
    b.rotation.premultiply(turn).normalize();
  }

  const n = b.planeNormal;
  axis[0].set(1, 0, 0).applyQuaternion(b.rotation);
  axis[1].set(0, 1, 0).applyQuaternion(b.rotation);
  axis[2].set(0, 0, 1).applyQuaternion(b.rotation);
  const ax = axis[0].dot(n);
  const ay = axis[1].dot(n);
  const az = axis[2].dot(n);
  const reach = b.isWheel
    ? b.half.y * Math.sqrt(Math.max(0, 1 - ax * ax)) + b.half.x * Math.abs(ax)
    : Math.abs(ax) * b.half.x + Math.abs(ay) * b.half.y + Math.abs(az) * b.half.z;
  const gap = tmp.subVectors(b.position, b.planePoint).dot(n) - reach;
  if (gap >= 0) return;

  b.position.addScaledVector(n, -gap);
  const vn = b.velocity.dot(n);
  slide.copy(b.velocity).addScaledVector(n, -vn);
  const bounce = vn < -0.9 ? (b.isWheel ? 0.55 : b.bounce) : 0;
  if (vn < -1.5) b.hit = Math.min(1, -vn / 8);
  const v = slide.length();

  if (b.isWheel) {
    // A free wheel runs a long way, but not for ever.
    drag(v > 1.6 ? 0.02 + 0.03 * Math.max(0, b.age - 5) : 0.6, dt);
    if (vn < 0) b.velocity.copy(slide).addScaledVector(n, -vn * bounce);
    if (v > 1.6) {
      // Roll: axle stays level and square to the direction of travel.
      tmp.crossVectors(n, slide).normalize();
      if (tmp.dot(axis[0]) < 0) tmp.negate();
      turn.setFromUnitVectors(axis[0], tmp);
      turn.slerp(IDENTITY, Math.max(0, 1 - dt * 7));
      b.rotation.premultiply(turn).normalize();
      b.spin.crossVectors(n, slide).multiplyScalar(1 / b.half.y);
    } else {
      // Out of puff: topple on to its side.
      settle(b, axis[0], ax, n, dt * 3);
      b.spin.multiplyScalar(1 - Math.min(1, dt * 3));
      b.velocity.multiplyScalar(1 - Math.min(1, dt * 2.5));
    }
    b.rest(dt);
    return;
  }

  const grip = Math.min(0.9, 2.6 * dt + (vn < -0.9 ? 0.12 : 0));
  slide.multiplyScalar(1 - grip);
  drag(0.42, dt);
  if (vn < 0) b.velocity.copy(slide).addScaledVector(n, -vn * bounce);
  if (vn < -0.9 && v > 1) {
    // The leading edge digs in and the panel cartwheels.
    tmp.crossVectors(n, slide);
    b.spin.multiplyScalar(0.55).addScaledVector(tmp, 0.55);
    if (b.spin.lengthSq() > 200) b.spin.setLength(14);
  } else {
    const [thin, along] = b.half.x < b.half.y && b.half.x < b.half.z ? [axis[0], ax] : b.half.y <= b.half.z ? [axis[1], ay] : [axis[2], az];
    settle(b, thin, along, n, dt * 5);
    b.spin.multiplyScalar(1 - Math.min(1, dt * 7));
    if (v < 0.25) b.velocity.multiplyScalar(0.8);
  }
  b.rest(dt);
}

const IDENTITY = new THREE.Quaternion();
const goal = new THREE.Vector3();

/** Ease a body axis toward the ground normal, whichever way up is nearer. */
function settle(b: LooseBody, thin: THREE.Vector3, along: number, n: THREE.Vector3, rate: number): void {
  goal.copy(n);
  if (along < 0) goal.negate();
  turn.setFromUnitVectors(thin, goal);
  turn.slerp(IDENTITY, Math.max(0, 1 - rate));
  b.rotation.premultiply(turn).normalize();
}
