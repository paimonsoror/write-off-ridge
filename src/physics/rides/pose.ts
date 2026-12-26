import { RIDER_PARTS } from '../../shared/contract.ts';
import type { Pose, Quat, RideModelId, RiderPart, Vec3 } from '../../shared/contract.ts';
import { RIDE_CATALOG } from '../../shared/ride-catalog.ts';
import { JOINTS, RIDER_BODY } from '../../shared/rider-body.ts';
import { clamp } from '../math.ts';

type V3 = readonly [x: number, y: number, z: number];

/** Where the rider sits, measured with the machine standing at stock ride height on ground at y = 0. */
interface Seat {
  hips: readonly [y: number, z: number];
  /** Forward lean of the back, radians. */
  lean: number;
  grip: V3;
  /** Balls of the feet, left then right. */
  feet: readonly [V3, V3];
  /** Where knees and elbows point: how far out to the side, and up. */
  knees: readonly [number, number];
  elbows: readonly [number, number];
}

const both = (x: number, y: number, z: number): readonly [V3, V3] => [[-x, y, z], [x, y, z]];

/** The same places as the models use (src/vehicles/rides/machines), so nobody jumps when they come off. */
const SEATS: Readonly<Record<RideModelId, Seat>> = {
  sport_bike: { hips: [0.905, 0.25], lean: 0.82, grip: [0.27, 0.875, -0.4], feet: both(0.185, 0.378, 0.29), knees: [0.42, 0.1], elbows: [0.75, -0.35] },
  dirt_bike: { hips: [1.2, 0.2], lean: 0.5, grip: [0.33, 1.235, -0.33], feet: both(0.15, 0.44, 0.17), knees: [0.3, 0.12], elbows: [1.1, 0.35] },
  quad: { hips: [1.0, 0.24], lean: 0.26, grip: [0.33, 1.09, -0.23], feet: both(0.29, 0.405, -0.05), knees: [0.62, 0.3], elbows: [0.95, -0.2] },
  moped: { hips: [0.895, 0.24], lean: 0.06, grip: [0.27, 0.985, -0.29], feet: both(0.12, 0.312, -0.17), knees: [0.2, 0.4], elbows: [0.6, -0.6] },
  kick_scooter: { hips: [1.085, 0.13], lean: 0.12, grip: [0.2, 1.0, -0.35], feet: [[-0.03, 0.18, -0.16], [0.03, 0.18, 0.13]], knees: [0.32, 0.1], elbows: [0.7, -0.5] },
  tricycle: { hips: [0.965, 0.25], lean: 0.1, grip: [0.27, 1.06, -0.13], feet: [[-0.135, 0.335, 0.06], [0.135, 0.335, -0.22]], knees: [0.22, 0.35], elbows: [0.75, -0.5] },
};

export const PART = Object.fromEntries(RIDER_PARTS.map((part, i) => [part, i])) as Readonly<Record<RiderPart, number>>;

/** A joint shared by two limbs, from the centre of each. */
export interface Link {
  kind: 'waist' | 'neck' | 'shoulder' | 'elbow' | 'hip' | 'knee';
  /** -1 left, +1 right, 0 in the middle. */
  side: number;
  parent: number;
  limb: number;
  onParent: Vec3;
  onLimb: Vec3;
}

function link(kind: Link['kind'], parent: RiderPart, limb: RiderPart, side = 0): Link {
  const [x, y, z] = JOINTS[kind];
  const from = (part: RiderPart): Vec3 => {
    const c = RIDER_BODY[part].center;
    return { x: x * side - c[0], y: y - c[1], z: z - c[2] };
  };
  return { kind, side, parent: PART[parent], limb: PART[limb], onParent: from(parent), onLimb: from(limb) };
}

/** Parents first. */
export const LINKS: readonly Link[] = [
  link('waist', 'pelvis', 'torso'),
  link('neck', 'torso', 'head'),
  link('shoulder', 'torso', 'upper_arm_l', -1),
  link('shoulder', 'torso', 'upper_arm_r', 1),
  link('elbow', 'upper_arm_l', 'forearm_l', -1),
  link('elbow', 'upper_arm_r', 'forearm_r', 1),
  link('hip', 'pelvis', 'thigh_l', -1),
  link('hip', 'pelvis', 'thigh_r', 1),
  link('knee', 'thigh_l', 'shin_l', -1),
  link('knee', 'thigh_r', 'shin_r', 1),
];

export const createPose = (): Pose[] => RIDER_PARTS.map(() => ({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }));

/** From the grip up to the wrist and from the ball of the foot up and back to the ankle, m. */
const WRIST = { up: 0.08, back: 0.02 };
const ANKLE = { up: 0.1, back: 0.1 };

