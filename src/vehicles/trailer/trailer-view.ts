import * as THREE from 'three';
import type { DamageZone, ImpactEvent, TrailerState, Vec3, WheelState } from '../../shared/contract.ts';
import type { TrailerSpec } from '../../shared/vehicle-catalog.ts';
import { applyDent, findSurface } from '../damage/dents.ts';
import type { Cell, Dent, DentableMesh } from '../damage/dents.ts';
import { dentFor, pushFrom } from '../damage/impact.ts';
import { Panel } from '../damage/panels.ts';
import type { PanelRule } from '../damage/panels.ts';
import { Load, speedAt } from '../effects/load.ts';
import type { Gate, LoadDef, Stowed } from '../effects/load.ts';
import { LooseBody } from '../effects/loose-bodies.ts';
import { CarMaterials } from '../materials.ts';
import { lerp } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import type { PartData } from '../mesh/part-builder.ts';
import { BOGIE, DUCK_HEIGHT, SHEETS, trailerMeshes, TWIN } from './trailer-mesh.ts';
import type { SheetName } from './trailer-mesh.ts';

/** What the trailer borrows from the vehicle that pulls it. */
export interface TrailerHost {
  root: THREE.Group;
  effects: THREE.Group;
  wheel: PartData;
  addDentable(data: PartData, material: THREE.Material, name: string, parent: THREE.Object3D): DentableMesh;
  addInstanced(data: PartData, material: THREE.Material, count: number, parent: THREE.Object3D): THREE.InstancedMesh;
  detach(dent: DentableMesh, body: LooseBody): void;
  copyGround(body: LooseBody): void;
  stepPart(mesh: THREE.Mesh, body: LooseBody, dt: number): void;
  stepInstances(mesh: THREE.InstancedMesh, bodies: LooseBody[], dt: number): void;
  sparks(at: THREE.Vector3, count: number): void;
  scrap(points: number, severity: number, at: Vec3): void;
}

/** Doors first, then the walls. Points of damage to the trailer are small: it is mostly air. */
const RULES: Record<SheetName, PanelRule> = {
  doorR: { zone: 'rear', share: 0.8, loose: 2.5, gone: 7 },
  doorL: { zone: 'rear', share: 0.8, loose: 3, gone: 8 },
  sideRR: { zone: 'right', share: 0.7, loose: 4, gone: 8.5 },
  sideLR: { zone: 'left', share: 0.7, loose: 4, gone: 8.5 },
  sideRF: { zone: 'right', share: 0.6, loose: 5, gone: 10 },
  sideLF: { zone: 'left', share: 0.6, loose: 5, gone: 10 },
  roof: { zone: 'roof', share: 0.7, loose: 5, gone: 10 },
  front: { zone: 'front', share: 0.7, loose: 7, gone: 14 },
};

/** Loads by the sheet that keeps them in: ducks, then parcels. */
const LOADS: readonly (readonly [SheetName, number, number])[] = [
  ['doorR', 4, 2],
  ['doorL', 4, 2],
  ['sideRR', 5, 3],
  ['sideLR', 5, 3],
  ['sideRF', 5, 3],
  ['sideLF', 5, 3],
  ['roof', 6, 0],
];
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const X = new THREE.Vector3(1, 0, 0);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const m1 = new THREE.Matrix4();
const e1 = new THREE.Euler();
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;
/** Repeatable scatter for the stowage. */
const jitter = (n: number): number => (Math.abs(Math.sin(n * 127.1) * 43758.5453) % 1) - 0.5;

