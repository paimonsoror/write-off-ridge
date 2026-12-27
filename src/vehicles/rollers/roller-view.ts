import * as THREE from 'three';
import type { DamageState, ImpactEvent, LostPartEvent, ModLoadout, Pose, VehicleState } from '../../shared/contract.ts';
import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import type { RollerModelId, RollerMotion, RollerSpec } from '../../shared/roller-catalog.ts';
import { stepLooseBody } from '../effects/loose-bodies.ts';
import { dustOf } from '../effects/dust.ts';
import type { CarMaterials } from '../materials.ts';
import { machineMaterials } from '../rides/ride-materials.ts';
import { clothMaterials } from '../rides/rider/cloth.ts';
import { RIDER_BONES } from '../rides/rider/skeleton.ts';
import { Palette, skinGeometry, skinnedMesh } from '../rides/skin.ts';
import { ballMesh, ClearPlastic, drumMesh } from './clear-plastic.ts';
import type { Passenger, PassengerFrame } from './passenger.ts';
import { passengerFor } from './passengers.ts';
import { passengerOf } from './people.ts';
import { BallRig, TireRig, WheelRig } from './rigs.ts';
import type { Bit, Rig, RigFrame } from './rigs.ts';
import { RollerEffects } from './roller-effects.ts';
import type { Contact } from './roller-effects.ts';
import { isBall, shellOf } from './shells.ts';
import type { Shell } from './shell-kit.ts';

/** What a roller needs to know, all of it in what its physics publishes. */
export type RollerVehicle = Pick<VehicleState, 'linearVelocity' | 'wheels'> & { roller: RollerMotion };

/** Where to look from, in the world. The shell turns round it. */
export interface RollerEye {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  /** Vertical, degrees. */
  fov: number;
  /** Closest thing worth drawing, metres. */
  near: number;
}

interface Mount {
  eye: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

/** More impacts than this between two updates is a replay catching up, not a crash. */
const CATCH_UP = 14;
/** Seconds between two pieces that work loose without a blow. */
const SHED_S = 0.12;

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

/** Nor does it turn faster than this, radians a second: whoever bounces off something and rolls away backwards is turned round in peace. */
const MOST_TURN = 1.9;
/** The view from inside leans no further than this, radians, whatever the machine does. */
const MOST_LEAN = 0.19;

/** Eye, from the axle, level. `lean` is the share of the machine's lean it follows. */
const EYES: Record<RollerModelId, { at: readonly [number, number, number]; pitch: number; fov: number; lean: number }> = {
  // Where his head is, inside the wire: rungs come down past the camera, not through it.
  hamster_wheel: { at: [0.0, 0.5, 0.05], pitch: 9, fov: 74, lean: 0.45 },
  hamster_ball: { at: [0, 0.12, 0.2], pitch: 7, fov: 78, lean: 0.35 },
  // Beside the tire, where his head would be if it held still.
  giant_tire: { at: [0.8, 0.42, -0.42], pitch: 7, fov: 72, lean: 0.4 },
};

/** Fits wherever a `VehicleView` does, once the game knows these three. */
export class RollerView {
  readonly modelId: RollerModelId;
  /** There is nothing to bolt anything on to. */
  readonly mods: ModLoadout = {};
  readonly spec: RollerSpec;
  /** Machine and passenger. It stands where the carriage is: level, whatever the shell does. */
  readonly root = new THREE.Group();
  readonly effects: THREE.Group;
  /** Runs its passenger has been through. The game may set it. */
  runs = 0;
  /** For the view from inside. Up to date after every `update`. */
  readonly eye: RollerEye = { position: new THREE.Vector3(), rotation: new THREE.Quaternion(), fov: 70, near: 0.06 };

  /** The same for a camera that is bolted on, and so leans and falls over with the machine; and one out in front. */
  readonly mounts: { readonly cockpit: Mount; readonly hood: Mount };

