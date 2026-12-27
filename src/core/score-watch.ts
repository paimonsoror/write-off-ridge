import type { DamageState, DynamicPropSpec, ImpactEvent, LostPartEvent, PropState, TrackLayout, Vec3, VehicleState, WheelState } from '../shared/contract.ts';
import { ACCIDENTS, type AccidentSpec } from './score-accidents.ts';
import type { Accident, AccidentChain } from './score-chain.ts';
import { headingDot, SpinMeter, TURN, upY, noseY } from './score-spin.ts';
import { JACKKNIFE } from './stunt-tracker.ts';

/** Everything the score wants to know about one frame of a run. */
export interface ScoreFrame {
  vehicle: VehicleState;
  damage: DamageState;
  movedProps: readonly PropState[];
  /** Whoever is still going: the vehicle, or the rider it has thrown. As from `Subject`. */
  seen: VehicleState;
  /** Furthest down the place so far. */
  distanceMeters: number;
}

export interface ScorePlace {
  track: TrackLayout;
  /** Rides have none to lose. */
  hasRoof: boolean;
  /** False for machines that are nothing but a wheel: rolling over is how they get about. */
  hasRightWayUp: boolean;
}

/**
 * Looks out for one group of accidents. `CrashWatch` is the one everybody gets; machines with
 * accidents of their own add another. Each frame: `onImpact` for every hit, then `update`.
 */
export interface AccidentWatcher {
  reset(place: ScorePlace): void;
  onImpact?(hit: ImpactEvent): void;
  onLostPart?(part: LostPartEvent): void;
  update(dt: number, nowS: number, frame: ScoreFrame, chain: AccidentChain): void;
}

/** Keeps track of what is still going on, so that more of it makes the same accident bigger. */
export abstract class Watch implements AccidentWatcher {
  protected nowS = 0;
  protected frame!: ScoreFrame;
  protected chain!: AccidentChain;
  /** By id: what is still going on, or can happen only once in a run. */
  protected readonly open = new Map<string, Accident>();

  reset(_place: ScorePlace): void {
    this.open.clear();
  }

  update(_dt: number, nowS: number, frame: ScoreFrame, chain: AccidentChain): void {
    this.nowS = nowS;
    this.frame = frame;
    this.chain = chain;
  }

  /** More of what is still going on makes it bigger, until `over`. `beganS`: when it really began, for the replay. */
  protected once(spec: AccidentSpec, amount = 1, beganS = this.nowS): void {
    const open = this.open.get(spec.id);
    if (open) this.chain.grow(open, amount, this.nowS);
    else this.open.set(spec.id, this.chain.report(spec, amount, this.nowS, this.frame.distanceMeters, beganS));
  }

  /** No more of it, but still worth watching. */
  protected goesOn(...specs: AccidentSpec[]): void {
    for (const { id } of specs) {
      const open = this.open.get(id);
      if (open) this.chain.goesOn(open, this.nowS);
    }
  }

  /** The same thing, but so much of it that it has a name of its own. */
  protected becomes(small: AccidentSpec, big: AccidentSpec, amount: number, beganS = this.nowS): void {
    const open = this.open.get(small.id);
    if (open) {
      open.spec = big;
      open.amount = amount;
      this.open.delete(small.id);
      this.open.set(big.id, open);
    }
    this.once(big, amount, beganS);
  }

  /** What was going on is over; the next one is another. */
  protected over(...specs: AccidentSpec[]): void {
    for (const { id } of specs) this.open.delete(id);
  }
}

const GRAVITY = 9.81;
const KMH = 3.6;
/** Half a turn is not a roll, and nobody lands exactly the way they took off. */
const NEARLY_TURNED = 0.15;
/** Slower than this is rocking, not rolling. */
const ROLL_MIN_SPIN = 1;
const SETTLE_WHEELS_S = 0.45;
const SETTLE_REST_S = 0.6;
/** A blow and what comes of it are at most this far apart. */
const BLOW_S = 0.25;
/** A landing that only costs a bumper is a good one. */
const PANCAKE_DAMAGE = 20;
const NOSE_DOWN = -0.5;
const FLAT = 0.75;
/** Hits on anything steeper than this are walls. */
const WALL = 0.6;
const TOUCH_S = 0.3;
const HOP_S = 0.35;
const PINBALL_GAP_S = 2.5;
const PINBALL_APART_M = 4;
const PROP_MOVED_M = 0.3;
const PROP_NEAR_M = 25;
const PROP_HIT_S = 1.5;
const STRIKE_GAP_S = 3;
const TURTLE_S = 1.5;
const SPIN_YAW = 1.3;
const SPIN_YAW_OVER = 0.7;
const ROOF_GONE = 24;
const FOLDED_S = 0.3;
const TRAILER_FOLLOW_S = 15;
const TORSO = 1;
/** Lying this much higher than the ground is lying on something. */
const RIDER_ON_TOP_M = 0.9;
const PARKED_ON_TOP_M = 1.1;

