import type { SurfaceKind, VehicleState } from '../shared/contract.ts';
import { ROLLER_CATALOG } from '../shared/roller-catalog.ts';
import type { RollerModelId, RollerMotion } from '../shared/roller-catalog.ts';

const TAU = Math.PI * 2;
/** Somebody turns it by hand in the garage: rad/s at full revs. */
const GARAGE_SPIN = 15;
/** After a gap this long, s, nothing that happened in between is worth hearing any more. */
const LONGEST_GAP = 0.25;

/** The same strides that the drawn legs take: how many a second, slow and fast, and where in a stride each foot comes down. */
const GAITS: Readonly<Record<RollerModelId, { floor: number; slow: number; fast: number; feet: readonly number[] } | null>> = {
  hamster_wheel: { floor: ROLLER_CATALOG.hamster_wheel.radius - 0.05, slow: 1.3, fast: 5.4, feet: [0, 0.5] },
  hamster_ball: { floor: ROLLER_CATALOG.hamster_ball.radius - 0.025, slow: 1.6, fast: 5, feet: [0, 0.12, 0.5, 0.6] },
  giant_tire: null,
};

/** What there is to hear of a roller, and what has happened since the last look. */
export interface RollerNews {
  /** rad/s, whichever way it goes. */
  spin: number;
  /** 1 with its tread on the road, 0 in the air, afloat, gone, or flat on its side. */
  contact: number;
  /** How freely the air goes round with it: 1 when it flies, little on the road, 0 in water. */
  air: number;
  slip: number;
  surface: SurfaceKind;
  /** Feet that came down, by number. */
  steps: number[];
  /** How hard whoever is inside is running, 0..1. */
  effort: number;
  /** The same spot of the shell has come round to the road again. */
  hasTurned: boolean;
  /** Whoever is inside went over the top. */
  wentOver: boolean;
  /** Settling like a dropped coin, its rim came down on the other side: 1 while it still stands up, near 0 when almost flat. Null otherwise. */
  wobble: number | null;
  /** It has just come to lie flat. */
  hasSettled: boolean;
  /** Nothing is left of it. Only a ball does that. */
  isGone: boolean;
  hasBurst: boolean;
}

/** The short way round from one angle to another. */
const near = (by: number): number => by - TAU * Math.round(by / TAU);

/**
 * Turns the motion of a roller into things to hear. It goes by nothing but the state itself, so a
 * replay sounds like the run did.
 */
export class RollerWatch {
  private readonly id: RollerModelId;
  private readonly news: RollerNews = {
    spin: 0, contact: 0, air: 0, slip: 0, surface: 'asphalt', steps: [], effort: 0, hasTurned: false, wentOver: false, wobble: null, hasSettled: false, isGone: false, hasBurst: false,
  };
  /** In the garage there is no motion, only revs. */
  private readonly garage = { roll: 0, spin: 0, passengerAngle: 0, passenger: 'running' as RollerMotion['passenger'], toppled01: 0 };
  private isFresh = true;
  private lastRoll = 0;
  private lastAngle = 0;
  private lastAzimuth = 0;
  private stride = 0;
  private swung = 0;
  private isFlat = false;

  constructor(id: RollerModelId) {
    this.id = id;
  }

  /** Forget the last look: what comes next has nothing to do with it. */
  rewind(): void {
    this.isFresh = true;
  }

  look(state: VehicleState, dt: number): RollerNews {
    const { news, garage } = this;
    news.steps.length = 0;
    news.hasTurned = news.wentOver = news.hasSettled = news.hasBurst = false;
    news.wobble = null;
    // Two pictures can fall into one tick of the audio clock.
    if (dt <= 0 && !this.isFresh) return news;
    if (!state.roller) {
      garage.spin = state.rpm01 * GARAGE_SPIN;
      garage.roll += garage.spin * Math.min(dt, LONGEST_GAP);
    }
    const motion = state.roller ?? garage;
    const isFresh = this.isFresh || dt > LONGEST_GAP;
    this.isFresh = false;

    const isGone = this.id === 'hamster_ball' && motion.passenger === 'out';
    news.hasBurst = isGone && !news.isGone && !isFresh;
    news.isGone = isGone;
    const { surface, slip } = state.wheels[0];
    news.surface = surface;
    news.spin = Math.abs(motion.spin);
    const isRolling = !state.isAirborne && !state.isAfloat && !isGone;
    news.contact = isRolling ? 1 - motion.toppled01 : 0;
    news.air = isGone || state.isAfloat ? 0 : 1 - 0.8 * news.contact;
    news.slip = isRolling ? slip : 0;

    const turned = motion.roll - this.lastRoll;
    news.hasTurned = !isFresh && !isGone && Math.abs(turned) < Math.PI && Math.floor(motion.roll / TAU) !== Math.floor(this.lastRoll / TAU);
    this.lastRoll = motion.roll;
    this.run(motion, dt, isFresh);
    this.settle(state, motion.toppled01, isRolling, isFresh);
    return news;
  }

  private run({ spin, passengerAngle, passenger }: Pick<RollerMotion, 'spin' | 'passengerAngle' | 'passenger'>, dt: number, isFresh: boolean): void {
    const { news } = this;
    const gait = GAITS[this.id];
    const by = near(passengerAngle - this.lastAngle);
    news.wentOver = !isFresh && gait !== null && passenger !== 'running' && passenger !== 'out' && passengerAngle * this.lastAngle < 0 && Math.min(Math.abs(passengerAngle), Math.abs(this.lastAngle)) > 1.8;
    this.lastAngle = passengerAngle;
    if (!gait || passenger !== 'running' || isFresh) {
      news.effort = 0;
      return;
    }
    // The wheel can change ends from one picture to the next. That is nobody's running.
    const own = Math.abs(by / dt) > 40 ? 0 : by / dt;
    const pace = (spin + own) * gait.floor;
    const top = ROLLER_CATALOG[this.id].topSpeedKmh / 3.6;
    news.effort += (Math.min(1, Math.abs(pace) / (top * 0.6)) - news.effort) * (1 - Math.exp(-6 * dt));
    const before = this.stride;
    this.stride += (gait.slow + (gait.fast - gait.slow) * news.effort ** 0.7) * dt * Math.sign(pace) * Math.min(1, Math.abs(pace) / 0.6);
    gait.feet.forEach((at, foot) => {
      if (Math.floor(before + at) !== Math.floor(this.stride + at)) news.steps.push(foot);
    });
  }

  /** Follows the raised end of the axle round. Each half turn the rim slaps down on the other side. */
  private settle({ rotation: { x, y, z, w } }: VehicleState, toppled01: number, isRolling: boolean, isFresh: boolean): void {
    const { news } = this;
    if (this.id === 'hamster_ball') return;
    const high = 2 * (x * y + w * z), end = high < 0 ? -1 : 1;
    const azimuth = Math.atan2(end * 2 * (x * z - w * y), end * (1 - 2 * (y * y + z * z)));
    const by = near(azimuth - this.lastAzimuth);
    this.lastAzimuth = azimuth;
    if (toppled01 < 0.05 || !isRolling || isFresh) {
      this.swung = 0;
      if (toppled01 < 0.5) this.isFlat = false;
      return;
    }
    this.swung += by;
    const standing = Math.sqrt(Math.max(0, 1 - high * high));
    if (Math.abs(this.swung) > Math.PI) {
      this.swung -= Math.sign(this.swung) * Math.PI;
      if (!this.isFlat) news.wobble = standing;
    }
    if (!this.isFlat && standing < 0.12) this.isFlat = news.hasSettled = true;
  }
}
