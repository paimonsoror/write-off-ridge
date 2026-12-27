import * as THREE from 'three';
import type {
  CarModelId,
  DamageState,
  DamageZone,
  ImpactEvent,
  LostPartEvent,
  ModLoadout,
  Pose,
  SurfaceKind,
  Vec3,
  VehicleConfig,
  VehicleState,
} from '../shared/contract.ts';
import { restHubY, specOf, stockConfig } from '../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import type { CameraMount, VehicleView } from '../shared/view-contract.ts';
import { resolveAtHeight, resolveVehicle, sanitizeMods } from '../mods/index.ts';
import type { ResolvedVehicle } from '../mods/index.ts';
import { buildModVisuals, stockUp } from '../mods/visual/index.ts';
import type { ModVisuals } from '../mods/visual/index.ts';
import { wheelsOf } from './cars/blueprint.ts';
import type { CarBlueprint, WheelPlace } from './cars/blueprint.ts';
import { blueprintFor } from './cars/index.ts';
import { Cockpit } from './cockpit/cockpit.ts';
import { cockpitFor } from './cockpit/interiors.ts';
import { SEATS } from './cockpit/seats.ts';
import { BoltOn, standsOn, tearSpin } from './damage/bolt-on.ts';
import { applyDent, applyFold, DentableMesh, findSurface } from './damage/dents.ts';
import type { Cell, Dent, Fold } from './damage/dents.ts';
import { dentFor, pushFrom } from './damage/impact.ts';
import { Panel, PANEL_RULES } from './damage/panels.ts';
import { dustOf, tireSmoke } from './effects/dust.ts';
import { GasEffects } from './effects/gas-effects.ts';
import { Load } from './effects/load.ts';
import type { Carrier, Gate } from './effects/load.ts';
import { LooseBody, stepLooseBody } from './effects/loose-bodies.ts';
import { FLAME, ParticlePool, PUFF, SHARD, SPARK } from './effects/particles.ts';
import { CarMaterials, CRACKS_PER_PANE } from './materials.ts';
import { PART_NAMES } from './mesh/kit.ts';
import type { PartName } from './mesh/kit.ts';
import { PartBuilder, withoutTailpipes } from './mesh/part-builder.ts';
import type { PartData } from './mesh/part-builder.ts';
import { LIGHT, PANE, PANE_COUNT, surf } from './mesh/surfaces.ts';
import { TrailerView } from './trailer/trailer-view.ts';

const SCRAP_COUNT = 72;
/** Dents are beaten in from a queue for at most about this long per frame. */
const DENT_BUDGET_MS = 2;
const FLUSH_BUDGET_MS = 1.5;
/** More impacts than this between two updates is a replay catching up, not a crash. */
const CATCH_UP = 14;
const FOLDS = 6;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const NO_MESHES: readonly DentableMesh[] = [];

const HARD: ReadonlySet<SurfaceKind> = new Set<SurfaceKind>(['asphalt', 'ramp', 'bump', 'concrete', 'metal', 'rock']);

interface Pane {
  id: number;
  centre: THREE.Vector3;
  stress: number;
  zone: DamageZone;
  share: number;
  crack: number;
  shatter: number;
  /** Bounds across and up the glass, metres. */
  min: THREE.Vector2;
  max: THREE.Vector2;
  isSide: boolean;
  /** Moves (and leaves) with this part. */
  door: Panel | null;
}

interface Lamp {
  channel: number;
  centre: THREE.Vector3;
  stress: number;
  zone: DamageZone;
}

// Scratch objects: nothing below allocates per frame.
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const m1 = new THREE.Matrix4();
const one = new THREE.Vector3(1, 1, 1);
const e1 = new THREE.Euler();
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const UP = new THREE.Vector3(0, 1, 0);

function toGeometry(d: PartData, dynamic: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const attr = (a: Float32Array, n: number, live: boolean): THREE.BufferAttribute => {
    const b = new THREE.BufferAttribute(live ? a.slice() : a, n);
    if (live) b.setUsage(THREE.DynamicDrawUsage);
    return b;
  };
  g.setAttribute('position', attr(d.position, 3, dynamic));
  g.setAttribute('normal', attr(d.normal, 3, dynamic));
  g.setAttribute('color', attr(d.color, 3, false));
  g.setAttribute('aSurf', attr(d.surf, 4, false));
  g.setAttribute('aRest', attr(d.position, 3, false));
  g.setAttribute('uv', attr(d.uv, 2, false));
  if (dynamic) g.setAttribute('aWear', attr(new Float32Array(d.position.length / 3), 1, true));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  return g;
}

/** Trim, linings and interiors are sorted to the end of each index and left out of the shadow map. */
function castPartially(mesh: THREE.Mesh, count: number): void {
  const range = mesh.geometry.drawRange;
  mesh.userData['shown'] = Infinity;
  mesh.onBeforeShadow = () => {
    range.count = count;
  };
  mesh.onAfterShadow = () => {
    range.count = mesh.userData['shown'] as number;
  };
}

function scrapGeometry(): PartData {
  const b = new PartBuilder();
  const s = surf(0xffffff, 0.5, 0.2, 0.5);
  const p = [[-0.5, 0.05, -0.4], [0.1, -0.12, -0.5], [0.5, 0.1, 0.05], [0.12, -0.05, 0.5], [-0.42, 0.14, 0.3]] as const;
  for (let i = 1; i < 4; i++) {
    b.tri(p[0], p[i]!, p[i + 1]!, s);
    b.tri(p[0], p[i + 1]!, p[i]!, s);
  }
  return b.build();
}

