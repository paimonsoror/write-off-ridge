import type { DamageState, ImpactEvent, PropState, ScoreLine, StageLayout, StagePhase, StageReport, Vec3, VehicleState } from '../shared/contract.ts';

/** What each part of a jump is worth. */
export const SCORE = {
  /** Shared out over the targets, so forty cars and nine piers are worth the same. */
  allTargets: 2000,
  /** On top, for leaving none behind. */
  cleanSweep: 1000,
  /** Flying as far as the landing; a share of it for less. */
  distance: 800,
  /** For every metre beyond. Small: there is such a thing as too far. */
  perExtraMeter: 2,
  /** Share of a target's worth for one skipped over after touching down. */
  bounced: 0.5,
  onWheels: 500,
  survived: 750,
  /** Survivors only, times the share of the car that is left. */
  condition: 1500,
  /** Per full flip or roll on the way over; half if it didn't end on the wheels. */
  perTurn: 600,
  /** Per bystander knocked about, and per point of damage: falling short is a show too. */
  /** Per metre the rider goes on without the machine. */
  perRiderMeter: 8,
  perProp: 25,
  perDamagePoint: 4,
} as const;

/** Contacts this close past the lip are the car's tail leaving it, not a landing. */
const LIP_MARGIN_M = 1;
/** Clear air between two contacts that makes it a bounce rather than a scrape. */
const BOUNCE_M = 3;
/** Longest the wreckage is followed after touching down. */
const AFTERMATH_S = 10;
/** This far below the ground it is on the way to the sea, and gets this much longer to arrive. */
const FALLING_M = 2;
const FALLING_S = 4;
const REST_KMH = 4;
const REST_SPIN = 0.4;
/** At rest this long is over: the right way up, and otherwise (time enough to rock it back over). */
const REST_UPRIGHT_S = 1;
const REST_FLIPPED_S = 3;
/** In the sea or off the map: a moment for the splash. */
const LOST_S = 1.4;
/** Given up before ever reaching the lip. */
const STALL_S = 5;
/** The landing is judged this long after first contact. */
const LANDING_CHECK_S = 0.7;
const TURN = Math.PI * 2;
/** Landing this much short of a full turn still counts, as in StuntTracker. */
const FORGIVE = Math.PI / 3;
/** Cosine of the lean at which a car still counts as the right way up. */
const UPRIGHT = 0.5;

export type { ScoreLine, StagePhase, StageReport } from '../shared/contract.ts';

/**
 * Follows one attempt at a stage. Each frame: `onImpact` for every drained impact, then `update`.
 * Pure logic, shared by the game and the playtest simulator.
 */
export class StageJudge {
  phase: StagePhase = 'in_run';
  /** Distance along the stage right now. */
  cursor = 0;
  elapsed = 0;
  /** Targets behind the car: live while flying, then fixed by the first touchdown. */
  cleared = 0;
  jumpMeters = 0;
  hasSurvived = false;
  private readonly layout: StageLayout;
  private touchM: number | null = null;
  private lipKmh = 0;
  private contactM = 0;
  private bounced = 0;
  private sinceTouch = 0;
  private restFor = 0;
  private lostFor = 0;
  private pitch = 0;
  private roll = 0;
  private hasLandedOnWheels = false;
  private wheelTime = 0;
  private damage = 0;
  /** Furthest point the rider reached after coming off. */
  private riderM: number | null = null;
  private readonly propsHit = new Set<number>();

  constructor(layout: StageLayout) {
    this.layout = layout;
  }

  reset(): void {
    this.phase = 'in_run';
    this.cursor = this.elapsed = this.cleared = this.jumpMeters = 0;
    this.hasSurvived = false;
    this.touchM = this.riderM = null;
    this.contactM = this.bounced = this.lipKmh = 0;
    this.sinceTouch = this.restFor = this.lostFor = this.pitch = this.roll = this.wheelTime = this.damage = 0;
    this.hasLandedOnWheels = false;
    this.propsHit.clear();
  }

  /** Any part of the car hitting anything. */
  onImpact(hit: ImpactEvent): void {
    this.touch(hit.worldPoint);
  }

