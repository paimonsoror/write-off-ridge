import RAPIER from '@dimforge/rapier3d-compat';
import type { DriverInput, ImpactEvent, Quat, TrackLayout, TrailerState, Vec3, VehicleState, WheelState } from '../../shared/contract.ts';
import { restHubY } from '../../shared/vehicle-catalog.ts';
import type { TrailerSpec, VehicleSpec } from '../../shared/vehicle-catalog.ts';
import { limitTurn } from '../ball-joint.ts';
import { DamageModel } from '../damage.ts';
import { clamp, lerp } from '../math.ts';
import { dropLostGuards, ShellContacts, updateShellFriction } from '../shell.ts';
import type { Surroundings } from '../shell.ts';
import { Tumble } from '../tumble.ts';
import * as T from '../tuning.ts';
import { burdenOf, Vehicle } from '../vehicle.ts';
import type { VehicleDamage, VehicleParams } from '../vehicle.ts';
import { assembleBody, boxHull, isNearObstacle, mix, mixRotation } from '../world.ts';
import type { CarBody } from '../world.ts';
import * as W from './tuning.ts';

/** Colliders of a trailer: seen by everything, but not by the queries that look for obstacles. */
const TRAILER_BIT = 0b10000;
const UNHURT: VehicleDamage = { steeringPull: 0, enginePowerFactor: 1, isWrecked: false };

/**
 * A second body on wheels behind the first: a `Vehicle` with no engine, held by a hitch that lets it
 * nod, swing and tilt a little, and breaks when asked for more. From then on it is on its own.
 */
export class Trailer {
  private readonly state: TrailerState;
  private readonly sim: Vehicle;
  private readonly contacts: ShellContacts;
  private readonly damage = new DamageModel();
  private readonly tumble = new Tumble();
  private readonly track: TrackLayout;
  private readonly input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private spec: TrailerSpec | null = null;
  private world!: RAPIER.World;
  private tractor!: Vehicle;
  private tractorBody!: RAPIER.RigidBody;
  private shell!: CarBody;
  private joint: RAPIER.ImpulseJoint | null = null;
  /** Speed the hitch has lately been taking out between the two, m/s. */
  private strain = 0;
  private stillFor = 0;
  private isParked = false;

