import * as THREE from 'three';
import type { DamageState, VehicleState } from '../../../shared/contract.ts';
import type { V3 } from '../../mesh/geo.ts';
import { LooseBody, stepLooseBody } from '../../effects/loose-bodies.ts';
import type { Machine } from '../machines/machine.ts';
import type { Palette } from '../skin.ts';
import { Face } from './face.ts';
import { Noodles } from './noodles.ts';
import type { RiderModel } from './rider-kit.ts';
import { THUMB } from './rider-kit.ts';
import { BALL, BONE, facing, FIST, JOINTS, POSED, reach, RiderPose, RIDER_BODY, TAIL_LINKS } from './skeleton.ts';
import { RIDER_PARTS } from '../../../shared/contract.ts';

/** What the machine tells the rider each frame. */
export interface RideFrame {
  dt: number;
  state: VehicleState;
  damage: DamageState;
  root: THREE.Object3D;
  /** Chassis-space matrix of a machine bone. */
  bone(name: string): THREE.Matrix4;
  groundPoint: THREE.Vector3;
  groundNormal: THREE.Vector3;
  /** First frame since the machine was new: anything already lost is simply not there. */
  isFresh: boolean;
  isInside: boolean;
}

const vec = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const v4 = new THREE.Vector3();
const target = new THREE.Vector3();
const pole = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const toRoot = new THREE.Matrix4();
const down = new THREE.Vector3();
const wind = new THREE.Vector3();
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
/** Seen from the saddle, a barrel chest and a shoulder hide half the road: hold them in. */
const HELD_IN = new THREE.Matrix4().makeScale(1, 1, 0.4).setPosition(0, 0, 0.09);
const SHRUNK = [-1, 1].map((side) => {
  const [x, y, z] = JOINTS.elbow;
  return new THREE.Matrix4().makeTranslation(x * side, y, z).scale(new THREE.Vector3(0.7, 0.45, 0.7)).multiply(new THREE.Matrix4().makeTranslation(-x * side, -y, -z));
});
/** And a tray carried at eye level belongs behind the eye. */
const ASIDE = new THREE.Matrix4().makeTranslation(-0.05, 0, 0.22);
const UP = new THREE.Vector3(0, 1, 0);
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

const WRIST = vec(JOINTS.wrist);
const GRIP_FROM_WRIST = vec(FIST).sub(WRIST);
const BALL_FROM_ANKLE = vec(BALL).sub(vec(JOINTS.ankle));
const EYE = new THREE.Vector3(0, 1.635, -0.13);
const thumbBase = vec(THUMB.base);
const thumbWrapped = vec(THUMB.tip).sub(thumbBase).normalize();
const thumbUp = new THREE.Quaternion().setFromUnitVectors(thumbWrapped, new THREE.Vector3(0.12, 0.05, -1).normalize());
const LIMB_HALF = RIDER_PARTS.map((p) => RIDER_BODY[p].length / 2);
const LIMB_RADIUS = RIDER_PARTS.map((p) => RIDER_BODY[p].radius);

/** Seconds a thrown rider takes to leave the pose they were riding in. */
const LETTING_GO = 0.14;
const HEAD = BONE.head;
const STILL_FOR = 0.6;

/** Poses the rider: riding, flying, and sitting up afterwards to say that all is well. */
export class RiderDriver {
  /** Rider's eye in chassis space, moving a little with the head. */
  readonly eye = new THREE.Vector3();
  isThrown = false;
  private readonly machine: Machine;
  private readonly model: RiderModel;
  private readonly palette: Palette;
  private readonly pose = new RiderPose();
  private readonly face: Face;
  private readonly noodles = new Noodles();
  /** Whoever is watching, in world space. */
  private readonly watcher = new THREE.Vector3();
  /** Acceleration of what the head is on, in the pose's space, and the head's own speed once it is flying. */
  private readonly shake = new THREE.Vector3();
  private readonly headAt = new THREE.Vector3();
  private readonly headSpeed = new THREE.Vector3();
  /** Heads are soft: how much taller than usual this one is, and how far it nods. */
  private squash = 0;
  private squashSpeed = 0;
  private nod = 0;
  private nodSpeed = 0;
  /** Ragdoll and sitting poses, in world space. */
  private readonly ragdoll = new RiderPose();
  private readonly sitting = new RiderPose();
  private readonly offsetAt = new THREE.Vector3();
  private readonly offsets = Array.from({ length: POSED }, () => new THREE.Quaternion());
  private letGo = 0;
  private stillFor = 0;
  private upFor = -1;
  private readonly restedAt = new THREE.Vector3();
  private readonly lastPelvis = new THREE.Vector3();
  private readonly flight = new THREE.Vector3();
  private readonly course = new THREE.Vector3(0, 0, -1);
  /** The last second or so of sliding: how far, and how far down. It gives away the slope. */
  private readonly slide = new THREE.Vector3();
  private readonly ground = new THREE.Vector3(0, 1, 0);
  private lastLow = 0;
  private readonly lastVelocity = new THREE.Vector3();
  private readonly nominalEye: THREE.Vector3;
  /** Where the head is when nothing is happening; the camera moves with the head from there. */
  private readonly headHome = new THREE.Vector3();
  private time = 0;
  private corner = 0;
  private tuck = 0;
  private stand = 0;
  private panic = 0;
  private bob = 0;
  private bobSpeed = 0;
  private flop = 0;
  private flopSpeed = 0;
  private sway = 0;
  private swaySpeed = 0;
  private wreckedFor = 0;
  private hasVelocity = false;
  private readonly bodies: LooseBody[] = [];
  private readonly isDropped: boolean[] = [];
  private readonly tailTurns = Array.from({ length: TAIL_LINKS }, () => new THREE.Vector3(0, -1, 0));
  private leaked = 0;

