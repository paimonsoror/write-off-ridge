import type { DamageState, ImpactEvent, StuntEvent, TrailerState, Vec3, VehicleState } from '../shared/contract.ts';
import { headingDot, SpinMeter, TURN, upY } from './score-spin.ts';

/** Landing this much short of a full turn still counts. */
const FORGIVE = Math.PI / 3;
const BIG_AIR_S = 1.8;
const SETTLE_WHEELS_S = 0.45;
const SETTLE_REST_S = 0.6;
/** Body hits this soon after the wheels touch still belong to the landing. */
const MIN_TUMBLE_TURNS = 0.6;
const HEAVY_HIT_POINTS = 14;
/** The road never drops this far under one jump, so anything more means the car went over the edge. */
export const PLUNGE_M = 20;

/** Cosine of the angle between truck and trailer beyond which it has folded up for good. */
export const JACKKNIFE = Math.cos((70 * Math.PI) / 180);
const JACKKNIFE_S = 0.3;
const TRAILER_REST_S = 0.8;
/** Any less and it only fell off. */
const TRAILER_ALONE_M = 15;

const COUNT_WORDS = ['', '', 'Double ', 'Triple ', 'Quadruple '];

/** Something done on purpose, and landed. */
export interface Trick {
  /** "Double backflip", or "Big air" when that was all. */
  name: string;
  /** Full turns, with flat spins counting for less. 0 for big air. */
  turns: number;
  airSeconds: number;
  startS: number;
  endS: number;
  distanceMeters: number;
}

/**
 * Watches the car's rotation and turns it into named stunts: tricks when it lands on its wheels,
 * tumbles when bodywork touches down first, and single heavy hits. Pure logic, no rendering.
 */
export class StuntTracker {
  readonly stunts: StuntEvent[] = [];
  /** The tricks among them, by what they were rather than what they were worth. */
  readonly tricks: Trick[] = [];
  /** Name of what is happening right now, or null. */
  live: string | null = null;
  points = 0;
  /** A drop this deep is a fall off the mountain rather than a jump. */
  plungeMeters = PLUNGE_M;
  /** False for machines that are nothing but a wheel: going round is how they get along, so only their flights count. */
  hasRightWayUp = true;

  private phase: 'driving' | 'air' | 'tumble' = 'driving';
  private readonly spin = new SpinMeter();
  private startS = 0;
  private startM = 0;
  private startY = 0;
  private lastY = 0;
  /** A machine with nobody on it can land a trick, but nobody did the trick. */
  private isRiderless = false;
  private wheelsFor = 0;
  private restFor = 0;
  private airTime = 0;
  private hop = 0;
  private entryKmh = 0;
  private recentKmh = 0;
  /** Hardest hit taken mid-air or mid-tumble; reported on its own if no real tumble follows. */
  private heavyHit: { label: string; points: number; atS: number } | null = null;
  private foldedFor = 0;
  private hasFolded = false;
  /** Since the trailer left. `last` is where it was a moment ago, `restFor` how long it has stood still. */
  private runaway: { fromS: number; atM: number; kmh: number; meters: number; last: Vec3; restFor: number } | null = null;
  private hasLostTrailer = false;

  get last(): StuntEvent | null {
    return this.stunts.at(-1) ?? null;
  }

  /** Best first; what the results screen and replay care about. */
  ranked(): StuntEvent[] {
    return this.stunts.toSorted((a, b) => b.points - a.points);
  }

  reset(): void {
    this.stunts.length = this.tricks.length = 0;
    this.points = 0;
    this.recentKmh = 0;
    this.foldedFor = 0;
    this.hasFolded = this.hasLostTrailer = false;
    this.runaway = null;
    this.toDriving();
  }

  onImpact(hit: ImpactEvent, nowS: number, distanceM: number): void {
    const isBodywork = hit.kind === 'crash' && hit.zone !== 'wheels';
    if (isBodywork && hit.damagePoints >= HEAVY_HIT_POINTS) {
      const heavy = { label: this.hitLabel(hit), points: 40 + hit.damagePoints * 6, atS: nowS };
      if (this.phase === 'driving') {
        this.add('crash', heavy.label, heavy.points, false, nowS - 0.2, nowS + 0.6, distanceM);
        return;
      }
      if (heavy.points > (this.heavyHit?.points ?? 0)) this.heavyHit = heavy;
    }
    if (this.phase === 'air' && this.hasRightWayUp && isBodywork && hit.severity > 0.08) {
      this.phase = 'tumble';
      this.wheelsFor = 0;
      this.restFor = 0;
    }
  }