  // Velocities going into the step, and scratch.
  private readonly velocity: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spin: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tractorVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tractorSpin: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly v: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };

  private readonly prevPosition: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly prevRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly rotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly prevWheels = [0, 1].map(() => ({ travel: 0, spin: 0 }));

  constructor(track: TrackLayout, around: Surroundings) {
    this.track = track;
    this.sim = new Vehicle((collider) => around.surfaceOf(collider.handle), track.conditions);
    this.sim.isTowed = true;
    this.contacts = new ShellContacts(around);
    this.state = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: { x: 0, y: 0, z: 0 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      isHitched: true,
      wheels: [createWheel(), createWheel()],
    };
  }

  get isActive(): boolean {
    return this.spec !== null;
  }

  /** What `VehicleState.trailer` should be. */
  get published(): VehicleState['trailer'] {
    return this.spec ? this.state : undefined;
  }

  /** The tractor has just been put on its wheels in a new world: couple up behind it, or stay away. */
  attach(world: RAPIER.World, tractor: Vehicle, body: RAPIER.RigidBody): void {
    const spec = tractor.params.spec.trailer ?? null;
    this.spec = spec;
    this.joint = null;
    if (!spec) return;
    this.world = world;
    this.tractor = tractor;
    this.tractorBody = body;
    const params = deriveTrailerParams(tractor.params, spec);
    const { x, y, z } = spec.halfExtents;
    const h = { x: x - T.CONTACT_SKIN, y: y - T.CONTACT_SKIN, z: z - T.CONTACT_SKIN };
    this.shell = assembleBody(world, params, [boxHull(h, -h.y, h.y, -h.z, h.z)], this.placeBehind(spec), tractor.rotation);
    for (const collider of this.shell.colliders) collider.setCollisionGroups((TRAILER_BIT << 16) | 0xffff);
    this.sim.attach(world, this.shell.body, params, Vehicle.restSag(params));
    this.joint = world.createImpulseJoint(RAPIER.JointData.spherical(spec.hitch, spec.pin), body, this.shell.body, true);
    this.joint.setContactsEnabled(false);
    for (const axis of [0, 1, 2] as const) limitTurn(this.joint, axis, W.HITCH_LIMITS[axis], 0, W.HITCH_DAMPING[axis]);
    this.damage.reset(params);
    this.tumble.reset();
    this.strain = this.stillFor = 0;
    this.isParked = false;
    this.state.isHitched = true;
    this.follow();
  }

  private placeBehind({ hitch, pin }: TrailerSpec): Vec3 {
    return this.tractor.localToWorld(hitch.x - pin.x, hitch.y - pin.y, hitch.z - pin.z, { x: 0, y: 0, z: 0 });
  }

  /** The tractor has been put somewhere: back in line behind it, moving as one with it. */
  follow(): void {
    const { spec, shell, tractorBody, sim, tractor, v, w } = this;
    if (!spec || !this.joint) return;
    shell.body.setTranslation(this.placeBehind(spec), true);
    shell.body.setRotation(tractor.rotation, true);
    tractorBody.linvel(v);
    tractorBody.angvel(w);
    sim.readBody();
    const x = sim.com.x - tractor.com.x, y = sim.com.y - tractor.com.y, z = sim.com.z - tractor.com.z;
    shell.body.setLinvel({ x: v.x + w.y * z - w.z * y, y: v.y + w.z * x - w.x * z, z: v.z + w.x * y - w.y * x }, true);
    shell.body.setAngvel(w, true);
    sim.readBody();
    for (const wheel of sim.wheels) wheel.spinSpeed = sim.forwardSpeed / wheel.radius;
    this.readPose();
    this.savePrevious();
    this.publish(1);
  }

  /** Velocity, if this is one of its colliders. */
  velocityOf(collider: RAPIER.Collider): Vec3 | null {
    return this.spec && collider.collisionGroups() >>> 16 === TRAILER_BIT ? this.velocity : null;
  }

  // -------------------------------------------------------------- stepping

  /** Its share of the coming fixed step's forces. */
  drive(dt: number): void {
    if (!this.spec || (this.isParked && !this.isSweptAway())) return;
    const { sim, tractor, input } = this;
    this.savePrevious();
    // The pedal stops both. The handbrake only locks the tractor, which is how to fold them up.
    input.brake = this.joint && !tractor.isReversing ? tractor.brake : 0;
    // It is levelled along with the tractor, but doesn't join in its tricks.
    const isLevelled = this.joint !== null && !tractor.handbrake && tractor.params.config.airControl === 'assist';
    sim.params.config.airControl = isLevelled ? 'assist' : 'off';
    sim.update(dt, input, UNHURT);
    this.shell.body.linvel(this.velocity);
    this.shell.body.angvel(this.spin);
    this.tractorBody.linvel(this.tractorVelocity);
    this.tractorBody.angvel(this.tractorSpin);
    if (this.joint && this.isTwistedOff()) this.release();
  }

  /** Whether the coming step must sweep it, see `Simulation.needsCcd`. */
  needsCcd(): boolean {
    if (!this.spec || this.isParked) return false;
    const { sim, velocity: v } = this;
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (speed < T.CCD_MIN_SPEED) return false;
    return sim.groundedCount < 3 || sim.isShellTouching || isNearObstacle(this.world, sim, speed, this.tractorBody);
  }

  /** After the fixed step: whether the hitch still holds, what it hit, and what that adds to the truck's `bill`. */
  settle(dt: number, bill: DamageModel): void {
    if (!this.spec || this.isParked) return;
    const { sim, shell, contacts, tumble, damage } = this;
    if (this.joint && this.isPulledOff(dt)) this.release();
    contacts.read(this.world, shell, sim, this.velocity, this.spin);
    tumble.update(dt, sim, shell.body, this.velocity, this.spin, contacts.hits, contacts.count);
    sim.isTumbling = tumble.isActive;
    updateShellFriction(shell, tumble, sim, sim.conditions);
    damage.update(dt, sim, contacts.hits, contacts.count);
    this.loseWheels();
    dropLostGuards(shell, sim);
    this.readPose();

    if (!this.joint && this.state.isHitched) {
      this.state.isHitched = false;
      bill.charge(this.lossEvent(), W.TRAILER_LOSS_POINTS);
    }
    if (damage.hasNews) {
      for (const event of damage.drain()) {
        event.body = 'trailer';
        if (event.wheelIndex !== null) event.wheelIndex %= 2;
        bill.charge(event, this.joint ? event.damagePoints * W.TRAILER_SHARE : 0);
      }
    }
    if (!this.joint) this.park(dt);
  }

  // -------------------------------------------------------------- hitch

  /**
   * Whatever pulls one of them forward holds the other back, so what the hitch did is at most the
   * smaller of the two changes in momentum. A wall the cab hits alone doesn't count until the
   * trailer runs into the back of it.
   */
  private isPulledOff(dt: number): boolean {
    const { v, velocity: a, tractorVelocity: b } = this;
    const own = this.sim.params.mass, theirs = this.tractor.params.mass;
    this.shell.body.linvel(v);
    const pull = own * Math.hypot(v.x - a.x, v.y - a.y, v.z - a.z);
    this.tractorBody.linvel(v);
    const tug = theirs * Math.hypot(v.x - b.x, v.y - b.y, v.z - b.z);
    this.strain = this.strain * Math.exp(-dt / W.HITCH_MERGE_SECONDS) + Math.min(pull, tug) * (1 / own + 1 / theirs);
    return this.strain > W.HITCH_STRENGTH;
  }

  /** Up against a limit and still turning into it, or past it. */
  private isTwistedOff(): boolean {
    const { right: r, up: u, back: b } = this.tractor;
    const { right: tr, back: tb } = this.sim;
    const { spin: w, tractorSpin: s } = this;
    const x = w.x - s.x, y = w.y - s.y, z = w.z - s.z;
    const side = tb.x * r.x + tb.y * r.y + tb.z * r.z;
    const rise = tb.x * u.x + tb.y * u.y + tb.z * u.z;
    const along = tb.x * b.x + tb.y * b.y + tb.z * b.z;
    const nod = Math.atan2(-rise, Math.hypot(side, along));
    const swing = Math.atan2(side, along);
    const tilt = Math.asin(clamp(tr.x * u.x + tr.y * u.y + tr.z * u.z, -1, 1));
    return (
      isForced(0, nod, x * tr.x + y * tr.y + z * tr.z) ||
      isForced(1, swing, x * u.x + y * u.y + z * u.z) ||
      isForced(2, tilt, x * tb.x + y * tb.y + z * tb.z)
    );
  }

  private release(): void {
    this.world.removeImpulseJoint(this.joint!, true);
    this.joint = null;
  }

  private lossEvent(): ImpactEvent {
    const { hitch } = this.spec!;
    return {
      kind: 'crash', zone: 'rear', wheelIndex: null, severity: 0.7, damagePoints: 0,
      worldPoint: this.tractor.localToWorld(hitch.x, hitch.y, hitch.z, { x: 0, y: 0, z: 0 }),
      worldNormal: { ...this.tractor.up },
      localPoint: { ...hitch },
      surface: 'metal',
    };
  }

  // -------------------------------------------------------------- alone

  /** Both axles on a side go together: they are drawn from one state. */
  private loseWheels(): void {
    const [a, b, c, d] = this.sim.wheels;
    if (a.isDetached !== c.isDetached) a.isDetached = c.isDetached = true;
    if (b.isDetached !== d.isDetached) b.isDetached = d.isDetached = true;
  }

  /** Parked, and then the water came. */
  private isSweptAway(): boolean {
    const water = this.track.conditions?.water;
    if (!water || water.surfaceAt(this.position) < this.position.y - this.spec!.halfExtents.y * W.SWEPT_DEPTH) return false;
    this.isParked = false;
    this.stillFor = 0;
    this.shell.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    return true;
  }

  private park(dt: number): void {
    const { body } = this.shell;
    const v = body.linvel(this.v), w = body.angvel(this.w);
    const speed = Math.max(Math.hypot(v.x, v.y, v.z), Math.hypot(w.x, w.y, w.z));
    this.stillFor = speed < W.PARKED_SPEED ? this.stillFor + dt : 0;
    if (this.stillFor < W.PARKED_SECONDS && this.position.y > this.track.groundHeight(this.position) - W.LOST_DEPTH) return;
    this.isParked = true;
    this.savePrevious();
    this.velocity.x = this.velocity.y = this.velocity.z = 0;
    body.setLinvel(this.velocity, false);
    body.setAngvel(this.velocity, false);
    body.setBodyType(RAPIER.RigidBodyType.Fixed, false);
  }

  // -------------------------------------------------------------- publishing

  private readPose(): void {
    this.shell.body.translation(this.position);
    this.shell.body.rotation(this.rotation);
  }

  private savePrevious(): void {
    Object.assign(this.prevPosition, this.position);
    Object.assign(this.prevRotation, this.rotation);
    for (let side = 0; side < 2; side++) {
      const snap = this.prevWheels[side]!;
      snap.travel = this.travelOf(side);
      snap.spin = this.sim.wheels[side]!.spin;
    }
  }

  private travelOf(side: number): number {
    const { wheels } = this.sim;
    return (wheels[side]!.travel + wheels[side + 2]!.travel) / 2;
  }

  publish(alpha: number): void {
    const { state, sim, shell, spec } = this;
    if (!spec) return;
    mix(this.prevPosition, this.position, alpha, state.position);
    mixRotation(this.prevRotation, this.rotation, alpha, state.rotation);
    shell.body.linvel(state.linearVelocity);
    shell.body.angvel(state.angularVelocity);
    const { restY, bumpTravel } = sim.params;
    for (let side = 0; side < 2; side++) {
      const front = sim.wheels[side]!, rear = sim.wheels[side + 2]!;
      const touching = front.isGrounded ? front : rear;
      const prev = this.prevWheels[side]!;
      const out = state.wheels[side]!;
      const travel = lerp(prev.travel, this.travelOf(side), alpha);
      out.localPosition.x = front.x;
      out.localPosition.y = restY + travel;
      out.localPosition.z = spec.axleZ;
      out.spinAngle = lerp(prev.spin, front.spin, alpha);
      out.isGrounded = touching.isGrounded;
      out.compression = clamp((travel + front.droop) / (bumpTravel + front.droop), 0, 1);
      out.slip = Math.max(front.slip, rear.slip);
      out.health = Math.min(front.health, rear.health);
      out.isDetached = front.isDetached;
      Object.assign(out.contactPoint, touching.contact);
      out.surface = touching.surface;
    }
  }
}

