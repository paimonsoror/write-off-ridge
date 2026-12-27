import * as THREE from 'three';
import type { DamageState, DamageZone, ImpactEvent, LostPartEvent, ModLoadout, Pose, RideModelId, Vec3, VehicleConfig, VehicleState } from '../../shared/contract.ts';
import type { CameraMount, VehicleView } from '../../shared/view-contract.ts';
import { applyDent, DentableMesh, findSurface } from '../damage/dents.ts';
import type { Dent } from '../damage/dents.ts';
import type { CarMaterials } from '../materials.ts';
import type { V3 } from '../mesh/geo.ts';
import { LIGHT } from '../mesh/surfaces.ts';
import { Instruments } from './instruments.ts';
import { MachineRig } from './machine-rig.ts';
import type { Piece } from './machine-rig.ts';
import { machineFor } from './machines/index.ts';
import type { Machine } from './machines/machine.ts';
import { RideEffects } from './ride-effects.ts';
import { machineMaterials } from './ride-materials.ts';
import { clothMaterials } from './rider/cloth.ts';
import { RiderDriver } from './rider/driver.ts';
import type { RideFrame } from './rider/driver.ts';
import { riderFor } from './rider/riders.ts';
import { RIDER_BONES } from './rider/skeleton.ts';
import { Palette, skinGeometry, skinnedMesh } from './skin.ts';

/** `VehicleView` for machines with somebody on top. */
export type RideView = Omit<VehicleView, 'modelId' | 'showStatic'> & {
  readonly modelId: RideModelId;
  showStatic(ground: Pose, config: Omit<VehicleConfig, 'modelId'>): void;
};

const DENT_BUDGET_MS = 1.5;
/** More impacts than this between two updates is a replay catching up, not a crash. */
const CATCH_UP = 14;
/** There is no cabin to protect: anything may bend. */
const NO_CELL = { y: 10, x: 0 };

const INWARD: Record<DamageZone, readonly [number, number, number]> = {
  front: [0, 0, 1],
  rear: [0, 0, -1],
  left: [1, 0, 0],
  right: [-1, 0, 0],
  roof: [0, -1, 0],
  wheels: [0, 1, 0],
};

interface Lamp {
  channel: number;
  bone: string;
  center: THREE.Vector3;
  stress: number;
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const toRoot = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const { clamp, smoothstep } = THREE.MathUtils;
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

type Mount = CameraMount & { eye: THREE.Vector3; target: THREE.Vector3 };

function mountAt({ at, pitch, fov }: Machine['eye']): Mount {
  const a = THREE.MathUtils.degToRad(pitch);
  return { eye: new THREE.Vector3(...at), target: new THREE.Vector3(at[0], at[1] - Math.sin(a) * 20, at[2] - Math.cos(a) * 20), fov };
}

let isWarm = false;

export class MachineView implements RideView {
  readonly modelId: RideModelId;
  readonly mods: ModLoadout;
  readonly root = new THREE.Group();
  readonly effects: THREE.Group;
  readonly mounts: { readonly cockpit: Mount; readonly hood: Mount };

  private readonly machine: Machine;
  private readonly paint: CarMaterials;
  private readonly cloth: CarMaterials;
  private readonly palette: Palette;
  private readonly riderPalette = new Palette(RIDER_BONES);
  private readonly rig: MachineRig;
  private readonly driver: RiderDriver;
  private readonly fx: RideEffects;
  private readonly dials: Instruments;
  /** Vertices around the dial, which goes where they go. */
  private readonly dialMount: readonly number[];
  private readonly dialSunk = new THREE.Vector3();
  private readonly body: DentableMesh;
  private readonly rider: THREE.SkinnedMesh;
  private readonly frozen: Uint8Array;
  private readonly lamps: Lamp[] = [];
  private readonly wheelCenters: THREE.Vector3[];
  private readonly frame: RideFrame;