  private readonly shell: Shell;
  private readonly paint: CarMaterials;
  private readonly cloth: CarMaterials;
  private readonly plastic: ClearPlastic | null;
  private readonly drum: THREE.SkinnedMesh | null = null;
  private readonly clear: THREE.SkinnedMesh | null = null;
  private readonly palette: Palette;
  private readonly people = new Palette(RIDER_BONES);
  private readonly body: THREE.SkinnedMesh;
  private readonly rider: THREE.SkinnedMesh;
  private readonly rig: Rig;
  private readonly passenger: Passenger;
  private readonly fx: RollerEffects;
  private readonly isFree: Uint8Array;
  private readonly scratch: Float32Array;
  private readonly due: Bit[] = [];
  private readonly toRoot = new THREE.Matrix4();
  private readonly shellAt = new THREE.Matrix4();
  private readonly shellTurn = new THREE.Quaternion();
  private readonly gravity = new THREE.Vector3(0, -1, 0);
  private readonly still: RollerMotion = { shell: pose(), carriage: pose(), roll: 0, spin: 0, passengerAngle: 0, passenger: 'running', toppled01: 0 };
  private readonly frame: PassengerFrame;
  private readonly rigFrame: RigFrame;
  private isInside = false;
  private isParked = true;
  private isFresh = true;
  private isBent = false;
  private lastSeen = 0;
  private heading = 0;
  private tilt = 0;
  private slope = 0;
  private lastRoll = 0;
  private lift = 0;
  private time = 0;
  private shedIn = 0;
  private arrivals = 0;
  private hasSolidHit = false;
  private readonly contact: Contact & { point: THREE.Vector3; normal: THREE.Vector3 } = { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), surface: 'asphalt', slip: 0 };

  constructor(modelId: RollerModelId) {
    this.modelId = modelId;
    this.eye.fov = EYES[modelId].fov;
    this.spec = ROLLER_CATALOG[modelId];
    const front = this.spec.radius + 0.12;
    this.mounts = {
      cockpit: { eye: new THREE.Vector3(), target: new THREE.Vector3(), fov: this.eye.fov },
      hood: { eye: new THREE.Vector3(0, -0.25, -front), target: new THREE.Vector3(0, -1.5, -front - 20), fov: 68 },
    };
    const shell = (this.shell = shellOf(modelId));
    const model = passengerOf(modelId);
    this.paint = machineMaterials(shell.livery, 0, this.spec.width / 2, shell.sheet, new THREE.Vector3(0, -9, 0));
    this.cloth = clothMaterials(model.cloth);
    this.root.name = `ride-${modelId}`;
    this.palette = new Palette(shell.bones.size);
    this.body = skinnedMesh(skinGeometry(shell.skin, true), this.paint.body, this.palette, shell.skin.data.shadowCount);
    this.body.name = 'ride-machine';
    this.rider = skinnedMesh(skinGeometry(model.skin, false), this.cloth.body, this.people, model.skin.data.shadowCount);
    this.rider.name = 'ride-rider';
    // As big as the machine, whatever size they were modelled.
    const { radius, width } = this.spec;
    const box = new THREE.Box3(new THREE.Vector3(-width / 2, -radius, -radius), new THREE.Vector3(width / 2, radius, radius));
    this.body.geometry.boundingBox = box;
    this.rider.geometry.boundingBox = box;
    this.root.add(this.body, this.rider);

    this.plastic = modelId === 'giant_tire' ? null : new ClearPlastic();
    if (isBall(shell)) {
      this.clear = ballMesh(this.plastic!, this.palette, shell.clear);
      this.clear.geometry.boundingBox = box;
      this.root.add(this.clear);
      this.rig = new BallRig(shell, this.palette, this.plastic!);
    } else if (this.plastic) {
      this.drum = drumMesh(this.plastic, this.palette, radius - 0.03, width / 2 - 0.02);
      this.drum.geometry.boundingBox = box;
      this.drum.visible = false;
      this.root.add(this.drum);
      this.rig = new WheelRig(shell, this.palette);
    } else this.rig = new TireRig(shell, this.palette);

    this.passenger = passengerFor(modelId, this.people);
    this.rider.onBeforeRender = (_renderer, _scene, camera) => {
      this.passenger.watch(camera.matrixWorld);
      if (!this.isParked) return;
      const now = performance.now();
      this.idle(Math.min(0.05, (now - this.lastSeen) / 1000));
      this.lastSeen = now;
    };
    this.fx = new RollerEffects(shell.chips, this.paint.body);
    this.effects = this.fx.root;
    this.effects.name = `ride-effects-${modelId}`;
    this.isFree = new Uint8Array(shell.skin.data.position.length / 3);
    this.scratch = new Float32Array(shell.skin.data.groupCount * 3);
    this.holdOn();
    this.frame = {
      dt: 0, state: { linearVelocity: this.fx.velocity }, root: this.root, groundPoint: this.fx.groundPoint, groundNormal: this.fx.groundNormal, isFresh: true,
      motion: this.still, shell: this.shellAt, shellTurn: this.shellTurn, isInside: false, isWrecked: false, runs: 0,
    };
    this.rigFrame = { dt: 0, time: 0, motion: this.still, turned: 0, shell: this.shellAt, roll: 0, gravity: this.gravity, toRoot: this.toRoot, runs: 0 };
    this.showStatic(pose());
  }

