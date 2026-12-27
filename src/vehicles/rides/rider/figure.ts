import * as THREE from 'three';
import { RIDER_PARTS } from '../../../shared/contract.ts';
import type { VehicleState } from '../../../shared/contract.ts';
import { LooseBody, stepLooseBody } from '../../effects/loose-bodies.ts';
import type { V3 } from '../../mesh/geo.ts';
import type { Palette } from '../skin.ts';
import { Face } from './face.ts';
import { Noodles } from './noodles.ts';
import { THUMB } from './rider-kit.ts';
import type { PropPlan, RiderModel } from './rider-kit.ts';
import { BONE, facing, FIST, JOINTS, POSED, reach, RiderPose, RIDER_BODY, TAIL_LINKS } from './skeleton.ts';

/** What anybody needs to know to fall off something. */
export interface RoadFrame {
  dt: number;
  state: Pick<VehicleState, 'linearVelocity' | 'rider'>;
  root: THREE.Object3D;
  groundPoint: THREE.Vector3;
  groundNormal: THREE.Vector3;
  /** First frame since the machine was new: anything already lost is simply not there. */
  isFresh: boolean;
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
const UP = new THREE.Vector3(0, 1, 0);
const { clamp, smoothstep } = THREE.MathUtils;
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

const GRIP_FROM_WRIST = vec(FIST).sub(vec(JOINTS.wrist));
const thumbBase = vec(THUMB.base);
const thumbWrapped = vec(THUMB.tip).sub(thumbBase).normalize();
const thumbUp = new THREE.Quaternion().setFromUnitVectors(thumbWrapped, new THREE.Vector3(0.12, 0.05, -1).normalize());
const LIMB_HALF = RIDER_PARTS.map((p) => RIDER_BODY[p].length / 2);
const LIMB_RADIUS = RIDER_PARTS.map((p) => RIDER_BODY[p].radius);

/** Seconds a thrown rider takes to leave the pose they were riding in. */
const LETTING_GO = 0.14;
const HEAD = BONE.head;
const STILL_FOR = 0.6;

/** Somebody with a face, loose limbs and things to drop, from the moment they come off until they sit up to say that all is well. */
export class Figure {
  isThrown = false;
  /** From the road to the middle of the hips, sitting down. */
  protected seatHeight = 0.13;
  protected readonly model: RiderModel;
  protected readonly palette: Palette;
  protected readonly pose = new RiderPose();
  protected readonly face: Face;
  protected readonly noodles = new Noodles();
  /** Whoever is watching, in world space. */
  protected readonly watcher = new THREE.Vector3();
  /** Acceleration of what the head is on, in the pose's space, and the head's own speed once it is flying. */
  protected readonly shake = new THREE.Vector3();
  protected readonly headAt = new THREE.Vector3();
  protected readonly headSpeed = new THREE.Vector3();
  /** Heads are soft: how much taller than usual this one is. */
  protected squash = 0;
  protected squashSpeed = 0;
  /** Ragdoll and sitting poses, in world space. */
  protected readonly ragdoll = new RiderPose();
  protected readonly sitting = new RiderPose();
  protected readonly offsetAt = new THREE.Vector3();
  protected readonly offsets = Array.from({ length: POSED }, () => new THREE.Quaternion());
  protected letGo = 0;
  protected stillFor = 0;
  protected upFor = -1;
  protected readonly restedAt = new THREE.Vector3();
  protected readonly lastPelvis = new THREE.Vector3();
  protected readonly flight = new THREE.Vector3();
  protected readonly course = new THREE.Vector3(0, 0, -1);
  /** The last second or so of sliding: how far, and how far down. It gives away the slope. */
  protected readonly slide = new THREE.Vector3();
  protected readonly ground = new THREE.Vector3(0, 1, 0);
  protected lastLow = 0;
  protected readonly lastVelocity = new THREE.Vector3();
  protected time = 0;
  protected wreckedFor = 0;
  protected readonly bodies: LooseBody[] = [];
  protected readonly isDropped: boolean[] = [];
  protected readonly tailTurns = Array.from({ length: TAIL_LINKS }, () => new THREE.Vector3(0, -1, 0));
  protected leaked = 0;