  constructor(machine: Machine, model: RiderModel, palette: Palette) {
    this.machine = machine;
    this.model = model;
    this.palette = palette;
    this.face = new Face(model.eyes);
    this.nominalEye = vec(machine.eye.at);
    this.eye.copy(this.nominalEye);
    for (const p of model.props) {
      const b = new LooseBody();
      b.half.set(...p.half);
      this.bodies.push(b);
      this.isDropped.push(false);
    }
  }

  /** Tells the rider where the camera is. They look back. */
  watch(from: THREE.Matrix4): void {
    this.watcher.setFromMatrixPosition(from);
    this.face.sight.hasCamera = true;
  }

  /** A knock through the frame: the body flops, and paperwork gets out. */
  jolt(severity: number, push: THREE.Vector3): void {
    this.flopSpeed += (push.z > 0 ? 1 : -0.4) * severity * 7;
    this.swaySpeed += clamp(push.x, -1, 1) * severity * 5;
    this.bobSpeed -= severity * 1.6;
    this.panic = Math.min(1, this.panic + severity * 0.9);
    if (!this.isThrown) this.face.jolt(severity);
    if (severity > 0.35) this.leaked = Math.min(2, this.leaked + 1);
  }

  reset(): void {
    this.isThrown = this.hasVelocity = false;
    this.letGo = this.stillFor = this.corner = this.tuck = this.stand = this.panic = this.bob = this.bobSpeed = 0;
    this.flop = this.flopSpeed = this.sway = this.swaySpeed = this.wreckedFor = this.leaked = this.time = 0;
    this.squash = this.squashSpeed = this.nod = this.nodSpeed = 0;
    this.shake.set(0, 0, 0);
    // No wind left over from the last ride to blow a cape about.
    this.lastVelocity.set(0, 0, 0);
    this.flight.set(0, 0, 0);
    this.face.rest();
    this.upFor = -1;
    this.isDropped.fill(false);
    for (const b of this.bodies) b.active = false;
    for (const t of this.tailTurns) t.set(0, -1, 0);
    this.eye.copy(this.nominalEye);
  }

  /** Sitting still in the garage. */
  settle(root: THREE.Object3D, bone: (name: string) => THREE.Matrix4): void {
    this.face.sight.isParked = true;
    this.face.rest();
    this.ride(bone, root, 0, false);
    this.hang(1, root, false);
    this.write(root, false, false);
  }

  /** Still in the garage, but nobody sits that still. */
  idle(dt: number, root: THREE.Object3D, bone: (name: string) => THREE.Matrix4): void {
    this.time += dt;
    this.ride(bone, root, dt, false);
    this.hang(dt, root, false);
    this.write(root, false, false);
  }

  update(f: RideFrame): void {
    const { dt, state, root } = f;
    this.time += dt;
    this.face.sight.isParked = false;
    this.sense(f);
    const parts = state.rider?.parts;
    const isThrown = (state.rider?.isThrown ?? false) && parts !== undefined && parts.length >= RIDER_PARTS.length;
    if (!isThrown) {
      if (this.isThrown) this.reset();
      this.ride(f.bone, root, dt, f.isInside);
    } else {
      this.readRagdoll(state);
      if (!this.isThrown) this.leave(f);
      this.isThrown = true;
      this.fall(f);
    }
    this.hang(dt, root, isThrown);
    this.carry(f, isThrown);
    this.write(root, isThrown, f.isInside);
  }

  // ------------------------------------------------------------------ riding