  private holdOn(): void {
    this.isFree.fill(0);
    for (const name of this.rig.unbent) this.free(name);
  }

  private free(name: string): void {
    const range = this.shell.ranges.get(name);
    if (range) this.isFree.fill(1, range[0], range[1]);
  }

  get isOnSnow(): boolean {
    return this.fx.isOnSnow;
  }

  set isOnSnow(isOnSnow: boolean) {
    this.fx.isOnSnow = isOnSnow;
  }

  /** Rain, or anything else that leaves the road wet. */
  get isWet(): boolean {
    return this.fx.isWet;
  }

  set isWet(isWet: boolean) {
    this.fx.isWet = isWet;
    if (this.plastic) this.plastic.own.uWet.value = isWet ? 1 : 0;
  }

  /** True while the camera is `eye`: whoever is inside gets out of the way. */
  setCockpitView(isInside: boolean): void {
    this.isInside = isInside;
    this.fx.particles.near.set(isInside ? 0.5 : 1.2, isInside ? 1.7 : 4.5);
    if (this.plastic && this.clear) this.plastic.own.uInside.value = isInside ? 1 : 0;
  }

  /** On display, at the bottom of its first run. */
  showStatic(ground: Pose): void {
    const { still } = this;
    for (const p of [still.shell, still.carriage] as { position: THREE.Vector3; rotation: THREE.Quaternion }[]) {
      p.rotation.copy(ground.rotation as THREE.Quaternion);
      p.position.set(0, this.spec.radius, 0).applyQuaternion(p.rotation).add(ground.position as THREE.Vector3);
    }
    still.passenger = this.spec.passenger === 'turns' ? 'wedged' : 'running';
    this.fx.standOn({ point: ground.position, normal: v1.set(0, 1, 0).applyQuaternion(ground.rotation as THREE.Quaternion), surface: 'asphalt', slip: 0 });
    this.fx.velocity.set(0, 0, 0);
    this.lastRoll = 0;
    this.follow(still, 0);
    this.heading = Math.atan2(-v1.set(0, 0, -1).applyQuaternion(this.root.quaternion).x, -v1.z);
    this.look(still, 0);
    this.rig.place(this.rigFrame);
    this.isParked = true;
    this.lastSeen = performance.now();
    this.idle(0);
  }

  private idle(dt: number): void {
    Object.assign(this.frame, { dt, motion: this.still, isInside: this.isInside, isWrecked: false, runs: this.runs });
    this.passenger.idle(this.frame);
  }

  /** Puts the root where the carriage is, and works out how the shell sits in it. */
  private follow(motion: RollerMotion, dt: number): void {
    const { root, shellTurn, rigFrame } = this;
    // Once a ball has burst there is only the hamster, and shadows and the camera's attention are better off with him.
    const alone = this.clear && motion.passenger === 'out' ? motion.outside : undefined;
    const middle = (alone ?? motion.carriage).position as THREE.Vector3;
    root.quaternion.copy(motion.carriage.rotation as THREE.Quaternion);
    q1.copy(root.quaternion).invert();
    // Physics sends plain numbers, which `copy` takes and `multiply` does not.
    shellTurn.copy(motion.shell.rotation as THREE.Quaternion).premultiply(q1);
    this.gravity.set(0, -1, 0).applyQuaternion(q1);
    const roll = this.modelId === 'hamster_ball' ? motion.roll : -2 * Math.atan2(shellTurn.x, shellTurn.w);
    const turned = this.isFresh ? 0 : roll - this.lastRoll - Math.PI * 2 * Math.round((roll - this.lastRoll) / (Math.PI * 2));
    this.lastRoll = roll;
    // What is not round goes up and down.
    const rise = this.rig.buckle.isTrue ? 0 : this.rig.buckle.rise(roll) * this.spec.radius * (1 - smoothstep(motion.toppled01, 0.2, 0.7));
    this.lift = lerp(this.lift, rise, dt > 0 ? ease(45, dt) : 1);
    root.position.copy(middle).add(v1.set(0, this.lift, 0).applyQuaternion(root.quaternion));
    if (alone) root.position.y += this.spec.radius - 0.42;
    v1.subVectors(motion.shell.position as THREE.Vector3, middle).applyQuaternion(q1);
    if (alone) v1.y -= this.spec.radius - 0.42;
    this.shellAt.compose(v1, shellTurn, ONE);
    root.updateMatrixWorld(true);
    this.toRoot.copy(root.matrixWorld).invert();
    Object.assign(rigFrame, { dt, time: this.time, motion, turned, roll, runs: this.runs });
  }

