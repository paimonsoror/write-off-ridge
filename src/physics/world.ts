import RAPIER from '@dimforge/rapier3d-compat';
import type { CarModelId, ColliderShape, ColliderSpec, DeepWater, DynamicPropSpec, PropState, Quat, SurfaceKind, TrackLayout, Vec3 } from '../shared/contract.ts';
import * as T from './tuning.ts';
import type { Vehicle, VehicleParams } from './vehicle.ts';

const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };

const GROUND_BIT = 0b10;
const OBSTACLE_BIT = 0b01;
/** Query groups that see everything a car can crash into, but not the road and verge it rides on. */
const OBSTACLES_ONLY = (0xffff << 16) | OBSTACLE_BIT;

/** Road and verge meshes. Everything else, cliffs included, counts as an obstacle. */
function isGround(spec: ColliderSpec): boolean {
  return spec.shape.type === 'trimesh' && (spec.surface === 'asphalt' || spec.surface === 'grass');
}

function describeShape(shape: ColliderShape): RAPIER.ColliderDesc | null {
  switch (shape.type) {
    case 'box':
      return RAPIER.ColliderDesc.cuboid(shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z);
    case 'cylinder':
      return RAPIER.ColliderDesc.cylinder(shape.halfHeight, shape.radius);
    case 'hull':
      return RAPIER.ColliderDesc.convexHull(shape.points);
    case 'trimesh':
      // Also merges duplicate vertices, which the internal-edge fix needs for shared topology.
      return RAPIER.ColliderDesc.trimesh(shape.vertices, shape.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
  }
}

function halfHeightOf(shape: ColliderShape): number {
  if (shape.type === 'box') return shape.halfExtents.y;
  if (shape.type === 'cylinder') return shape.halfHeight;
  const points = shape.type === 'hull' ? shape.points : shape.vertices;
  let most = 0;
  for (let i = 1; i < points.length; i += 3) most = Math.max(most, Math.abs(points[i]!));
  return most;
}

export function addStaticCollider(world: RAPIER.World, spec: ColliderSpec): RAPIER.Collider {
  const desc = describeShape(spec.shape);
  if (!desc) throw new Error(`Degenerate ${spec.shape.type} collider (${spec.surface})`);
  desc
    .setTranslation(spec.position.x, spec.position.y, spec.position.z)
    .setRotation(spec.rotation)
    .setFriction(spec.friction ?? T.DEFAULT_SURFACE_FRICTION[spec.surface])
    .setRestitution(spec.restitution ?? 0)
    .setCollisionGroups(((isGround(spec) ? GROUND_BIT : OBSTACLE_BIT) << 16) | 0xffff);
  return world.createCollider(desc);
}

const flow = { velocity: { x: 0, y: 0, z: 0 }, current: { x: 0, y: 0, z: 0 } };

/** A loose object plus the bookkeeping to interpolate it and put it back. */
export class Prop {
  readonly spec: DynamicPropSpec;
  readonly colliderHandle: number;
  readonly state: PropState;
  /** Awake during the latest fixed steps; stays set one extra frame to report the final pose. */
  isMoving = false;
  /** As of the last fixed step. */
  readonly velocity: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly bodyHandle: number;
  /** Standing the way it was put. */
  private readonly halfHeight: number;
  private body!: RAPIER.RigidBody;
  private readonly prevPosition: Vec3;
  private readonly prevRotation: Quat;
  private readonly position: Vec3;
  private readonly rotation: Quat;

  constructor(world: RAPIER.World, spec: DynamicPropSpec) {
    this.spec = spec;
    const { x, y, z } = spec.position;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation(spec.rotation)
        .setLinearDamping(T.PROP_LINEAR_DAMPING)
        .setAngularDamping(T.PROP_ANGULAR_DAMPING)
        .setSleeping(true),
    );
    const desc = describeShape(spec.shape);
    if (!desc) throw new Error(`Degenerate prop shape (${spec.kind} ${spec.id})`);
    const collider = world.createCollider(
      desc
        .setMass(spec.massKg)
        .setFriction(T.PROP_FRICTION)
        .setRestitution(T.PROP_RESTITUTION)
        .setCollisionGroups((OBSTACLE_BIT << 16) | 0xffff),
      body,
    );
    this.bodyHandle = body.handle;
    this.halfHeight = halfHeightOf(spec.shape);
    this.colliderHandle = collider.handle;
    this.position = { x, y, z };
    this.prevPosition = { x, y, z };
    this.rotation = { ...spec.rotation };
    this.prevRotation = { ...spec.rotation };
    this.state = { id: spec.id, position: { x, y, z }, rotation: { ...spec.rotation } };
  }

  /** Back to sleep after the warm-up step. Moving it back the hair it fell would wake it again. */
  settle(world: RAPIER.World): void {
    world.getRigidBody(this.bodyHandle).sleep();
  }

  /** Adopt the same prop in a freshly restored world. */
  bind(world: RAPIER.World): void {
    this.body = world.getRigidBody(this.bodyHandle);
    this.isMoving = false;
    this.velocity.x = this.velocity.y = this.velocity.z = 0;
    for (const p of [this.position, this.prevPosition, this.state.position]) Object.assign(p, this.spec.position);
    for (const q of [this.rotation, this.prevRotation, this.state.rotation]) Object.assign(q, this.spec.rotation);
  }

  /** Set it going, and rolling the way it goes if it is round. */
  throwAt(velocity: Vec3): void {
    const { shape } = this.spec;
    const radius = shape.type === 'hull' ? ballRadius(shape.points) : 0;
    this.body.setLinvel(velocity, true);
    if (radius > 0) {
      this.body.setAngvel({ x: velocity.z / radius, y: 0, z: -velocity.x / radius }, true);
      // Lasts until the next reset, which puts back the whole world as it was.
      this.body.setLinearDamping(T.BALL_DAMPING);
      this.body.setAngularDamping(T.BALL_DAMPING);
    }
    Object.assign(this.velocity, velocity);
  }

  /** Before a fixed step: carried by water, if it has reached it. `isDue`: look, even if it is asleep. */
  float(dt: number, water: DeepWater, isDue: boolean): void {
    const { body, position: p } = this;
    const isAsleep = body.isSleeping();
    if (isAsleep && !isDue) return;
    const level = water.surfaceAt(p);
    const depth = level - p.y + this.halfHeight;
    if (depth <= 0 || level === -Infinity) return;
    if (isAsleep && depth < 2 * this.halfHeight * T.PROP_DRAFT) return;
    const v = body.linvel(flow.velocity), c = flow.current;
    water.currentAt(p, c);
    const under = depth / (2 * this.halfHeight * T.PROP_DRAFT), wet = Math.min(1, under);
    const along = Math.min(1, (dt * wet) / T.FLOAT_CARRY_SECONDS);
    v.x += (c.x - v.x) * along;
    v.y += dt * (T.GRAVITY * Math.min(under, T.FLOAT_MOST_LIFT) + (c.y - v.y) * wet * T.PROP_WATER_DAMPING);
    v.z += (c.z - v.z) * along;
    body.setLinvel(v, true);
  }

  /** Pull the pose after a fixed step. */
  sync(): void {
    if (this.body.isSleeping()) {
      if (!this.isMoving) return;
      this.velocity.x = this.velocity.y = this.velocity.z = 0;
      Object.assign(this.prevPosition, this.position);
      Object.assign(this.prevRotation, this.rotation);
      return;
    }
    this.isMoving = true;
    Object.assign(this.prevPosition, this.position);
    Object.assign(this.prevRotation, this.rotation);
    this.body.translation(this.position);
    this.body.rotation(this.rotation);
    this.body.linvel(this.velocity);
    if (this.position.y < this.spec.position.y - T.PROP_MAX_FALL) this.body.sleep();
  }

  /** Write the interpolated pose; returns false when there is nothing new to show. */
  publish(alpha: number): boolean {
    if (!this.isMoving) return false;
    mix(this.prevPosition, this.position, alpha, this.state.position);
    mixRotation(this.prevRotation, this.rotation, alpha, this.state.rotation);
    if (this.body.isSleeping()) this.isMoving = false;
    return true;
  }
}

