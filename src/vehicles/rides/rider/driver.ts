import * as THREE from 'three';
import type { DamageState, VehicleState } from '../../../shared/contract.ts';
import { RIDER_PARTS } from '../../../shared/contract.ts';
import type { V3 } from '../../mesh/geo.ts';
import type { Machine } from '../machines/machine.ts';
import type { Palette } from '../skin.ts';
import { Figure } from './figure.ts';
import type { RoadFrame } from './figure.ts';
import type { RiderModel } from './rider-kit.ts';
import { BALL, BONE, facing, FIST, JOINTS, reach, TAIL_LINKS } from './skeleton.ts';

/** What the machine tells the rider each frame. */
export interface RideFrame extends RoadFrame {
  state: VehicleState;
  damage: DamageState;
  /** Chassis-space matrix of a machine bone. */
  bone(name: string): THREE.Matrix4;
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

const WRIST = vec(JOINTS.wrist);
const GRIP_FROM_WRIST = vec(FIST).sub(WRIST);
const BALL_FROM_ANKLE = vec(BALL).sub(vec(JOINTS.ankle));
const EYE = new THREE.Vector3(0, 1.635, -0.13);
const HEAD = BONE.head;
const CARRIER = [BONE.upperArm, BONE.forearm, BONE.hand, BONE.thumb] as const;

/** Poses the rider on the machine. */
export class RiderDriver extends Figure {
  /** Rider's eye in chassis space, moving a little with the head. */
  readonly eye = new THREE.Vector3();
  private readonly machine: Machine;
  /** How far a soft head nods. */
  private nod = 0;
  private nodSpeed = 0;
  private readonly nominalEye: THREE.Vector3;
  /** Where the head is when nothing is happening; the camera moves with the head from there. */
  private readonly headHome = new THREE.Vector3();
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
  private hasVelocity = false;

  constructor(machine: Machine, model: RiderModel, palette: Palette) {
    super(model, palette);
    this.machine = machine;
    this.nominalEye = vec(machine.eye.at);
    this.eye.copy(this.nominalEye);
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
    this.standUp();
    this.hasVelocity = false;
    this.corner = this.tuck = this.stand = this.panic = this.bob = this.bobSpeed = 0;
    this.flop = this.flopSpeed = this.sway = this.swaySpeed = this.nod = this.nodSpeed = 0;
    this.eye.copy(this.nominalEye);
  }

  /** Sitting still in the garage. */
  settle(root: THREE.Object3D, bone: (name: string) => THREE.Matrix4): void {
    this.face.sight.isParked = true;
    this.face.rest();
    this.ride(bone, root, 0, false);
    this.hang(1, root, false);
    this.pack(root, false, false);
  }

  /** Still in the garage, but nobody sits that still. */
  idle(dt: number, root: THREE.Object3D, bone: (name: string) => THREE.Matrix4): void {
    this.time += dt;
    this.ride(bone, root, dt, false);
    this.hang(dt, root, false);
    this.pack(root, false, false);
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
    this.pack(root, isThrown, f.isInside);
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

  /** From the saddle, hide what would hide the road. */
  private pack(root: THREE.Object3D, isWorld: boolean, isInside: boolean): void {
    this.write(root, isWorld);
    if (!isInside || isWorld) return;
    const { matrices } = this.palette;
    matrices[HEAD]!.copy(HIDDEN);
    matrices[BONE.torso]!.multiply(HELD_IN);
    for (let k = 0; k < 2; k++) matrices[BONE.upperArm + k]!.multiply(SHRUNK[k]!);
    const { seat, eye } = this.machine;
    const isInTheWay = seat.carry !== null && seat.carry.at[1] > eye.at[1] - 0.2;
    if (isInTheWay) for (const limb of CARRIER) matrices[limb]!.premultiply(ASIDE);
    for (let i = BONE.pupil; i <= BONE.collar; i++) matrices[i]!.copy(HIDDEN);
    // A tie in the face hides the bars.
    for (let i = 0; i < TAIL_LINKS; i++) matrices[BONE.tail + i]!.copy(HIDDEN);
    this.model.props.forEach((p, i) => {
      if (this.isDropped[i]) return;
      if (p.limb === BONE.head) matrices[BONE.prop + i]!.copy(HIDDEN);
      else if (isInTheWay && !p.isHidden) matrices[BONE.prop + i]!.premultiply(ASIDE);
    });
  }
}