interface Blow {
  atS: number;
  /** Speed over the ground just before, m/s. */
  speed: number;
  isBackwards: boolean;
  zone: ImpactEvent['zone'];
  severity: number;
  /** What has been made of it. */
  told?: AccidentSpec;
}

interface Bump {
  at: Vec3;
  atS: number;
  surface: ImpactEvent['surface'];
  normal: Vec3;
}

/** The accidents any machine can have. Only looks at what the physics reports, so replays and simulations agree with the game. */
export class CrashWatch extends Watch {
  private place!: ScorePlace;
  private readonly hits: ImpactEvent[] = [];
  private readonly homes = new Map<number, DynamicPropSpec>();
  private readonly knocked = new Set<number>();

  private isFirst = true;
  private cursor = 0;
  /** Height of the middle of the machine over the road when it stands there. */
  private stand = 0;
  /** And its height in the world when a wheel last touched something, for how deep it fell. */
  private footing = 0;
  private readonly before: Vec3 = { x: 0, y: 0, z: 0 };
  private burst = 0;
  private freeFor = 0;
  private touchS = -Infinity;

  private isTurning = false;
  private hasTouchedDown = false;
  /** When it left its wheels, and when the bodywork first touched the ground after that. */
  private turnS = 0;
  private downS = 0;
  private wheelsFor = 0;
  private restFor = 0;
  private hops = 0;
  private readonly spin = new SpinMeter();
  /** Landed on its wheels after going right over, and driving on since. */
  private droveFor: number | null = null;

  private spinYaw = 0;
  private spinS = 0;
  private roofMeters = 0;
  private roofS = 0;
  private roofRestFor = 0;
  private parkedFor = 0;
  private blow: Blow | null = null;
  private fall: { atS: number; meters: number } | null = null;
  private bumps: Bump[] = [];
  private wallS = -Infinity;
  private propHitS = -Infinity;
  private strike = { count: 0, fromS: 0, lastS: -Infinity };
  private flock = { count: 0, fromS: 0, lastS: -Infinity };
  private partsGone = 0;
  /** When the first piece went, and when a wheel last touched the road. */
  private brokeS: number | null = null;
  private roadS = 0;
  private hasPopped = false;
  private afloatFor = 0;
  private foldedFor = 0;
  private trailer: { meters: number; fromS: number; last: Vec3 } | null = null;
  private rider: { from: Vec3; fromS: number; last: Vec3; slowFor: number } | null = null;

  override reset(place: ScorePlace): void {
    super.reset(place);
    this.place = place;
    this.hits.length = 0;
    this.homes.clear();
    for (const prop of place.track.props) this.homes.set(prop.id, prop);
    this.knocked.clear();
    this.isFirst = true;
    this.cursor = this.stand = this.burst = this.freeFor = 0;
    this.touchS = this.wallS = this.propHitS = -Infinity;
    this.before.x = this.before.y = this.before.z = 0;
    this.endTurning();
    this.droveFor = this.blow = this.fall = this.trailer = this.rider = this.brokeS = null;
    this.turnS = this.downS = this.spinS = this.roofS = this.roadS = 0;
    this.spinYaw = this.roofMeters = this.roofRestFor = this.parkedFor = this.partsGone = this.afloatFor = this.foldedFor = 0;
    this.hasPopped = false;
    this.bumps = [];
    this.strike = { count: 0, fromS: 0, lastS: -Infinity };
    this.flock = { count: 0, fromS: 0, lastS: -Infinity };
  }

  onImpact(hit: ImpactEvent): void {
    this.hits.push(hit);
  }

  onLostPart({ blast01 }: LostPartEvent): void {
    this.partsGone++;
    if (blast01) this.hasPopped = true;
  }