/** How far out the corners are if that is about the same for all of them, else 0. */
function ballRadius(points: Float32Array): number {
  let near = Infinity, far = 0;
  for (let i = 0; i < points.length; i += 3) {
    const r = Math.hypot(points[i]!, points[i + 1]!, points[i + 2]!);
    near = Math.min(near, r);
    far = Math.max(far, r);
  }
  return near > far * 0.75 ? far : 0;
}

export interface CarBody {
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  /** For each collider: chassis-space offset, and the wheel it stands in for (or null for the shell). */
  offsets: Vec3[];
  wheelOf: (number | null)[];
  /** What its colliders are set to now. */
  friction: number;
}

export function createCarBody(world: RAPIER.World, params: VehicleParams, position: Vec3, rotation: Quat): CarBody {
  const { halfExtents, beltline } = params.spec;
  const skin = T.CONTACT_SKIN;
  const h = { x: halfExtents.x - skin, y: halfExtents.y - skin, z: halfExtents.z - skin };
  const belt = -h.y + 2 * h.y * beltline;
  const hulls = [lowerHull(h, belt), cabinHull(params, h, belt)];
  const { bonnet } = T.CABIN_SHAPES[params.spec.modelId as CarModelId];
  if (bonnet) hulls.push(boxHull(h, belt - 0.05, -h.y + 2 * h.y * bonnet.top, -h.z, h.z * bonnet.rear));
  return assembleBody(world, params, hulls, position, rotation);
}