const smooth = (a: number, b: number, v: number): number => {
  const t = THREE.MathUtils.clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

/** Camera looking along the car, tipped down a little. */
function mountAt(eye: readonly [number, number, number], pitch: number, fov: number): CameraMount & { eye: THREE.Vector3 } {
  const a = THREE.MathUtils.degToRad(pitch);
  return { eye: new THREE.Vector3(...eye), target: { x: eye[0], y: eye[1] - Math.sin(a) * 20, z: eye[2] - Math.cos(a) * 20 }, fov };
}

/** Run when the browser has a moment, and hand back a way to call it off. */
function whenIdle(fn: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(fn, { timeout: 1200 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 200);
  return () => clearTimeout(id);
}

/** Run when the browser says there is this much of the frame left, however long that takes. */
function whenSpare(ms: number, fn: () => void): () => void {
  if (typeof requestIdleCallback !== 'function') return whenIdle(fn);
  let id = 0;
  const ask = (): void => {
    id = requestIdleCallback((deadline) => (deadline.timeRemaining() >= ms ? fn() : ask()));
  };
  ask();
  return () => cancelIdleCallback(id);
}

let isWarm = false;
let isCabinWarm = false;

export class CarView implements VehicleView {
  readonly modelId: CarModelId;
  readonly mods: ModLoadout;
  readonly root = new THREE.Group();
  readonly effects = new THREE.Group();
  isOnSnow = false;
  readonly mounts: { readonly cockpit: CameraMount & { eye: THREE.Vector3 }; readonly hood: CameraMount & { eye: THREE.Vector3 } };

  private vehicle: ResolvedVehicle;
  private spec: VehicleSpec;
  private looks: ModVisuals;
  private readonly bp: CarBlueprint;
  private readonly materials: CarMaterials;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly instanced: THREE.InstancedMesh[] = [];

  private readonly dentables: DentableMesh[] = [];
  private readonly byName = new Map<PartName, DentableMesh>();
  private readonly parents = new Map<THREE.Object3D, THREE.Object3D>();
  private readonly panels: Panel[] = [];
  private readonly boltOns: BoltOn[] = [];
  private frame: THREE.Mesh | null = null;
  private readonly panes: Pane[] = [];
  private readonly lamps: Lamp[] = [];

  private readonly wheels: THREE.InstancedMesh;
  private readonly struts: THREE.InstancedMesh;
  private readonly looseWheels: THREE.InstancedMesh;
  private readonly scrap: THREE.InstancedMesh;
  private readonly wheelPlaces: readonly WheelPlace[];
  private readonly wheelBodies: LooseBody[] = [];
  private readonly scrapBodies: LooseBody[] = [];
  private readonly panelBodies = new Map<Panel, LooseBody>();
  private readonly particles = new ParticlePool();
  private readonly gas = new GasEffects(this.particles);
  private readonly trailer: TrailerView | null;
  private readonly loads: readonly Load[];
  private nextScrap = 0;

  private cockpit: Cockpit | null = null;
  private cancelCockpit = (): void => {};
  private cancelStockUp: (() => void) | null = null;
  private isInside = false;
  private readonly cell: Cell;
  private readonly glassMeshes: THREE.Mesh[] = [];

  private readonly wheelGone = [false, false, false, false];
  private readonly groundPoint = new THREE.Vector3();
  private readonly groundNormal = new THREE.Vector3(0, 1, 0);
  private readonly velocity = new THREE.Vector3();
  /** Four wheels, then the trailer's two sides. */
  private readonly slipDebt = [0, 0, 0, 0, 0, 0];
  private smokeDebt = 0;
  private flameDebt = 0;
  private dragDebt = 0;
  private time = 0;
  private hitSeed = 1;
  /** Light contact piles up here and is hammered in once there is enough of it to see. */
  private readonly rub = { points: 0, severity: 0, bite: 0, count: 0, at: new THREE.Vector3(), push: new THREE.Vector3() };
  /** Metalwork still to do, in the order it happened: dents, and parts whose mounts gave way. */
  private readonly jobs: (Dent | Fold | Panel | BoltOn)[] = [];
  private nextJob = 0;
  /** Every dent so far, so the interior can be brought up to date when somebody climbs in. */
  private readonly history: (Dent | Fold)[] = [];
  private interiorDents = 0;
  private nextFlush = 0;
  /** Panels free to leave. Each solid hit throws one. */
  private readonly due: Panel[] = [];
  /** Bolt-ons knocked off since the last update. */
  private readonly torn: LostPartEvent[] = [];
  private shedTimer = 0;
  private hasSolidHit = false;
  private solidHits = 0;
  /** Points of solid hits so far, and how many notches the body has folded under them. */
  private strain = 0;
  private folds = 0;
  private readonly zonePoints: Record<DamageZone, number> = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };
  /** Impacts since the last update, and whether there has been one since the car was new. */
  private arrivals = 0;
  private isFresh = true;
  private total = 0;

  constructor(modelId: CarModelId, mods: ModLoadout = {}) {
    this.modelId = modelId;
    this.mods = sanitizeMods(mods);
    this.vehicle = resolveVehicle({ ...stockConfig(modelId), mods: this.mods });
    this.spec = this.vehicle.spec;
    const seat = SEATS[modelId];
    this.mounts = { cockpit: mountAt(seat.eye, seat.pitch, seat.fov), hood: mountAt(seat.hood.eye, seat.hood.pitch, seat.hood.fov) };
    this.cell = { y: Cockpit.cellY(seat.eye[1]), x: seat.eye[0] + 0.3 };
    const bp = (this.bp = blueprintFor(modelId));
    this.looks = buildModVisuals(this.vehicle, bp);
    this.materials = new CarMaterials(bp.livery, this.spec.halfExtents.x, this.spec.halfExtents.z, new THREE.Vector3(...bp.engine));
    this.root.name = `car-${modelId}`;
    this.effects.name = `car-effects-${modelId}`;

    for (const name of PART_NAMES) {
      const stock = this.looks.hides.includes(name) ? undefined : bp.parts[name];
      const data = stock && !this.looks.hasPipes ? withoutTailpipes(stock) : stock;
      if (data) this.byName.set(name, this.addDentable(data, this.materials.body, name));
    }
    // Things bolted to a moving part ride along with it.
    const hang = (child: PartName, parent: PartName): void => {
      const c = this.byName.get(child)?.mesh;
      const p = this.byName.get(parent)?.mesh;
      if (c && p) p.add(c);
    };
    hang('mirrorR', 'doorR');
    hang('mirrorL', 'doorL');
    hang('spoiler', 'trunk');
    const glass = (data: PartData | null, parent: PartName): void => {
      if (!data) return;
      const d = this.addDentable(data, this.materials.glass, `glass-${parent}`);
      d.mesh.castShadow = false;
      d.mesh.renderOrder = 2;
      this.glassMeshes.push(d.mesh);
      this.byName.get(parent)?.mesh.add(d.mesh);
    };
    glass(bp.glassFixed, 'body');
    glass(bp.glassDoorR, 'doorR');
    glass(bp.glassDoorL, 'doorL');
    this.fitBoltOns();
    for (const d of this.dentables) this.parents.set(d.mesh, d.mesh.parent!);

    this.buildPanels();
    this.buildPanes();
    this.buildLamps();

    const wheel = this.looks.wheel ?? bp.wheel;
    const strut = this.looks.strut ?? bp.strut;
    const wheelGeometry = this.own(toGeometry(wheel, false));
    this.wheelPlaces = wheelsOf(bp);
    const wheelCount = this.wheelPlaces.length;
    this.wheels = this.addInstanced(wheelGeometry, wheel, wheelCount, this.root);
    this.struts = this.addInstanced(this.own(toGeometry(strut, false)), strut, 8, this.root);
    this.looseWheels = this.addInstanced(wheelGeometry, wheel, wheelCount, this.effects);
    const scrapData = scrapGeometry();
    this.scrap = this.addInstanced(this.own(toGeometry(scrapData, false)), scrapData, SCRAP_COUNT, this.effects);
    this.scrap.castShadow = this.struts.castShadow = false;
    this.wheels.name = 'wheels';
    this.struts.name = 'struts';
    this.looseWheels.name = 'loose-wheels';
    this.scrap.name = 'scrap';
    const tint = new THREE.Color();
    for (let i = 0; i < SCRAP_COUNT; i++) {
      this.scrap.setColorAt(i, tint.setHex(bp.chipColors[i % bp.chipColors.length]!));
      this.scrapBodies.push(new LooseBody());
    }
    for (let i = 0; i < wheelCount; i++) {
      const b = new LooseBody();
      b.isWheel = true;
      b.half.set(this.spec.wheelWidth / 2, this.spec.wheelRadius, this.spec.wheelRadius);
      this.wheelBodies.push(b);
    }
    this.looseWheels.visible = this.scrap.visible = false;
    this.effects.add(this.particles.mesh);
    this.trailer = this.hitchTrailer(wheel);
    this.loads = (bp.loads ?? []).map((def) => new Load(def, this.addInstanced(this.own(toGeometry(def.mesh, false)), def.mesh, def.items.length, this.effects)));
    for (const load of this.loads) load.mesh.name = 'load';
    this.setLamps(0, false, 0, false);
    this.placeRestingWheels();
    this.trailer?.park(this.spec.halfExtents.y + this.vehicle.config.rideHeight);
    if (!isWarm) this.warmUp();
    this.cancelCockpit = whenIdle(() => this.buildCockpit());
  }

  // ------------------------------------------------------------------ construction

  /** Let the engine compile the dent code while the garage loads, not during the first crash. */
  private warmUp(): void {
    isWarm = true;
    const { z } = this.spec.halfExtents;
    for (let k = 0; k < 8; k++) {
      this.dent({ x: 0, y: 0, z: k % 2 ? z : -z }, v1.set(0, 0, k % 2 ? -1 : 1), 20, 0.5, 1);
      this.workMetal(Infinity);
      this.flush();
    }
    for (const d of this.dentables) d.restore();
    this.history.length = 0;
    this.hitSeed = 1;
  }

  /** The detailed interior is made in an idle moment in the garage, or on the spot if it is needed sooner. */
  private buildCockpit(): Cockpit {
    if (this.cockpit) return this.cockpit;
    this.cancelCockpit();
    const data = cockpitFor(this.modelId, this.bp.frame, this.spec.paint);
    this.cockpit = new Cockpit(data, this.mounts.cockpit.eye, this.materials.wear, this.materials.glassInside);
    this.root.add(this.cockpit.root);
    if (!isCabinWarm) {
      isCabinWarm = true;
      const { dent } = this.cockpit;
      const { x, y } = this.spec.halfExtents;
      for (let k = 0; k < 6; k++) {
        applyDent([dent], this.spec.halfExtents, this.cell, { point: { x: k % 2 ? x : 0, y: k % 2 ? 0 : y, z: 0 }, push: { x: k % 2 ? -1 : 0, y: k % 2 ? 0 : -1, z: 0 }, depth: 0.1, radius: 1, wear: 0, seed: k });
        dent.flush();
      }
      dent.restore();
    }
    return this.cockpit;
  }

  setCockpitView(isInside: boolean): void {
    if (isInside === this.isInside) return;
    this.isInside = isInside;
    if (isInside) {
      this.buildCockpit();
      this.dentInterior(Infinity);
    }
    this.cockpit?.show(isInside);
    // Same panes, seen from the other side.
    for (const mesh of this.glassMeshes) mesh.material = isInside ? this.materials.glassInside : this.materials.glass;
    const { mesh, data } = this.byName.get('body')!;
    mesh.geometry.drawRange.count = mesh.userData['shown'] = isInside ? data.coreCount : Infinity;
    this.particles.near.set(isInside ? 0.5 : 1.2, isInside ? 1.7 : 4.5);
    for (const p of this.panels) if (p.name === 'hood') p.reach = isInside ? 0.5 : 1;
  }

  private hitchTrailer(wheel: PartData): TrailerView | null {
    const { trailer } = this.spec;
    if (!trailer) return null;
    const view = new TrailerView(trailer, {
      root: this.root,
      effects: this.effects,
      wheel,
      addDentable: (data, material, name, parent) => this.makeDentable(data, material, name, parent),
      addInstanced: (data, material, count, parent) => {
        const mesh = this.addInstanced(this.own(toGeometry(data, false)), data, count, parent);
        mesh.material = material;
        return mesh;
      },
      detach: (dent, body) => this.detach(dent, body),
      copyGround: (body) => this.copyGround(body),
      stepPart: (mesh, body, dt) => {
        // What is still bolted on is not a loose part, even when no time passes.
        if (!body.active) return;
        if (dt > 0) this.stepPart(mesh, body, dt);
        else this.poseLoose(mesh, body);
      },
      stepInstances: (mesh, bodies, dt) => this.stepInstances(mesh, bodies, dt, false),
      sparks: (at, count) => {
        for (let k = 0; k < count; k++) this.spark(at, 0.6, 1);
      },
      scrap: (points, severity, at) => this.throwScrap(points, severity, at, UP),
    });
    // Same wiring: one set of lamps, one coat of dirt.
    view.materials.bodyUniforms.uLights.value = this.materials.bodyUniforms.uLights.value;
    return view;
  }

  private own(g: THREE.BufferGeometry): THREE.BufferGeometry {
    this.geometries.push(g);
    return g;
  }

  private addDentable(data: PartData, material: THREE.Material, name: string): DentableMesh {
    const d = this.makeDentable(data, material, name, this.root);
    this.dentables.push(d);
    return d;
  }

  private makeDentable(data: PartData, material: THREE.Material, name: string, parent: THREE.Object3D): DentableMesh {
    const mesh = new THREE.Mesh(this.own(toGeometry(data, true)), material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    castPartially(mesh, data.shadowCount);
    parent.add(mesh);
    return new DentableMesh(mesh, data);
  }

  private addInstanced(g: THREE.BufferGeometry, data: PartData, count: number, parent: THREE.Object3D): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(g, this.materials.body, count);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // White, unless told otherwise. With and without colours of their own they would need a shader each.
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    castPartially(m, data.shadowCount);
    for (let i = 0; i < count; i++) m.setMatrixAt(i, ZERO);
    parent.add(m);
    this.instanced.push(m);
    return m;
  }

  /** Bring the bolt-ons in line with `looks`: pieces that changed shape are swapped, the rest stay. */
  private fitBoltOns(): void {
    const { parts, frame } = this.looks;
    for (const bolt of [...this.boltOns]) {
      if (parts.get(bolt.part.id) === bolt.dent.data) continue;
      this.boltOns.splice(this.boltOns.indexOf(bolt), 1);
      this.dentables.splice(this.dentables.indexOf(bolt.dent), 1);
      this.parents.delete(bolt.mesh);
      this.discard(bolt.mesh);
    }
    const lid = this.byName.get('trunk');
    for (const part of this.vehicle.parts) {
      if (this.boltOns.some((b) => b.part.id === part.id)) continue;
      const dent = this.addDentable(parts.get(part.id)!, this.materials.body, part.id);
      const carrier = part.slot === 'fixture' ? this.byName.get(this.bp.fixtureOn?.[part.id] ?? 'body') : lid && standsOn(part, lid) ? lid : undefined;
      if (carrier && carrier !== this.byName.get('body')) carrier.mesh.add(dent.mesh);
      this.parents.set(dent.mesh, dent.mesh.parent!);
      this.boltOns.push(new BoltOn(part, dent));
    }
    if (this.frame?.userData['data'] === (frame ?? undefined)) return;
    if (this.frame) this.discard(this.frame);
    this.frame = null;
    if (!frame) return;
    this.frame = new THREE.Mesh(this.own(toGeometry(frame, false)), this.materials.body);
    this.frame.name = 'drop-frame';
    this.frame.castShadow = this.frame.receiveShadow = true;
    this.frame.userData['data'] = frame;
    castPartially(this.frame, frame.shadowCount);
    this.root.add(this.frame);
  }

  private discard(mesh: THREE.Mesh): void {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    this.geometries.splice(this.geometries.indexOf(mesh.geometry), 1);
  }

  /**
   * The ride height as built, mods included. It sets how low a splitter may hang and how far a
   * lifted axle is from the body.
   */
  private setRideHeight(rideHeight: number): void {
    if (Math.abs(rideHeight - this.vehicle.config.rideHeight) < 1e-4) return;
    this.vehicle = resolveAtHeight(this.vehicle.base, rideHeight);
    this.spec = this.vehicle.spec;
    this.looks = buildModVisuals(this.vehicle, this.bp);
    this.fitBoltOns();
  }

  private buildPanels(): void {
    const { hinge } = this.bp;
    for (const [name, rule] of Object.entries(PANEL_RULES) as [PartName, (typeof PANEL_RULES)['hood'] & object][]) {
      const dent = this.byName.get(name);
      if (!dent) continue;
      const p = new Panel(name, dent, rule);
      const [x0, y0, z0] = dent.min;
      const [x1, y1, z1] = dent.max;
      switch (name) {
        case 'hood':
          p.pivot.set(...hinge.hood);
          // Low enough to see the road over, even fully up.
          p.max = 0.72;
          p.sag = 0.24;
          break;
        case 'trunk': {
          p.pivot.set(...hinge.trunk);
          if (this.bp.gateSwings) {
            p.axis.set(0, 1, 0);
            p.max = 1.9;
            p.sag = 0.3;
            break;
          }
          // Drop-down tailgates hinge at the bottom, lids and hatches at the top.
          const drops = hinge.trunk[1] < (y0 + y1) / 2 - 0.05;
          p.max = drops ? 1.5 : -1.1;
          p.sag = drops ? 0.45 : 0.24;
          break;
        }
        case 'doorR':
        case 'doorL': {
          const side = name === 'doorR' ? 1 : -1;
          p.pivot.set(hinge.doorR[0] * side, hinge.doorR[1], hinge.doorR[2]);
          p.axis.set(0, 1, 0);
          p.max = 1.15 * side;
          p.sag = 0.34;
          break;
        }
        case 'mirrorR':
        case 'mirrorL':
          p.pivot.set(name === 'mirrorR' ? x0 : x1, (y0 + y1) / 2, (z0 + z1) / 2);
          p.axis.set(0, name === 'mirrorR' ? -0.6 : 0.6, name === 'mirrorR' ? -0.8 : 0.8);
          p.max = 1.2;
          p.sag = 0.5;
          break;
        default:
          // Bumpers and wings drop at one end; `loosen` picks which.
          p.pivot.set(x0, (y0 + y1) / 2, (z0 + z1) / 2);
          p.axis.set(0, 0, 1);
          p.max = 0.2;
          p.sag = 0.62;
      }
      this.panels.push(p);
      this.panelBodies.set(p, new LooseBody());
    }
  }

  private buildPanes(): void {
    const sums = Array.from({ length: PANE_COUNT }, () => ({ v: new THREE.Vector3(), n: 0, lo: new THREE.Vector3(Infinity, Infinity, Infinity), hi: new THREE.Vector3(-Infinity, -Infinity, -Infinity) }));
    for (const data of [this.bp.glassFixed, this.bp.glassDoorR, this.bp.glassDoorL]) {
      if (!data) continue;
      for (let i = 0; i < data.surf.length / 4; i++) {
        const s = sums[data.surf[i * 4 + 3]!]!;
        v1.fromArray(data.position, i * 3);
        s.v.add(v1);
        s.lo.min(v1);
        s.hi.max(v1);
        s.n++;
      }
    }
    const rules: [number, DamageZone, number, number, number, Panel | null][] = [
      [PANE.windshield, 'front', 0.55, 6, 21, null],
      [PANE.rear, 'rear', 0.75, 5, 14, null],
      [PANE.doorR, 'right', 0.8, 4, 12, this.door('doorR')],
      [PANE.doorL, 'left', 0.8, 4, 12, this.door('doorL')],
      [PANE.quarterR, 'right', 0.7, 6, 15, null],
      [PANE.quarterL, 'left', 0.7, 6, 15, null],
      [PANE.sideR, 'right', 0.6, 7, 17, null],
      [PANE.sideL, 'left', 0.6, 7, 17, null],
      [PANE.backR, 'right', 0.65, 6, 16, null],
      [PANE.backL, 'left', 0.65, 6, 16, null],
    ];
    for (const [id, zone, share, crack, shatter, d] of rules) {
      const s = sums[id]!;
      if (s.n === 0) continue;
      const isSide = id > PANE.rear;
      // Windscreens lie back: measure up the glass, not straight up.
      const slope = isSide ? 1 : Math.hypot(1, (s.hi.z - s.lo.z) / (s.hi.y - s.lo.y));
      this.materials.glassUniforms.uSlope.value[id] = slope;
      const min = new THREE.Vector2(isSide ? s.lo.z : s.lo.x, s.lo.y * slope);
      const max = new THREE.Vector2(isSide ? s.hi.z : s.hi.x, s.hi.y * slope);
      this.panes.push({ id, centre: s.v.clone().divideScalar(s.n), stress: 0, zone, share, crack, shatter, door: d, min, max, isSide });
    }
  }

  private buildLamps(): void {
    const sums = new Map<number, { v: THREE.Vector3; n: number }>();
    for (const data of Object.values(this.bp.parts)) {
      for (let i = 0; i < data.surf.length / 4; i++) {
        const channel = data.surf[i * 4 + 3]!;
        if (channel === LIGHT.none || channel === LIGHT.disc || channel === LIGHT.reverse || channel > LIGHT.auxL) continue;
        let s = sums.get(channel);
        if (!s) sums.set(channel, (s = { v: new THREE.Vector3(), n: 0 }));
        s.v.x += data.position[i * 3]!;
        s.v.y += data.position[i * 3 + 1]!;
        s.v.z += data.position[i * 3 + 2]!;
        s.n++;
      }
    }
    for (const [channel, s] of sums) {
      const centre = s.v.divideScalar(s.n);
      const zone: DamageZone = channel >= LIGHT.auxR ? (centre.y > 0.4 ? 'roof' : 'front') : channel <= LIGHT.headL ? 'front' : channel <= LIGHT.tailL ? 'rear' : 'front';
      this.lamps.push({ channel, centre, stress: 0, zone });
    }
  }

  // ------------------------------------------------------------------ posing

  showStatic(ground: Pose, config: VehicleConfig): void {
    this.root.quaternion.copy(ground.rotation);
    this.groundPoint.copy(ground.position);
    this.groundNormal.copy(UP).applyQuaternion(this.root.quaternion);
    this.setRideHeight(config.rideHeight);
    this.root.position.copy(this.groundPoint).addScaledVector(this.groundNormal, this.spec.halfExtents.y + this.vehicle.config.rideHeight);
    this.velocity.set(0, 0, 0);
    this.placeRestingWheels();
    for (const p of this.panels) p.settle();
    this.trailer?.park(this.spec.halfExtents.y + this.vehicle.config.rideHeight);
    this.setLamps(0, false, 0, false);
    this.flush();
    this.stockUp();
  }

  /** While the car stands in the garage, get the other parts ready to try on. */
  private stockUp(): void {
    if (this.cancelStockUp) return;
    const jobs = stockUp(this.vehicle.base, this.bp);
    const next = (): void => {
      if (!jobs.next().done) this.cancelStockUp = whenSpare(6, next);
    };
    this.cancelStockUp = whenSpare(6, next);
  }

  private placeRestingWheels(): void {
    const { spec } = this;
    const y = restHubY(spec, this.vehicle.config.rideHeight);
    for (let i = 0; i < 4; i++) {
      v1.set(((i % 2 ? 1 : -1) * spec.trackWidth) / 2, y, (spec.axleOffset ?? 0) + ((i < 2 ? -1 : 1) * spec.wheelbase) / 2);
      this.placeWheel(i, v1, 0, 0, 1, this.wheelGone[i]!);
    }
    this.wheels.instanceMatrix.needsUpdate = this.struts.instanceMatrix.needsUpdate = true;
  }

  /** steer about chassis Y, then roll about the axle; left wheels are turned to face outward. */
  private placeWheel(i: number, hub: Vec3, steer: number, spin: number, health: number, gone: boolean): void {
    const { wheelPlaces } = this;
    if (gone) {
      for (let k = 0; k < wheelPlaces.length; k++) if (wheelPlaces[k]!.of === i) this.wheels.setMatrixAt(k, ZERO);
      this.struts.setMatrixAt(i * 2, ZERO);
      this.struts.setMatrixAt(i * 2 + 1, ZERO);
      return;
    }
    const side = i % 2 ? 1 : -1;
    const bent = 1 - health;
    // Damaged hubs lean and wobble as they turn.
    q1.setFromEuler(e1.set(0, steer + bent * 0.1 * side + bent * 0.05 * Math.sin(spin), (this.vehicle.camber + bent * 0.2) * side + bent * 0.06 * Math.cos(spin), 'ZYX'));
    q2.setFromAxisAngle(v2.set(1, 0, 0), spin);
    q1.multiply(q2);
    if (side < 0) q1.multiply(FLIP);
    m1.makeRotationFromQuaternion(q1);
    for (let k = 0; k < wheelPlaces.length; k++) {
      const place = wheelPlaces[k]!;
      if (place.of === i) this.wheels.setMatrixAt(k, m1.setPosition(this.wheelAt(place, hub, v2)));
    }

    const { mountX, mountY, armX, armY, springRadius } = this.looks.suspension;
    const inner = hub.x - side * (this.spec.wheelWidth * 0.5 + 0.03);
    const lean = i < 2 ? 0.05 : -0.05;
    this.placeStrut(i * 2, side * mountX, Math.max(mountY, hub.y + 0.22), hub.z + lean, inner, hub.y + 0.03, hub.z + lean, springRadius);
    this.placeStrut(i * 2 + 1, side * armX, armY, hub.z - lean, inner + side * 0.05, hub.y - 0.04, hub.z, 0.026);
  }

  /** Twins and tandems move apart to make room for bigger tyres. */
  private wheelAt({ of, dx, dz }: WheelPlace, hub: Vec3, out: THREE.Vector3): THREE.Vector3 {
    const { spec, bp } = this;
    const grown = Math.max(1, spec.wheelRadius / specOf(this.modelId).wheelRadius);
    const wider = bp.wheelSet ? spec.wheelWidth / specOf(this.modelId).wheelWidth : 1;
    return out.set(hub.x - (of % 2 ? 1 : -1) * dx * wider, hub.y, hub.z + dz * grown);
  }

  private placeStrut(i: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): void {
    v2.set(bx - ax, by - ay, bz - az);
    const l = v2.length() || 1e-3;
    q1.setFromUnitVectors(UP, v2.divideScalar(l));
    m1.compose(v3.set(ax, ay, az), q1, v2.set(r, l, r));
    this.struts.setMatrixAt(i, m1);
  }

  private setLamps(brake: number, isReversing: boolean, heat: number, isWrecked: boolean): void {
    const u = this.materials.bodyUniforms.uLights.value;
    const braking = brake > 0.02 && !isReversing;
    const tail = braking ? 1.1 + brake * 0.8 : 0.26;
    // Shorted electrics: hazards flash and one lamp stutters.
    const hazard = this.total > 72 || isWrecked ? (Math.sin(this.time * 9) > 0 ? 2.2 : 0) : 0;
    const flicker = this.total > 55 && Math.sin(this.time * 43) * Math.sin(this.time * 17.3) > 0.35 ? 0.1 : 1;
    u[LIGHT.headR] = 0.42;
    u[LIGHT.headL] = 0.42 * flicker;
    u[LIGHT.tailR] = tail * flicker;
    u[LIGHT.tailL] = tail;
    u[LIGHT.reverse] = isReversing ? 1.4 : 0;
    u[LIGHT.disc] = smooth(0.42, 1, heat) * 2.4;
    u[LIGHT.amberR] = u[LIGHT.amberL] = hazard;
    u[LIGHT.auxR] = u[LIGHT.auxL] = 0.3;
    const beat = (this.time * 2.2) % 1;
    const wink = (beat * 6) % 1 < 0.6 ? 1.5 : 0.15;
    u[LIGHT.beaconR] = beat < 0.5 ? wink : 0.06;
    u[LIGHT.beaconL] = beat < 0.5 ? 0.06 : wink;
    u[LIGHT.neon] = 1.5 * flicker;
    for (const lamp of this.lamps) if (lamp.stress < 0) u[lamp.channel] = -1;
  }

  // ------------------------------------------------------------------ per frame

  update(dtSeconds: number, state: VehicleState, damage: DamageState): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    this.time += dt;
    this.cancelStockUp?.();
    this.cancelStockUp = null;
    this.total = damage.totaledPercent;
    this.root.position.copy(state.position);
    this.root.quaternion.copy(state.rotation);
    this.velocity.copy(state.linearVelocity);
    this.trackGround(state);

    for (let i = 0; i < 4; i++) {
      const w = state.wheels[i]!;
      if (w.isDetached && !this.wheelGone[i] && !this.isFresh) this.throwWheels(i, w.localPosition);
      this.wheelGone[i] = w.isDetached;
      this.placeWheel(i, w.localPosition, w.steerAngle, w.spinAngle, w.health, w.isDetached);
    }
    this.wheels.instanceMatrix.needsUpdate = this.struts.instanceMatrix.needsUpdate = true;
    this.setLamps(state.brake, state.gear < 0, state.brakeHeat01, damage.isWrecked);
    this.materials.bodyUniforms.uGrime.value = smooth(8, 95, this.total);
    this.materials.bodyUniforms.uChar.value = smooth(68, 100, this.total);

    const isCatchUp = this.isFresh || this.arrivals > CATCH_UP;
    this.wearFixings(damage, isCatchUp);
    this.workMetal(isCatchUp ? Infinity : DENT_BUDGET_MS);
    this.shed(dt, isCatchUp);
    for (const event of this.torn) this.tearOff(event, !isCatchUp);
    this.torn.length = 0;
    if (this.trailer && state.trailer) {
      this.trailer.materials.bodyUniforms.uGrime.value = this.materials.bodyUniforms.uGrime.value;
      this.trailer.update(dt, state.trailer, isCatchUp, DENT_BUDGET_MS);
    }
    this.arrivals = 0;
    this.isFresh = this.hasSolidHit = false;
    const draft = Math.min(1, (state.forwardSpeed / 48) ** 2) * (state.forwardSpeed > 0 ? 1 : 0);
    const yaw = state.angularVelocity.y * state.forwardSpeed;
    let hoodAngle = 0;
    for (const p of this.panels) {
      if (!p.isLoose || p.isGone) continue;
      const isDoor = p.name === 'doorR' || p.name === 'doorL';
      const sway = isDoor ? -yaw * 0.7 * Math.sign(p.max) + state.brake * -3 : 0;
      p.swing(dt, this.time, isDoor ? draft * 0.25 : draft, sway);
      if (p.name === 'hood') hoodAngle = p.angle;
    }
    // The bonnet camera rides on the bonnet.
    const { hood } = SEATS[this.modelId];
    this.mounts.hood.eye.y = hood.eye[1] + Math.max(0, this.bp.hinge.hood[2] - hood.eye[2]) * Math.sin(hoodAngle);

    this.wheelEffects(dt, state);
    this.engineEffects(dt, damage);
    const isPiped = this.vehicle.parts.every((p) => p.slot !== 'exhaust') || this.boltOns.some((b) => b.part.slot === 'exhaust' && !b.isGone);
    const { outlets, outletsOpen, sound, soundOpen, purge } = this.vehicle;
    this.gas.update(dt, state, this.root, this.velocity, isPiped ? outlets : outletsOpen, purge, (isPiped ? sound : soundOpen).crackle);
    this.dragSparks(dt, state);
    this.carrier.spin.copy(state.angularVelocity);
    for (const load of this.loads) load.update(dt, this.carrier, this.gateOf, this.ground, this.stepLoad);
    this.stepLoose(dt);
    this.particles.update(dt, this.groundPoint, this.groundNormal);
    this.flush(isCatchUp ? Infinity : FLUSH_BUDGET_MS);
    this.cockpit?.update(dt, state, damage, this.door('doorR'), this.door('doorL'));
  }

  private readonly carrier: Carrier = { position: this.root.position, rotation: this.root.quaternion, velocity: this.velocity, spin: new THREE.Vector3() };
  private readonly ground = (b: LooseBody): void => this.copyGround(b);
  private readonly stepLoad = (mesh: THREE.InstancedMesh, bodies: LooseBody[], dt: number): void => this.stepInstances(mesh, bodies, dt, false);
  /** `name` is a panel, the id of a fixture, or `pane:` and the number of a window. */
  private readonly gateOf = (name: string): Gate => {
    if (name.startsWith('pane:')) return this.materials.glassUniforms.uPanes.value[Number(name.slice(5))]! >= 1 ? 'gone' : 'shut';
    for (const p of this.panels) if (p.name === name) return p.isGone ? 'gone' : p.isLoose && Math.abs(p.angle) > 0.4 ? 'ajar' : 'shut';
    for (const b of this.boltOns) if (b.part.id === name) return b.isGone ? 'gone' : 'shut';
    return 'shut';
  };

  private door(name: PartName): Panel | null {
    return this.panels.find((p) => p.name === name) ?? null;
  }

  /** Rebuild normals and upload. Parts that do not fit in the time wait their turn for a frame or two. */
  private flush(budgetMs = Infinity): void {
    const { dentables } = this;
    const start = performance.now();
    if (this.isInside) this.cockpit!.dent.flush();
    for (const d of this.trailer?.dentables ?? NO_MESHES) if (d.flush() && performance.now() - start > budgetMs) return;
    for (let k = 0; k < dentables.length; k++) {
      this.nextFlush = (this.nextFlush + 1) % dentables.length;
      if (dentables[this.nextFlush]!.flush() && performance.now() - start > budgetMs) return;
    }
  }

  /** Beat in queued dents, oldest first, until the time is up. What comes out never depends on the timing. */
  private workMetal(budgetMs: number): void {
    const { jobs } = this;
    if (this.nextJob < jobs.length) {
      const start = performance.now();
      do {
        const job = jobs[this.nextJob++]!;
        if (job instanceof BoltOn) {
          job.dent.isAttached = false;
          continue;
        }
        if (job instanceof Panel) {
          job.dent.isAttached = false;
          for (const d of this.dentables) if (d.mesh.parent === job.mesh) d.isAttached = false;
          this.due.push(job);
          continue;
        }
        this.history.push(job);
        if ('sag' in job) {
          applyFold(this.dentables, job);
          continue;
        }
        job.point = findSurface(this.dentables, job.point);
        applyDent(this.dentables, this.spec.halfExtents, this.cell, job);
      } while (this.nextJob < jobs.length && performance.now() - start < budgetMs);
      if (this.nextJob === jobs.length) jobs.length = this.nextJob = 0;
    }
    // The interior follows a dent at a time; with nobody inside, only when there is nothing better to do.
    if (this.isInside) this.dentInterior(budgetMs === Infinity ? Infinity : 1);
    else if (jobs.length === 0) this.dentInterior(1);
  }

  private dentInterior(count: number): void {
    const { cockpit, history } = this;
    if (!cockpit || this.interiorDents >= history.length) return;
    const only = [cockpit.dent];
    for (let k = 0; k < count && this.interiorDents < history.length; k++) {
      const mark = history[this.interiorDents++]!;
      if ('sag' in mark) applyFold(only, mark);
      else applyDent(only, this.spec.halfExtents, this.cell, mark);
      cockpit.settle();
    }
    if (this.isInside) cockpit.dent.flush();
  }

  private trackGround(state: VehicleState): void {
    let n = 0;
    v1.set(0, 0, 0);
    for (const w of state.wheels) {
      if (!w.isGrounded || w.isDetached) continue;
      v1.x += w.contactPoint.x;
      v1.y += w.contactPoint.y;
      v1.z += w.contactPoint.z;
      n++;
    }
    if (n === 0) return;
    this.groundPoint.copy(v1).divideScalar(n);
    if (n >= 3) this.groundNormal.copy(UP).applyQuaternion(this.root.quaternion);
  }

  private wheelEffects(dt: number, state: VehicleState): void {
    const speed = this.velocity.length();
    for (let i = 0; i < 6; i++) {
      const w = i < 4 ? state.wheels[i] : state.trailer?.wheels[i - 4];
      if (!w) return;
      if (!w.isGrounded || w.isDetached) continue;
      const soft = w.surface === 'grass' || w.surface === 'rock';
      const rate = soft ? Math.min(26, speed * 1.1 + w.slip * 12) * (speed > 5 ? 1 : 0) : w.slip > 0.75 && speed > 3 ? Math.min(34, (w.slip - 0.6) * 42) : 0;
      this.slipDebt[i] = Math.min(4, this.slipDebt[i]! + rate * dt);
      while (this.slipDebt[i]! >= 1) {
        this.slipDebt[i] = this.slipDebt[i]! - 1;
        const c = w.contactPoint;
        const d = soft ? dustOf(w.surface, this.isOnSnow) : tireSmoke(this.isOnSnow);
        if (soft) {
          const k = 0.85 + Math.random() * 0.3;
          this.particles.spawn(PUFF, c.x + rand(0.12), c.y + 0.12, c.z + rand(0.12), this.velocity.x * 0.22 + rand(0.8), 0.9 + Math.random() * 1.2, this.velocity.z * 0.22 + rand(0.8), 0.45, 1.9, 0.9 + Math.random() * 0.5, d[0] * k, d[1] * k, d[2] * k, 0.55);
        } else {
          this.particles.spawn(PUFF, c.x + rand(0.08), c.y + 0.1, c.z + rand(0.08), this.velocity.x * 0.3 + rand(0.5), 0.5 + Math.random() * 0.7, this.velocity.z * 0.3 + rand(0.5), 0.38, 1.7, 0.7 + Math.random() * 0.6, d[0], d[1], d[2], 0.42 + 0.3 * Math.min(1, w.slip - 0.75));
        }
      }
    }
  }

  private engineEffects(dt: number, damage: DamageState): void {
    const t = damage.totaledPercent;
    if (t <= 65) return;
    const k = (t - 65) / 35;
    v1.set(...this.bp.engine);
    // As that end crumples the bay moves inward; keep the fire in it rather than out in front.
    const crush = Math.min(1, damage.zones[v1.z < 0 ? 'front' : 'rear'] / 35);
    const reach = this.spec.halfExtents.z - 0.25 - 0.6 * crush;
    v1.z = THREE.MathUtils.clamp(v1.z, -reach, reach);
    // With the engine in the back, the radiator is still in the nose and boils over.
    const steam = v4.set(0, 0.12, -this.spec.halfExtents.z + 0.45 + 0.4 * Math.min(1, damage.zones.front / 35)).applyQuaternion(this.root.quaternion).add(this.root.position);
    const isRearEngined = v1.z > 0;
    v1.applyQuaternion(this.root.quaternion).add(this.root.position);
    this.smokeDebt = Math.min(5, this.smokeDebt + (6 + k * 20) * dt);
    while (this.smokeDebt >= 1) {
      this.smokeDebt--;
      const isSteam = isRearEngined && Math.random() < 0.45;
      const from = isSteam ? steam : v1;
      const grey = isSteam ? 0.8 : THREE.MathUtils.lerp(0.62, 0.09, Math.min(1, k * 1.15)) * (0.85 + Math.random() * 0.3);
      v2.set(rand(0.3), 0, rand(0.22)).applyQuaternion(this.root.quaternion);
      // It keeps most of the car's speed and climbs quickly, so it streams over the roof, not through it.
      const carry = this.isInside ? 0.95 : 0.8;
      const rise = this.isInside ? 0.9 + Math.random() * 0.9 : 2 + Math.random() * 1.3;
      this.particles.spawn(PUFF, from.x + v2.x, from.y + v2.y, from.z + v2.z, this.velocity.x * carry + rand(0.35), this.velocity.y * carry + rise, this.velocity.z * carry + rand(0.35), 0.3 + k * 0.14, 0.7 + k * 0.5, 1.2 + k * 0.8, grey, grey, grey * 1.02, (0.28 + k * 0.24) * (this.isInside ? 1.1 : 1));
    }
    if (!damage.isWrecked) return;
    this.flameDebt = Math.min(6, this.flameDebt + 58 * dt);
    while (this.flameDebt >= 1) {
      this.flameDebt--;
      // Three licks of flame that wander round the engine bay.
      const lick = Math.floor(Math.random() * 3) * 2.1;
      const hot = Math.random();
      v2.set(Math.sin(lick + this.time * 0.7) * 0.26 + rand(0.07), -0.05, Math.cos(lick * 1.7 + this.time) * 0.18 + rand(0.07)).applyQuaternion(this.root.quaternion);
      this.particles.spawn(FLAME, v1.x + v2.x, v1.y + v2.y, v1.z + v2.z, this.velocity.x * 0.96 + rand(0.15), 0.5 + hot * 0.9, this.velocity.z * 0.96 + rand(0.15), 0.42 + hot * 0.2, -0.5, 0.22 + hot * 0.24, 1, 0.3 + hot * 0.34, 0.03 + hot * 0.07, 0.8);
    }
  }

  /** A bumper hanging off one bracket grinds along the road. */
  private dragSparks(dt: number, state: VehicleState): void {
    if (state.isAirborne || Math.abs(state.forwardSpeed) < 6) return;
    for (const p of this.panels) {
      if (p.isGone || !p.isLoose || (p.name !== 'bumperF' && p.name !== 'bumperR')) continue;
      this.dragDebt = Math.min(4, this.dragDebt + 34 * dt);
      const end = p.pivot.x > 0 ? p.dent.min[0] : p.dent.max[0];
      while (this.dragDebt >= 1) {
        this.dragDebt--;
        v1.set(end * 0.9, 0, (p.dent.min[2] + p.dent.max[2]) / 2).applyQuaternion(this.root.quaternion).add(this.root.position);
        const h = v2.subVectors(v1, this.groundPoint).dot(this.groundNormal);
        v1.addScaledVector(this.groundNormal, 0.03 - h);
        this.spark(v1, 0.45, 0.5);
      }
    }
  }

  private spark(at: Vec3, carry: number, spread: number): void {
    const hot = Math.random();
    this.particles.spawn(
      SPARK,
      at.x + rand(0.05),
      at.y + rand(0.03),
      at.z + rand(0.05),
      this.velocity.x * carry + rand(3.2 * spread),
      1 + Math.random() * 3.6 * spread,
      this.velocity.z * carry + rand(3.2 * spread),
      0.022 + Math.random() * 0.018,
      -0.02,
      0.25 + Math.random() * 0.45,
      1,
      0.42 + hot * 0.4,
      0.06 + hot * 0.4,
      1,
    );
  }

  private burst(count: number, at: Vec3, c: readonly [number, number, number], speed: number, size: number, alpha: number): void {
    for (let i = 0; i < count; i++) {
      const k = 0.85 + Math.random() * 0.3;
      this.particles.spawn(PUFF, at.x + rand(0.25), at.y + rand(0.1), at.z + rand(0.25), this.velocity.x * 0.3 + rand(speed), 0.4 + Math.random() * speed * 0.6, this.velocity.z * 0.3 + rand(speed), size, size * 2.4, 0.7 + Math.random() * 0.7, c[0] * k, c[1] * k, c[2] * k, alpha);
    }
  }

  // ------------------------------------------------------------------ impacts

  /**
   * Everything lasting here follows from the event alone, never from the clock, the car's pose or
   * chance, so playing the same impacts again gives the same wreck.
   */
  applyImpact(event: ImpactEvent): void {
    const { zone, damagePoints, localPoint, kind } = event;
    const severity = THREE.MathUtils.clamp(event.severity, 0, 1);
    const isLive = !this.isFresh && ++this.arrivals <= CATCH_UP;
    const isSolid = kind !== 'scrape' && damagePoints > 1;
    if (isLive) {
      this.impactParticles(event, severity);
      this.cockpit?.jolt(severity);
      this.hasSolidHit ||= isSolid;
      // A tumbling car has no wheels down to tell where the ground is, but its roof knows.
      if (event.worldNormal.y > 0.7 && event.surface !== 'prop') {
        this.groundPoint.copy(event.worldPoint);
        this.groundNormal.copy(event.worldNormal).normalize();
      }
      if (kind !== 'scrape' && (damagePoints > 0.5 || severity > 0.25)) this.throwScrap(damagePoints, severity, event.worldPoint, event.worldNormal);
    }
    // Harmless rubs leave no mark, and replays may skip them.
    if (damagePoints <= 0.05) return;
    if (event.body === 'trailer') {
      this.trailer?.applyImpact(event, isLive);
      return;
    }

    pushFrom(this.spec.halfExtents, localPoint, zone, kind === 'crash' ? 0.7 : 1.5, v1);
    const bite = kind === 'crash' ? 1 : kind === 'scrape' ? 0.4 : 0.35;
    const { rub } = this;
    if (damagePoints >= 0.8) {
      if (rub.count > 0) this.hammerRub();
      this.dent(localPoint, v1, damagePoints, severity, bite);
    } else {
      if (rub.count > 0 && rub.at.distanceToSquared(localPoint) > 0.25) this.hammerRub();
      rub.points += damagePoints;
      rub.severity = Math.max(rub.severity, severity);
      rub.bite = Math.max(rub.bite, bite);
      rub.at.copy(localPoint);
      rub.push.copy(v1);
      if (++rub.count >= 6 || rub.points > 0.6) this.hammerRub();
    }

    const share = kind === 'landing' ? 0.45 : 1;
    if (isSolid) {
      this.solidHits++;
      this.strain += damagePoints;
      this.giveWay();
    }
    this.zonePoints[zone] += damagePoints;
    // Every solid knock works at all the fixings, more so once a tumble has them rattling.
    const shake = isSolid ? damagePoints * 0.07 * (1 + Math.min(1.5, this.solidHits * 0.08)) : 0;
    for (const p of this.panels) {
      if (p.isGone || p.isDue) continue;
      const d = p.dent.distanceTo(localPoint);
      p.stress = Math.max(p.stress + damagePoints * share * Math.exp(-(d * d) / 0.18) + shake, this.zonePoints[p.rule.zone] * p.rule.share);
      if (p.name === 'spoiler' || p.name.startsWith('bumper')) p.lean += localPoint.x * damagePoints;
      if (isLive) p.kick(severity * (2 + Math.random() * 3));
      if (p.stress >= p.rule.gone) this.unbolt(p);
    }
    const reach = 0.3 + damagePoints * 0.03;
    for (const pane of this.panes) {
      const d = v2.copy(pane.centre).sub(localPoint).length();
      const force = damagePoints * share * Math.exp(-((Math.max(0, d - 0.45) / reach) ** 2)) * 0.9;
      pane.stress += force;
      if (force > 0.25 || (pane.zone === zone && damagePoints > 1.5) || (zone === 'roof' && damagePoints > 1.5)) this.crackAt(pane, localPoint, force + damagePoints * 0.25);
    }
    for (const lamp of this.lamps) {
      if (lamp.stress < 0) continue;
      const d = v2.copy(lamp.centre).sub(localPoint).length();
      lamp.stress += damagePoints * share * Math.exp(-((Math.max(0, d - 0.2) / (reach * 1.2)) ** 2));
      if (lamp.stress > 3) this.breakLamp(lamp, isLive);
    }
  }

  /** A body that is too long for its own good folds a notch at a time. */
  private giveWay(): void {
    const { fold } = this.bp;
    while (fold && this.folds < FOLDS && this.strain > ((this.folds + 1) / FOLDS) * fold.points) {
      this.folds++;
      this.jobs.push({ z: fold.z, reach: fold.reach, sag: fold.drop / FOLDS });
    }
  }

  losePart(event: LostPartEvent): void {
    const bolt = this.boltOns.find((b) => b.part.id === event.partId);
    if (bolt && !bolt.isGone) this.jobs.push(bolt);
    this.torn.push(event);
  }

  private dent(point: Vec3, push: THREE.Vector3, points: number, severity: number, bite: number): void {
    this.hitSeed = (this.hitSeed * 1.618 + 1.3) % 97;
    this.jobs.push(dentFor(point, push, points, severity, bite, this.hitSeed));
  }

  private hammerRub(): void {
    const { rub } = this;
    this.dent(rub.at, rub.push, rub.points, rub.severity, rub.bite);
    rub.points = rub.severity = rub.bite = rub.count = 0;
  }

  /** From here on the panel hangs by a thread and takes no more dents. */
  private unbolt(p: Panel): void {
    p.isDue = p.isLoose = true;
    this.jobs.push(p);
  }

  /** Fracture lines spread from the point of the glass nearest the blow. */
  private crackAt(pane: Pane, p: Vec3, force: number): void {
    const { uSites, uSlope } = this.materials.glassUniforms;
    const { min, max } = pane;
    const inset = Math.min(0.12, (max.y - min.y) * 0.3);
    // Blows from below still show a little way up the glass, never twice in the same place.
    const jitter = (this.hitSeed * 0.37) % 1;
    const at = v2.set(
      THREE.MathUtils.clamp((pane.isSide ? p.z : p.x) + (jitter - 0.5) * 0.24, min.x + inset, max.x - inset),
      THREE.MathUtils.clamp(p.y * uSlope.value[pane.id]!, min.y + inset + jitter * (max.y - min.y) * 0.42, max.y - inset),
      0,
    );
    let weakest = uSites.value[pane.id * CRACKS_PER_PANE]!;
    for (let k = 0; k < CRACKS_PER_PANE; k++) {
      const site = uSites.value[pane.id * CRACKS_PER_PANE + k]!;
      if (site.z > 0 && Math.hypot(site.x - at.x, site.y - at.y) < 0.2) {
        site.z = Math.min(0.85, site.z + force * 0.05);
        return;
      }
      if (site.z < weakest.z) weakest = site;
    }
    weakest.set(at.x, at.y, Math.min(0.85, Math.max(weakest.z, 0.2 + force * 0.055)), jitter * 6.28);
  }

  private impactParticles(e: ImpactEvent, severity: number): void {
    const at = e.worldPoint;
    const hard = HARD.has(e.surface);
    if (e.kind === 'landing') {
      this.burst(Math.round(4 + severity * 16), at, dustOf(e.surface, this.isOnSnow), 2 + severity * 3, 0.5 + severity * 0.4, 0.42);
      if (hard && severity > 0.35) for (let i = 0; i < severity * 26; i++) this.spark(at, 0.6, 0.9);
      return;
    }
    if (hard) {
      const count = e.kind === 'scrape' ? 3 + severity * 14 : 6 + severity * 40;
      for (let i = 0; i < count; i++) this.spark(at, e.kind === 'scrape' ? 0.6 : 0.35, 0.6 + severity * 0.9);
    }
    if (e.kind === 'crash' && severity > 0.08) this.burst(Math.round(2 + severity * 9), at, dustOf(e.surface, this.isOnSnow), 1.6 + severity * 2.5, 0.45 + severity * 0.4, 0.4);
    else if (!hard) this.burst(2, at, dustOf(e.surface, this.isOnSnow), 1.4, 0.4, 0.4);
  }

  private breakLamp(lamp: Lamp, isLive: boolean): void {
    lamp.stress = -1;
    if (!isLive) return;
    v2.copy(lamp.centre).applyQuaternion(this.root.quaternion).add(this.root.position);
    this.shards(v2, 9, 0.12, 0.05);
  }

  private shards(at: THREE.Vector3, count: number, spread: number, size: number): void {
    for (let i = 0; i < count; i++) {
      const g = 0.7 + Math.random() * 0.8;
      this.particles.spawn(SHARD, at.x + rand(spread), at.y + rand(spread * 0.6), at.z + rand(spread), this.velocity.x * 0.75 + rand(2.4), 0.6 + Math.random() * 2.6, this.velocity.z * 0.75 + rand(2.4), size * (0.6 + Math.random()), 0, 0.7 + Math.random() * 0.7, g * 0.9, g, g * 1.04, 0.9);
    }
  }

  /** Turn accumulated stress, and the running zone totals, into loose parts and broken glass. */
  private wearFixings(damage: DamageState, isCatchUp: boolean): void {
    const { zones } = damage;
    for (const p of this.panels) {
      if (p.isGone || p.isDue) continue;
      p.stress = Math.max(p.stress, zones[p.rule.zone] * p.rule.share);
      if (!p.isLoose && p.stress >= p.rule.loose) this.loosen(p);
      if (p.stress >= p.rule.gone) this.unbolt(p);
    }
    const panes = this.materials.glassUniforms.uPanes.value;
    for (const pane of this.panes) {
      if (panes[pane.id]! >= 1) continue;
      pane.stress = Math.max(pane.stress, zones[pane.zone] * pane.share + zones.roof * (pane.id === PANE.windshield ? 0.9 : 0.6));
      const isDoorGone = pane.door?.isGone ?? false;
      if (pane.stress >= pane.shatter && !isDoorGone) {
        panes[pane.id] = 1;
        if (isCatchUp) {
          for (const load of this.loads) load.forget(`pane:${pane.id}`);
          continue;
        }
        v2.copy(pane.centre).applyQuaternion(this.root.quaternion).add(this.root.position);
        this.shards(v2, 26, 0.45, 0.07);
      } else if (pane.stress >= pane.crack) {
        panes[pane.id] = 0.3 + 0.65 * ((pane.stress - pane.crack) / (pane.shatter - pane.crack));
        if (this.materials.glassUniforms.uSites.value[pane.id * CRACKS_PER_PANE]!.z <= 0) this.crackAt(pane, pane.centre, 6);
      }
    }
  }

  /** Let go of what is ready to go: one piece per solid hit, or one every quarter second. */
  private shed(dt: number, isCatchUp: boolean): void {
    this.shedTimer -= dt;
    while (this.due.length > 0 && (isCatchUp || this.hasSolidHit || this.shedTimer <= 0)) {
      this.release(this.due.shift()!, !isCatchUp);
      this.shedTimer = 0.25;
      if (!isCatchUp) return;
    }
  }

  private loosen(p: Panel): void {
    p.isLoose = true;
    if (p.name === 'bumperF' || p.name === 'bumperR' || p.name === 'spoiler') {
      // The side that took more of the beating drops.
      const dropsRight = p.lean >= 0;
      p.pivot.x = (dropsRight ? p.dent.min[0] : p.dent.max[0]) * 0.92;
      p.max = Math.abs(p.max) * (dropsRight ? -1 : 1);
    }
    p.kick(1.5);
  }

  // ------------------------------------------------------------------ loose bodies

  private copyGround(b: LooseBody): void {
    b.planePoint.copy(this.groundPoint);
    b.planeNormal.copy(this.groundNormal);
  }

  private release(p: Panel, isLive: boolean): void {
    // It may have gone already, on the door or lid that carried it.
    if (p.isGone) return;
    p.isGone = p.isLoose = true;
    // Mirrors, glass and the wing go with whatever carries them.
    for (const other of this.panels) if (other !== p && other.mesh.parent === p.mesh) other.isGone = other.isLoose = true;
    for (const bolt of this.boltOns) if (bolt.mesh.parent === p.mesh) bolt.isGone = true;
    const b = this.panelBodies.get(p)!;
    if (!isLive) {
      // Lost before the replay's clip began: simply not there.
      p.mesh.visible = false;
      for (const load of this.loads) load.forget(p.name);
      return;
    }
    this.detach(p.dent, b);
    // Throw it away from the car's middle, a bit slower than the car. Parts off the nose would
    // then pass through what is behind them, so bumpers go out to the side and hoods over the roof.
    let carry = 0.82;
    let hop = 1.6 + Math.random() * 2.2;
    v3.copy(p.mesh.userData['centre'] as THREE.Vector3);
    v4.copy(v3).setY(Math.max(0.2, v3.y));
    if (p.name === 'bumperF') {
      v4.set(p.pivot.x > 0 ? -1 : 1, 0.05, -0.75);
      carry = 1;
      hop = 0.5 + Math.random() * 0.7;
    } else if (p.name === 'hood') {
      v4.set(rand(0.3), 1, 0);
      hop = 0.4 + Math.random() * 0.6;
    }
    v4.normalize().applyQuaternion(this.root.quaternion);
    const punch = 2.4 + Math.min(4, this.velocity.length() * 0.09);
    b.velocity.copy(this.velocity).multiplyScalar(carry).addScaledVector(v4, punch);
    b.velocity.y += hop;
    // High enough to clear the roof, not to orbit.
    b.velocity.y = Math.min(b.velocity.y, Math.max(0, this.velocity.y) * 0.7 + 4.1);
    b.spin.set(rand(5), rand(4), rand(5));
    b.launch();
    this.copyGround(b);
    this.effects.add(p.mesh);
    this.poseLoose(p.mesh, b);
  }

  /** Physics has knocked a bolt-on off: it leaves with exactly the velocity in the event. */
  private tearOff(event: LostPartEvent, isLive: boolean): void {
    const { worldPoint: at, blast01 } = event;
    if (isLive && blast01 !== undefined) this.gas.explode(at, this.velocity, blast01);
    const bolt = this.boltOns.find((b) => b.part.id === event.partId);
    if (!bolt || bolt.isGone) return;
    bolt.isGone = true;
    if (!isLive) {
      bolt.mesh.visible = false;
      for (const load of this.loads) load.forget(event.partId);
      return;
    }
    const { body, mesh } = bolt;
    this.detach(bolt.dent, body);
    body.velocity.copy(event.velocity);
    tearSpin(event, body.spin);
    body.launch();
    this.copyGround(body);
    this.effects.add(mesh);
    this.poseLoose(mesh, body);
    for (let i = 0; i < 16; i++) this.spark(at, 0.55, 0.9);
    this.throwScrap(blast01 === undefined ? 2 : 9, blast01 ?? 0.2, at, UP);
  }

  /** Give a part a body of its own where it is now, sized to whatever shape it has been beaten into. */
  private detach({ mesh, position }: DentableMesh, b: LooseBody): void {
    v1.set(Infinity, Infinity, Infinity);
    v2.set(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < position.length; i += 3) {
      v3.set(position[i]!, position[i + 1]!, position[i + 2]!);
      v1.min(v3);
      v2.max(v3);
    }
    b.half.subVectors(v2, v1).multiplyScalar(0.5);
    v3.addVectors(v1, v2).multiplyScalar(0.5);
    mesh.userData['centre'] = (mesh.userData['centre'] as THREE.Vector3 | undefined)?.copy(v3) ?? v3.clone();

    this.root.updateMatrixWorld(true);
    mesh.matrixWorld.decompose(v1, b.rotation, v2);
    b.position.copy(v3).applyQuaternion(b.rotation).add(v1);
  }

  private poseLoose(mesh: THREE.Mesh, b: LooseBody): void {
    mesh.visible = b.active;
    if (!b.active) return;
    v1.copy(mesh.userData['centre'] as THREE.Vector3).applyQuaternion(b.rotation);
    mesh.quaternion.copy(b.rotation);
    mesh.position.copy(b.position).sub(v1);
  }

  /** Twins and tandems go together. */
  private throwWheels(i: number, hub: Vec3): void {
    this.wheelPlaces.forEach((place, k) => {
      if (place.of === i) this.throwWheel(this.wheelBodies[k]!, i % 2 ? 1 : -1, this.wheelAt(place, hub, v3));
    });
  }

  private throwWheel(b: LooseBody, side: number, hub: Vec3): void {
    b.launch();
    b.position.copy(hub).applyQuaternion(this.root.quaternion).add(this.root.position);
    b.rotation.copy(this.root.quaternion);
    if (side < 0) b.rotation.multiply(FLIP);
    v1.set(side * (1.4 + Math.random() * 1.6), 1.8 + Math.random() * 1.8, 0).applyQuaternion(this.root.quaternion);
    b.velocity.copy(this.velocity).multiplyScalar(1.02).add(v1);
    b.spin.set(rand(1), rand(1), rand(1));
    this.copyGround(b);
    this.looseWheels.visible = true;
    v2.copy(b.position);
    for (let k = 0; k < 16; k++) this.spark(v2, 0.5, 1);
  }

  /** Trim, brackets, grille and glass surrounds: a few long pieces and a scatter of small ones. */
  private throwScrap(points: number, severity: number, at: Vec3, normal: Vec3): void {
    const count = Math.min(16, 2 + Math.round(points * 0.9 + severity * 4));
    const large = points > 6 ? 3 : points > 2.5 ? 2 : points > 1 ? 1 : 0;
    for (let k = 0; k < count; k++) {
      const b = this.scrapBodies[this.nextScrap]!;
      this.nextScrap = (this.nextScrap + 1) % SCRAP_COUNT;
      if (k < large) b.half.set(0.03 + Math.random() * 0.05, 0.006 + Math.random() * 0.008, 0.12 + Math.random() * 0.16);
      else {
        const size = 0.022 + Math.random() * 0.05;
        b.half.set(size * (0.6 + Math.random() * 0.6), size * 0.25, size);
      }
      b.launch();
      b.position.set(at.x + rand(0.25), at.y + rand(0.12) + 0.05, at.z + rand(0.25));
      b.rotation.setFromEuler(e1.set(rand(3), rand(3), rand(3)));
      const push = 1.2 + severity * 3;
      b.velocity.set(this.velocity.x * (0.45 + Math.random() * 0.45) + normal.x * push + rand(2.8), Math.max(0, this.velocity.y) * 0.5 + 1.2 + Math.random() * 3.6, this.velocity.z * (0.45 + Math.random() * 0.45) + normal.z * push + rand(2.8));
      b.spin.set(rand(16), rand(16), rand(16));
      this.copyGround(b);
    }
    this.scrap.visible = true;
  }

  /** Near the car its own wheels know the slope better than the plane saved at release. */
  private refreshGround(b: LooseBody): void {
    if (b.position.distanceToSquared(this.root.position) < 100) this.copyGround(b);
  }

  private stepLoose(dt: number): void {
    for (const p of this.panels) this.stepPart(p.mesh, this.panelBodies.get(p)!, dt);
    for (const bolt of this.boltOns) this.stepPart(bolt.mesh, bolt.body, dt);
    this.stepInstances(this.looseWheels, this.wheelBodies, dt, false);
    this.stepInstances(this.scrap, this.scrapBodies, dt, true);
  }

  private stepPart(mesh: THREE.Mesh, b: LooseBody, dt: number): void {
    if (!b.active || b.isAsleep) return;
    this.refreshGround(b);
    stepLooseBody(b, dt);
    if (b.hit > 0) {
      v2.copy(b.position).addScaledVector(b.planeNormal, -b.half.y);
      for (let k = 0; k < 4 + b.hit * 8; k++) this.looseSpark(v2, b);
    }
    this.poseLoose(mesh, b);
  }

  private looseSpark(at: THREE.Vector3, b: LooseBody): void {
    this.particles.spawn(SPARK, at.x + rand(0.2), at.y + 0.02, at.z + rand(0.2), b.velocity.x * 0.7 + rand(1.6), 0.6 + Math.random() * 2, b.velocity.z * 0.7 + rand(1.6), 0.028, -0.02, 0.2 + Math.random() * 0.3, 1, 0.6, 0.18, 1);
  }

  private stepInstances(mesh: THREE.InstancedMesh, bodies: LooseBody[], dt: number, isScrap: boolean): void {
    if (!mesh.visible) return;
    let hasMoved = false;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      if (!b.active || b.isAsleep) continue;
      hasMoved = true;
      this.refreshGround(b);
      stepLooseBody(b, dt);
      if (isScrap) v1.set(b.half.x * 2, b.half.y * 4, b.half.z * 2);
      m1.compose(b.position, b.rotation, isScrap ? v1 : one);
      mesh.setMatrixAt(i, m1);
    }
    if (hasMoved) mesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ lifecycle

  repair(): void {
    for (const p of this.panels) {
      const b = this.panelBodies.get(p)!;
      b.active = false;
      p.reset();
    }
    for (const bolt of this.boltOns) bolt.reset();
    this.torn.length = 0;
    this.gas.reset();
    for (const [mesh, parent] of this.parents) {
      mesh.visible = true;
      if (mesh.parent !== parent) parent.add(mesh);
    }
    for (const d of this.dentables) d.restore();
    this.trailer?.repair();
    for (const load of this.loads) load.reset();
    this.jobs.length = this.nextJob = this.history.length = this.interiorDents = this.due.length = 0;
    this.cockpit?.reset();
    this.mounts.hood.eye.set(...SEATS[this.modelId].hood.eye);
    for (const zone of Object.keys(this.zonePoints) as DamageZone[]) this.zonePoints[zone] = 0;
    this.arrivals = this.solidHits = this.shedTimer = this.strain = this.folds = 0;
    this.isFresh = true;
    this.hasSolidHit = false;
    for (const pane of this.panes) pane.stress = 0;
    for (const site of this.materials.glassUniforms.uSites.value) site.set(0, 0, 0, 0);
    for (const lamp of this.lamps) lamp.stress = 0;
    this.materials.glassUniforms.uPanes.value.fill(0);
    this.materials.bodyUniforms.uGrime.value = this.materials.bodyUniforms.uChar.value = 0;
    for (const b of [...this.wheelBodies, ...this.scrapBodies]) b.active = false;
    for (let i = 0; i < this.wheelBodies.length; i++) this.looseWheels.setMatrixAt(i, ZERO);
    for (let i = 0; i < SCRAP_COUNT; i++) this.scrap.setMatrixAt(i, ZERO);
    this.looseWheels.visible = this.scrap.visible = false;
    this.wheelGone.fill(false);
    this.slipDebt.fill(0);
    this.smokeDebt = this.flameDebt = this.dragDebt = this.total = 0;
    this.hitSeed = 1;
    this.rub.points = this.rub.severity = this.rub.bite = this.rub.count = 0;
    this.particles.clear();
    this.velocity.set(0, 0, 0);
    this.setLamps(0, false, 0, false);
    this.placeRestingWheels();
    this.trailer?.park(this.spec.halfExtents.y + this.vehicle.config.rideHeight);
  }

  dispose(): void {
    this.cancelCockpit();
    this.cancelStockUp?.();
    this.cockpit?.dispose();
    this.root.removeFromParent();
    this.effects.removeFromParent();
    for (const m of this.instanced) m.dispose();
    for (const g of this.geometries) g.dispose();
    this.particles.dispose();
    this.materials.dispose();
    this.trailer?.dispose();
  }
}
