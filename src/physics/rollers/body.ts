import type { Quat, Vec3 } from '../../shared/contract.ts';
import type { RollerParams } from './setup.ts';
import { add, copy, cross, dot, length, multiply, normalize, quat, set, spinBy, vec } from './vectors.ts';

const HALF_TURN_ROUND_AHEAD: Quat = { x: 0, y: 0, z: 1, w: 0 };
const HALF_TURN_ROUND_UP: Quat = { x: 0, y: 1, z: 0, w: 0 };
/** The other end is up once the top points down by this much, so one lying flat doesn't flicker. */
const FLIP_AT = -0.12;

/**
 * A shell that rolls, and the carriage it rolls in: the frame that keeps its lean and its heading but
 * not its spin. A wheel's spin is a number about its axle. A ball turns about anything, so it has a
 * whole angular velocity, and its carriage only a heading.
 */
export class RollerBody {
  params!: RollerParams;
  readonly position = vec();
  readonly velocity = vec();
  /** Of the carriage: X along the axle to the right, -Z the way it goes. */
  readonly rotation: Quat = quat();
  readonly right = vec(1, 0, 0);
  readonly up = vec(0, 1, 0);
  readonly ahead = vec(0, 0, -1);
  /** Leaning and turning, rad/s, world axes. Without the spin. */
  readonly turning = vec();
  /** A wheel's, rad/s, forward positive. */
  spin = 0;
  /** A ball's, world axes. */
  readonly rolling = vec();
  /** World rotation of the shell. */
  readonly shell: Quat = quat();
  /** Radians rolled since the start. */
  roll = 0;
  private readonly arm = vec();
  private readonly scratch = vec();
  private readonly slide = vec();
  private readonly gain = vec();

  reset(params: RollerParams, position: Vec3, rotation: Quat): void {
    this.params = params;
    copy(position, this.position);
    Object.assign(this.rotation, rotation);
    Object.assign(this.shell, rotation);
    for (const v of [this.velocity, this.turning, this.rolling]) set(v, 0, 0, 0);
    this.spin = this.roll = 0;
    this.readAxes();
  }