/** A body on wheels: these hulls, its mass, and stand-ins for the wheels where they need any. */
export function assembleBody(world: RAPIER.World, params: VehicleParams, hulls: readonly Float32Array[], position: Vec3, rotation: Quat): CarBody {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(rotation)
      .setAdditionalMassProperties(params.mass, params.spec.centerOfMass, params.inertia, IDENTITY)
      .setCcdEnabled(true)
      .setCanSleep(false)
      // The vehicle applies gravity along with the tyre forces that oppose it. Rapier would spread
      // it over the step's substeps, and a parked car would creep up the hill.
      .setGravityScale(0),
  );
  const car: CarBody = { body, colliders: [], offsets: [], wheelOf: [], friction: T.CHASSIS_FRICTION };
  const add = (desc: RAPIER.ColliderDesc, offset: Vec3, wheel: number | null): void => {
    desc
      .setTranslation(offset.x, offset.y, offset.z)
      .setDensity(0)
      .setFriction(T.CHASSIS_FRICTION)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(T.CHASSIS_RESTITUTION)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setContactSkin(T.CONTACT_SKIN);
    car.colliders.push(world.createCollider(desc, body));
    car.offsets.push(offset);
    car.wheelOf.push(wheel);
  };

  const { halfExtents, wheelRadius, wheelWidth, wheelbase, axleOffset = 0, trackWidth } = params.spec;
  const skin = T.CONTACT_SKIN;
  const h = { x: halfExtents.x - skin, y: halfExtents.y - skin, z: halfExtents.z - skin };
  const zero = { x: 0, y: 0, z: 0 };
  for (const points of hulls) {
    const hull = RAPIER.ColliderDesc.convexHull(points);
    if (hull) add(hull, zero, null);
    else if (points === hulls[0]) add(RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z), zero, null);
  }

  // On tall builds the wheels hang well below the shell; stand-ins at full compression stop them
  // passing through barriers the chassis would clear.
  // Balls, not cylinders: sweeping a cylinder against the road mesh costs five times as much.
  const guardRadius = wheelRadius * T.WHEEL_GUARD_SHARE - skin;
  const guardY = params.restY + params.bumpTravel + 0.02;
  if (guardY - guardRadius < -h.y - 0.03) {
    // Moved inboard so the ball's outer face lines up with the tyre's.
    const x = Math.min(trackWidth / 2, (trackWidth + wheelWidth) / 2 - guardRadius);
    for (let i = 0; i < 4; i++) {
      const offset = {
        x: (i % 2 === 0 ? -1 : 1) * x,
        y: guardY,
        z: ((i < 2 ? -1 : 1) * wheelbase) / 2 + axleOffset,
      };
      add(RAPIER.ColliderDesc.ball(guardRadius), offset, i);
    }
  }
  return car;
}