  /** Where it touches the road, from the slots a car has for its wheels. */
  private touching({ wheels, roller }: RollerVehicle): Contact | null {
    const { contact } = this;
    const [a, b] = [wheels[0]!, wheels[1]!];
    if (!a.isGrounded) return null;
    contact.point.copy(a.contactPoint as THREE.Vector3).lerp(b.contactPoint as THREE.Vector3, 0.5);
    contact.surface = a.surface;
    contact.slip = Math.min(1, a.slip);
    v1.subVectors(roller.carriage.position as THREE.Vector3, contact.point).normalize();
    // Leaning over, the line to the middle says little about the road.
    if (v1.y > 0.85) contact.normal.copy(v1);
    return contact;
  }

  update(dtSeconds: number, state: VehicleState | RollerVehicle, damage: DamageState): void {
    if (!state.roller) return;
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    const { roller: motion } = state;
    const contact = this.touching(state as RollerVehicle);
    const { fx, rig, frame, spec } = this;
    this.time += dt;
    this.isParked = false;
    fx.velocity.copy(state.linearVelocity as THREE.Vector3);
    fx.standOn(contact);
    this.follow(motion, dt);

    const isCatchUp = this.isFresh || this.arrivals > CATCH_UP;
    const { totaledPercent: total, isWrecked } = damage;
    rig.wear(total, isWrecked, this.due);
    this.shed(dt, isCatchUp);
    rig.place(this.rigFrame);
    this.stepBits(dt);
    if (this.isBent) {
      this.isBent = false;
      rig.buckle.shape(this.body.geometry, this.shell.skin.data, spec.radius, spec.radius * 0.3, this.isFree, this.scratch);
    }
    if (rig instanceof WheelRig && this.drum) {
      this.drum.visible = rig.blur > 0.02;
      this.plastic!.own.uWire.value = rig.blur * 0.36;
    }
    if (rig instanceof BallRig && contact) {
      const { surface } = contact;
      const isSoft = surface === 'grass' || surface === 'rock' || fx.isOnSnow;
      if (isSoft) rig.cake(clamp(fx.velocity.length() / 30, 0, 1) * 0.08, dustOf(surface, fx.isOnSnow), dt);
    }

    Object.assign(frame, { dt, motion, isFresh: this.isFresh, isInside: this.isInside, isWrecked, runs: this.runs });
    this.passenger.update(frame);
    if (this.passenger.spilledAt) {
      fx.coffee(this.passenger.spilledAt);
      this.passenger.spilledAt = null;
    }
    // What is left of a ball lands where he does.
    if (this.clear && motion.passenger === 'out') fx.standOn({ point: this.passenger.touched, normal: this.passenger.touchedNormal, surface: 'asphalt', slip: 0 });

    this.paint.bodyUniforms.uGrime.value = smoothstep(total, 8, 95) * (spec.modelId === 'giant_tire' ? 0.5 : 0.8);
    this.cloth.bodyUniforms.uGrime.value = smoothstep(total, 15, 100) * 0.7;
    const tread = rig instanceof TireRig ? 0.3 + 0.9 * rig.grip : 0.18;
    const metal = spec.modelId === 'hamster_wheel' ? 0.25 + 0.75 * smoothstep(total, 10, 70) : 0;
    fx.update(dt, contact, motion.spin * spec.radius, spec.width * (this.clear ? 0.1 : 0.42), tread, metal, this.root.position);
    this.look(motion, dt);
    this.arrivals = 0;
    this.isFresh = this.hasSolidHit = false;
  }