/** A box trailer: it dents, sheds its walls one by one, and what was behind them falls out. */
export class TrailerView {
  readonly root = new THREE.Group();
  readonly materials: CarMaterials;
  readonly dentables: DentableMesh[] = [];
  private readonly spec: TrailerSpec;
  private readonly host: TrailerHost;
  private readonly half: Vec3;
  /** Nobody rides in here, so nothing is spared. */
  private readonly cell: Cell = { y: 100, x: 100 };
  private readonly panels: Panel<SheetName>[] = [];
  private readonly bodies = new Map<Panel<SheetName>, LooseBody>();
  private readonly wheels: THREE.InstancedMesh;
  private readonly looseWheels: THREE.InstancedMesh;
  private readonly wheelBodies: LooseBody[] = [];
  private readonly wheelGone = [false, false];
  private readonly loads: readonly Load[];

  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  private isHitched = true;
  private time = 0;

  private readonly jobs: (Dent | Panel<SheetName>)[] = [];
  private nextJob = 0;
  private readonly due: Panel<SheetName>[] = [];
  private shedTimer = 0;
  private readonly zonePoints: Record<DamageZone, number> = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };
  /** Small knocks saved up until they make a dent worth having. */
  private owed = 0;
  private hits = 0;

  constructor(spec: TrailerSpec, host: TrailerHost) {
    this.spec = spec;
    this.host = host;
    this.half = spec.halfExtents;
    const { chassis, sheets, duck, parcel, livery } = trailerMeshes(spec);
    this.materials = new CarMaterials(livery, spec.halfExtents.x, spec.halfExtents.z, new THREE.Vector3(0, 0, -99));
    this.root.name = 'trailer';
    host.root.add(this.root);
    const { body } = this.materials;
    this.dentables.push(host.addDentable(chassis, body, 'trailer', this.root));
    for (const name of SHEETS) this.addSheet(name, host.addDentable(sheets[name], body, `trailer-${name}`, this.root));
    this.wheels = host.addInstanced(host.wheel, body, 8, this.root);
    this.looseWheels = host.addInstanced(host.wheel, body, 8, host.effects);
    this.wheels.name = 'trailer-wheels';
    this.looseWheels.name = 'trailer-loose-wheels';
    for (let k = 0; k < 8; k++) {
      const b = new LooseBody();
      b.isWheel = true;
      b.half.set(spec.wheelWidth / 2, spec.wheelRadius, spec.wheelRadius);
      this.wheelBodies.push(b);
    }
    this.loads = this.stow(duck, parcel).map((def) => new Load(def, host.addInstanced(def.mesh, body, def.items.length, host.effects)));
    this.loads.forEach((load, i) => (load.mesh.name = i ? 'parcels' : 'ducks'));
    this.looseWheels.visible = false;
  }

  private addSheet(name: SheetName, dent: DentableMesh): void {
    this.dentables.push(dent);
    const p = new Panel<SheetName>(name, dent, RULES[name]);
    const { x, y, z } = this.half;
    if (name === 'doorR' || name === 'doorL') {
      const side = name === 'doorR' ? 1 : -1;
      p.pivot.set(side * x, 0, z);
      p.axis.set(0, 1, 0);
      p.max = -2.1 * side;
      p.sag = 0.55;
    } else if (name === 'roof') {
      // Peels up from the front, where the wind gets under it.
      p.pivot.set(0, y, z);
      p.max = -0.16;
      p.sag = 0.4;
    } else if (name === 'front') {
      p.pivot.set(0, -y, -z);
      p.max = -0.4;
      p.sag = 0.3;
    } else {
      const side = name.startsWith('sideR') ? 1 : -1;
      p.pivot.set(side * x, y, 0);
      p.axis.set(0, 0, 1);
      p.max = 0.75 * side;
      p.sag = 0.3;
    }
    this.panels.push(p);
    this.bodies.set(p, new LooseBody());
  }

  /** Ducks along the aisle and on top, parcels against the wall that holds them in. */
  private stow(duck: PartData, parcel: PartData): LoadDef[] {
    const { x, y, z } = this.half;
    const floor = -y + 0.13;
    const [ducks, parcels]: [Stowed[], Stowed[]] = [[], []];
    for (const [sheet, duckCount, parcelCount] of LOADS) {
      const isDoor = sheet.startsWith('door');
      const isRoof = sheet === 'roof';
      const side = sheet.includes('R') ? 1 : -1;
      const [z0, z1] = isDoor ? [z - 1.0, z - 0.32] : isRoof ? [-z + 0.6, z - 1.6] : sheet.endsWith('F') ? [-z + 0.5, -0.4] : [0.3, z - 1.4];
      const out: V3 = isDoor ? [0, 0.5, 1] : isRoof ? [0, 1.4, 0] : [side, 0.5, 0];
      for (let k = 0; k < parcelCount; k++) {
        const s = 0.55 + jitter(parcels.length + 1) * 0.3;
        parcels.push({ gate: sheet, out, turn: jitter(parcels.length + 5) * 0.5, size: [s * 1.2, s, s * 1.1], at: [side * (x - 0.44), floor + s / 2, lerp(z0, z1, (k + 0.5) / parcelCount)] });
      }
      for (let k = 0; k < duckCount; k++) {
        const seed = ducks.length + 1;
        const isUp = k % 2 === 1;
        ducks.push({
          gate: sheet,
          out,
          turn: jitter(seed + 7) * 5,
          at: [isRoof ? jitter(seed + 3) * 0.5 : side * (isUp ? x - 0.44 : 0.3), floor + DUCK_HEIGHT * (isRoof ? 1.5 : isUp ? 1.55 : 0.5), lerp(z0, z1, (k + 0.5) / duckCount)],
        });
      }
    }
    return [
      { mesh: duck, half: [DUCK_HEIGHT * 0.46, DUCK_HEIGHT * 0.46, DUCK_HEIGHT * 0.46], bounce: 0.68, items: ducks },
      { mesh: parcel, half: [0.5, 0.5, 0.5], bounce: 0.3, items: parcels },
    ];
  }

  // ------------------------------------------------------------------ posing

  /** Behind a parked tractor whose origin is `height` above level ground. */
  park(height: number): void {
    const { hitch, pin, axleZ, wheelRadius } = this.spec;
    // It stands level on its own wheels when the hitch is at the height it was built for.
    const level = -pin.y + 1.2;
    const pitch = Math.asin(THREE.MathUtils.clamp((height + hitch.y - (level + pin.y)) / (axleZ - pin.z), -0.3, 0.3));
    this.root.quaternion.setFromAxisAngle(X, pitch);
    v1.copy(pin).applyQuaternion(this.root.quaternion);
    this.root.position.copy(hitch).sub(v1);
    const hub = -level + wheelRadius;
    for (let side = 0; side < 2; side++) this.placeWheels(side, v1.set((side ? 1 : -1) * this.spec.trackWidth * 0.5, hub, axleZ), 0, 1, this.wheelGone[side]!);
    this.wheels.instanceMatrix.needsUpdate = true;
    for (const p of this.panels) p.settle();
    this.velocity.set(0, 0, 0);
    this.spin.set(0, 0, 0);
  }

  update(dt: number, s: TrailerState, isCatchUp: boolean, budgetMs: number): void {
    this.time += dt;
    this.position.copy(s.position);
    this.rotation.copy(s.rotation);
    this.velocity.copy(s.linearVelocity);
    this.spin.copy(s.angularVelocity);
    const { root } = this.host;
    q1.copy(root.quaternion).invert();
    this.root.quaternion.multiplyQuaternions(q1, this.rotation);
    this.root.position.copy(this.position).sub(root.position).applyQuaternion(q1);

    if (this.isHitched && !s.isHitched && !isCatchUp) this.host.sparks(this.toWorld(this.spec.pin, v1), 40);
    this.isHitched = s.isHitched;
    for (let side = 0; side < 2; side++) {
      const w = s.wheels[side] as WheelState;
      if (w.isDetached && !this.wheelGone[side] && !isCatchUp) this.throwWheels(side, w.localPosition);
      this.wheelGone[side] = w.isDetached;
      this.placeWheels(side, w.localPosition, w.spinAngle, w.health, w.isDetached);
    }
    this.wheels.instanceMatrix.needsUpdate = true;

    this.work(isCatchUp ? Infinity : budgetMs);
    this.shed(dt, isCatchUp);
    const speed = this.velocity.length();
    const draft = Math.min(1, (speed / 40) ** 2);
    for (const p of this.panels) {
      if (!p.isLoose || p.isGone) continue;
      // Doors swing wide in bends and slam under braking.
      p.swing(dt, this.time, draft * 0.5, p.name.startsWith('door') ? Math.sin(this.time * 5 + p.pivot.x) * 6 * draft - this.spin.y * 8 * Math.sign(p.max) : 0);
    }
    for (const load of this.loads) load.update(dt, this, this.gateOf, this.host.copyGround, this.host.stepInstances);
    for (const p of this.panels) this.host.stepPart(p.mesh, this.bodies.get(p)!, dt);
    this.host.stepInstances(this.looseWheels, this.wheelBodies, dt);
  }

  private placeWheels(side: number, hub: Vec3, spin: number, health: number, isGone: boolean): void {
    const out = side ? 1 : -1;
    q1.setFromEuler(e1.set(0, 0, (1 - health) * 0.2 * out)).multiply(q2.setFromAxisAngle(X, spin));
    if (!side) q1.multiply(FLIP);
    m1.makeRotationFromQuaternion(q1);
    for (let k = 0; k < 4; k++) this.wheels.setMatrixAt(side * 4 + k, isGone ? ZERO : m1.setPosition(this.hubAt(k, out, hub, v2)));
  }

  private hubAt(k: number, out: number, hub: Vec3, to: THREE.Vector3): THREE.Vector3 {
    return to.set(hub.x - (k & 1 ? TWIN * out : 0), hub.y, hub.z + (k & 2 ? BOGIE : -BOGIE));
  }

  private throwWheels(side: number, hub: Vec3): void {
    const out = side ? 1 : -1;
    for (let k = 0; k < 4; k++) {
      const b = this.wheelBodies[side * 4 + k]!;
      b.launch();
      this.toWorld(this.hubAt(k, out, hub, v2), b.position);
      b.rotation.copy(this.rotation);
      if (!side) b.rotation.multiply(FLIP);
      b.velocity.copy(this.velocity).add(v1.set(out * (1.2 + Math.random() * 2), 1.5 + Math.random() * 2.2, 0).applyQuaternion(this.rotation));
      b.spin.set(rand(1), rand(1), rand(1));
      this.host.copyGround(b);
      this.host.sparks(b.position, 8);
    }
    this.looseWheels.visible = true;
  }

  private toWorld(p: Vec3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(p).applyQuaternion(this.rotation).add(this.position);
  }

  // ------------------------------------------------------------------ impacts

  /** What lasts follows from the event alone, as it does for the tractor. */
  applyImpact({ zone, damagePoints, localPoint, kind, severity }: ImpactEvent, isLive: boolean): void {
    this.zonePoints[zone] += damagePoints;
    const isSolid = kind !== 'scrape' && damagePoints > 0.6;
    if (isSolid) this.hits++;
    const shake = isSolid ? damagePoints * 0.1 * (1 + Math.min(1.5, this.hits * 0.1)) : 0;
    for (const p of this.panels) {
      if (p.isGone || p.isDue) continue;
      const d = p.dent.distanceTo(localPoint);
      p.stress = Math.max(p.stress + damagePoints * Math.exp(-(d * d) / 0.5) + shake, this.zonePoints[p.rule.zone] * p.rule.share);
      if (p.stress >= p.rule.loose) p.isLoose = true;
      if (isLive) p.kick(severity * (2 + Math.random() * 3));
      if (p.stress < p.rule.gone) continue;
      p.isDue = p.isLoose = true;
      this.jobs.push(p);
    }
    this.owed += damagePoints;
    if (this.owed < 0.7) return;
    pushFrom(this.half, localPoint, zone, kind === 'crash' ? 0.7 : 1.5, v1);
    const seed = (this.hits * 1.618 + this.owed * 3.1 + this.zonePoints[zone]) % 97;
    // Thin sheet over a big empty box: it gives more than a car door does.
    const dent = dentFor(localPoint, v1, this.owed * 2.2, severity, kind === 'crash' ? 1.25 : 0.7, seed);
    dent.radius *= 1.3;
    this.jobs.push(dent);
    this.owed = 0;
  }

  private work(budgetMs: number): void {
    const { jobs } = this;
    if (this.nextJob >= jobs.length) return;
    const start = performance.now();
    do {
      const job = jobs[this.nextJob++]!;
      if (job instanceof Panel) {
        job.dent.isAttached = false;
        this.due.push(job);
        continue;
      }
      job.point = findSurface(this.dentables, job.point);
      applyDent(this.dentables, this.half, this.cell, job);
    } while (this.nextJob < jobs.length && performance.now() - start < budgetMs);
    if (this.nextJob === jobs.length) jobs.length = this.nextJob = 0;
  }

  private shed(dt: number, isCatchUp: boolean): void {
    this.shedTimer -= dt;
    while (this.due.length > 0 && (isCatchUp || this.shedTimer <= 0)) {
      this.release(this.due.shift()!, !isCatchUp);
      this.shedTimer = 0.12;
      if (!isCatchUp) return;
    }
  }

  private release(p: Panel<SheetName>, isLive: boolean): void {
    p.isGone = p.isLoose = true;
    if (!isLive) {
      // Lost before the replay's clip began, and its load with it.
      p.mesh.visible = false;
      for (const load of this.loads) load.forget(p.name);
      return;
    }
    const b = this.bodies.get(p)!;
    this.host.detach(p.dent, b);
    speedAt(this, b.position, b.velocity).multiplyScalar(0.8);
    const away = v1.copy(p.mesh.userData['centre'] as THREE.Vector3).setZ(p.name.startsWith('door') ? 3 : 0).normalize().applyQuaternion(this.rotation);
    b.velocity.addScaledVector(away, 3 + Math.min(4, this.velocity.length() * 0.08));
    b.velocity.y = Math.min(b.velocity.y + 1.5, Math.max(0, this.velocity.y) * 0.7 + 5.5);
    b.spin.set(rand(4), rand(3), rand(5));
    b.launch();
    this.host.copyGround(b);
    this.host.effects.add(p.mesh);
    this.host.stepPart(p.mesh, b, 0);
    this.host.scrap(6, 0.5, b.position);
    this.host.sparks(b.position, 14);
  }

  private readonly gateOf = (name: string): Gate => {
    const p = this.panels.find((q) => q.name === name)!;
    return p.isGone ? 'gone' : p.isLoose && Math.abs(p.angle) > 0.5 ? 'ajar' : 'shut';
  };

  // ------------------------------------------------------------------ lifecycle

  repair(): void {
    for (const p of this.panels) {
      this.bodies.get(p)!.active = false;
      p.reset();
      p.mesh.visible = true;
      if (p.mesh.parent !== this.root) this.root.add(p.mesh);
    }
    for (const d of this.dentables) d.restore();
    this.jobs.length = this.nextJob = this.due.length = 0;
    for (const zone of Object.keys(this.zonePoints) as DamageZone[]) this.zonePoints[zone] = 0;
    this.owed = this.hits = this.shedTimer = 0;
    this.wheelGone.fill(false);
    this.isHitched = true;
    for (const b of this.wheelBodies) b.active = false;
    for (const load of this.loads) load.reset();
    for (let k = 0; k < 8; k++) this.looseWheels.setMatrixAt(k, ZERO);
    this.looseWheels.visible = false;
  }

  dispose(): void {
    this.materials.dispose();
  }
}