  override update(dt: number, nowS: number, frame: ScoreFrame, chain: AccidentChain): void {
    super.update(dt, nowS, frame, chain);
    const { vehicle: v, seen } = frame;
    const { track } = this.place;
    this.cursor = track.locate(seen.position, this.cursor).distance;
    if (this.isFirst) {
      this.isFirst = false;
      this.stand = v.position.y - track.groundHeight(v.position, this.cursor);
      this.footing = v.position.y;
    }
    this.burst *= Math.exp(-dt / BLOW_S);
    for (const hit of this.hits) this.watchHit(hit, v);
    this.hits.length = 0;
    this.watchBlow(v);

    const grounded = v.wheels.reduce((n, w) => n + (w.isGrounded && !w.isDetached ? 1 : 0), 0);
    if (grounded > 0) this.touchS = nowS;
    this.freeFor = nowS - this.touchS;
    if (this.place.hasRightWayUp) {
      this.watchTurning(dt, v, grounded);
      this.watchRoof(dt, v);
      this.watchSpin(dt, v);
    }
    this.watchProps(v);
    this.watchParts(v);
    this.watchWater(dt, v);
    this.watchTrailer(dt, v);
    this.watchRider(dt, v);
    this.watchPlace(dt, v, seen);
    if (frame.damage.isWrecked) this.once(ACCIDENTS.write_off);
    Object.assign(this.before, v.linearVelocity);
    chain.tick(dt, nowS, grounded >= 2 && !this.isTurning && !v.rider?.isThrown && !frame.damage.isWrecked && upY(v) > 0.55);
  }

  // -------------------------------------------------------------- hits

  private watchHit(hit: ImpactEvent, v: VehicleState): void {
    const { nowS, before } = this;
    this.burst += hit.damagePoints;
    const n = hit.worldNormal;
    const isProp = hit.surface === 'prop';
    if (isProp) this.propHitS = nowS;
    const isWall = Math.abs(n.y) < WALL;
    if (hit.body === 'trailer') return;
    if (hit.kind === 'crash' && (isWall || isProp)) this.watchBump(hit, isProp);
    if (isWall) this.wallS = nowS;

    if (this.place.hasRightWayUp && hit.kind !== 'scrape' && hit.zone !== 'wheels' && hit.severity > 0.08 && this.isTurning) this.touchDown();
    if (!isWall && nowS - this.touchS > HOP_S && this.isTurning && this.hasTouchedDown) {
      this.hops++;
      if (this.hops >= ACCIDENTS.skipping_stone.from) this.once(ACCIDENTS.skipping_stone, this.hops, this.turnBeganS);
    }
    this.touchS = nowS;

    const into = -(before.x * n.x + before.y * n.y + before.z * n.z);
    const meters = into > 0 ? (into * into) / (2 * GRAVITY) : 0;
    if (!isWall && this.place.hasRightWayUp) {
      if (hit.zone === 'front' && noseY(v) < NOSE_DOWN && meters >= ACCIDENTS.lawn_dart.from && hit.severity > 0.2) this.once(ACCIDENTS.lawn_dart, meters);
      else if (Math.abs(upY(v)) > FLAT && meters >= ACCIDENTS.pancake.from) this.fall = { atS: nowS, meters };
    }
    if (hit.kind !== 'crash' || !isWall) return;
    const speed = Math.hypot(before.x, before.z);
    if (this.blow && nowS - this.blow.atS < BLOW_S) {
      if (hit.severity > this.blow.severity) Object.assign(this.blow, { zone: hit.zone, severity: hit.severity });
      return;
    }
    // Backwards is where it was going, whatever part of it arrived first.
    const q = v.rotation;
    const nx = -2 * (q.x * q.z + q.w * q.y), nz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    this.blow = { atS: nowS, speed, isBackwards: before.x * nx + before.z * nz < -speed * 0.5, zone: hit.zone, severity: hit.severity };
  }

  /** Speed that went into something solid. */
  private watchBlow(v: VehicleState): void {
    if (this.fall) {
      if (this.burst >= PANCAKE_DAMAGE || this.frame.damage.isWrecked) {
        this.over(ACCIDENTS.pancake);
        this.once(ACCIDENTS.pancake, this.fall.meters, this.fall.atS);
        this.fall = null;
      } else if (this.nowS - this.fall.atS > BLOW_S) this.fall = null;
    }
    const { blow } = this;
    if (!blow) return;
    if (this.nowS - blow.atS > BLOW_S) {
      this.blow = null;
      return;
    }
    const lost = (blow.speed - Math.hypot(v.linearVelocity.x, v.linearVelocity.z)) * KMH;
    const spec = blow.told ?? (blow.isBackwards || blow.zone === 'rear' ? ACCIDENTS.reverse_parking : ACCIDENTS.full_stop);
    if (lost < (spec.from ?? 0)) return;
    if (!blow.told) this.over(spec);
    blow.told = spec;
    this.once(spec, spec === ACCIDENTS.full_stop ? lost : blow.speed * KMH, blow.atS);
  }