  /** Turn the machine's motion into what a body on top of it feels. */
  private sense({ dt, state, damage, root }: RideFrame): void {
    const { machine } = this;
    const speed = Math.abs(state.forwardSpeed);
    v1.copy(state.linearVelocity as THREE.Vector3);
    if (Math.hypot(v1.x, v1.z) > 3 && !this.isThrown) this.course.set(v1.x, 0, v1.z).normalize();
    v2.subVectors(v1, this.lastVelocity).divideScalar(Math.max(dt, 1e-3));
    this.lastVelocity.copy(v1);
    if (!this.hasVelocity) v2.set(0, 0, 0);
    this.hasVelocity = true;
    v2.applyQuaternion(q1.copy(root.quaternion).invert());
    const push = clamp(v2.x, -45, 45);
    const rise = clamp(v2.y, -60, 60);
    const thrust = clamp(-v2.z, -45, 45);
    this.shake.set(push, rise, -thrust);

    v3.set(1, 0, 0).applyQuaternion(root.quaternion);
    const isWide = machine.spec.wheelCount > 2;
    const corner = isWide ? clamp((-state.angularVelocity.y * speed) / 9, -1, 1) : state.isAirborne ? 0 : clamp(-v3.y * 1.5, -1, 1);
    this.corner = lerp(this.corner, corner, ease(7, dt));
    const top = machine.spec.topSpeedKmh / 3.6;
    this.tuck = lerp(this.tuck, state.isAirborne ? 0 : smoothstep(speed / top, 0.35, 0.8) * (1 - Math.abs(this.corner) * 0.5) * (1 - state.brake), ease(3.5, dt));
    this.stand = lerp(this.stand, state.isAirborne ? machine.seat.stands : 0, ease(state.isAirborne ? 7 : 5, dt));

    const spin = Math.hypot(state.angularVelocity.x, state.angularVelocity.z);
    let slip = 0;
    for (const w of state.wheels) if (w.isGrounded) slip = Math.max(slip, w.slip);
    const alarm = clamp(Math.max((spin - 2.2) / 3, slip - 0.9, state.isUpsideDown ? 1 : 0, state.airTimeSeconds > 1.6 ? 0.45 : 0, damage.totaledPercent > 85 ? 0.3 : 0), 0, 1);
    this.panic = lerp(this.panic, alarm, ease(alarm > this.panic ? 9 : 1.6, dt));

    // Legs are the best suspension on board.
    const h = Math.min(dt, 1 / 60);
    this.bobSpeed += (-rise * 0.55 - this.bob * 130 - this.bobSpeed * 13) * h;
    this.bob = clamp(this.bob + this.bobSpeed * h, -0.17, 0.13);
    this.flopSpeed += (-thrust * 0.5 - this.flop * 70 - this.flopSpeed * 9) * h;
    this.flop = clamp(this.flop + this.flopSpeed * h, -0.45, 0.75);
    this.swaySpeed += (-push * 0.3 - this.sway * 60 - this.swaySpeed * 8) * h;
    this.sway = clamp(this.sway + this.swaySpeed * h, -0.4, 0.4);
    this.wreckedFor = damage.isWrecked && speed < 1.2 ? this.wreckedFor + dt : 0;
    this.nodSpeed += (thrust * 1.1 - rise * 0.5 - this.nod * 110 - this.nodSpeed * 5) * h;
    this.nod = clamp(this.nod + this.nodSpeed * h, -0.3, 0.3);

    const { sight } = this.face;
    sight.falling = -v1.y;
    sight.airTime = state.isAirborne ? state.airTimeSeconds : 0;
    sight.panic = this.panic;
    sight.speed = v1.length();
    sight.isThrown = false;
    sight.satFor = -1;
    if (sight.speed > 0.5) sight.heading.copy(v1).divideScalar(sight.speed).applyQuaternion(q1);
  }

  /** A soft head on a stiff body: it flattens when shoved up, and springs back. */
  private squeeze(dt: number): void {
    const h = Math.min(dt, 1 / 60);
    v1.copy(this.shake).applyQuaternion(q1.copy(this.pose.turns[HEAD]!).invert());
    this.squashSpeed += (-v1.y * 0.95 - this.squash * 420 - this.squashSpeed * 8) * h;
    this.squash = clamp(this.squash + this.squashSpeed * h, -0.26, 0.2);
    this.pose.stretch[HEAD] = 1 + this.squash;
  }

  private ride(bone: (name: string) => THREE.Matrix4, root: THREE.Object3D, dt: number, isInside: boolean): void {
    const { pose, machine, time, corner, tuck, stand, panic, face } = this;
    const { seat } = machine;
    const isWide = machine.spec.wheelCount > 2;
    const flail = smoothstep(panic, 0.5, 0.95);
    const breath = Math.sin(time * 2.1) * 0.003;

    pose.stretch.fill(1);
    pose.pelvis.set(...seat.hips);
    pose.pelvis.x += corner * seat.hang + this.sway * 0.08;
    pose.pelvis.y += seat.tuckShift[1] * tuck + seat.standShift[1] * stand + breath + (this.bob > 0 ? this.bob : this.bob * (0.35 + 0.65 * stand)) + flail * 0.05 - Math.abs(corner * seat.hang) * 0.25;
    pose.pelvis.z += seat.tuckShift[2] * tuck + seat.standShift[2] * stand + this.flop * -0.1;

    const lean = lerp(lerp(seat.lean, seat.tuck, tuck), seat.standLean, stand) + this.flop - this.bob * 0.9;
    // Into the corner on a quad; hanging off a sports bike; upright on a scooter that leans by itself.
    const roll = corner * (isWide ? 0.42 : seat.hang >= 0 ? 0.24 : -0.34) + this.sway;
    pose.turns[BONE.pelvis]!.setFromEuler(e1.set(-lean * 0.45, seat.turn - corner * 0.12, -roll * 0.5, 'YZX'));
    pose.turns[BONE.torso]!.setFromEuler(e1.set(-lean, seat.turn * 0.45 - corner * 0.2, -roll, 'YZX'));
    // The head stays level and looks through the corner.
    v1.set(1, 0, 0).applyQuaternion(root.quaternion);
    const level = clamp(-Math.asin(clamp(v1.y, -1, 1)) * 0.65, -0.5, 0.5);
    const glance = seat.carry && !seat.carry.isLevel && machine.id === 'tricycle' ? smoothstep(Math.sin(time * 0.7), 0.35, 0.6) * (1 - panic) : 0;
    pose.turns[BONE.head]!.setFromEuler(e1.set(0.05 - lean * 0.1 - this.flop * 0.6 - glance * 0.5 + Math.sin(time * 23) * panic * 0.05, -corner * 0.34 + glance * 0.25 + Math.sin(time * 9.7) * panic * 0.25, level - this.sway * 0.4, 'YZX'));
    face.sight.reading = glance;
    pose.join();
    pose.locate(BONE.head, EYE, v1);
    if (dt === 0) this.headHome.copy(v1);
    v1.sub(this.headHome).multiplyScalar(0.55).clampLength(0, 0.24).add(this.nominalEye);
    this.eye.lerp(v1, dt > 0 ? ease(16, dt) : 1);

    // From here on the head does as it likes: the view from the saddle does not go with it.
    const head = pose.turns[HEAD]!;
    this.squeeze(dt);
    if (!isInside) {
      q1.copy(root.quaternion).invert();
      face.sight.camera.copy(this.watcher).sub(root.position).applyQuaternion(q1);
      face.think(dt, head, pose.centers[HEAD]!);
      head.multiply(q1.setFromEuler(e1.set(face.pitch - this.nod, -face.yaw, 0, 'YXZ')));
      face.look(dt, head, v1.copy(this.shake).applyQuaternion(q2.copy(head).invert()));
    }

    for (const k of [0, 1] as const) {
      const side = k ? 1 : -1;
      this.placeFoot(k, side, bone, flail);
      const isCarrying = k === 0 && seat.carry !== null;
      if (isCarrying) this.placeCarried(root);
      else this.placeHand(k, side, bone, k === 0 ? flail : 0);
    }
    // Wrecked, but still aboard: the message is the same.
    if (this.wreckedFor > 0.7) this.signal(smoothstep(this.wreckedFor, 0.7, 1.05), v3.set(0, 0, -1), UP);
  }

