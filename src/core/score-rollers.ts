import type { ImpactEvent, Vec3, VehicleModelId, VehicleState } from '../shared/contract.ts';
import type { RollerCounts, RollerModelId } from '../shared/roller-catalog.ts';
import { isRoller } from '../shared/vehicle-catalog.ts';
import { ACCIDENTS, times, type AccidentSpec } from './score-accidents.ts';
import type { AccidentChain } from './score-chain.ts';
import { upY } from './score-spin.ts';
import { Watch, type AccidentWatcher, type ScoreFrame, type ScorePlace } from './score-watch.ts';

/** What only a machine without a right way up can do. Rolling along, however fast or bouncy, is none of it. */
export const ROLLER_ACCIDENTS = {
  // On purpose, or it looks that way.
  slingshot: { id: 'slingshot', name: 'Slingshot!', why: (n) => `Wound up in the air and shot off ${n} km/h faster. Wheee!`, points: 250, from: 20, per: 10, most: 500, isTrick: true },
  yo_yo: { id: 'yo_yo', name: 'Yo-yo', why: (n) => `Came down spinning backwards and lost ${n} km/h. Somebody is holding the string.`, points: 250, from: 20, per: 5, most: 500, isTrick: true },
  no_feet: { id: 'no_feet', name: 'Look, no feet!', why: (n) => `Hung on and went round ${times(n)}. On purpose, apparently.`, points: 150, from: 5, per: 5, most: 400, isTrick: true },
  baton_twirl: { id: 'baton_twirl', name: 'Baton twirl', why: (n) => `Twirled end over end ${times(n)} and landed upright. The parade went the other way.`, points: 500, from: 1, per: 300, most: 1700, isTrick: true },
  boing: { id: 'boing', name: 'Boing!', why: (n) => `Came down from ${n} m up. Boing is the technical term.`, points: 200, from: 20, per: 10, most: 800, isTrick: true },
  // Not on purpose.
  whos_driving: { id: 'whos_driving', name: "Who's driving?", why: (n) => `Went over the top ${times(n)} without meaning to. Legs are not supposed to do that.`, points: 200, from: 1, per: 50, most: 450 },
  timber: { id: 'timber', name: 'Timber!', why: () => 'Fell flat on its side. It had been standing all day.', points: 150 },
  heads_or_tails: { id: 'heads_or_tails', name: 'Heads or tails?', why: (n) => `Spun down like a dropped coin, ${n} times round. Best of three?`, points: 250, from: 2, per: 25, most: 450 },
  up_you_get: { id: 'up_you_get', name: 'Up you get!', why: () => 'Fell flat, got up and rolled on. Nobody saw a thing.', points: 250 },
  self_driving: { id: 'self_driving', name: 'Self-driving', why: (n) => `Rolled on for ${n} m with nobody inside. It drives better this way.`, points: 150, from: 20, per: 2, most: 350 },
  pop: { id: 'pop', name: 'Pop!', why: () => 'The ball burst. Everybody inside is now outside.', points: 300 },
} as const satisfies Readonly<Record<string, AccidentSpec>>;

/** What to give `RunScore.reset` for a vehicle: nothing for one that has a roof or a saddle. */
export function rollerWatchers(modelId: VehicleModelId): AccidentWatcher[] {
  return isRoller(modelId) ? [new RollerWatch(modelId)] : [];
}

const A = ROLLER_ACCIDENTS;
const GRAVITY = 9.81;
const KMH = 3.6;
/** On its tread for this long, it has landed. */
const STANDS_S = 0.4;
/** Not standing by now, it isn't going to. */
const GIVEN_UP_S = 1.5;
/** Rolling like this for this long, nothing ever happened. */
const ROLLS_KMH = 10;
const ROLLS_S = 1.5;

const NOTHING: Readonly<RollerCounts> = { windups: 0, lastKick: 0, loops: 0, ownLoops: 0, cartwheels: 0, wobbles: 0, bounces: 0, topples: 0, recoveries: 0 };

class RollerWatch extends Watch {
  private readonly modelId: RollerModelId;
  /** The counts a frame ago, and the speed. */
  private readonly was: RollerCounts = { ...NOTHING };
  private readonly before: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly landings: ImpactEvent[] = [];
  /** When it last stood on its tread, and when it last left the ground. */
  private stoodS = 0;
  private flewS = 0;
  private standsFor = 0;
  /** When their feet were last under them. */
  private ranS = 0;
  private downFor = 0;
  /** Loops up to the last time they had their feet under them. */
  private readonly steady = { own: 0, other: 0 };
  /** Turns end over end since it last stood, and whether anybody asked for them. */
  private twirls = 0;
  private isAskedFor = false;
  private wobbles = 0;
  /** Up again after a fall, and rolling for this long. */
  private rollsFor: number | null = null;
  private gotUpS = 0;
  private empty: { last: Vec3; meters: number; fromS: number } | null = null;

  constructor(modelId: RollerModelId) {
    super();
    this.modelId = modelId;
  }

  override reset(place: ScorePlace): void {
    super.reset(place);
    Object.assign(this.was, NOTHING);
    Object.assign(this.before, { x: 0, y: 0, z: 0 });
    Object.assign(this.steady, { own: 0, other: 0 });
    this.landings.length = 0;
    this.stoodS = this.flewS = this.gotUpS = this.ranS = this.standsFor = this.downFor = this.twirls = this.wobbles = 0;
    this.isAskedFor = false;
    this.rollsFor = this.empty = null;
  }