  private watchBump(hit: ImpactEvent, isProp: boolean): void {
    const { nowS, bumps, before } = this;
    if (hit.severity < (isProp ? 0.06 : 0.1)) return;
    const last = bumps.at(-1);
    if (last && nowS - last.atS > PINBALL_GAP_S) {
      bumps.length = 0;
      this.over(ACCIDENTS.pinball);
    }
    const { worldPoint: p, worldNormal: n, surface } = hit;
    const speed = Math.hypot(before.x, before.z);
    // Bouncing along one rail or wall is still one thing.
    const isAlong = !isProp && speed > 1 && Math.abs(before.x * n.x + before.z * n.z) < speed * 0.4;
    const isKnown = bumps.some((b) => {
      const apart = Math.hypot(p.x - b.at.x, p.y - b.at.y, p.z - b.at.z);
      if (apart < PINBALL_APART_M) return true;
      if (b.surface !== surface || isProp) return false;
      return nowS - this.wallS < TOUCH_S / 2 || (isAlong && b.normal.x * n.x + b.normal.y * n.y + b.normal.z * n.z > 0.9);
    });
    if (isKnown) return;
    bumps.push({ at: p, atS: nowS, surface, normal: n });
    if (bumps.length >= ACCIDENTS.pinball.from) this.once(ACCIDENTS.pinball, bumps.length, bumps[0]!.atS);
  }

  // -------------------------------------------------------------- turning over

  private watchTurning(dt: number, v: VehicleState, grounded: number): void {
    const w = v.angularVelocity;
    const rate = Math.hypot(w.x, w.y, w.z);
    if (!this.isTurning) {
      if (this.droveFor !== null) {
        this.droveFor += dt;
        if (v.speedKmh < 10 || this.frame.damage.isWrecked || v.rider?.isThrown) this.droveFor = null;
        else if (this.droveFor > 1.5) {
          this.droveFor = null;
          this.over(ACCIDENTS.nothing_to_see);
          this.once(ACCIDENTS.nothing_to_see, 1, this.turnBeganS);
        }
      }
      if (!v.isAirborne && !(grounded <= 1 && rate > 0.6) && !v.isUpsideDown) return;
      this.isTurning = true;
      this.turnS = this.nowS;
    }
    if (v.isUpsideDown && !v.isAirborne) this.touchDown();
    if (rate > ROLL_MIN_SPIN) {
      this.spin.add(dt, v);
      this.goesOn(ACCIDENTS.roly_poly, ACCIDENTS.tumble_dryer, ACCIDENTS.cartwheel, ACCIDENTS.skipping_stone);
    }
    const turns = Math.floor(this.spin.turned / TURN + NEARLY_TURNED);
    if (this.hasTouchedDown && turns >= 1) {
      if (turns < ACCIDENTS.tumble_dryer.from) this.once(ACCIDENTS.roly_poly, 1, this.turnBeganS);
      else this.becomes(ACCIDENTS.roly_poly, ACCIDENTS.tumble_dryer, turns, this.turnBeganS);
      const over = Math.floor(Math.abs(this.spin.pitch) / TURN + NEARLY_TURNED);
      if (over >= 1) this.once(ACCIDENTS.cartwheel, over, this.turnBeganS);
    }
    this.wheelsFor = grounded >= 2 && upY(v) > 0.55 ? this.wheelsFor + dt : 0;
    this.restFor = v.speedKmh < 4 && rate < 0.35 && !(v.isAirborne && this.freeFor > TOUCH_S) ? this.restFor + dt : 0;
    if (this.wheelsFor > SETTLE_WHEELS_S) {
      if (this.hasTouchedDown && turns >= 1) this.droveFor = 0;
      this.endTurning();
    } else if (this.restFor > SETTLE_REST_S && !v.isUpsideDown) this.endTurning();
  }

  private touchDown(): void {
    if (!this.hasTouchedDown) this.downS = this.nowS;
    this.hasTouchedDown = true;
  }

  /** A long flight before it is another story: a second of that is enough. */
  private get turnBeganS(): number {
    return Math.max(this.turnS, this.downS - 1);
  }