  constructor(model: RiderModel, palette: Palette) {
    this.model = model;
    this.palette = palette;
    this.face = new Face(model.eyes);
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

  protected standUp(): void {
    this.isThrown = false;
    this.letGo = this.stillFor = this.wreckedFor = this.leaked = this.time = 0;
    this.squash = this.squashSpeed = 0;
    this.shake.set(0, 0, 0);
    // No wind left over from the last ride to blow a cape about.
    this.lastVelocity.set(0, 0, 0);
    this.flight.set(0, 0, 0);
    this.face.rest();
    this.upFor = -1;
    this.isDropped.fill(false);
    for (const b of this.bodies) b.active = false;
    for (const t of this.tailTurns) t.set(0, -1, 0);
  }

  /** A soft head on a stiff body: it flattens when shoved up, and springs back. */
  protected squeeze(dt: number): void {
    const h = Math.min(dt, 1 / 60);
    v1.copy(this.shake).applyQuaternion(q1.copy(this.pose.turns[HEAD]!).invert());
    this.squashSpeed += (-v1.y * 0.95 - this.squash * 420 - this.squashSpeed * 8) * h;
    this.squash = clamp(this.squash + this.squashSpeed * h, -0.26, 0.2);
    this.pose.stretch[HEAD] = 1 + this.squash;
  }

  /** Right arm out, fist closed, thumb up, clear of a large face. `ahead` is the way the rider faces. */
  protected signal(share: number, ahead: THREE.Vector3, up: THREE.Vector3, pose = this.pose): void {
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

  protected readRagdoll(state: RoadFrame['state']): void {
    const { ragdoll } = this;
    const parts = state.rider!.parts;
    ragdoll.stretch.fill(1);
    ragdoll.pelvis.copy(parts[0]!.position as THREE.Vector3);
    for (let i = 0; i < RIDER_PARTS.length; i++) ragdoll.turns[i]!.copy(parts[i]!.rotation as THREE.Quaternion);
  }

  /** The moment of parting: remember how far the seated pose is from the ragdoll's, and forget it gradually. */
  protected leave(f: RoadFrame): void {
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

  protected fall(f: RoadFrame): void {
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
    this.finishFall(f);
    this.gape(f, speed);
    pose.join();
  }

  /** For bodies that a ragdoll does not quite describe. */
  protected finishFall(_f: RoadFrame): void {}

  /** What a face does in the air, on the way down, and sitting in the road. */
  protected gape({ dt, state }: RoadFrame, speed: number): void {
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

  protected readonly ahead = new THREE.Vector3(0, 0, 1);
  protected readonly up = new THREE.Vector3(0, 1, 0);

  /** The lowest part of a tumbling body follows the road. */
  protected feelGround(dt: number): void {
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
  protected lowest(up: THREE.Vector3): number {
    const { ragdoll } = this;
    let low = Infinity;
    for (let i = 0; i < RIDER_PARTS.length; i++) {
      v1.set(0, 1, 0).applyQuaternion(ragdoll.turns[i]!);
      low = Math.min(low, ragdoll.centers[i]!.dot(up) - Math.abs(v1.dot(up)) * Math.max(0, LIMB_HALF[i]! - LIMB_RADIUS[i]!) - LIMB_RADIUS[i]!);
    }
    return low;
  }

  /** Works out how to sit where the ragdoll has come to rest, facing back up the hill. */
  protected sitDown(): void {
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
    place(0, this.seatHeight, 0, sitting.pelvis);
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
  protected hang(dt: number, root: THREE.Object3D, isWorld: boolean): void {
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

  /** True for something that not even a crash gets out of their hand. */
  protected keeps(_plan: PropPlan): boolean {
    return false;
  }

  /** Hold on to things while seated; let everything go when thrown. */
  protected carry(f: RoadFrame, isThrown: boolean): void {
    const { props } = this.model;
    const { dt } = f;
    let papersOut = 0;
    props.forEach((p, i) => {
      const b = this.bodies[i]!;
      if (p.isPaper && this.isDropped[i]) papersOut++;
      if (!this.isDropped[i] && ((isThrown && !this.keeps(p)) || (p.isPaper && papersOut < this.leaked))) {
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
  protected write(root: THREE.Object3D, isWorld: boolean): void {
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
  }
}

const ONE = new THREE.Vector3(1, 1, 1);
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