  private hitLabel(hit: ImpactEvent): string {
    const kmh = Math.round(this.recentKmh / 5) * 5;
    const name = hit.zone === 'front' ? 'Head-on' : hit.zone === 'rear' ? 'Backed into it' : hit.zone === 'roof' ? 'Roof first' : 'Side-swipe';
    return `${name} at ${kmh} km/h`;
  }

  update(dt: number, v: VehicleState, damage: DamageState, nowS: number, distanceM: number): void {
    this.lastY = v.position.y;
    this.isRiderless = v.rider?.isThrown === true;
    const grounded = v.wheels.reduce((n, w) => n + (w.isGrounded && !w.isDetached ? 1 : 0), 0);
    // Smoothed, so a head-on reports the speed before the hit rather than after it.
    this.recentKmh += (v.speedKmh - this.recentKmh) * Math.min(1, dt * 6);
    if (v.trailer) this.watchTrailer(dt, v, v.trailer, nowS, distanceM);
    if (this.phase === 'driving') {
      const isRolling = grounded <= 1 && Math.hypot(v.angularVelocity.x, v.angularVelocity.y, v.angularVelocity.z) > 0.6;
      const isOver = this.hasRightWayUp && v.isUpsideDown;
      if (!v.isAirborne && !(isRolling && this.hasRightWayUp) && !isOver) return;
      this.phase = isOver ? 'tumble' : 'air';
      this.startS = nowS;
      this.startM = distanceM;
      this.startY = v.position.y;
      this.entryKmh = v.speedKmh;
    }

    if (this.hasRightWayUp) this.spin.add(dt, v);
    // Parked on top of something is not flying, though no wheel is on the ground.
    this.hop = v.isAirborne && Math.abs(v.speedKmh) > 8 ? this.hop + dt : 0;
    this.airTime = Math.max(this.airTime, this.hop);
    const isDown = this.hasRightWayUp ? grounded >= 2 && upY(v) > 0.55 : !v.isAirborne;
    this.wheelsFor = isDown ? this.wheelsFor + dt : 0;
    const spin = Math.hypot(v.angularVelocity.x, v.angularVelocity.y, v.angularVelocity.z);
    this.restFor = Math.abs(v.speedKmh) < 4 && spin < 0.35 && !v.isAirborne ? this.restFor + dt : 0;

    if (this.phase === 'air') this.live = this.trickName(false);
    else {
      const turns = Math.floor(this.spin.turned / TURN);
      this.live = turns >= 1 ? `Tumbling \u00d7${turns}` : null;
      // Bodywork can also touch down without any wheel clearing the ground for long.
      if (v.isUpsideDown) this.wheelsFor = 0;
    }

    if (this.wheelsFor > (this.phase === 'air' ? 0.18 : SETTLE_WHEELS_S)) this.finish(nowS, true, damage);
    else if (this.restFor > SETTLE_REST_S) this.finish(nowS, false, damage);
  }

  private watchTrailer(dt: number, v: VehicleState, trailer: TrailerState, nowS: number, distanceM: number): void {
    if (trailer.isHitched) {
      this.foldedFor = headingDot(v.rotation, trailer.rotation) < JACKKNIFE ? this.foldedFor + dt : 0;
      if (this.foldedFor < JACKKNIFE_S || this.hasFolded) return;
      this.hasFolded = true;
      const kmh = Math.round(this.recentKmh / 5) * 5;
      this.add('crash', kmh >= 10 ? `Jackknifed at ${kmh} km/h` : 'Jackknifed', 300 + kmh * 3, false, Math.max(0, nowS - 1.2), nowS + 0.8, distanceM);
      return;
    }
    const { position: p } = trailer;
    if (!this.hasLostTrailer) {
      this.hasLostTrailer = true;
      this.runaway = { fromS: nowS, atM: distanceM, kmh: Math.round(this.recentKmh / 5) * 5, meters: 0, last: { ...p }, restFor: 0 };
    }
    const { runaway } = this;
    if (!runaway) return;
    const { last } = runaway;
    const step = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
    runaway.meters += step;
    last.x = p.x; last.y = p.y; last.z = p.z;
    runaway.restFor = step < dt ? runaway.restFor + dt : 0;
    if (runaway.restFor > TRAILER_REST_S) this.endRunaway(nowS);
  }

  private endRunaway(nowS: number): void {
    if (!this.runaway) return;
    const { fromS, atM, kmh, meters } = this.runaway;
    this.runaway = null;
    const label = meters >= TRAILER_ALONE_M ? `Trailer went on ${Math.round(meters)} m alone` : `Lost the trailer${kmh >= 10 ? ` at ${kmh} km/h` : ''}`;
    this.add('crash', label, 250 + kmh * 2 + meters * 5, false, Math.max(0, fromS - 0.8), Math.max(fromS + 0.8, nowS - TRAILER_REST_S), atM);
  }

