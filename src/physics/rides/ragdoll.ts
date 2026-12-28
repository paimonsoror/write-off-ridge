import RAPIER from '@dimforge/rapier3d-compat';
import { RIDER_PARTS } from '../../shared/contract.ts';
import type { DeepWater, Pose, Quat, RiderPart, RoadConditions, Vec3 } from '../../shared/contract.ts';
import { RIDER_BODY } from '../../shared/rider-body.ts';
import { limitTurn } from '../ball-joint.ts';
import { clamp, lerp } from '../math.ts';
import * as T from '../tuning.ts';
import { mix, mixRotation } from '../world.ts';
import { compose, createPose, LINKS, pointOn } from './pose.ts';
import type { Link } from './pose.ts';
import * as R from './tuning.ts';

/** Collision bits next to the course's own (see world.ts). */
const DOLL_BIT = 0b100;
export const MACHINE_BIT = 0b1000;
const ALL = 0xffff;
const HITS_COURSE = (DOLL_BIT << 16) | (ALL & ~DOLL_BIT & ~MACHINE_BIT);
const HITS_EVERYTHING = (DOLL_BIT << 16) | (ALL & ~DOLL_BIT);

/** A thrown rider: eleven limbs on joints that stop where a body's do. */
export class Ragdoll {
  isActive = false;
  /** Interpolated for rendering. */
  readonly parts: Pose[] = createPose();
  /** Speed of the hips, m/s. */
  speed = 0;
  /** Seconds since the throw, and seconds the hips have hardly moved. */
  time = 0;
  stillFor = 0;
  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly handles = new Set<number>();
  private readonly prev: Pose[] = createPose();
  private readonly now: Pose[] = createPose();
  private isClear = false;
  private isDamped = false;
  private friction = R.DOLL_FRICTION;
  private readonly v: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly hips: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly a: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly b: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private world: RAPIER.World | null = null;

  /** The world it lived in is gone. */
  reset(): void {
    this.isActive = this.isClear = this.isDamped = false;
    this.speed = this.time = this.stillFor = 0;
    this.friction = R.DOLL_FRICTION;
    this.bodies.length = this.colliders.length = 0;
    this.world = null;
    this.handles.clear();
  }

  owns(collider: RAPIER.Collider): boolean {
    return this.handles.has(collider.handle);
  }