  readAxes(): void {
    const { x, y, z, w } = this.rotation;
    set(this.right, 1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y));
    set(this.up, 2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x));
    set(this.ahead, -2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y)));
  }

  /** Radians from upright; right is positive. */
  get lean(): number {
    return Math.atan2(-this.right.y, this.up.y);
  }

  /** Radians from standing up, whichever way: PI / 2 is flat on its side. */
  get tilt(): number {
    return this.params.isBall ? 0 : Math.asin(Math.min(1, Math.abs(this.right.y)));
  }

  /** How fast the tread passes the hub along the way it goes, m/s. The speed over the ground, when it isn't slipping. */
  get rim(): number {
    const { params: { isBall, radius }, rolling: w, ahead } = this;
    if (!isBall) return this.spin * radius;
    return (w.z * -ahead.x + w.x * ahead.z) * radius;
  }

  /** The same in rad/s. */
  get spinRate(): number {
    return this.params.isBall ? this.rim / this.params.radius : this.spin;
  }

  /** Set it rolling at this speed, tread and all. */
  rollAt(speed: number): void {
    const { velocity: v, ahead: f, params: { isBall, radius } } = this;
    set(v, f.x * speed, f.y * speed, f.z * speed);
    if (isBall) set(this.rolling, (f.z * speed) / radius, 0, (-f.x * speed) / radius);
    else this.spin = speed / radius;
  }

  /** Where it touches something whose surface points this way, from the hub. */
  armTo(normal: Vec3, out: Vec3): Vec3 {
    const { params: { isBall, radius, halfWidth, tune: { shoulder } }, right: a } = this;
    if (isBall) return set(out, -normal.x * radius, -normal.y * radius, -normal.z * radius);
    const along = dot(normal, a);
    set(out, -normal.x * shoulder, -normal.y * shoulder, -normal.z * shoulder);
    // Flat on its tread or on its side it touches all the way across, so the middle of that counts.
    const across = -Math.max(-1, Math.min(1, along / 0.05)) * (halfWidth - shoulder);
    add(out, a, across);
    const dx = normal.x - a.x * along, dy = normal.y - a.y * along, dz = normal.z - a.z * along;
    const round = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const k = -(radius - shoulder) / Math.max(round, 0.05);
    out.x += dx * k; out.y += dy * k; out.z += dz * k;
    return out;
  }

  /** Velocity of the tread at `arm`, spin included. */
  surfaceVelocity(arm: Vec3, out: Vec3): Vec3 {
    const { velocity: v, turning: w, right: a, rolling, params: { isBall }, spin } = this;
    const s = this.scratch;
    if (isBall) copy(rolling, s);
    else set(s, w.x - a.x * spin, w.y - a.y * spin, w.z - a.z * spin);
    cross(s, arm, out);
    add(out, v, 1);
    return out;
  }

  /**
   * Friction at one place: as much of `most` (m/s of push) as it takes to stop the tread sliding over
   * something that moves at `under`. Speeds the machine up, spins the shell down, or the other way
   * round. `isHeld`, 0..1: how much of the leverage that would tip it over is taken up by somebody
   * keeping it upright. Returns how fast it was sliding.
   */
  grab(normal: Vec3, most: number, under: Vec3 | null, isHeld: number, mostUp: number): number {
    const { params: { isBall, spinK, tiltK }, arm, slide: u, gain: c, right: a } = this;
    this.armTo(normal, arm);
    this.surfaceVelocity(arm, u);
    if (under) add(u, under, -1);
    add(u, normal, -dot(u, normal));
    const speed = length(u);
    if (speed < 1e-4) return 0;
    const k = -1 / speed;
    u.x *= k; u.y *= k; u.z *= k;
    // What a push of 1 along u does to the turning, and so to the speed at the contact.
    cross(arm, u, c);
    let give = 1;
    const along = isBall ? 0 : dot(c, a);
    const free = 1 - isHeld;
    if (isBall) give += dot(c, c) / spinK;
    else give += (along * along) / spinK + (free * (dot(c, c) - along * along)) / tiltK;
    let push = Math.min(speed / give, most);
    if (u.y * push > mostUp) push = mostUp / u.y;
    add(this.velocity, u, push);
    if (isBall) add(this.rolling, c, push / spinK);
    else {
      this.spin -= (along * push) / spinK;
      const tilt = (free * push) / tiltK;
      add(this.turning, c, tilt);
      add(this.turning, a, -along * tilt);
    }
    return speed;
  }

  /** The turn of a spinning wheel that is being tipped: it goes round instead of over. */
  precess(dt: number): void {
    const { turning: w, right: a, params: { spinK, tiltK }, scratch: s } = this;
    const angle = (-this.spin * spinK * dt) / tiltK;
    const along = dot(w, a);
    add(w, a, -along);
    cross(a, w, s);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    set(w, w.x * cos + s.x * sin, w.y * cos + s.y * sin, w.z * cos + s.z * sin);
    add(w, a, along);
  }

  /** Turns the shell by a step's worth of spin. */
  advanceShell(dt: number): void {
    const { params: { isBall }, scratch: s, right: a, turning: w } = this;
    if (isBall) copy(this.rolling, s);
    else set(s, w.x - a.x * this.spin, w.y - a.y * this.spin, w.z - a.z * this.spin);
    spinBy(this.shell, s, dt);
    this.roll += (this.rim / this.params.radius) * dt;
  }

  /**
   * Rounding would let the shell's axle drift away from the carriage's. Turns it back, the short way,
   * as either end of the axle may be the right-hand one by now.
   */
  alignShell(): void {
    if (this.params.isBall) return;
    const { x, y, z, w } = this.shell;
    const s = set(this.scratch, 1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y));
    const { right: a } = this;
    const side = dot(s, a) < 0 ? -1 : 1;
    cross(s, a, s);
    set(s, s.x * side, s.y * side, s.z * side);
    spinBy(this.shell, s, 1);
  }

  /** A wheel has no top: whichever way up it is, it is the right way up. Returns whether it changed ends. */
  keepTopUp(previous: Quat): boolean {
    if (this.params.isBall || this.up.y > FLIP_AT) return false;
    this.changeEnds(HALF_TURN_ROUND_AHEAD, previous);
    return true;
  }

  /** The back is the front from now on. */
  turnAbout(previous: Quat): void {
    this.changeEnds(HALF_TURN_ROUND_UP, previous);
  }

  private changeEnds(turn: Quat, previous: Quat): void {
    multiply(this.rotation, turn, this.rotation);
    multiply(previous, turn, previous);
    normalize(this.rotation);
    this.spin = -this.spin;
    this.readAxes();
  }
}