  private endTurning(): void {
    this.isTurning = this.hasTouchedDown = false;
    this.wheelsFor = this.restFor = this.hops = 0;
    this.spin.reset();
    this.over(ACCIDENTS.roly_poly, ACCIDENTS.tumble_dryer, ACCIDENTS.cartwheel, ACCIDENTS.skipping_stone);
  }

  private watchRoof(dt: number, v: VehicleState): void {
    const { x, y, z } = v.linearVelocity;
    const speed = Math.hypot(x, y, z);
    if (!v.isUpsideDown) {
      if (this.wheelsFor > 0 || !this.isTurning) {
        this.roofMeters = 0;
        this.over(ACCIDENTS.penguin, ACCIDENTS.turtle);
      }
      this.roofRestFor = 0;
      return;
    }
    if (this.freeFor < TOUCH_S && speed > 3) {
      if (this.roofMeters === 0) this.roofS = this.nowS;
      this.roofMeters += speed * dt;
      if (this.roofMeters >= ACCIDENTS.penguin.from) this.once(ACCIDENTS.penguin, this.roofMeters, this.roofS);
    }
    this.roofRestFor = speed < 1.5 ? this.roofRestFor + dt : 0;
    if (this.roofRestFor > TURTLE_S) this.once(ACCIDENTS.turtle, 1, this.nowS - TURTLE_S);
  }

  /** Round and round on the spot, on its wheels or its roof, as long as something touches the ground. For a wheel that is only steering, or settling. */
  private watchSpin(dt: number, v: VehicleState): void {
    const yaw = v.angularVelocity.y;
    const isFlat = Math.abs(upY(v)) > 0.5;
    if (Math.abs(yaw) < SPIN_YAW_OVER || !isFlat || yaw * this.spinYaw < 0) {
      this.spinYaw = 0;
      this.over(ACCIDENTS.merry_go_round);
      return;
    }
    if (Math.abs(yaw) < SPIN_YAW || (this.freeFor > TOUCH_S && !v.isAfloat)) return;
    if (this.spinYaw === 0) this.spinS = this.nowS;
    this.spinYaw += yaw * dt;
    const turns = Math.floor(Math.abs(this.spinYaw) / TURN + 0.05);
    if (turns >= 1) this.once(ACCIDENTS.merry_go_round, turns, this.spinS);
    this.goesOn(ACCIDENTS.merry_go_round);
  }

  // -------------------------------------------------------------- things in the way

  private watchProps(v: VehicleState): void {
    const { nowS, strike, flock } = this;
    for (const group of [strike, flock]) {
      if (group.count === 0 || nowS - group.lastS < STRIKE_GAP_S) continue;
      group.count = 0;
      this.over(group === strike ? ACCIDENTS.strike : ACCIDENTS.woolly_bumper);
    }
    if (nowS - this.propHitS > PROP_HIT_S) return;
    for (const { id, position: p } of this.frame.movedProps) {
      if (this.knocked.has(id)) continue;
      const home = this.homes.get(id);
      if (!home || Math.hypot(p.x - home.position.x, p.y - home.position.y, p.z - home.position.z) < PROP_MOVED_M) continue;
      // Not everything that moves was the driver's doing: some of it is weather.
      const near = v.trailer && !v.trailer.isHitched ? v.trailer.position : v.position;
      if (Math.min(apart(p, v.position), apart(p, near)) > PROP_NEAR_M) continue;
      this.knocked.add(id);
      const isSheep = home.kind === 'sheep';
      const group = isSheep ? flock : strike;
      if (group.count++ === 0) group.fromS = nowS;
      group.lastS = nowS;
      const spec = isSheep ? ACCIDENTS.woolly_bumper : ACCIDENTS.strike;
      if (group.count >= spec.from) this.once(spec, group.count, group.fromS);
    }
  }

  // -------------------------------------------------------------- falling apart

  private watchParts(v: VehicleState): void {
    if (this.place.hasRoof && this.frame.damage.zones.roof >= ROOF_GONE) this.once(ACCIDENTS.convertible);
    if (this.hasPopped) this.once(ACCIDENTS.party_popper);
    const wheels = wheelsGone(v.wheels);
    if (wheels > 0) this.once(ACCIDENTS.wheel_of_fortune);
    const gone = wheels + this.partsGone;
    if (gone > 0) this.brokeS ??= this.nowS;
    if (gone >= ACCIDENTS.yard_sale.from) this.once(ACCIDENTS.yard_sale, gone, this.brokeS!);
  }