  /**
   * `pose` is in the frame at `origin`; every limb starts with the velocity a point fixed to a body
   * moving at `velocity`, turning at `spin` about `pivot`, would have there.
   */
  launch(world: RAPIER.World, pose: readonly Pose[], origin: Pose, velocity: Vec3, spin: Vec3, pivot: Vec3, bounce: number): void {
    this.reset();
    this.isActive = true;
    this.world = world;
    pose.forEach(({ position, rotation }, i) => {
      Object.assign(this.now[i]!.position, pointOn(origin, position));
      Object.assign(this.now[i]!.rotation, compose(origin.rotation, rotation));
    });
    this.pullOut(origin.position);
    RIDER_PARTS.forEach((part, i) => {
      const now = this.now[i]!;
      const rx = now.position.x - pivot.x, ry = now.position.y - pivot.y, rz = now.position.z - pivot.z;
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(now.position.x, now.position.y, now.position.z)
          .setRotation(now.rotation)
          .setLinvel(velocity.x + spin.y * rz - spin.z * ry, velocity.y + spin.z * rx - spin.x * rz, velocity.z + spin.x * ry - spin.y * rx)
          .setAngvel(spin)
          .setLinearDamping(R.DOLL_AIR_DRAG)
          .setAngularDamping(R.DOLL_SPIN_DRAG)
          .setSoftCcdPrediction(R.DOLL_LOOKAHEAD)
          .setAdditionalSolverIterations(R.DOLL_ITERATIONS),
      );
      const collider = world.createCollider(
        limbShape(part)
          .setMass(R.LIMB_KG[part])
          .setFriction(R.DOLL_FRICTION)
          .setRestitution(lerp(R.DOLL_BOUNCE[0], R.DOLL_BOUNCE[1], bounce))
          .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
          .setCollisionGroups(HITS_COURSE),
        body,
      );
      this.bodies.push(body);
      this.colliders.push(collider);
      this.handles.add(collider.handle);
      copyPose(now, this.prev[i]!);
      copyPose(now, this.parts[i]!);
    });
    for (const link of LINKS) this.joinUp(world, link);
  }

  /** A machine lying on its side has its rider half in the road: move them all out by the worst of it. */
  private pullOut(middle: Vec3): void {
    const { ray, v: out } = this;
    const dir = ray.dir as Vec3;
    Object.assign(ray.origin, middle);
    let worst = 0;
    for (let i = 0; i < this.now.length; i++) {
      const p = this.now[i]!.position;
      dir.x = p.x - middle.x; dir.y = p.y - middle.y; dir.z = p.z - middle.z;
      const hit = this.world!.castRayAndGetNormal(ray, 1, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
      if (!hit) continue;
      const n = hit.normal;
      const depth = (hit.timeOfImpact - 1) * (dir.x * n.x + dir.y * n.y + dir.z * n.z) + RIDER_BODY[RIDER_PARTS[i]!].radius;
      if (depth <= worst) continue;
      worst = depth;
      out.x = n.x * depth; out.y = n.y * depth; out.z = n.z * depth;
    }
    if (worst === 0) return;
    for (const { position: p } of this.now) {
      p.x += out.x; p.y += out.y; p.z += out.z;
    }
  }

  private joinUp(world: RAPIER.World, link: Link): void {
    const parent = this.bodies[link.parent]!, limb = this.bodies[link.limb]!;
    const plan = R.JOINT_LIMITS[link.kind];
    const tone = R.JOINT_TONE[link.kind];
    if (plan.length === 1) {
      const [min, max] = plan[0];
      const joint = world.createImpulseJoint(RAPIER.JointData.revolute(link.onParent, link.onLimb, { x: 1, y: 0, z: 0 }), parent, limb, true) as RAPIER.RevoluteImpulseJoint;
      joint.setContactsEnabled(false);
      joint.setLimits(min, max);
      joint.configureMotor(R.JOINT_REST[link.kind][0], 0, tone[0], tone[1]);
      return;
    }
    const joint = world.createImpulseJoint(RAPIER.JointData.spherical(link.onParent, link.onLimb), parent, limb, true);
    joint.setContactsEnabled(false);
    // Limits are measured from the middle of the range, where they behave best.
    const mirror = link.side < 0 ? -1 : 1;
    const middle = R.JOINT_MIDDLE[link.kind].map((angle, i) => (i === 0 ? angle : angle * mirror)) as [number, number, number];
    joint.setFrameX1(fromAngles(middle));
    for (const axis of [0, 1, 2] as const) limitTurn(joint, axis, plan[axis][1], tone[0], tone[1]);
  }

  /** All of them at once, whatever they were doing. Nobody who was falling goes on falling. */
  toss(gain: Vec3): void {
    const { v } = this;
    for (const body of this.bodies) {
      body.linvel(v);
      v.x += gain.x; v.y = Math.max(0, v.y) + gain.y; v.z += gain.z;
      body.setLinvel(v, true);
    }
    this.time = this.stillFor = 0;
  }

  /** After a fixed step. `isTouching` tells whether a point is still within reach of the machine. */
  update(dt: number, conditions: RoadConditions | null, isNearMachine: (point: Vec3, reach: number) => boolean): void {
    if (!this.isActive) return;
    this.time += dt;
    const { bodies, v, w, hips } = this;
    bodies[0]!.linvel(hips);
    this.speed = Math.hypot(hips.x, hips.y, hips.z);
    this.stillFor = this.speed < R.DOLL_STILL_SPEED ? this.stillFor + dt : 0;
    let isNear = false;
    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i]!;
      const now = this.now[i]!;
      copyPose(now, this.prev[i]!);
      body.translation(now.position);
      body.rotation(now.rotation);
      if (body.isSleeping()) continue;
      // No limb may whip round faster than a body can take, whatever hit it.
      body.linvel(v);
      body.angvel(w);
      const lead = Math.hypot(v.x - hips.x, v.y - hips.y, v.z - hips.z);
      if (lead > R.DOLL_MAX_LEAD) {
        const k = R.DOLL_MAX_LEAD / lead;
        v.x = hips.x + (v.x - hips.x) * k; v.y = hips.y + (v.y - hips.y) * k; v.z = hips.z + (v.z - hips.z) * k;
        body.setLinvel(v, true);
      }
      const spin = Math.hypot(w.x, w.y, w.z);
      if (spin > R.DOLL_MAX_SPIN) {
        const k = R.DOLL_MAX_SPIN / spin;
        w.x *= k; w.y *= k; w.z *= k;
        body.setAngvel(w, true);
      }
      if (!this.isClear) isNear ||= isNearMachine(now.position, RIDER_BODY[RIDER_PARTS[i]!].radius + 0.05);
    }
    if (!this.isClear && !isNear && this.time > R.DOLL_CLEAR_SECONDS) {
      this.isClear = true;
      for (const collider of this.colliders) collider.setCollisionGroups(HITS_EVERYTHING);
    }
    if (conditions) this.slideOn(conditions);
    if (conditions?.push) this.blow(dt, conditions.push);
    if (conditions?.water) this.swim(dt, conditions.water);
    this.stopAtWalls();
    this.rejoin();
    this.settle();
  }

  /** In coarse steps, so it doesn't touch every collider every time. */
  private slideOn(conditions: RoadConditions): void {
    const friction = (R.DOLL_FRICTION * Math.ceil(conditions.gripAt('asphalt', this.now[0]!.position, 0) * 10)) / 10;
    if (friction === this.friction) return;
    this.friction = friction;
    for (const collider of this.colliders) collider.setFriction(friction);
  }

  private blow(dt: number, push: Vec3): void {
    const { bodies, v } = this;
    if (bodies[0]!.isSleeping()) return;
    for (const body of bodies) {
      body.linvel(v);
      v.x += push.x * dt; v.y += push.y * dt; v.z += push.z * dt;
      body.setLinvel(v, true);
    }
  }

  /** Bobs along with whatever is under water. */
  private swim(dt: number, water: DeepWater): void {
    const { bodies, now, v, w: current } = this;
    const at = now[0]!.position;
    const level = water.surfaceAt(at);
    if (level < at.y - R.SWIM_REACH) return;
    water.currentAt(at, current);
    for (let i = 0; i < bodies.length; i++) {
      const wet = clamp((level - now[i]!.position.y) / R.SWIM_DEPTH, 0, 1);
      if (wet === 0) continue;
      const body = bodies[i]!;
      const along = Math.min(1, (dt * wet) / R.SWIM_SECONDS);
      body.linvel(v);
      v.x += (current.x - v.x) * along;
      v.y += dt * wet * (T.GRAVITY * R.SWIM_LIFT + (current.y - v.y) * R.SWIM_DAMPING);
      v.z += (current.z - v.z) * along;
      body.setLinvel(v, true);
    }
  }

  /** The hips never end a step on the far side of something solid. */
  private stopAtWalls(): void {
    const from = this.prev[0]!.position, to = this.now[0]!.position;
    const { ray, v } = this;
    const dir = ray.dir as Vec3;
    dir.x = to.x - from.x; dir.y = to.y - from.y; dir.z = to.z - from.z;
    if (dir.x * dir.x + dir.y * dir.y + dir.z * dir.z < 1e-4) return;
    Object.assign(ray.origin, from);
    const hit = this.world!.castRayAndGetNormal(ray, 1, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
    // From below, the road must let it back up.
    if (!hit || hit.timeOfImpact <= 0 || hit.normal.y < -0.3) return;
    const { normal: n, timeOfImpact: t } = hit;
    const clear = RIDER_BODY.pelvis.radius * 0.8;
    to.x = from.x + dir.x * t + n.x * clear; to.y = from.y + dir.y * t + n.y * clear; to.z = from.z + dir.z * t + n.z * clear;
    const body = this.bodies[0]!;
    body.setTranslation(to, true);
    body.linvel(v);
    const into = Math.min(0, v.x * n.x + v.y * n.y + v.z * n.z);
    v.x -= n.x * into; v.y -= n.y * into; v.z -= n.z * into;
    body.setLinvel(v, true);
  }

  /** Puts back any limb that got caught on the wrong side of something. */
  private rejoin(): void {
    const { a, b, v } = this;
    for (const { parent, limb, onParent, onLimb } of LINKS) {
      const at = this.now[limb]!;
      place(this.now[parent]!, onParent, a);
      place(at, onLimb, b);
      const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z;
      if (x * x + y * y + z * z < R.DOLL_MAX_GAP * R.DOLL_MAX_GAP) continue;
      at.position.x += x; at.position.y += y; at.position.z += z;
      const body = this.bodies[limb]!;
      body.setTranslation(at.position, true);
      body.setLinvel(this.bodies[parent]!.linvel(v), true);
    }
  }

  /** Slow bodies lose their last speed quickly, so nobody creeps down the hill for ever. */
  private settle(): void {
    const isSlow = this.speed < R.DOLL_REST_SPEED;
    if (isSlow === this.isDamped) return;
    this.isDamped = isSlow;
    for (const body of this.bodies) {
      body.setLinearDamping(isSlow ? R.DOLL_REST_DAMPING : R.DOLL_AIR_DRAG);
      body.setAngularDamping(isSlow ? R.DOLL_REST_DAMPING : R.DOLL_SPIN_DRAG);
    }
  }

  publish(alpha: number): void {
    if (!this.isActive) return;
    for (let i = 0; i < this.parts.length; i++) {
      const a = this.prev[i]!, b = this.now[i]!, out = this.parts[i]!;
      mix(a.position, b.position, alpha, out.position);
      mixRotation(a.rotation, b.rotation, alpha, out.rotation);
    }
  }

  /** Test helper: the widest gap in any joint, m. */
  gap(): number {
    const { a, b } = this;
    let worst = 0;
    for (const { parent, limb, onParent, onLimb } of LINKS) {
      place(this.now[parent]!, onParent, a);
      place(this.now[limb]!, onLimb, b);
      worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
    }
    return worst;
  }
}