  private placeFoot(k: 0 | 1, side: number, bone: (name: string) => THREE.Matrix4, flail: number): void {
    const { pose, time, corner } = this;
    const { seat } = this.machine;
    const plan = seat.feet[k];
    const foot = pose.turns[BONE.foot + k]!;
    foot.setFromEuler(e1.set(-plan.pitch - this.stand * 0.1, -side * plan.yaw + seat.turn * 0.6, 0, 'YXZ'));
    target.set(...plan.at).applyMatrix4(bone(plan.on));
    // Motocross corners are taken with a leg out for show.
    const inside = clamp(corner * side, 0, 1);
    const dab = this.machine.id === 'dirt_bike' ? smoothstep(inside, 0.3, 0.8) : 0;
    if (dab > 0) {
      target.x += side * 0.24 * dab;
      target.y += -0.1 * dab;
      target.z -= 0.52 * dab;
    }
    if (flail > 0) {
      v1.set(side * (0.26 + 0.1 * Math.sin(time * 11 + k * 2)), -0.52 + 0.16 * Math.sin(time * 13 + k * 3), 0.42 + 0.22 * Math.cos(time * 12 + k * 2.4)).add(pose.pelvis);
      target.lerp(v1, flail);
      foot.slerp(q1.setFromEuler(e1.set(-0.9, 0, 0)), flail);
    }
    target.sub(v1.set(BALL_FROM_ANKLE.x * side, BALL_FROM_ANKLE.y, BALL_FROM_ANKLE.z).applyQuaternion(foot));
    const out = seat.knees[0] + inside * seat.knee * 1.8 - clamp(-corner * side, 0, 1) * seat.knee * 0.25 + flail * 0.7;
    reach(pose, BONE.thigh + k, target, pole.set(side * out, seat.knees[1], -1).normalize(), -1);
  }

  private placeHand(k: 0 | 1, side: number, bone: (name: string) => THREE.Matrix4, flail: number): void {
    const { pose, time } = this;
    const { seat } = this.machine;
    const grip = seat.hands[k];
    const carrier = bone('bars');
    const at = v2.set(...grip.at).applyMatrix4(carrier);
    const out = v3.set(...grip.out).transformDirection(carrier);
    // The forearm comes in from the elbow; the wrist gives a little.
    const shoulder = pose.locate(BONE.torso, v1.set(JOINTS.shoulder[0] * side, JOINTS.shoulder[1], JOINTS.shoulder[2]), v4);
    v1.subVectors(shoulder, at).normalize().add(v4.set(side * 0.35, -0.55, 0.5));
    v1.addScaledVector(out, -out.dot(v1)).normalize();
    const hand = pose.turns[BONE.hand + k]!;
    facing(v1, out, hand);
    if (flail > 0) {
      v4.set(side * (0.42 + 0.12 * Math.sin(time * 10)), 0.42 + 0.2 * Math.sin(time * 12.5), -0.05 + 0.2 * Math.cos(time * 11)).add(pose.locate(BONE.torso, v1.set(0, 1.3, 0), target));
      at.lerp(v4, flail);
      hand.slerp(q1.setFromEuler(e1.set(Math.PI - 0.4, 0, side * -0.5 * Math.sin(time * 12.5))), flail);
    }
    target.copy(at).sub(v1.set(GRIP_FROM_WRIST.x * side, GRIP_FROM_WRIST.y, GRIP_FROM_WRIST.z).applyQuaternion(hand));
    reach(pose, BONE.upperArm + k, target, pole.set(side * seat.elbows[0], seat.elbows[1], 1).normalize(), 1);
  }