  private isInside = false;
  /** On show: nothing calls `update`, so the rider keeps time by the pictures taken of them. */
  private isParked = true;
  private lastSeen = 0;
  private time = 0;
  private pedalling = 0;
  private total = 0;
  private isWrecked = false;
  private isFresh = true;
  private arrivals = 0;
  private solidHits = 0;
  private hasSolidHit = false;
  private shedTimer = 0;
  private hitSeed = 1;
  /** Metalwork in the order it happened: a dent, or the name of a part that has come off and takes no more of them. */
  private readonly jobs: (Dent | string)[] = [];
  private nextJob = 0;
  private readonly due: Piece[] = [];
  private readonly rub = { points: 0, severity: 0, count: 0, at: new THREE.Vector3(), push: new THREE.Vector3() };
  private readonly zonePoints: Record<DamageZone, number> = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };

  constructor(modelId: RideModelId, mods: ModLoadout = {}) {
    this.modelId = modelId;
    this.mods = mods;
    const machine = (this.machine = machineFor(modelId));
    const model = riderFor(modelId);
    const { x, z } = machine.spec.halfExtents;
    this.paint = machineMaterials(machine.livery, machine.lift, x, z, new THREE.Vector3(...machine.engine));
    this.cloth = clothMaterials(model.cloth);
    this.root.name = `ride-${modelId}`;
    this.mounts = { cockpit: mountAt(machine.eye), hood: mountAt(machine.hood) };

    this.palette = new Palette(machine.bones.size);
    const mesh = skinnedMesh(skinGeometry(machine.skin, true), this.paint.body, this.palette, machine.skin.data.shadowCount);
    mesh.name = 'ride-machine';
    // Wheels and everything already lost keep their shape.
    this.frozen = new Uint8Array(machine.skin.data.position.length / 3);
    this.body = new DentableMesh(mesh, machine.skin.data, this.frozen);
    this.freezeWheels();

    this.rider = skinnedMesh(skinGeometry(model.skin, false), this.cloth.body, this.riderPalette, model.skin.data.shadowCount);
    this.rider.name = 'ride-rider';
    this.rider.onBeforeRender = (_renderer, _scene, camera) => {
      this.driver.watch(camera.matrixWorld);
      if (!this.isParked) return;
      const now = performance.now();
      this.driver.idle(Math.min(0.05, (now - this.lastSeen) / 1000), this.root, this.rig.bone);
      this.lastSeen = now;
    };

    this.rig = new MachineRig(machine, this.palette);
    this.driver = new RiderDriver(machine, model, this.riderPalette);
    this.dials = new Instruments(machine.dials, machine.spec.topSpeedKmh);
    this.dialMount = this.nearest(machine.dials.on, machine.dials.at, 8);
    this.fx = new RideEffects(machine, this.paint.body);
    this.effects = this.fx.root;
    this.effects.name = `ride-effects-${modelId}`;
    this.root.add(mesh, this.rider, this.dials.mesh);

    for (const p of this.rig.pieces) {
      const [lo, hi] = this.boundsOf(p.plan.bone);
      p.center.addVectors(lo, hi).multiplyScalar(0.5);
      p.body.half.subVectors(hi, lo).multiplyScalar(0.5);
    }
    this.wheelCenters = machine.wheels.map((w) => new THREE.Vector3(...w.hub));
    this.findLamps();
    this.frame = {
      dt: 0,
      state: undefined as unknown as VehicleState,
      damage: undefined as unknown as DamageState,
      root: this.root,
      bone: this.rig.bone,
      groundPoint: this.fx.groundPoint,
      groundNormal: this.fx.groundNormal,
      isFresh: true,
      isInside: false,
    };
    this.rig.rest(0);
    this.driver.settle(this.root, this.rig.bone);
    this.setLamps(0, false);
    if (!isWarm) this.warmUp();
  }

  // ------------------------------------------------------------------ construction