  private watchWater(dt: number, v: VehicleState): void {
    this.afloatFor = v.isAfloat ? this.afloatFor + dt : 0;
    if (this.afloatFor > 1) this.once(ACCIDENTS.rubber_duck, 1, this.nowS - this.afloatFor);
  }

  private watchTrailer(dt: number, v: VehicleState): void {
    const { trailer } = v;
    if (!trailer) return;
    const { position: p } = trailer;
    if (trailer.isHitched) {
      this.foldedFor = headingDot(v.rotation, trailer.rotation) < JACKKNIFE ? this.foldedFor + dt : 0;
      if (this.foldedFor > FOLDED_S && !this.open.has(ACCIDENTS.pocket_knife.id)) {
        this.once(ACCIDENTS.pocket_knife, Math.hypot(this.before.x, this.before.z) * KMH, this.nowS - this.foldedFor);
      }
      return;
    }
    this.trailer ??= { meters: 0, fromS: this.nowS, last: { ...p } };
    if (this.nowS - this.trailer.fromS > TRAILER_FOLLOW_S) return;
    this.trailer.meters += apart(p, this.trailer.last);
    Object.assign(this.trailer.last, p);
    if (this.trailer.meters >= ACCIDENTS.separate_ways.from) this.becomes(ACCIDENTS.pocket_knife, ACCIDENTS.separate_ways, this.trailer.meters, this.trailer.fromS);
  }

  private watchRider(dt: number, v: VehicleState): void {
    if (!v.rider?.isThrown) return;
    const p = v.rider.parts[TORSO]?.position;
    if (!p) return;
    this.rider ??= { from: { ...p }, fromS: this.nowS, last: { ...p }, slowFor: 0 };
    const { rider } = this;
    const meters = apart(p, rider.from);
    if (meters >= ACCIDENTS.cannonball.from) this.once(ACCIDENTS.cannonball, meters, rider.fromS);
    rider.slowFor = apart(p, rider.last) < dt ? rider.slowFor + dt : 0;
    Object.assign(rider.last, p);
    // Until they lie still, further on or not.
    if (rider.slowFor < 0.3) this.goesOn(ACCIDENTS.cannonball);
    if (rider.slowFor < 0.6 || this.open.has(ACCIDENTS.room_for_one_more.id) || apart(p, v.position) < 1.5) return;
    const { track } = this.place;
    if (track.isOutOfBounds(p, this.cursor)) return;
    if (p.y - track.groundHeight(p, this.cursor) > RIDER_ON_TOP_M) this.once(ACCIDENTS.room_for_one_more, 1, Math.max(rider.fromS, this.nowS - 1));
  }

  // -------------------------------------------------------------- where it ends up

  private watchPlace(dt: number, v: VehicleState, seen: VehicleState): void {
    const { track } = this.place;
    if (track.isOutOfBounds(seen.position, this.cursor)) {
      // Down to the ground or the sea, not on to where the physics would let it sink.
      const landed = Math.max(seen.position.y, track.groundHeight(seen.position, this.cursor));
      this.once(ACCIDENTS.air_mail, Math.max(0, this.footing - landed), Math.max(this.roadS, this.nowS - 2));
      return;
    }
    if (v.wheels.some((wheel) => wheel.isGrounded)) {
      this.footing = v.position.y;
      this.roadS = this.nowS;
    }
    const w = v.angularVelocity;
    const isStill = v.speedKmh < 4 && Math.hypot(w.x, w.y, w.z) < 0.4 && !v.isAfloat;
    this.parkedFor = isStill ? this.parkedFor + dt : 0;
    if (this.parkedFor < 0.8 || (this.place.hasRightWayUp && Math.abs(upY(v)) < 0.6) || this.open.has(ACCIDENTS.top_shelf.id)) return;
    if (v.position.y - track.groundHeight(v.position, this.cursor) > this.stand + PARKED_ON_TOP_M) this.once(ACCIDENTS.top_shelf, 1, this.nowS - this.parkedFor);
  }
}

function apart(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Wheels that have come off, as anybody would count them: a bike's pairs are one each. */
function wheelsGone(wheels: readonly WheelState[]): number {
  let gone = 0;
  for (const [i, w] of wheels.entries()) {
    if (!w.isDetached) continue;
    const twin = wheels.findIndex((o) => Math.abs(o.localPosition.x - w.localPosition.x) < 0.3 && Math.abs(o.localPosition.z - w.localPosition.z) < 0.3);
    if (twin === i || !wheels[twin]!.isDetached) gone++;
  }
  return gone;
}