  /** One frame. Returns true once the attempt is over. */
  update(dt: number, vehicle: VehicleState, damage: DamageState, movedProps: readonly PropState[] = []): boolean {
    if (this.phase === 'over') return true;
    this.elapsed += dt;
    this.damage = damage.totaledPercent;
    this.cursor = this.layout.locate(vehicle.position, this.cursor).distance;
    for (const prop of movedProps) this.propsHit.add(prop.id);
    for (const wheel of vehicle.wheels) if (wheel.isGrounded) this.touch(wheel.contactPoint);

    if (this.touchM === null) this.fly(dt, vehicle);
    else {
      this.phase = 'aftermath';
      this.sinceTouch += dt;
      this.checkLanding(dt, vehicle);
    }
    if (vehicle.rider?.isThrown) {
      const { distance } = this.layout.locate(vehicle.rider.parts[0]!.position, this.riderM ?? this.cursor);
      this.riderM = Math.max(this.riderM ?? 0, distance);
    }
    if (this.isOver(dt, vehicle, damage)) this.phase = 'over';
    return this.phase === 'over';
  }

  result(): StageReport {
    const { stage, lipMeters, landingMeters } = this.layout;
    const isCleanSweep = this.cleared === stage.count;
    const turns = countTurns(this.pitch) + countTurns(this.roll);
    const lines: ScoreLine[] = [];
    const add = (label: string, points: number): void => {
      if (points >= 0.5) lines.push({ label, points: Math.round(points / 5) * 5 });
    };
    add(`Cleared ${this.cleared} of ${stage.count} ${stage.unit.many}`, (SCORE.allTargets * this.cleared) / stage.count);
    if (isCleanSweep) add('Clean sweep', SCORE.cleanSweep);
    add(`Bounced over ${this.bounced} more`, (SCORE.allTargets * SCORE.bounced * this.bounced) / stage.count);
    const span = landingMeters - lipMeters;
    add(`Flew ${Math.round(this.jumpMeters)} m`, SCORE.distance * Math.min(1, this.jumpMeters / span) + SCORE.perExtraMeter * Math.max(0, this.jumpMeters - span));
    if (turns > 0) add(turns === 1 ? 'Flip on the way' : `${turns} flips on the way`, SCORE.perTurn * turns * (this.hasLandedOnWheels ? 1 : 0.5));
    if (this.hasLandedOnWheels) add('Landed on the wheels', SCORE.onWheels);
    if (this.hasSurvived) add(`Drove away, ${Math.round(this.damage)}% totaled`, SCORE.survived + SCORE.condition * (1 - this.damage / 100));
    add(`Rider went on for ${Math.round(this.riderMeters)} m`, SCORE.perRiderMeter * this.riderMeters);
    add('Property damage', SCORE.perProp * this.propsHit.size);
    if (!this.hasSurvived) add('Scrap value', SCORE.perDamagePoint * this.damage);
    lines.sort((a, b) => b.points - a.points);
    return {
      stage,
      cleared: this.cleared,
      jumpMeters: this.jumpMeters,
      hasSurvived: this.hasSurvived,
      points: lines.reduce((sum, line) => sum + line.points, 0),
      lines,
      isCleanSweep,
      lipKmh: this.lipKmh,
      hasLandedOnWheels: this.hasLandedOnWheels,
      turns,
      bounced: this.bounced,
      propsHit: this.propsHit.size,
    };
  }

  /** How much further than the machine's own landing the rider got, once off it and past the lip. */
  private get riderMeters(): number {
    if (this.riderM === null) return 0;
    return Math.max(0, this.riderM - (this.touchM ?? this.layout.lipMeters));
  }

  /** Something touched something. The first time that is past the lip, the jump has been measured. */
  private touch(point: Vec3): void {
    if (this.phase === 'over') return;
    const { distance } = this.layout.locate(point, this.cursor);
    if (distance < this.layout.lipMeters + LIP_MARGIN_M) return;
    if (this.touchM === null) {
      this.touchM = distance;
      this.measure(distance);
    } else if (distance > this.contactM + BOUNCE_M) {
      this.bounced += this.passed(distance) - this.passed(this.contactM);
    }
    this.contactM = Math.max(this.contactM, distance);
  }