/** The rider on the machine, in chassis space. */
export function seatedPose(modelId: RideModelId): Pose[] {
  const { halfExtents, stock } = RIDE_CATALOG[modelId];
  const { hips, lean, grip, feet, knees, elbows } = SEATS[modelId];
  const lift = halfExtents.y + stock.rideHeight;
  const pose = createPose();
  Object.assign(pose[PART.pelvis]!.position, { x: 0, y: hips[0] - lift, z: hips[1] });
  aboutX(-lean * 0.45, pose[PART.pelvis]!.rotation);
  aboutX(-lean, pose[PART.torso]!.rotation);
  aboutX(-lean * 0.1, pose[PART.head]!.rotation);
  hangFrom(pose, LINKS[0]!);
  hangFrom(pose, LINKS[1]!);
  for (const side of [-1, 1] as const) {
    const [arm, thigh] = side < 0 ? [2, 6] : [3, 7];
    const foot = feet[side < 0 ? 0 : 1];
    const wrist = { x: grip[0] * side, y: grip[1] - lift + WRIST.up, z: grip[2] + WRIST.back };
    const ankle = { x: foot[0], y: foot[1] - lift + ANKLE.up, z: foot[2] + ANKLE.back };
    bend(pose, LINKS[arm]!, LINKS[arm + 2]!, wrist, { x: side * elbows[0], y: elbows[1], z: 1 }, 1);
    bend(pose, LINKS[thigh]!, LINKS[thigh + 2]!, ankle, { x: side * knees[0], y: knees[1], z: -1 }, -1);
  }
  return pose;
}

/** Puts a limb where its joint is, given its rotation. */
function hangFrom(pose: Pose[], { parent, limb, onParent, onLimb }: Link): void {
  const to = pose[limb]!;
  const joint = pointOn(pose[parent]!, onParent);
  const back = rotate(to.rotation, onLimb);
  Object.assign(to.position, { x: joint.x - back.x, y: joint.y - back.y, z: joint.z - back.z });
}

/**
 * Bends an arm or leg so its wrist or ankle meets `target`. `pole` is where the middle joint points;
 * `hinge` is +1 where that is the back of the joint (elbows), -1 where it is the front (knees).
 */
function bend(pose: Pose[], upper: Link, lower: Link, target: Vec3, pole: Vec3, hinge: 1 | -1): void {
  const root = pointOn(pose[upper.parent]!, upper.onParent);
  const a = upper.onLimb.y - lower.onParent.y;
  const b = hinge > 0 ? JOINTS.elbow[1] - JOINTS.wrist[1] : JOINTS.knee[1] - JOINTS.ankle[1];
  const line = { x: target.x - root.x, y: target.y - root.y, z: target.z - root.z };
  const d = clamp(normalize(line), Math.abs(a - b) + 0.05, (a + b) * 0.995);
  const along = (a * a + d * d - b * b) / (2 * d);
  const off = Math.sqrt(Math.max(0, a * a - along * along));
  const dot = pole.x * line.x + pole.y * line.y + pole.z * line.z;
  const out = { x: pole.x - line.x * dot, y: pole.y - line.y * dot, z: pole.z - line.z * dot };
  normalize(out);
  const mid = { x: line.x * along + out.x * off, y: line.y * along + out.y * off, z: line.z * along + out.z * off };
  const back = { x: out.x * hinge, y: out.y * hinge, z: out.z * hinge };
  facing({ x: -mid.x, y: -mid.y, z: -mid.z }, back, pose[upper.limb]!.rotation);
  facing({ x: mid.x - line.x * d, y: mid.y - line.y * d, z: mid.z - line.z * d }, back, pose[lower.limb]!.rotation);
  hangFrom(pose, upper);
  hangFrom(pose, lower);
}

/** Turn with local +Y along `top` and +Z as near `back` as that allows. */
function facing(top: Vec3, back: Vec3, out: Quat): void {
  const y = { ...top };
  normalize(y);
  const dot = back.x * y.x + back.y * y.y + back.z * y.z;
  const z = { x: back.x - y.x * dot, y: back.y - y.y * dot, z: back.z - y.z * dot };
  normalize(z);
  // Turn +Y on to `top` the short way, then spin about it until +Z is right.
  const w = Math.sqrt(Math.max(0, (1 + y.y) / 2));
  const q = w > 1e-3 ? { x: y.z / (2 * w), y: 0, z: -y.x / (2 * w), w } : { x: 1, y: 0, z: 0, w: 0 };
  const from = rotate(q, { x: 0, y: 0, z: 1 });
  const cos = from.x * z.x + from.y * z.y + from.z * z.z;
  const sin = y.x * (from.y * z.z - from.z * z.y) + y.y * (from.z * z.x - from.x * z.z) + y.z * (from.x * z.y - from.y * z.x);
  const half = Math.atan2(sin, cos) / 2;
  Object.assign(out, compose({ x: y.x * Math.sin(half), y: y.y * Math.sin(half), z: y.z * Math.sin(half), w: Math.cos(half) }, q));
}

function normalize(v: Vec3): number {
  const length = Math.hypot(v.x, v.y, v.z) || 1e-9;
  v.x /= length; v.y /= length; v.z /= length;
  return length;
}

function aboutX(angle: number, out: Quat): void {
  Object.assign(out, { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) });
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx,
  };
}

/** World place of a point fixed to something at `pose`. */
export function pointOn({ position: p, rotation }: Pose, v: Vec3): Vec3 {
  const r = rotate(rotation, v);
  return { x: p.x + r.x, y: p.y + r.y, z: p.z + r.z };
}

/** The turn `b`, seen from a frame that is itself turned by `a`. */
export function compose(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