  /** The left hand with something in it, which matters more than steering. */
  private placeCarried(root: THREE.Object3D): void {
    const { pose, machine, time, panic, corner } = this;
    const { hips, carry } = machine.seat;
    if (!carry) return;
    target.set(...carry.at).add(v1.copy(pose.pelvis).sub(v2.set(...hips)));
    target.x -= corner * 0.05;
    const hand = pose.turns[BONE.hand]!;
    // Palm (+X on a left hand) and wrist (+Y, away from the fingers) give the turn.
    v1.set(...carry.palm).normalize();
    v2.set(...carry.fingers).negate();
    v2.addScaledVector(v1, -v1.dot(v2)).normalize();
    hand.setFromRotationMatrix(m1.makeBasis(v1, v2, v3.crossVectors(v1, v2)));
    if (carry.isLevel) {
      // Level with the world, not the machine; a little less so in a panic.
      q1.copy(root.quaternion).invert();
      v3.set(0, 1, 0).applyQuaternion(q1);
      q2.setFromUnitVectors(UP, v3);
      hand.premultiply(q1.identity().slerp(q2, 0.85));
    }
    hand.premultiply(q1.setFromEuler(e1.set(Math.sin(time * 7.3) * (0.03 + panic * 0.4) - this.flop * 0.6, 0, Math.sin(time * 5.9) * (0.03 + panic * 0.45) + corner * 0.2 - this.sway)));
    target.y += Math.sin(time * 6.1) * (0.008 + panic * 0.05);
    target.sub(v1.set(-GRIP_FROM_WRIST.x, GRIP_FROM_WRIST.y, GRIP_FROM_WRIST.z).applyQuaternion(hand));
    reach(pose, BONE.upperArm, target, pole.set(-machine.seat.elbows[0], -0.5, 0.6).normalize(), 1);
  }

  /** Right arm out, fist closed, thumb up, clear of a large face. `ahead` is the way the rider faces. */
  private signal(share: number, ahead: THREE.Vector3, up: THREE.Vector3, pose = this.pose): void {
    if (share <= 0) return;
    const right = v4.crossVectors(ahead, up).normalize();
    const pump = Math.sin(clamp((this.upFor > 0 ? this.upFor : this.wreckedFor) - 1.7, 0, 1.2) * 11) * 0.025;
    pose.locate(BONE.torso, v1.set(JOINTS.shoulder[0], JOINTS.shoulder[1], JOINTS.shoulder[2]), target);
    target.addScaledVector(right, 0.19).addScaledVector(up, 0.03 + pump).addScaledVector(ahead, 0.38);
    // Thumb side up, back of the hand outward.
    q1.setFromRotationMatrix(m1.makeBasis(right, v2.copy(ahead).negate(), v1.copy(up).negate()));
    ARM.forEach((limb, i) => saved[i]!.copy(pose.turns[limb]!));
    pose.turns[BONE.hand + 1]!.copy(q1);
    target.sub(v1.copy(GRIP_FROM_WRIST).applyQuaternion(q1));
    reach(pose, BONE.upperArm + 1, target, pole.copy(right).multiplyScalar(0.7).addScaledVector(up, -1), 1);
    ARM.forEach((limb, i) => pose.turns[limb]!.copy(saved[i]!.slerp(pose.turns[limb]!, share)));
    pose.join();
  }

  // ------------------------------------------------------------------ thrown

  private readRagdoll(state: VehicleState): void {
    const { ragdoll } = this;
    const parts = state.rider!.parts;
    ragdoll.stretch.fill(1);
    ragdoll.pelvis.copy(parts[0]!.position as THREE.Vector3);
    for (let i = 0; i < RIDER_PARTS.length; i++) ragdoll.turns[i]!.copy(parts[i]!.rotation as THREE.Quaternion);
  }

  /** The moment of parting: remember how far the seated pose is from the ragdoll's, and forget it gradually. */
  private leave(f: RideFrame): void {
    this.letGo = f.isFresh ? 0 : 1;
    this.stillFor = 0;
    this.upFor = -1;
    this.lastPelvis.copy(this.ragdoll.pelvis);
    this.ragdoll.join();
    this.lastLow = this.lowest(UP);
    this.slide.set(0, 0, 0);
    this.ground.copy(f.groundNormal);
    this.headAt.copy(f.state.rider!.parts[HEAD]!.position as THREE.Vector3);
    this.headSpeed.copy(this.lastVelocity);
    this.shake.set(0, 0, 0);
    this.noodles.reset();
    this.noodles.apply(this.ragdoll, 0);
    this.face.stray(Math.random() < 0.5 ? 0 : 1, 0.6);
    this.offsetAt.copy(this.pose.pelvis).applyQuaternion(f.root.quaternion).add(f.root.position).sub(this.ragdoll.pelvis);
    this.pose.turns.forEach((q, i) => this.offsets[i]!.copy(f.root.quaternion).multiply(q).multiply(q1.copy(this.ragdoll.turns[i]!).invert()));
  }

  private fall(f: RideFrame): void {
    const { pose, ragdoll, sitting } = this;
    const { dt } = f;
    this.flight.subVectors(ragdoll.pelvis, this.lastPelvis).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 90);
    const speed = this.flight.length();
    ragdoll.join();
    this.feelGround(dt);
    this.lastPelvis.copy(ragdoll.pelvis);
    if (dt > 0) this.stillFor = speed < 0.4 ? this.stillFor + dt : 0;
    if (this.upFor < 0 && this.stillFor > STILL_FOR) {
      this.upFor = 0;
      this.restedAt.copy(ragdoll.pelvis);
      this.sitDown();
    } else if (this.upFor >= 0 && (speed > 2.5 || this.restedAt.distanceTo(ragdoll.pelvis) > 0.7)) {
      // Hit by something else. Back to being a ragdoll.
      this.letGo = 1;
      this.offsetAt.copy(pose.pelvis).sub(ragdoll.pelvis);
      pose.turns.forEach((q, i) => this.offsets[i]!.copy(q).multiply(q1.copy(ragdoll.turns[i]!).invert()));
      this.upFor = -1;
      this.stillFor = 0;
    }