/** Body below the beltline, with chamfered bottom edges and corners. */
function lowerHull(h: Vec3, belt: number): Float32Array {
  const { CHAMFER_FRONT: f, CHAMFER_REAR: r, CHAMFER_SIDE: s, CHAMFER_CORNER: c } = T;
  const points: number[] = [];
  for (const side of [-1, 1]) {
    const x = side * h.x;
    const inner = side * (h.x - s.width);
    const tip = side * (h.x - c.width);
    for (const [end, lift] of [[-1, f.height], [1, r.height]] as const) {
      const z = end * h.z;
      points.push(tip, belt, z, tip, -h.y + lift, z);
      points.push(x, belt, z - end * c.length, x, -h.y + lift, z - end * c.length);
    }
    points.push(x, -h.y + s.height, -h.z + f.length, x, -h.y + s.height, h.z - r.length);
    points.push(inner, -h.y, -h.z + f.length, inner, -h.y, h.z - r.length);
  }
  return new Float32Array(points);
}

function cabinHull(params: VehicleParams, h: Vec3, belt: number): Float32Array {
  const c = T.CABIN_SHAPES[params.spec.modelId as CarModelId];
  // Overlaps the lower hull a little so nothing can wedge into the seam.
  const base = belt - 0.05;
  const points: number[] = [];
  for (const side of [-1, 1]) {
    points.push(side * h.x * c.baseX, base, h.z * c.baseFront, side * h.x * c.baseX, base, h.z * c.baseRear);
    points.push(side * h.x * c.roofX, h.y, h.z * c.roofFront, side * h.x * c.roofX, h.y, h.z * c.roofRear);
  }
  return new Float32Array(points);
}

const probe = new RAPIER.Cuboid(1, 1, 1);

/** Is anything it could crash into within this step's reach of a vehicle moving at `speed`? `own` is its body, or what tows it. */
export function isNearObstacle(world: RAPIER.World, sim: Vehicle, speed: number, own: RAPIER.RigidBody): boolean {
  const margin = speed * T.FIXED_DT * 1.5 + 0.3;
  const h = sim.params.spec.halfExtents;
  const reach = probe.halfExtents;
  reach.x = h.x + margin;
  reach.y = h.y + margin + sim.params.config.rideHeight * 0.5;
  reach.z = h.z + margin;
  return world.intersectionWithShape(sim.position, sim.rotation, probe, undefined, OBSTACLES_ONLY, undefined, own) !== null;
}

/** A plain box, full width, between two heights and two places along the body. */
export function boxHull(h: Vec3, bottom: number, top: number, front: number, rear: number): Float32Array {
  const points: number[] = [];
  for (const x of [-h.x, h.x]) for (const y of [bottom, top]) for (const z of [front, rear]) points.push(x, y, z);
  return new Float32Array(points);
}

export interface Course {
  /** The untouched world, serialised. Every run starts from a copy, so equal inputs replay exactly. */
  snapshot: Uint8Array;
  surfaces: Map<number, SurfaceKind>;
  props: Prop[];
  propByCollider: Map<number, Prop>;
}

export function buildCourse(track: TrackLayout): Course {
  const world = new RAPIER.World({ x: 0, y: -T.GRAVITY, z: 0 });
  world.timestep = T.FIXED_DT;
  const surfaces = new Map<number, SurfaceKind>();
  for (const spec of track.colliders) surfaces.set(addStaticCollider(world, spec).handle, spec.surface);
  const props = track.props.map((spec) => new Prop(world, spec));
  const propByCollider = new Map(props.map((prop) => [prop.colliderHandle, prop]));
  // Ray casts only see colliders that have been through a step. That also wakes the props.
  world.step();
  for (const prop of props) prop.settle(world);
  const snapshot = world.takeSnapshot();
  world.free();
  return { snapshot, surfaces, props, propByCollider };
}

export function mix(a: Vec3, b: Vec3, t: number, out: Vec3): void {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
}

/** Normalised lerp along the shorter arc; plenty for one fixed step. */
export function mixRotation(a: Quat, b: Quat, t: number, out: Quat): void {
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = a.x + (b.x * sign - a.x) * t;
  const y = a.y + (b.y * sign - a.y) * t;
  const z = a.z + (b.z * sign - a.z) * t;
  const w = a.w + (b.w * sign - a.w) * t;
  const k = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  out.x = x * k;
  out.y = y * k;
  out.z = z * k;
  out.w = w * k;
}