  /** Targets that lie wholly behind a point. */
  private passed(distance: number): number {
    return this.layout.targetMeters.reduce((n, far) => n + (far <= distance ? 1 : 0), 0);
  }

  private measure(distance: number): void {
    this.jumpMeters = Math.max(0, distance - this.layout.lipMeters);
    this.cleared = this.passed(distance);
  }

  private fly(dt: number, v: VehicleState): void {
    if (this.cursor < this.layout.lipMeters) return;
    if (this.phase === 'in_run') this.lipKmh = v.speedKmh;
    this.phase = 'flight';
    this.measure(this.cursor);
    const { x, y, z } = v.angularVelocity;
    const q = v.rotation;
    // Turning about the car's own right (+X) and back (+Z) axes.
    this.pitch += (x * (1 - 2 * (q.y * q.y + q.z * q.z)) + y * 2 * (q.x * q.y + q.w * q.z) + z * 2 * (q.x * q.z - q.w * q.y)) * dt;
    this.roll += (x * 2 * (q.x * q.z + q.w * q.y) + y * 2 * (q.y * q.z - q.w * q.x) + z * (1 - 2 * (q.x * q.x + q.y * q.y))) * dt;
  }

  /** On its wheels means most of the first moments after touching down are spent standing on them. */
  private checkLanding(dt: number, v: VehicleState): void {
    if (this.sinceTouch > LANDING_CHECK_S + dt) return;
    if (standing(v) > 0.7 && v.wheels.filter((w) => w.isGrounded).length >= 2) this.wheelTime += dt;
    if (this.sinceTouch >= LANDING_CHECK_S) this.hasLandedOnWheels = this.wheelTime > LANDING_CHECK_S * 0.4 && standing(v) > 0.7;
  }

  private isOver(dt: number, v: VehicleState, damage: DamageState): boolean {
    const { layout } = this;
    const isUpright = upY(v) > UPRIGHT;
    const { rider } = v;
    // A tire that lies down at the end has only stopped.
    const isSound = (isUpright || v.roller !== undefined) && !damage.isWrecked && !rider?.isThrown;
    this.lostFor = this.lostFor > 0 || layout.isOutOfBounds(v.position, this.cursor) ? this.lostFor + dt : 0;
    if (this.lostFor > 0) {
      // Went in without touching anything first.
      if (this.touchM === null && this.phase === 'flight') this.touch(v.position);
      return this.lostFor > LOST_S;
    }
    // Nobody leaves while the rider is still going.
    if (rider?.isThrown) return rider.isSettled;
    const spin = Math.hypot(v.angularVelocity.x, v.angularVelocity.y, v.angularVelocity.z);
    // Not `isAirborne`: a car parked on top of a container has no wheel on the ground either.
    this.restFor = v.speedKmh < REST_KMH && spin < REST_SPIN ? this.restFor + dt : 0;
    if (this.touchM === null) return this.restFor > STALL_S;

    // A roller hardly ever stops bouncing: past the end it is home, on the ground or not.
    const isRolling = v.roller !== undefined || v.wheels.filter((w) => w.isGrounded).length >= 2;
    const isRolledOut = this.cursor >= layout.lengthMeters && isSound && isRolling;
    const isAtRest = this.restFor > (isUpright || damage.isWrecked ? REST_UPRIGHT_S : REST_FLIPPED_S);
    // Over the side, with nothing under it any more: that isn't home, however long it has been going.
    const isFalling = !isAtRest && layout.groundHeight(v.position, this.cursor) - v.position.y > FALLING_M;
    if (isFalling && this.sinceTouch < AFTERMATH_S + FALLING_S) return false;
    if (!isRolledOut && !isAtRest && this.sinceTouch < AFTERMATH_S) return false;
    this.hasSurvived = isSound && !isFalling;
    return true;
  }
}

function countTurns(angle: number): number {
  return Math.floor((Math.abs(angle) + FORGIVE) / TURN);
}

/** A roller has no roof: it stands until it has fallen flat. */
const standing = (v: VehicleState): number => (v.roller ? 1 - v.roller.toppled01 : upY(v));

/** How far up the car's roof points, -1..1. */
function upY(v: VehicleState): number {
  return 1 - 2 * (v.rotation.x ** 2 + v.rotation.z ** 2);
}