    pose.copy(ragdoll);
    this.noodles.apply(pose, dt);
    // In flight there is nothing below to catch on.
    this.noodles.keepOut(pose, ragdoll, this.ground, this.lowest(this.ground) - clamp((Math.abs(this.flight.dot(this.ground)) - 3) * 0.1, 0, 0.4));
    if (this.letGo > 0) {
      const share = smoothstep(this.letGo, 0, 1);
      pose.pelvis.addScaledVector(this.offsetAt, share);
      pose.turns.forEach((q, i) => q.premultiply(q1.identity().slerp(this.offsets[i]!, share)));
      this.letGo = Math.max(0, this.letGo - dt / LETTING_GO);
    }
    if (this.upFor >= 0) {
      this.upFor += dt;
      const t = this.upFor;
      pose.blend(sitting, (limb) => {
        if (limb === BONE.pelvis || (limb >= BONE.thigh && limb < BONE.hand) || limb >= BONE.foot) return smoothstep(t, 0.05, 0.75);
        if (limb === BONE.head) return smoothstep(t, 0.35, 1.1);
        return smoothstep(t, 0.2, 0.95);
      });
      // Seeing stars.
      const dizzy = (1 - smoothstep(t, 1.4, 2.4)) * smoothstep(t, 0.5, 1);
      pose.turns[BONE.head]!.multiply(q1.setFromEuler(e1.set(Math.sin(t * 9) * 0.16 * dizzy, Math.sin(t * 6.3) * 0.3 * dizzy, Math.cos(t * 9) * 0.2 * dizzy)));
      pose.join();
      this.signal(smoothstep(t, 1.15, 1.5), this.ahead, this.up);
    }
    this.gape(f, speed);
    pose.join();
  }

  /** What a face does in the air, on the way down, and sitting in the road. */
  private gape({ dt, state }: RideFrame, speed: number): void {
    const { pose, face, flight, headAt, headSpeed, shake } = this;
    const { sight } = face;
    if (dt > 0) {
      v1.subVectors(state.rider!.parts[HEAD]!.position as THREE.Vector3, headAt).divideScalar(dt);
      headAt.addScaledVector(v1, dt);
      shake.subVectors(v1, headSpeed).divideScalar(Math.max(dt, 1 / 60)).clampLength(0, 70);
      headSpeed.copy(v1);
    }
    this.squeeze(dt);
    sight.isThrown = true;
    sight.satFor = this.upFor;
    sight.speed = speed;
    sight.falling = -flight.y;
    sight.airTime = sight.reading = sight.panic = 0;
    if (speed > 0.5) sight.heading.copy(flight).divideScalar(speed);
    sight.camera.copy(this.watcher);
    const head = pose.turns[HEAD]!;
    face.think(dt, head, pose.centers[HEAD]!);
    if (this.upFor >= 0) head.multiply(q1.setFromEuler(e1.set(face.pitch, -face.yaw, 0, 'YXZ')));
    face.look(dt, head, v1.copy(shake).applyQuaternion(q2.copy(head).invert()));
  }

  private readonly ahead = new THREE.Vector3(0, 0, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);

  /** The lowest part of a tumbling body follows the road. */
  private feelGround(dt: number): void {
    const { slide, lastPelvis, ragdoll, ground } = this;
    const low = this.lowest(UP);
    v1.subVectors(ragdoll.pelvis, lastPelvis).setY(low - this.lastLow);
    this.lastLow = low;
    slide.multiplyScalar(Math.exp(-dt / 1.2)).add(v1);
    if (Math.hypot(slide.x, slide.z) < 0.6) return;
    v2.crossVectors(slide, UP).normalize();
    v1.crossVectors(v2, slide).normalize();
    if (v1.y > 0.8) ground.copy(v1);
  }

  /** How far along `up` the lowest part of the ragdoll is. Of a body at rest, that part is on the ground. */
  private lowest(up: THREE.Vector3): number {
    const { ragdoll } = this;
    let low = Infinity;
    for (let i = 0; i < RIDER_PARTS.length; i++) {
      v1.set(0, 1, 0).applyQuaternion(ragdoll.turns[i]!);
      low = Math.min(low, ragdoll.centers[i]!.dot(up) - Math.abs(v1.dot(up)) * Math.max(0, LIMB_HALF[i]! - LIMB_RADIUS[i]!) - LIMB_RADIUS[i]!);
    }
    return low;
  }

  /** Works out how to sit where the ragdoll has come to rest, facing back up the hill. */
  private sitDown(): void {
    const { sitting, ragdoll, up, ahead, ground } = this;
    const low = this.lowest(ground);
    up.copy(ground).add(UP).normalize();
    ahead.copy(this.course).negate().applyAxisAngle(UP, 0.42);
    ahead.addScaledVector(up, -ahead.dot(up)).normalize();
    const right = v2.crossVectors(ahead, up).normalize().clone();
    const seat = ragdoll.pelvis.clone().addScaledVector(ground, low - ragdoll.pelvis.dot(ground));
    const frame = new THREE.Quaternion().setFromRotationMatrix(m1.makeBasis(right, up, v1.copy(ahead).negate()));
    const place = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => out.set(x, y, z).applyQuaternion(frame).add(seat);
    // The same, but `y` above the road instead of the seat.
    const onRoad = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => place(x, y, z, out).addScaledVector(ground, low + y - out.dot(ground));

    sitting.stretch.fill(1);
    place(0, 0.13, 0, sitting.pelvis);
    const turn = (limb: number, x: number, y: number, z: number): void => {
      sitting.turns[limb]!.copy(frame).multiply(q1.setFromEuler(e1.set(x, y, z, 'YXZ')));
    };
    turn(BONE.pelvis, 0.3, 0, 0);
    turn(BONE.torso, 0.08, 0, 0.05);
    turn(BONE.head, 0.05, 0, 0);
    turn(BONE.foot, 0.15, 0.35, 0);
    turn(BONE.foot + 1, 0.3, -0.4, 0);
    turn(BONE.hand, 0.2, 0, 0);
    turn(BONE.hand + 1, 0, 0, 0);
    sitting.join();
    for (const k of [0, 1] as const) {
      const side = k ? 1 : -1;
      onRoad(side * (k ? 0.2 : 0.15), 0.11, k ? -0.72 : -0.56, target);
      reach(sitting, BONE.thigh + k, target, pole.copy(up).addScaledVector(right, side * 0.35), -1);
    }
    onRoad(-0.36, 0.12, 0.2, target);
    reach(sitting, BONE.upperArm, target, pole.copy(right).multiplyScalar(-0.5).addScaledVector(ahead, -1), 1);
    place(0.2, 0.42, -0.3, target);
    reach(sitting, BONE.upperArm + 1, target, pole.copy(right).multiplyScalar(0.6).addScaledVector(up, -1), 1);
  }

  // ------------------------------------------------------------------ cloth and cargo

  /** Cape or tie: every link swings toward where gravity and the wind would have it, later links later. */
  private hang(dt: number, root: THREE.Object3D, isWorld: boolean): void {
    const { tail } = this.model;
    if (!tail) return;
    const { pose, palette, time } = this;
    const isCape = tail.flutter <= 1;
    // Down and wind, in the space the pose is in.
    down.set(0, -1, 0);
    wind.copy(isWorld ? this.flight : this.lastVelocity).negate();
    if (!isWorld) {
      q1.copy(root.quaternion).invert();
      down.applyQuaternion(q1);
      wind.applyQuaternion(q1);
    }
    const speed = wind.length();
    const gust = smoothstep(speed, 1.5, 17);
    if (speed > 0.1) wind.divideScalar(speed);
    const torso = pose.turns[tail.limb]!;
    const back = v3.set(0, 0, isCape ? 1 : -1).applyQuaternion(torso);
    const across = v4.set(1, 0, 0).applyQuaternion(torso);
    pose.locate(tail.limb, target.set(...tail.joints[0]!), target);
    for (let i = 0; i < TAIL_LINKS; i++) {
      const wave = Math.sin(time * (9 + gust * 11) - i * 1.15) * 0.2 * tail.flutter * (0.15 + gust) * (0.5 + i * 0.3);
      const goal = pole.copy(down).multiplyScalar(1.05 - gust * 0.85).addScaledVector(wind, gust * tail.lift);
      if (isCape) goal.addScaledVector(down, -0.12 * gust);
      else goal.addScaledVector(across, gust * (i === 0 ? 0.55 : 0.4)).addScaledVector(down, -gust * (i === 0 ? 2.6 : 0.75));
      goal.addScaledVector(back, wave).addScaledVector(across, wave * 0.35);
      // It lies on the body, not in it.
      const clear = goal.dot(back) - (isCape ? 0.1 : i === 0 ? 0.12 : gust > 0.4 ? -2 : 0);
      if (clear < 0) goal.addScaledVector(back, -clear);
      goal.normalize();
      const link = this.tailTurns[i]!;
      link.lerp(goal, dt >= 1 ? 1 : ease(16 - i * 2.4, dt)).normalize();
      const [a, b] = [tail.joints[i]!, tail.joints[i + 1]!];
      // The modelled link hangs a little off vertical; turn that direction on to the wanted one.
      facing(v2.copy(link).negate(), isCape ? back : pole.copy(back).negate(), q1);
      q2.setFromAxisAngle(v2.set(1, 0, 0), Math.atan2(b[2] - a[2], a[1] - b[1]));
      q1.multiply(q2);
      const length = Math.hypot(b[1] - a[1], b[2] - a[2]);
      palette.matrices[BONE.tail + i]!.compose(target, q1, ONE).multiply(m1.makeTranslation(-a[0], -a[1], -a[2]));
      target.addScaledVector(link, length);
    }
  }

  /** Hold on to things while seated; let everything go when thrown. */
  private carry(f: RideFrame, isThrown: boolean): void {
    const { props } = this.model;
    const { dt } = f;
    let papersOut = 0;
    props.forEach((p, i) => {
      const b = this.bodies[i]!;
      if (p.isPaper && this.isDropped[i]) papersOut++;
      if (!this.isDropped[i] && (isThrown || (p.isPaper && papersOut < this.leaked))) {
        this.isDropped[i] = true;
        papersOut += p.isPaper ? 1 : 0;
        if (f.isFresh) return;
        this.pose.matrix(p.limb, m2);
        if (!isThrown) m2.premultiply(f.root.matrixWorld);
        m2.decompose(v1, b.rotation, v2);
        b.position.set(...p.center).applyMatrix4(m2);
        b.velocity.copy(f.state.linearVelocity as THREE.Vector3).multiplyScalar(p.isPaper ? 0.75 : 0.96);
        b.velocity.x += rand(p.isPaper ? 3.5 : 1.6);
        b.velocity.y += (p.isPaper ? 1.5 : 2.4) + Math.random() * 2.6;
        b.velocity.z += rand(p.isPaper ? 3.5 : 1.6);
        b.spin.set(rand(7), rand(7), rand(7));
        b.launch();
      }
      if (!b.active || b.isAsleep) return;
      if (b.position.distanceToSquared(f.root.position) < 144) {
        b.planePoint.copy(f.groundPoint);
        b.planeNormal.copy(f.groundNormal);
      }
      if (p.isPaper) flutter(b, dt, i, this.time);
      else stepLooseBody(b, dt);
    });
  }

  /** Bone matrices for the shader, in the machine's space. */
  private write(root: THREE.Object3D, isWorld: boolean, isInside: boolean): void {
    const { pose, palette, model } = this;
    const { matrices } = palette;
    root.updateMatrixWorld();
    toRoot.copy(root.matrixWorld).invert();
    for (let i = 0; i < POSED; i++) {
      pose.matrix(i, matrices[i]!);
      if (isWorld) matrices[i]!.premultiply(toRoot);
    }
    if (isWorld && model.tail) for (let i = 0; i < TAIL_LINKS; i++) matrices[BONE.tail + i]!.premultiply(toRoot);
    const isSignalling = smoothstep(this.upFor > 0 ? this.upFor : this.wreckedFor + 0.45, 1.35, 1.5);
    for (const k of [0, 1]) {
      const thumb = matrices[BONE.thumb + k]!.copy(matrices[BONE.hand + k]!);
      if (k === 0 || isSignalling <= 0) continue;
      const big = 1 + 0.8 * isSignalling;
      m1.compose(thumbBase, q1.identity().slerp(thumbUp, isSignalling), v1.set(big, big, big)).multiply(m2.makeTranslation(-thumbBase.x, -thumbBase.y, -thumbBase.z));
      thumb.multiply(m1);
    }
    model.props.forEach((p, i) => {
      const m = matrices[BONE.prop + i]!;
      const b = this.bodies[i]!;
      if (!this.isDropped[i]) m.copy(p.isHidden ? HIDDEN : matrices[p.limb]!);
      else if (!b.active) m.copy(HIDDEN);
      else m.compose(b.position, b.rotation, ONE).multiply(m1.makeTranslation(-p.center[0], -p.center[1], -p.center[2])).premultiply(toRoot);
    });
    matrices[BONE.collar]!.copy(matrices[BONE.torso]!);
    this.face.write(matrices, matrices[HEAD]!);
    if (isInside && !isWorld) {
      matrices[HEAD]!.copy(HIDDEN);
      matrices[BONE.torso]!.multiply(HELD_IN);
      for (let k = 0; k < 2; k++) matrices[BONE.upperArm + k]!.multiply(SHRUNK[k]!);
      const { seat, eye } = this.machine;
      const isInTheWay = seat.carry !== null && seat.carry.at[1] > eye.at[1] - 0.2;
      if (isInTheWay) for (const limb of CARRIER) matrices[limb]!.premultiply(ASIDE);
      for (let i = BONE.pupil; i <= BONE.collar; i++) matrices[i]!.copy(HIDDEN);
      // A tie in the face hides the bars.
      for (let i = 0; i < TAIL_LINKS; i++) matrices[BONE.tail + i]!.copy(HIDDEN);
      model.props.forEach((p, i) => {
        if (this.isDropped[i]) return;
        if (p.limb === BONE.head) matrices[BONE.prop + i]!.copy(HIDDEN);
        else if (isInTheWay && !p.isHidden) matrices[BONE.prop + i]!.premultiply(ASIDE);
      });
    }
  }
}

