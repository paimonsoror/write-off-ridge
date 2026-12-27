import type { RollerMotion } from '../../shared/roller-catalog.ts';
import { clamp, moveToward } from '../math.ts';
import { GRAVITY } from '../tuning.ts';
import type { RunnerTuning } from './tuning.ts';
import { wrap } from './vectors.ts';

/** 1/s: what slows somebody sliding about inside. */
const DAMPING = 4;
/** Share of their weight that still holds them down while the shell is in the air: they are falling too. */
const WEIGHT_IN_AIR = 0.6;
/** Jolts within this long of each other add up, s. */
const JOLT_SECONDS = 0.2;
/** What a jolt does to them, rad per m of it. */
const JOLT_KICK = 0.22;
/** Thrown about, they go round with the shell, less a little, and never faster than anyone can follow, rad/s. */
const CARRIED = 0.8;
const CARRIED_MOST = 13;
/** This near the bottom they can get up, rad; and in any case after this long, s. */
const NEAR_BOTTOM = 0.6;
const LONGEST_FALL = 3.5;
/** With the wheel flat on its side they crawl round to where the bottom will be, rad/s. */
const CRAWL = 3;
/** Hanging on: how near the bottom they can let go and land on their feet, rad. */
const LET_GO = 1.1;

/**
 * Whoever runs along inside, as an angle from the bottom of the shell. They push it by running up its
 * front and brake it by hanging back, and with too much of either, or a jolt they didn't see coming,
 * they lose their feet and go round with it until it is slow enough to stand up in.
 */
export class Runner {
  angle = 0;
  state: RollerMotion['passenger'] = 'running';
  /** Times over the top since the start, and how many of those they did on purpose. */
  loops = 0;
  ownLoops = 0;
  private tune: RunnerTuning | null = null;
  private rate = 0;
  private jolt = 0;
  private downFor = 0;
  private turned = 0;

  reset(tune: RunnerTuning | null): void {
    this.tune = tune;
    this.angle = this.rate = this.jolt = this.downFor = this.turned = 0;
    this.loops = this.ownLoops = 0;
    this.state = tune ? 'running' : 'wedged';
  }

  /** Share of what the driver asks for that gets through. */
  get say(): number {
    if (!this.tune) return 1;
    return this.state === 'running' ? 1 : this.state === 'tumbling' ? this.tune.controlLeft : 0;
  }

  get isHangingOn(): boolean {
    return this.tune !== null && this.state === 'wedged';
  }

  /** The shell has changed speed under them, m/s at the rim. */
  shake(change: number): void {
    this.jolt += change;
  }

  /** The carriage has changed ends round them: front for back, or top for bottom. */
  changeEnds(isTopForBottom: boolean): void {
    this.angle = isTopForBottom ? wrap(Math.PI - this.angle) : -this.angle;
    this.rate = -this.rate;
    this.turned = -this.turned;
  }

  /** Off their feet, whatever they were doing. */
  trip(): void {
    if (!this.tune || this.state === 'out' || this.state === 'tumbling') return;
    this.state = 'tumbling';
    this.downFor = this.turned = 0;
  }

  /**
   * One step. `rim` is how fast the shell rolls, m/s, and `spin` the same in rad/s. `wantsToHang`: grab
   * the bars and go round with it. `isLying`: the wheel has fallen flat.
   */
  update(dt: number, rim: number, spin: number, gas: number, brake: number, wantsToHang: boolean, isGrounded: boolean, isLying: boolean): void {
    const { tune } = this;
    if (!tune || this.state === 'out') return;
    const kick = this.jolt;
    this.jolt *= Math.exp(-dt / JOLT_SECONDS);
    if (this.state === 'running') {
      if (Math.abs(kick) > tune.stumble) {
        this.rate -= kick * JOLT_KICK;
        this.jolt = 0;
        this.trip();
      } else if (wantsToHang) {
        this.state = 'wedged';
        this.turned = 0;
      }
    }

    if (this.state === 'running' && isLying) {
      this.angle = moveToward(this.angle, 0, CRAWL * dt);
      this.rate = 0;
      return;
    }

    if (this.state === 'running') {
      const weight = GRAVITY * (isGrounded ? 1 : WEIGHT_IN_AIR);
      const legs = gas * tune.gas - brake * tune.brake * clamp(rim / 6, -1, 1);
      this.rate += (legs - weight * Math.sin(this.angle) - DAMPING * this.rate) * dt;
      this.angle += this.rate * dt;
      if (Math.abs(this.angle) > tune.footing) this.trip();
      return;
    }

    if (this.state === 'wedged') {
      this.goRound(-spin * dt, true);
      if (wantsToHang) return;
      this.rate = 0;
      if (Math.abs(this.angle) < LET_GO) this.state = 'running';
      else this.trip();
      return;
    }

    this.downFor += dt;
    const carried = clamp(-spin * CARRIED, -CARRIED_MOST, CARRIED_MOST);
    this.rate += (carried - this.rate) * (1 - Math.exp(-6 * dt)) - GRAVITY * 0.5 * Math.sin(this.angle) * dt;
    this.goRound(this.rate * dt, false);
    const canStand = Math.abs(rim) < tune.upFrom + tune.upPerSecond * this.downFor && Math.abs(this.angle) < NEAR_BOTTOM && this.downFor > 0.35;
    if (!canStand && this.downFor < LONGEST_FALL) return;
    this.state = 'running';
    this.rate = 0;
    this.jolt = 0;
    if (Math.abs(this.angle) > NEAR_BOTTOM) this.angle = 0;
  }

  private goRound(by: number, isOwnIdea: boolean): void {
    this.angle = wrap(this.angle + by);
    this.turned += by;
    if (Math.abs(this.turned) < Math.PI * 2) return;
    this.turned -= Math.sign(this.turned) * Math.PI * 2;
    this.loops++;
    if (isOwnIdea) this.ownLoops++;
  }
}