/** `pointOn` without making anything: this runs every step. */
function place({ position: p, rotation: q }: Pose, v: Vec3, out: Vec3): void {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  out.x = p.x + v.x + q.w * tx + q.y * tz - q.z * ty;
  out.y = p.y + v.y + q.w * ty + q.z * tx - q.x * tz;
  out.z = p.z + v.z + q.w * tz + q.x * ty - q.y * tx;
}

function limbShape(part: RiderPart): RAPIER.ColliderDesc {
  const { length, radius } = RIDER_BODY[part];
  // Boxes with soft edges: a round trunk would roll down the hill for ever.
  if (part === 'pelvis') return RAPIER.ColliderDesc.roundCuboid(0.09, 0.04, 0.05, 0.06);
  if (part === 'torso') return RAPIER.ColliderDesc.roundCuboid(0.11, length / 2 - 0.07, 0.05, 0.07);
  return RAPIER.ColliderDesc.capsule(Math.max(0.005, length / 2 - radius), radius);
}

/** Turns about X, then Y, then Z. */
function fromAngles([x, y, z]: readonly [number, number, number]): Quat {
  const about = (axis: 'x' | 'y' | 'z', angle: number): Quat => ({ x: 0, y: 0, z: 0, w: Math.cos(angle / 2), [axis]: Math.sin(angle / 2) });
  return compose(about('z', z), compose(about('y', y), about('x', x)));
}

function copyPose(from: Pose, to: Pose): void {
  Object.assign(to.position, from.position);
  Object.assign(to.rotation, from.rotation);
}