  /** The rider has come to rest, this far from where they let go. */
  onRiderDown(thrownS: number, nowS: number, meters: number, distanceM: number): void {
    const flown = Math.round(meters);
    if (flown < 3) return;
    this.add('crash', `Thrown ${flown} m`, 150 + flown * 10, false, thrownS, nowS, distanceM);
  }

  /** Close whatever is in progress; call when the run is over. */
  flush(nowS: number, damage: DamageState): void {
    if (this.phase !== 'driving') this.finish(nowS, false, damage);
    this.endRunaway(nowS);
  }

  private finish(nowS: number, isUpright: boolean, damage: DamageState): void {
    const isOnWheels = isUpright && !this.isRiderless;
    const fell = Math.round(this.startY - this.lastY);
    const plunge = fell >= this.plungeMeters ? fell : 0;
    if (this.phase === 'air' && isOnWheels && !plunge) {
      const name = this.trickName(true);
      if (name) {
        const turns = countTurns(this.spin.roll) + countTurns(this.spin.pitch) + countTurns(this.spin.yaw) * 0.6;
        // Each extra rotation is worth more than the last.
        const base = 500 * turns * (1 + 0.5 * Math.max(0, turns - 1));
        this.add('trick', name, base + Math.max(0, this.airTime - 1) * 150, true, this.startS, nowS, this.startM);
        this.tricks.push({ name, turns, airSeconds: this.airTime, startS: this.startS, endS: nowS, distanceMeters: this.startM });
      } else if (this.airTime >= BIG_AIR_S) {
        this.add('trick', `Big air, ${this.airTime.toFixed(1)} s`, this.airTime * 90, true, this.startS, nowS, this.startM);
        this.tricks.push({ name: 'Big air', turns: 0, airSeconds: this.airTime, startS: this.startS, endS: nowS, distanceMeters: this.startM });
      }
    } else if (this.spin.turned / TURN >= MIN_TUMBLE_TURNS) {
      const turns = Math.max(1, Math.round(this.spin.turned / TURN));
      const survived = isOnWheels && !damage.isWrecked;
      const times = turns === 1 ? 'once' : turns === 2 ? 'twice' : `${turns} times`;
      const label = `Tumbled ${times}${plunge ? `, ${plunge} m down` : survived ? ', drove away' : ''}`;
      this.add('crash', label, 120 * turns + this.entryKmh * 0.8 + plunge * 6 + (survived ? 400 : 0), false, this.startS, nowS, this.startM);
    } else if (plunge) {
      this.add('crash', `Fell ${plunge} m`, 200 + plunge * 6, false, this.startS, nowS, this.startM);
    } else if (this.heavyHit) {
      const { label, points, atS } = this.heavyHit;
      this.add('crash', label, points, false, Math.max(this.startS, atS - 1.5), atS + 0.6, this.startM);
    }
    this.toDriving();
  }

  private trickName(isFinal: boolean): string | null {
    const forgive = isFinal ? FORGIVE : 0;
    const rolls = Math.floor((Math.abs(this.spin.roll) + forgive) / TURN);
    const flips = Math.floor((Math.abs(this.spin.pitch) + forgive) / TURN);
    const spins = Math.floor((Math.abs(this.spin.yaw) + forgive) / TURN);
    const parts: string[] = [];
    if (flips) parts.push(countWord(flips, this.spin.pitch > 0 ? 'backflip' : 'front flip'));
    if (rolls) parts.push(countWord(rolls, 'barrel roll'));
    if (spins && !flips && !rolls) parts.push(`${spins * 360} spin`);
    if (parts.length === 0) return null;
    const name = parts.join(' + ');
    return name[0]!.toUpperCase() + name.slice(1);
  }

  private add(kind: StuntEvent['kind'], label: string, points: number, isLanded: boolean, startS: number, endS: number, distanceMeters: number): void {
    const rounded = Math.round(points / 10) * 10;
    this.points += rounded;
    this.stunts.push({ kind, label, points: rounded, isLanded, startS, endS, distanceMeters });
  }

  private toDriving(): void {
    this.phase = 'driving';
    this.spin.reset();
    this.wheelsFor = this.restFor = this.airTime = this.hop = 0;
    this.live = null;
    this.heavyHit = null;
  }
}

function countTurns(angle: number): number {
  return Math.floor((Math.abs(angle) + FORGIVE) / TURN);
}

function countWord(n: number, noun: string): string {
  return n < COUNT_WORDS.length ? `${COUNT_WORDS[n]}${noun}` : `${n}\u00d7 ${noun}`;
}