function isForced(axis: 0 | 1 | 2, angle: number, rate: number): boolean {
  const share = Math.abs(angle) / W.HITCH_LIMITS[axis];
  return share > W.HITCH_TORN || (share > W.HITCH_AT_LIMIT && rate * Math.sign(angle) > W.HITCH_TWIST[axis]);
}

/** The trailer as a vehicle: its own box, wheels and weight, with the tractor's springs, tyres and temper. */
function deriveTrailerParams(tractor: VehicleParams, trailer: TrailerSpec): VehicleParams {
  const { config, mods, spec: front } = tractor;
  const { stock } = front;
  const mass = mods.base.massKg - trailer.tractorKg;
  const stockMass = stock.massKg - trailer.tractorKg;
  const { halfExtents, centerOfMass: com, hitch, pin, axleZ, wheelRadius, wheelWidth, trackWidth } = trailer;
  const { x: hx, y: hy, z: hz } = halfExtents;
  // Level when the tractor is at its stock height.
  const rideHeight = stock.rideHeight + front.halfExtents.y + hitch.y - pin.y - hy;
  const spec: VehicleSpec = {
    ...front, halfExtents, wheelRadius, wheelWidth, trackWidth,
    wheelbase: W.TRAILER_AXLE_GAP, axleOffset: axleZ, centerOfMass: { ...com },
  };
  const onAxles = (com.z - pin.z) / (axleZ - pin.z);
  const rollCenter = W.TRAILER_ROLL_CENTER * (rideHeight + hy + com.y);
  const burden = burdenOf(Math.max(1, stockMass / T.HEFT_FROM_KG), halfExtents);
  const perHeft = burden.heft / tractor.heft;
  return {
    ...tractor,
    ...burden,
    config: { ...config, massKg: mass, rideHeight },
    spec,
    mass,
    stockMass,
    inertia: {
      x: (mass / 3) * (hy * hy + hz * hz) * T.PITCH_INERTIA_SCALE,
      y: (mass / 3) * (hx * hx + hz * hz) * T.YAW_INERTIA_SCALE,
      z: (mass / 3) * (hx * hx + hy * hy) * T.ROLL_INERTIA_SCALE,
    },
    axleLoad: [onAxles / 4, onAxles / 4],
    spring: tractor.spring * perHeft,
    damper: tractor.damper * perHeft,
    helperForce: tractor.helperForce * (stockMass / tractor.stockMass),
    restY: restHubY(spec, rideHeight),
    rollCenter,
    pitchCenter: rollCenter,
    downforce: 0,
    drag: W.TRAILER_DRAG,
    wheelMass: T.UNSPRUNG_SHARE * stockMass,
    mods: { ...mods, parts: [], nitrous: null, rollSupport: 1 },
    loads: { ...tractor.loads, massKg: mass, centerOfMass: spec.centerOfMass, downforce: 0, downforceArm: 0, drag: 0, armor: UNARMORED },
    partDownforce: 0,
    wheelShare: 1,
  };
}

const UNARMORED = { front: 1, rear: 1, left: 1, right: 1, roof: 1, wheels: 1 };

function createWheel(): WheelState {
  return {
    localPosition: { x: 0, y: 0, z: 0 },
    steerAngle: 0,
    spinAngle: 0,
    isGrounded: true,
    compression: 0,
    slip: 0,
    health: 1,
    isDetached: false,
    contactPoint: { x: 0, y: 0, z: 0 },
    surface: 'asphalt',
  };
}
