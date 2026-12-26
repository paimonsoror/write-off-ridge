import type { NitrousSpec, Vec3 } from '../shared/contract.ts';

/** What a boost does to the rest of the car. Multipliers unless a name says otherwise. */
export const BOOST = {
  /** Push left with no wheels on the ground. */
  airShare: 0.55,
  /** Full lock, and grip at each end. The driven wheels spin up, the front ones go light. */
  steer: 0.7,
  frontGrip: 0.82,
  drivenGrip: 0.76,
  /** How far below the centre of mass the push acts, as a share of its height on the ground and in metres in the air. */
  groundLever: 0.85,
  airLever: 0.3,
  /** Seconds for the push to build and to die. */
  attack: 0.12,
  release: 0.08,
} as const;

/** Hits within about this long of each other (s) add up, however the solver splits a crash. */
const HIT_MERGE_SECONDS = 0.06;
/** Above this much gas a bottle is touchy: it takes only this share of the usual hit to set it off. */
export const VOLATILE_GAS = 0.4;
const VOLATILE_SHARE = 0.8;
/** Tanks this close to empty (share of a full one) just hiss. */
const HARMLESS_GAS = 0.03;
/** Share of the blast's off-centre kick that turns into spin, and the most it may add, rad/s. */
const BLAST_SPIN_SHARE = 0.6;
const BLAST_MAX_SPIN = 7;
/** Totaled-% points of a blast: a flat part, and per m/s of throw. */
const BLAST_POINTS = 3;
const BLAST_POINTS_PER_SPEED = 1.1;

/** Gas, boost and rupture for one run. Physics owns the instance and applies the forces. */
export class NitrousSystem {
  /** 1 = full. */
  gas01 = 0;
  /** 0..1, how much of the push is on right now. */
  push = 0;
  private spec: NitrousSpec | null = null;
  private jolt = 0;

  reset(spec: NitrousSpec | null): void {
    this.spec = spec;
    this.gas01 = spec ? 1 : 0;
    this.push = 0;
    this.jolt = 0;
  }

  get isFitted(): boolean {
    return this.spec !== null;
  }

  get isBoosting(): boolean {
    return this.push > 0.05;
  }

  /** Burn gas for one step. `canBoost` is false for a wreck. Returns the push in newtons. */
  update(dt: number, isHeld: boolean, canBoost: boolean, isGrounded: boolean): number {
    const { spec } = this;
    if (!spec) return 0;
    const isOn = isHeld && canBoost && this.gas01 > 0;
    this.push = isOn ? Math.min(1, this.push + dt / BOOST.attack) : Math.max(0, this.push - dt / BOOST.release);
    if (isOn) this.gas01 = Math.max(0, this.gas01 - dt / spec.seconds);
    return spec.thrust * this.push * (isGrounded ? 1 : BOOST.airShare);
  }

  /**
   * Report how hard the car was hit this step (m/s; 0 when it wasn't). Returns the gas that went
   * up, 0..1, on the step the bottle bursts and 0 otherwise. `isTorn` is for a bottle ripped off
   * the car: what is left in it is gone either way.
   */
  hit(dt: number, speed: number, isTorn = false): number {
    const { spec } = this;
    if (!spec) return 0;
    this.jolt = this.jolt * Math.exp(-dt / HIT_MERGE_SECONDS) + speed;
    const isVolatile = this.gas01 > VOLATILE_GAS;
    const limit = spec.ruptureSpeed * (isVolatile ? VOLATILE_SHARE : 1);
    const isBurst = this.gas01 > HARMLESS_GAS && (this.jolt >= limit || (isTorn && isVolatile));
    if (!isBurst && !isTorn) return 0;
    const gas = this.gas01;
    this.gas01 = 0;
    this.push = 0;
    return isBurst ? gas : 0;
  }
}

/** Nose-up torque (N m) of the boost: it pushes low, so it lifts the front of anything light or tall. */
export function boostPitch(push: number, isGrounded: boolean, comHeight: number): number {
  return push * (isGrounded ? comHeight * BOOST.groundLever : BOOST.airLever);
}

export interface Blast {
  /** Velocity change, world space. */
  velocity: Vec3;
  /** Spin change about the car's own axes, rad/s. */
  localSpin: Vec3;
  points: number;
}

export interface BlastCar {
  massKg: number;
  /** About the chassis axes. */
  inertia: Vec3;
  centerOfMass: Vec3;
  /** Chassis axes in world space. */
  right: Vec3;
  up: Vec3;
  back: Vec3;
}

/**
 * A bottle bursting at `bottle` (chassis space) with `gas01` left. Throws the car up and away from
 * it, and turns it, since the bottle is never quite in the middle. Same inputs, same blast.
 */
export function blastFrom(spec: NitrousSpec, gas01: number, bottle: Vec3, car: BlastCar): Blast {
  const { right: r, up: u, back: b, inertia } = car;
  // The valve side blows out first, so even a central tank kicks the car over sideways.
  const arm = { x: bottle.x - car.centerOfMass.x + 0.12, y: bottle.y - car.centerOfMass.y, z: bottle.z - car.centerOfMass.z };
  const flat = Math.hypot(arm.x, arm.z) || 1;
  const away = { x: (-arm.x / flat) * 0.45, y: 0, z: (-arm.z / flat) * 0.45 };
  let dx = r.x * away.x + b.x * away.z;
  let dy = 1 + r.y * away.x + b.y * away.z;
  let dz = r.z * away.x + b.z * away.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  dx /= length; dy /= length; dz /= length;

  const speed = spec.blastSpeed * gas01;
  const jx = (dx * r.x + dy * r.y + dz * r.z) * speed * car.massKg;
  const jy = (dx * u.x + dy * u.y + dz * u.z) * speed * car.massKg;
  const jz = (dx * b.x + dy * b.y + dz * b.z) * speed * car.massKg;
  const spin = {
    x: (BLAST_SPIN_SHARE * (arm.y * jz - arm.z * jy)) / inertia.x,
    y: (BLAST_SPIN_SHARE * (arm.z * jx - arm.x * jz)) / inertia.y,
    z: (BLAST_SPIN_SHARE * (arm.x * jy - arm.y * jx)) / inertia.z,
  };
  const rate = Math.hypot(spin.x, spin.y, spin.z);
  const k = rate > BLAST_MAX_SPIN ? BLAST_MAX_SPIN / rate : 1;
  return {
    velocity: { x: dx * speed, y: dy * speed, z: dz * speed },
    localSpin: { x: spin.x * k, y: spin.y * k, z: spin.z * k },
    points: (BLAST_POINTS + BLAST_POINTS_PER_SPEED * spec.blastSpeed) * gas01,
  };
}
