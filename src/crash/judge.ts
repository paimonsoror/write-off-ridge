import type { DamageState, DriverInput, ImpactEvent, PropState, Vec3, VehicleState } from '../shared/contract.ts';
import type { CrashCourse } from './layout.ts';
import { BOLLARD, CATAPULT_KMH, FORM_HALF, HALF_RAMP, SLANT_WALL, isLoose } from './plan.ts';
import type { ThingPlan } from './plan.ts';

export type CrashPhase = 'drive' | 'crash' | 'over';

/** Off its wheels for this long is an accident, whatever it has touched. */
const FLYING_S = 0.45;
/** A bump that costs less than this was only paint. */
const SCRATCH = 1;
const REST_KMH = 4;
const REST_SPIN = 0.5;
const REST_S = 0.8;
/** With an airbag left there is this long to remember it. */
const REMEMBER_S = 2.6;
/** Nobody waits longer for a wreck than this, from the first touch. */
const LONGEST_S = 18;
const LONGEST_DRIVE_S = 20;
/** Past the end by this much, everything there was to hit is behind it. */
const PAST_END_M = 8;
const AIRBAG_AGAIN_S = 1;
/** Moved by this much, a loose thing has been hit, by whatever it was. */
const SHOVED_M = 0.4;
const NEAR_M = 0.7;

/** How far from its middle something that stands still can be touched. */
const reachOf = ({ kind, half, radius = BOLLARD.radius }: ThingPlan): number =>
  NEAR_M + (kind === 'kerb' ? half! : kind === 'slant' ? SLANT_WALL.halfLong : kind === 'half_ramp' ? HALF_RAMP.straight : radius);

/** One round: forms until the first crash, then the crash and one airbag, until it has all come to rest. */
export class CrashJudge {
  phase: CrashPhase = 'drive';
  /** Which forms have been collected, in the order they hang. */
  readonly got: boolean[];
  /** The newest form collected, or null. */
  latest: number | null = null;
  /** How long this round has lasted, and since when it is a crash. */
  elapsed = 0;
  crashS: number | null = null;
  hasAirbag = true;
  /** Everything hit so far, by its place in the plan. */
  readonly hit = new Set<number>();
  /** The plan's loose things, by prop id. */
  private readonly loose: readonly number[];
  private readonly course: CrashCourse;
  private before: { d: number; x: number } | null = null;
  private flyingFor = 0;
  private restFor = 0;
  private bagS = -Infinity;
  private isHit = false;

  constructor(course: CrashCourse) {
    this.course = course;
    this.got = course.plan.forms.map(() => false);
    this.loose = course.plan.things.flatMap((thing, i) => (isLoose(thing) ? [i] : []));
  }

  reset(): void {
    this.phase = 'drive';
    this.got.fill(false);
    this.hit.clear();
    this.latest = this.crashS = this.before = null;
    this.elapsed = this.flyingFor = this.restFor = 0;
    this.bagS = -Infinity;
    this.hasAirbag = true;
    this.isHit = false;
  }

  /** What the crash is multiplied by. */
  get times(): number {
    return 1 + this.got.filter(Boolean).length;
  }

  /** The airbag goes off only once there is something to save, and may still be used on a wreck that lies still. */
  get canBlow(): boolean {
    return this.phase === 'crash' && this.hasAirbag;
  }

  blow(): void {
    this.hasAirbag = false;
    this.bagS = this.elapsed;
    this.restFor = 0;
  }

  onImpact(hit: ImpactEvent): void {
    if (hit.surface !== 'asphalt' && hit.surface !== 'prop') this.touch(hit.worldPoint);
    if (hit.kind !== 'scrape' && hit.damagePoints > SCRATCH) this.isHit = true;
  }

  /** The catapult and a steady foot do the rest: whoever plays only steers. */
  drive(vehicle: VehicleState, steer: number, out: DriverInput): DriverInput {
    const { speedKmh } = vehicle;
    const isUpAndRunning = this.phase === 'drive' || (!vehicle.isUpsideDown && !vehicle.isAirborne);
    out.throttle = isUpAndRunning && speedKmh < CATAPULT_KMH ? 1 : 0;
    out.brake = this.phase === 'drive' && speedKmh > CATAPULT_KMH + 6 ? 0.6 : 0;
    out.steer = steer;
    out.handbrake = out.nitrous = false;
    return out;
  }

  /** Returns true once the round is over. `seen` is the machine, or whoever it has thrown. */
  update(dt: number, vehicle: VehicleState, damage: DamageState, movedProps: readonly PropState[], seen = vehicle): boolean {
    if (this.phase === 'over') return true;
    this.elapsed += dt;
    for (const wheel of vehicle.wheels) if (wheel.isGrounded && wheel.surface === 'ramp') this.touch(wheel.contactPoint);
    for (const { id, position: p } of movedProps) {
      const home = this.course.props[id]!.position;
      if (Math.hypot(p.x - home.x, p.y - home.y, p.z - home.z) > SHOVED_M) this.hit.add(this.loose[id]!);
    }
    const at = this.course.locate(vehicle.position);
    if (this.phase === 'drive') {
      this.collect(at.distance, at.lateral);
      this.flyingFor = vehicle.isAirborne ? this.flyingFor + dt : 0;
      if (this.isHit || vehicle.isUpsideDown || damage.isWrecked || vehicle.rider?.isThrown || this.flyingFor > FLYING_S) {
        this.phase = 'crash';
        this.crashS = this.elapsed;
      }
    }
    if (this.isOver(dt, vehicle, seen)) this.phase = 'over';
    return this.phase === 'over';
  }

  private touch(point: Vec3): void {
    const { distance, lateral } = this.course.locate(point);
    this.course.plan.things.forEach((thing, i) => {
      if (!isLoose(thing) && Math.hypot(distance - thing.d, lateral - thing.x) < reachOf(thing)) this.hit.add(i);
    });
  }

  private collect(d: number, x: number): void {
    const { before } = this;
    this.before = { d, x };
    if (!before) return;
    this.course.plan.forms.forEach((form, i) => {
      if (this.got[i] || before.d >= form.d || d < form.d) return;
      const share = (form.d - before.d) / (d - before.d);
      if (Math.abs(before.x + (x - before.x) * share - form.x) > FORM_HALF) return;
      this.got[i] = true;
      this.latest = i;
    });
  }

  private isOver(dt: number, vehicle: VehicleState, seen: VehicleState): boolean {
    const { course, crashS, elapsed } = this;
    if (course.isOutOfBounds(vehicle.position) || course.isOutOfBounds(seen.position)) return true;
    if (crashS === null) return elapsed > LONGEST_DRIVE_S;
    if (elapsed - crashS > LONGEST_S) return true;
    const { rider, angularVelocity: w } = vehicle;
    const isStill = vehicle.speedKmh < REST_KMH && Math.hypot(w.x, w.y, w.z) < REST_SPIN && (!rider?.isThrown || rider.isSettled);
    this.restFor = isStill && elapsed - this.bagS > AIRBAG_AGAIN_S ? this.restFor + dt : 0;
    if (!this.hasAirbag && course.locate(vehicle.position).distance > course.lengthMeters + PAST_END_M && vehicle.speedKmh < 15) return true;
    return this.restFor > (this.hasAirbag ? REMEMBER_S : REST_S);
  }
}