  /** One frame for everything that has come off. */
  private stepBits(dt: number): void {
    const { fx, root } = this;
    for (const { isGone, body } of this.rig.bits) {
      if (!isGone || !body.active || body.isAsleep) continue;
      if (body.position.distanceToSquared(root.position) < 100) {
        body.planePoint.copy(fx.groundPoint);
        body.planeNormal.copy(fx.groundNormal);
      }
      stepLooseBody(body, dt);
    }
  }

  // ------------------------------------------------------------------ damage

  /** `localPoint` is on the shell, spin and all. Everything lasting follows from the event alone, so replays match. */
  applyImpact(event: ImpactEvent): void {
    const { damagePoints, kind, worldNormal } = event;
    const severity = clamp(event.severity, 0, 1);
    const isLive = !this.isFresh && ++this.arrivals <= CATCH_UP;
    if (isLive) {
      this.fx.impact(event, this.clear ? 0 : this.modelId === 'giant_tire' ? 0.25 : 1);
      this.hasSolidHit ||= kind !== 'scrape' && damagePoints > 1;
      if (this.clear && damagePoints > 1) this.fx.splinters(event.worldPoint, Math.round(4 + severity * 16), 0.12);
      if (worldNormal.y > 0.7 && event.surface !== 'prop') this.fx.standOn({ point: event.worldPoint, normal: v1.copy(worldNormal as THREE.Vector3).normalize(), surface: event.surface, slip: 0 });
      if (kind !== 'scrape') this.passenger.jolt(severity, v2.copy(worldNormal as THREE.Vector3).applyQuaternion(q1.copy(this.root.quaternion).invert()));
    }
    if (damagePoints <= 0.05) return;
    // A blow from everywhere at once, such as a bottle going up, leaves its mark on the total alone.
    if (v1.copy(event.localPoint as THREE.Vector3).lengthSq() < 0.01) return;
    this.rig.strike(v1, damagePoints * (kind === 'crash' ? 1 : 0.5), severity);
    this.isBent = true;
  }

  /** Nothing can be bolted on to these, so nothing bolted on can come off. */
  losePart(_event: LostPartEvent): void {}

  private shed(dt: number, isCatchUp: boolean): void {
    this.shedIn -= dt;
    const { due } = this;
    // A wreck goes off all at once; before that, pieces leave one by one.
    let most = isCatchUp || (this.clear && due.length > 20) ? Infinity : due.length > 20 ? 14 : this.hasSolidHit ? 4 : this.shedIn <= 0 ? 1 : 0;
    if (due.length > 0) this.isBent = true;
    while (due.length > 0 && most-- > 0) {
      this.release(due.shift()!, !isCatchUp);
      this.shedIn = SHED_S;
    }
  }

  private release(bit: Bit, isLive: boolean): void {
    const { body, center, bones } = bit;
    bit.isGone = bit.isLoose = true;
    for (const name of bit.names) this.free(name);
    if (!isLive) return;
    m1.multiplyMatrices(this.root.matrixWorld, this.palette.matrices[bones[0]!]!).decompose(v1, body.rotation, v2);
    body.position.copy(center).applyMatrix4(m1);
    // It carries on as the rim was going, which at the top is twice as fast as everybody else.
    v1.set(-this.rigFrame.motion.spin, 0, 0).applyQuaternion(this.root.quaternion);
    v2.subVectors(body.position, this.root.position);
    v3.crossVectors(v1, v2).clampLength(0, 9);
    const { velocity } = this.fx;
    body.velocity.copy(velocity).multiplyScalar(0.86).add(v3.multiplyScalar(0.6)).addScaledVector(v2.normalize(), 1.6 + Math.random() * 2);
    body.velocity.y = clamp(body.velocity.y + 1.6 + Math.random() * 1.8, -4, Math.max(0, velocity.y) * 0.7 + 6);
    body.spin.set(rand(8), rand(6), rand(8));
    body.launch();
    body.planePoint.copy(this.fx.groundPoint);
    body.planeNormal.copy(this.fx.groundNormal);
  }

  // ------------------------------------------------------------------ camera