  onImpact(hit: ImpactEvent): void {
    if (hit.kind === 'landing' && hit.worldNormal.y > 0.6) this.landings.push(hit);
  }

  override update(dt: number, nowS: number, frame: ScoreFrame, chain: AccidentChain): void {
    super.update(dt, nowS, frame, chain);
    const { vehicle: v } = frame;
    const counts = v.roller?.counts;
    if (!v.roller || !counts) return;
    const isDown = v.wheels.some((wheel) => wheel.isGrounded);
    this.downFor = isDown ? this.downFor + dt : 0;
    this.standsFor = isDown && v.roller.toppled01 < 0.2 && upY(v) > 0.55 ? this.standsFor + dt : 0;
    if (this.standsFor > 0) this.stoodS = nowS;
    if (this.downFor > 0 && this.twirls === 0) this.flewS = nowS;
    this.watchTouchdown(counts);
    this.watchPassenger(v.roller.passenger, counts);
    this.watchTwirls(v, counts);
    this.watchFalls(dt, v, counts);
    if (v.rider?.isThrown) this.watchEmpty(v);
    Object.assign(this.was, counts);
    Object.assign(this.before, v.linearVelocity);
  }

  private watchTouchdown({ bounces, lastKick }: RollerCounts): void {
    const { before, was } = this;
    for (const { worldNormal: n } of this.landings) {
      const into = -(before.x * n.x + before.y * n.y + before.z * n.z);
      const meters = into > 0 ? (into * into) / (2 * GRAVITY) : 0;
      if (meters >= A.boing.from) this.another(A.boing, meters);
    }
    this.landings.length = 0;
    // An unwound touchdown leaves the last kick as it was.
    if (bounces === was.bounces || lastKick === was.lastKick) return;
    const spec = lastKick > 0 ? A.slingshot : A.yo_yo;
    const kmh = Math.abs(lastKick) * KMH;
    if (kmh >= spec.from) this.another(spec, kmh);
  }

  private watchPassenger(passenger: string, { loops, ownLoops: own }: RollerCounts): void {
    const { steady } = this;
    const other = loops - own;
    if (own - steady.own >= A.no_feet.from) this.once(A.no_feet, own - steady.own, this.ranS);
    if (other > steady.other) this.once(A.whos_driving, other - steady.other, this.ranS);
    if (passenger !== 'running') return;
    this.ranS = this.nowS;
    Object.assign(steady, { own, other });
    this.over(A.no_feet, A.whos_driving);
  }

  /** End over end is a trick when it was asked for and ends upright, and otherwise what it would be for a car. */
  private watchTwirls(v: VehicleState, { cartwheels }: RollerCounts): void {
    this.twirls += cartwheels - this.was.cartwheels;
    // The last bit goes by itself, with nothing held any more. Without help in the air, left or right alone does it.
    this.isAskedFor ||= v.isAirborne && (v.handbrake || Math.abs(v.steer) > 0.5);
    const stands = this.standsFor > STANDS_S;
    if (this.twirls > 0) {
      if (!this.isAskedFor || this.downFor > GIVEN_UP_S || v.rider?.isThrown) this.once(ACCIDENTS.cartwheel, this.twirls, this.stoodS);
      else if (stands) this.another(A.baton_twirl, this.twirls, this.flewS);
    }
    if (!stands) return;
    this.twirls = 0;
    this.isAskedFor = false;
    this.over(ACCIDENTS.cartwheel);
  }

  private watchFalls(dt: number, v: VehicleState, { topples, wobbles, recoveries }: RollerCounts): void {
    const { was } = this;
    this.wobbles += wobbles - was.wobbles;
    if (this.wobbles >= A.heads_or_tails.from) this.becomes(A.timber, A.heads_or_tails, this.wobbles, this.stoodS);
    if (topples > was.topples) {
      this.rollsFor = null;
      if (!this.open.has(A.heads_or_tails.id)) this.once(A.timber, 1, this.stoodS);
    }
    if (recoveries > was.recoveries) {
      this.rollsFor = 0;
      this.gotUpS = this.nowS - 1;
    }
    if (v.roller!.toppled01 < 1 && this.standsFor === 0) this.goesOn(A.timber, A.heads_or_tails);
    if (this.standsFor > STANDS_S) {
      this.wobbles = 0;
      this.over(A.timber, A.heads_or_tails);
    }
    if (this.rollsFor === null) return;
    if (v.rider?.isThrown) this.rollsFor = null;
    else if (this.standsFor > 0 && v.speedKmh > ROLLS_KMH && (this.rollsFor += dt) > ROLLS_S) {
      this.rollsFor = null;
      this.another(A.up_you_get, 1, this.gotUpS);
    }
  }

  /** A ball is gone. A wheel or a tire hasn't noticed. */
  private watchEmpty({ position: p }: VehicleState): void {
    if (this.modelId === 'hamster_ball') return this.once(A.pop);
    this.empty ??= { last: { ...p }, meters: 0, fromS: this.nowS };
    const { empty } = this;
    empty.meters += Math.hypot(p.x - empty.last.x, p.z - empty.last.z);
    Object.assign(empty.last, p);
    if (empty.meters >= A.self_driving.from) this.once(A.self_driving, empty.meters, empty.fromS);
  }

  /** Over as soon as it has happened, so the next one is another. */
  private another(spec: AccidentSpec, amount = 1, beganS = this.nowS): void {
    this.over(spec);
    this.once(spec, amount, beganS);
  }
}