const ONE = new THREE.Vector3(1, 1, 1);
const CARRIER = [BONE.upperArm, BONE.forearm, BONE.hand, BONE.thumb] as const;
const ARM = [BONE.upperArm + 1, BONE.forearm + 1, BONE.hand + 1] as const;
const saved = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];

/** A sheet of paper: quick to stop, slow to land, never straight down. */
function flutter(b: LooseBody, dt: number, seed: number, time: number): void {
  b.age += dt;
  const gap = v1.subVectors(b.position, b.planePoint).dot(b.planeNormal);
  if (gap < 0.02) {
    b.position.addScaledVector(b.planeNormal, 0.012 - gap);
    b.velocity.multiplyScalar(1 - ease(6, dt));
    b.velocity.addScaledVector(b.planeNormal, -Math.min(0, b.velocity.dot(b.planeNormal)));
    q1.setFromUnitVectors(v1.set(0, 1, 0).applyQuaternion(b.rotation).multiplyScalar(Math.sign(v1.dot(b.planeNormal)) || 1), b.planeNormal);
    b.rotation.premultiply(q2.identity().slerp(q1, ease(8, dt))).normalize();
    b.rest(dt);
    return;
  }
  const phase = time * 3.1 + seed * 2.4;
  v2.set(Math.sin(phase) * 1.7, -1.15 + 0.7 * Math.cos(phase * 2), Math.cos(phase * 0.8) * 1.5);
  b.velocity.lerp(v2, ease(b.velocity.lengthSq() > 40 ? 2.6 : 3.4, dt));
  b.position.addScaledVector(b.velocity, dt);
  q1.setFromEuler(e1.set(Math.cos(phase) * 3.4 * dt, 1.6 * dt, Math.sin(phase) * 3.4 * dt));
  b.rotation.premultiply(q1).normalize();
}