  /**
   * Where to look from. Three things make people ill in here, and none of them gets through: the spin, a lean of more
   * than a few degrees, and a heading that goes round like a dropped coin's.
   */
  private look(motion: RollerMotion, dt: number): void {
    const { eye, fx, modelId } = this;
    const { at, pitch, lean } = EYES[modelId];
    const carriage = motion.carriage.rotation as THREE.Quaternion;
    const { x: vx, z: vz } = fx.velocity;
    const speed = Math.hypot(vx, vz);
    const ahead = v1.set(0, 0, -1).applyQuaternion(carriage);
    const slope = Math.asin(clamp(ahead.y, -1, 1));
    const isUp = motion.toppled01 < 0.25;
    // The first frame of a run is a cut, not a pan.
    const towards = (rate: number): number => (this.isFresh ? 1 : ease(rate, dt));
    if (isUp || speed > 2) {
      const goal = isUp ? Math.atan2(-ahead.x, -ahead.z) : Math.atan2(-vx, -vz);
      const turn = goal - this.heading;
      const step = (turn - Math.PI * 2 * Math.round(turn / (Math.PI * 2))) * towards(isUp ? 14 : 2);
      this.heading += this.isFresh ? step : clamp(step, -MOST_TURN * dt, MOST_TURN * dt);
    }
    const tilt = Math.asin(clamp(v2.set(1, 0, 0).applyQuaternion(carriage).y, -1, 1)) * lean;
    this.tilt = lerp(this.tilt, MOST_LEAN * Math.tanh(tilt / MOST_LEAN), towards(8));
    this.slope = lerp(this.slope, isUp ? clamp(slope * 0.6, -0.35, 0.35) : 0, towards(6));
    // Somebody's head, not a tripod: a slow sway, and no more of it than a deep breath.
    const going = smoothstep(speed, 1, 14);
    const sway = Math.sin(this.time * 1.9) * 0.013 * going;
    eye.rotation.setFromEuler(e1.set(this.slope - THREE.MathUtils.degToRad(pitch) + Math.sin(this.time * 2.7) * 0.005 * going, this.heading, this.tilt + sway, 'YXZ'));
    v1.set(at[0] + sway * 1.4, at[1] + Math.sin(this.time * 3.8) * 0.008 * going, at[2]).applyQuaternion(q2.setFromEuler(e1.set(0, this.heading, this.tilt, 'YXZ')));
    eye.position.copy(motion.carriage.position as THREE.Vector3).add(v1);
    const { cockpit } = this.mounts;
    q1.copy(carriage).invert();
    cockpit.eye.copy(v1).applyQuaternion(q1);
    cockpit.target.set(0, 0, -20).applyQuaternion(eye.rotation).applyQuaternion(q1).add(cockpit.eye);
  }

  // ------------------------------------------------------------------ lifecycle

  /** Good as new. Whoever is inside is not. */
  repair(): void {
    this.rig.reset();
    this.passenger.reset();
    this.fx.reset();
    this.due.length = 0;
    this.holdOn();
    const { data } = this.shell.skin;
    for (const [name, rest] of [['position', data.position], ['normal', data.normal]] as const) {
      const a = this.body.geometry.getAttribute(name);
      (a.array as Float32Array).set(rest);
      a.needsUpdate = true;
    }
    this.time = this.shedIn = this.arrivals = this.lastRoll = this.lift = 0;
    this.isFresh = true;
    this.isBent = this.hasSolidHit = false;
    for (const { bodyUniforms } of [this.paint, this.cloth]) bodyUniforms.uGrime.value = 0;
    if (this.drum) this.drum.visible = false;
    this.showStatic({ position: v3.set(0, -this.spec.radius, 0).applyQuaternion(this.root.quaternion).add(this.root.position).clone(), rotation: this.root.quaternion.clone() });
  }

  dispose(): void {
    this.root.removeFromParent();
    this.fx.dispose();
    for (const mesh of [this.body, this.rider, this.clear, this.drum]) mesh?.geometry.dispose();
    this.palette.dispose();
    this.people.dispose();
    this.paint.dispose();
    this.cloth.dispose();
    this.plastic?.dispose();
  }
}

function pose(): { position: THREE.Vector3; rotation: THREE.Quaternion } {
  return { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };
}