  private boundsOf(bone: string): [THREE.Vector3, THREE.Vector3] {
    const { position } = this.machine.skin.data;
    const [from, to] = this.machine.ranges.get(bone)!;
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = from; i < to; i++) {
      v1.fromArray(position, i * 3);
      lo.min(v1);
      hi.max(v1);
    }
    return [lo, hi];
  }

  private nearest(bone: string, at: V3, count: number): number[] {
    const { position } = this.machine.skin.data;
    const [from, to] = this.machine.ranges.get(bone)!;
    const away = (i: number): number => Math.hypot(position[i * 3]! - at[0], position[i * 3 + 1]! - at[1], position[i * 3 + 2]! - at[2]);
    // One of each corner: hard edges have several vertices in the same place.
    const corners = new Map<string, number>();
    for (let i = from; i < to; i++) corners.set([0, 1, 2].map((k) => position[i * 3 + k]!.toFixed(4)).join(), i);
    return [...corners.values()].sort((a, b) => away(a) - away(b)).slice(0, count);
  }

  private readDials(dt: number, kmh: number, rpm01: number, gear: number): void {
    const { dials, rig, machine } = this;
    dials.mesh.visible = !rig.pieces.some((p) => p.isGone && p.plan.bone === machine.dials.on);
    dials.update(dt, rig.bone(machine.dials.on), this.sinkDial(), kmh, rpm01, gear, this.total, this.time);
  }

  /** How far dents have moved the dial: sideways with the metal, but never below its highest point. */
  private sinkDial(): THREE.Vector3 {
    const { dialSunk, dialMount, body, machine } = this;
    const rest = machine.skin.data.position;
    const facing = v3.set(0, Math.sin(machine.dials.tilt), Math.cos(machine.dials.tilt));
    let highest = -Infinity;
    dialSunk.set(0, 0, 0);
    for (const i of dialMount) {
      v2.fromArray(body.position, i * 3).sub(v1.fromArray(rest, i * 3));
      highest = Math.max(highest, v2.dot(facing));
      dialSunk.addScaledVector(v2, 1 / dialMount.length);
    }
    return dialSunk.addScaledVector(facing, highest - dialSunk.dot(facing));
  }

  private freezeWheels(): void {
    this.frozen.fill(0);
    for (const w of this.machine.wheels) this.freeze(w.bone);
  }

  private freeze(bone: string): void {
    const [from, to] = this.machine.ranges.get(bone)!;
    this.frozen.fill(1, from, to);
  }

  private findLamps(): void {
    const { surf, position } = this.machine.skin.data;
    for (const [bone, [from, to]] of this.machine.ranges) {
      const sums = new Map<number, { sum: THREE.Vector3; n: number }>();
      for (let i = from; i < to; i++) {
        const channel = surf[i * 4 + 3]!;
        if (channel === LIGHT.none || channel === LIGHT.disc) continue;
        let s = sums.get(channel);
        if (!s) sums.set(channel, (s = { sum: new THREE.Vector3(), n: 0 }));
        s.sum.add(v1.fromArray(position, i * 3));
        s.n++;
      }
      for (const [channel, { sum, n }] of sums) this.lamps.push({ channel, bone, center: sum.divideScalar(n), stress: 0 });
    }
  }

  /** Let the engine compile the dent code while the garage loads, not during the first crash. */
  private warmUp(): void {
    isWarm = true;
    const { z } = this.machine.spec.halfExtents;
    for (let k = 0; k < 8; k++) {
      this.queueDent({ x: 0, y: 0, z: k % 2 ? z : -z }, v1.set(0, 0, k % 2 ? -1 : 1), 20, 0.5, 1);
      this.workMetal(Infinity);
      this.body.flush();
    }
    this.body.restore();
    this.hitSeed = 1;
  }

  // ------------------------------------------------------------------ posing

  get isOnSnow(): boolean {
    return this.fx.isOnSnow;
  }

  set isOnSnow(isOnSnow: boolean) {
    this.fx.isOnSnow = isOnSnow;
  }

  showStatic(ground: Pose, config: Omit<VehicleConfig, 'modelId'>): void {
    const { spec } = this.machine;
    this.root.quaternion.copy(ground.rotation);
    this.fx.groundPoint.copy(ground.position);
    this.fx.groundNormal.copy(UP).applyQuaternion(this.root.quaternion);
    this.root.position.copy(this.fx.groundPoint).addScaledVector(this.fx.groundNormal, spec.halfExtents.y + config.rideHeight);
    this.fx.velocity.set(0, 0, 0);
    for (const p of this.rig.pieces) p.settle();
    this.rig.rest(spec.stock.rideHeight - config.rideHeight);
    this.driver.settle(this.root, this.rig.bone);
    this.isParked = true;
    this.lastSeen = performance.now();
    this.readDials(1, 0, 0, 0);
    this.setLamps(0, false);
    this.body.flush();
  }

  setCockpitView(isInside: boolean): void {
    this.isInside = isInside;
    this.fx.particles.near.set(isInside ? 0.5 : 1.2, isInside ? 1.7 : 4.5);
  }

  private setLamps(brake: number, isReversing: boolean): void {
    const u = this.paint.bodyUniforms.uLights.value;
    const tail = brake > 0.02 && !isReversing ? 1.1 + brake * 0.8 : 0.3;
    const hazard = this.total > 72 || this.isWrecked ? (Math.sin(this.time * 9) > 0 ? 2.2 : 0) : 0;
    const flicker = this.total > 50 && Math.sin(this.time * 43) * Math.sin(this.time * 17.3) > 0.3 ? 0.08 : 1;
    u[LIGHT.headR] = 0.55 * flicker;
    u[LIGHT.headL] = 0.55;
    u[LIGHT.tailR] = tail * flicker;
    u[LIGHT.tailL] = tail;
    u[LIGHT.amberR] = u[LIGHT.amberL] = hazard;
    u[LIGHT.auxR] = u[LIGHT.auxL] = 0.4;
    for (const lamp of this.lamps) if (lamp.stress < 0) u[lamp.channel] = -1;
  }

  // ------------------------------------------------------------------ per frame

  update(dtSeconds: number, state: VehicleState, damage: DamageState): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    const { rig, fx, frame, paint, machine } = this;
    this.time += dt;
    this.isParked = false;
    this.total = damage.totaledPercent;
    this.isWrecked = damage.isWrecked;
    this.root.position.copy(state.position);
    this.root.quaternion.copy(state.rotation);
    this.root.updateMatrixWorld(true);
    toRoot.copy(this.root.matrixWorld).invert();
    fx.velocity.copy(state.linearVelocity);
    fx.trackGround(state, v1.copy(UP).applyQuaternion(this.root.quaternion));

    const isCatchUp = this.isFresh || this.arrivals > CATCH_UP;
    this.wearFixings(damage);
    this.workMetal(isCatchUp ? Infinity : DENT_BUDGET_MS);

    const cadence = Math.min(15, Math.abs(state.forwardSpeed) * 1.1) * Math.sign(state.forwardSpeed);
    this.pedalling -= cadence * dt;
    const gust = clamp((state.forwardSpeed / 40) ** 2, 0, 1);
    for (const p of rig.pieces) p.swing(dt, this.time, gust);
    rig.pose(state.wheels, this.pedalling);
    machine.wheels.forEach(({ from, bone }, i) => {
      const wheel = rig.wheels[i]!;
      const isGone = from.every((k) => state.wheels[k]!.isDetached);
      if (isGone && !wheel.isGone) this.throwWheel(i, !this.isFresh);
      wheel.isGone = isGone;
      if (!isGone) wheel.body.active = false;
      else {
        if (wheel.body.active && !wheel.body.isAsleep) fx.step(wheel.body, dt, this.root);
        rig.follow(bone, this.wheelCenters[i]!, wheel.body, toRoot);
      }
    });
    this.shed(dt, isCatchUp);
    for (const p of rig.pieces) {
      if (!p.isGone) continue;
      if (p.body.active && !p.body.isAsleep) fx.step(p.body, dt, this.root);
      rig.follow(p.plan.bone, p.center, p.body, toRoot);
    }

    Object.assign(frame, { dt, state, damage, isFresh: this.isFresh, isInside: this.isInside });
    this.driver.update(frame);
    this.mounts.cockpit.eye.copy(this.driver.eye);
    const { eye, target } = this.mounts.cockpit;
    const a = THREE.MathUtils.degToRad(machine.eye.pitch);
    target.set(eye.x, eye.y - Math.sin(a) * 20, eye.z - Math.cos(a) * 20);
    this.readDials(dt, state.speedKmh, state.rpm01, state.gear);

    this.setLamps(state.brake, state.gear < 0);
    paint.bodyUniforms.uLights.value[LIGHT.disc] = smoothstep(state.brakeHeat01, 0.42, 1) * 2.4;
    paint.bodyUniforms.uGrime.value = smoothstep(this.total, 8, 95);
    paint.bodyUniforms.uChar.value = smoothstep(this.total, 68, 100);
    this.cloth.bodyUniforms.uGrime.value = smoothstep(this.total, 15, 100) * 0.75;
    // Fires leave the rider looking surprised and rather darker than before.
    this.cloth.bodyUniforms.uChar.value = damage.isWrecked ? 0.8 : 0;

    fx.update(dt, state, damage, this.root, this.isInside);
    this.body.flush();
    this.arrivals = 0;
    this.isFresh = this.hasSolidHit = false;
  }

  // ------------------------------------------------------------------ impacts

  /** As with the cars, everything lasting follows from the event alone, so replays match. */
  applyImpact(event: ImpactEvent): void {
    const { zone, damagePoints, localPoint, kind } = event;
    const severity = clamp(event.severity, 0, 1);
    const isLive = !this.isFresh && ++this.arrivals <= CATCH_UP;
    const isSolid = kind !== 'scrape' && damagePoints > 1;
    if (isLive) {
      this.fx.impact(event, severity);
      this.hasSolidHit ||= isSolid;
      if (event.worldNormal.y > 0.7 && event.surface !== 'prop') {
        this.fx.groundPoint.copy(event.worldPoint);
        this.fx.groundNormal.copy(event.worldNormal).normalize();
      }
      if (kind !== 'scrape') this.driver.jolt(severity, v2.copy(event.worldNormal).applyQuaternion(q1.copy(this.root.quaternion).invert()));
    }
    if (damagePoints <= 0.05) return;

    this.pushFrom(localPoint, zone, v1);
    const bite = kind === 'crash' ? 1 : 0.45;
    const { rub } = this;
    if (damagePoints >= 0.8) {
      this.hammerRub();
      this.queueDent(localPoint, v1, damagePoints, severity, bite);
    } else {
      if (rub.count > 0 && rub.at.distanceToSquared(localPoint) > 0.12) this.hammerRub();
      rub.points += damagePoints;
      rub.severity = Math.max(rub.severity, severity);
      rub.at.copy(localPoint);
      rub.push.copy(v1);
      if (++rub.count >= 6 || rub.points > 0.6) this.hammerRub();
    }

    if (isSolid) this.solidHits++;
    this.zonePoints[zone] += damagePoints;
    this.bend(event, bite);
    const shake = isSolid ? damagePoints * 0.07 * (1 + Math.min(1.5, this.solidHits * 0.08)) : 0;
    for (const p of this.rig.pieces) {
      if (p.isGone || p.isDue) continue;
      const d = this.distance(p, localPoint);
      p.stress = Math.max(p.stress + damagePoints * bite * Math.exp(-(d * d) / 0.05) + shake, this.zonePoints[p.plan.zone] * p.plan.share);
      if (isLive) p.kick(severity * rand(6));
      if (p.stress >= p.plan.gone) this.unbolt(p);
    }
    for (const lamp of this.lamps) {
      if (lamp.stress < 0) continue;
      const d = v2.copy(lamp.center).sub(localPoint).length();
      lamp.stress += damagePoints * bite * Math.exp(-((Math.max(0, d - 0.1) / (0.22 + damagePoints * 0.015)) ** 2));
      if (lamp.stress <= 3.5) continue;
      lamp.stress = -1;
      if (isLive) this.fx.shards(v2.copy(lamp.center).applyMatrix4(this.rig.bone(lamp.bone)).applyMatrix4(this.root.matrixWorld), 8, 0.07);
    }
  }

  /** Which parts fit which ride is still to be decided, so nothing is fitted and nothing falls off. */
  losePart(_event: LostPartEvent): void {}

  /** Forks fold back, bars twist, and the back wheel ends up out of line. */
  private bend({ zone, localPoint: p, damagePoints }: ImpactEvent, bite: number): void {
    const { bends } = this.rig;
    const { x, z } = this.machine.spec.halfExtents;
    const force = damagePoints * bite;
    const side = clamp(p.x / x, -1, 1);
    const ahead = clamp(-p.z / z, -1, 1);
    const jitter = ((this.hitSeed * 0.37) % 1) - 0.5;
    const add = (key: keyof typeof bends, by: number, limit: number): void => {
      bends[key] = clamp(bends[key] + by, -limit, limit);
    };
    if (zone === 'front' || (zone === 'wheels' && ahead > 0.3)) {
      add('fork', force * 0.0085, 0.26);
      add('twist', (side * 0.6 + jitter) * force * 0.006, 0.12);
      add('bars', (side + jitter) * force * 0.02, 0.42);
    }
    if (zone === 'left' || zone === 'right' || zone === 'roof') {
      const from = zone === 'left' ? -1 : zone === 'right' ? 1 : jitter * 2;
      add('droop', from * force * 0.012, 0.3);
      add('bars', -from * force * 0.013, 0.42);
      add('swing', -from * Math.max(0, -ahead) * force * 0.008, 0.14);
    }
    if (zone === 'rear') add('swing', (side + jitter) * force * 0.007, 0.14);
  }

  private distance(p: Piece, at: Vec3): number {
    v2.subVectors(at as THREE.Vector3, p.center);
    const { half } = p.body;
    return Math.hypot(Math.max(0, Math.abs(v2.x) - half.x), Math.max(0, Math.abs(v2.y) - half.y), Math.max(0, Math.abs(v2.z) - half.z));
  }

  private pushFrom(p: Vec3, zone: DamageZone, out: THREE.Vector3): void {
    const { x, y, z } = this.machine.spec.halfExtents;
    const face = (v: number, half: number): number => -Math.sign(v) * Math.min(1.1, Math.abs(v) / half) ** 6;
    const inward = INWARD[zone];
    out.set(face(p.x, x) + inward[0], face(p.y, y) + inward[1], face(p.z, z) + inward[2]);
    if (out.lengthSq() < 1e-4) out.set(...inward);
    out.normalize();
  }

  /** Smaller and deeper than on a car, for its size: there is less to spread the blow. */
  private queueDent(point: Vec3, push: THREE.Vector3, points: number, severity: number, bite: number): void {
    this.hitSeed = (this.hitSeed * 1.618 + 1.3) % 97;
    this.jobs.push({
      point: { x: point.x, y: point.y, z: point.z },
      push: { x: push.x, y: push.y, z: push.z },
      depth: (0.24 * (1 - Math.exp(-points / 18)) + 0.008 * severity) * bite,
      radius: 0.2 + 0.42 * (1 - Math.exp(-points / 18)) + 0.06 * severity,
      wear: (0.35 + 0.6 * (1 - Math.exp(-points / 9))) * (bite < 1 ? 0.7 : 1),
      seed: this.hitSeed,
    });
  }

  private hammerRub(): void {
    const { rub } = this;
    if (rub.count === 0) return;
    this.queueDent(rub.at, rub.push, rub.points, rub.severity, 0.45);
    rub.points = rub.severity = rub.count = 0;
  }

  private workMetal(budgetMs: number): void {
    const { jobs, body } = this;
    if (this.nextJob >= jobs.length) return;
    const only = [body];
    const start = performance.now();
    do {
      const dent = jobs[this.nextJob++]!;
      if (typeof dent === 'string') {
        this.freeze(dent);
        continue;
      }
      dent.point = findSurface(only, dent.point);
      applyDent(only, this.machine.spec.halfExtents, NO_CELL, dent);
    } while (this.nextJob < jobs.length && performance.now() - start < budgetMs);
    if (this.nextJob === jobs.length) jobs.length = this.nextJob = 0;
  }

  private wearFixings(damage: DamageState): void {
    for (const p of this.rig.pieces) {
      if (p.isGone || p.isDue) continue;
      p.stress = Math.max(p.stress, damage.zones[p.plan.zone] * p.plan.share);
      if (!p.isLoose && p.stress >= p.plan.loose) {
        p.isLoose = true;
        p.kick(rand(2));
      }
      if (p.stress >= p.plan.gone) this.unbolt(p);
    }
  }

  private unbolt(p: Piece): void {
    p.isDue = p.isLoose = true;
    this.due.push(p);
    this.jobs.push(p.plan.bone);
  }

  /** One piece per solid hit, or one every quarter second. */
  private shed(dt: number, isCatchUp: boolean): void {
    this.shedTimer -= dt;
    while (this.due.length > 0 && (isCatchUp || this.hasSolidHit || this.shedTimer <= 0)) {
      this.release(this.due.shift()!, !isCatchUp);
      this.shedTimer = 0.25;
      if (!isCatchUp) return;
    }
  }

  private release(p: Piece, isLive: boolean): void {
    const { body, center, plan } = p;
    if (isLive) {
      this.rig.detach(plan.bone, center, body, this.root);
      v1.copy(center).setY(Math.max(0.15, center.y + 0.1)).setX(center.x + rand(0.2)).normalize().applyQuaternion(this.root.quaternion);
      const { velocity } = this.fx;
      body.velocity.copy(velocity).multiplyScalar(0.84).addScaledVector(v1, 2 + Math.min(3, velocity.length() * 0.07));
      body.velocity.y = Math.min(body.velocity.y + 1.4 + Math.random() * 1.8, Math.max(0, velocity.y) * 0.7 + 4);
      body.spin.set(rand(7), rand(6), rand(7));
      body.launch();
      this.fx.copyGround(body);
      for (let i = 0; i < 6; i++) this.fx.spark(body.position, 0.5, 0.6);
    }
    p.isGone = p.isLoose = true;
  }

  private throwWheel(i: number, isLive: boolean): void {
    const { body, plan } = this.rig.wheels[i]!;
    if (!isLive) return;
    this.rig.detach(plan.bone, this.wheelCenters[i]!, body, this.root);
    const side = plan.hub[0] === 0 ? Math.sign(rand(1)) : Math.sign(plan.hub[0]);
    v3.set(side * (0.8 + Math.random() * 1.2), 1.8 + Math.random() * 1.8, 0).applyQuaternion(this.root.quaternion);
    body.velocity.copy(this.fx.velocity).multiplyScalar(1.02).add(v3);
    body.spin.set(rand(1), rand(1), rand(1));
    body.launch();
    this.fx.copyGround(body);
    for (let k = 0; k < 14; k++) this.fx.spark(body.position, 0.5, 1);
  }

  // ------------------------------------------------------------------ lifecycle

  repair(): void {
    this.rig.reset();
    this.driver.reset();
    this.fx.reset();
    this.dials.reset();
    this.body.restore();
    this.freezeWheels();
    this.jobs.length = this.nextJob = this.due.length = 0;
    this.rub.points = this.rub.severity = this.rub.count = 0;
    for (const zone of Object.keys(this.zonePoints) as DamageZone[]) this.zonePoints[zone] = 0;
    for (const lamp of this.lamps) lamp.stress = 0;
    this.time = this.pedalling = this.total = this.arrivals = this.solidHits = this.shedTimer = 0;
    this.isWrecked = this.hasSolidHit = false;
    this.isFresh = true;
    this.hitSeed = 1;
    for (const { bodyUniforms } of [this.paint, this.cloth]) bodyUniforms.uGrime.value = bodyUniforms.uChar.value = 0;
    this.paint.bodyUniforms.uLights.value[LIGHT.disc] = 0;
    this.rig.rest(0);
    this.driver.settle(this.root, this.rig.bone);
    this.readDials(1, 0, 0, 0);
    this.setLamps(0, false);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.fx.dispose();
    this.dials.dispose();
    this.body.mesh.geometry.dispose();
    this.rider.geometry.dispose();
    this.palette.dispose();
    this.riderPalette.dispose();
    this.paint.dispose();
    this.cloth.dispose();
  }
}
