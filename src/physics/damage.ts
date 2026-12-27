import { DAMAGE_ZONES } from '../shared/contract.ts';
import type { DamageState, DamageZone, ImpactEvent, SurfaceKind, Vec3 } from '../shared/contract.ts';
import * as T from './tuning.ts';
import { clamp } from './math.ts';
import { bounceDamageScale } from './tumble.ts';
import type { Vehicle, VehicleParams, Wheel } from './vehicle.ts';

/** One surface the shell touched during a fixed step. Pooled and reused. */
export interface ShellHit {
  /** World normal, pointing at the car. */
  normal: Vec3;
  localNormal: Vec3;
  worldPoint: Vec3;
  localPoint: Vec3;
  /** Plan-view extent of the touching area in chassis space. */
  min: { x: number; z: number };
  max: { x: number; z: number };
  /** Speed the chassis lost along the normal in this step, m/s. */
  dv: number;
  /** Sliding speed along the surface, m/s. */
  slideSpeed: number;
  surface: SurfaceKind;
  isProp: boolean;
  /** Handle of the collider that was hit. */
  other: number;
  /** Share of the usual damage this hit does. */
  damageShare: number;
  /** Set when a wheel housing took the hit. */
  wheelIndex: number | null;
}

type MutableDamageState = { -readonly [K in keyof DamageState]: DamageState[K] } & {
  zones: Record<DamageZone, number>;
};

const curve = (dv: number, scale: number, deadzone: number, exponent: number): number =>
  dv > deadzone ? scale * Math.pow(dv - deadzone, exponent) : 0;
const crashPoints = (dv: number): number => curve(dv, T.CRASH_SCALE, T.CRASH_DEADZONE, T.CRASH_EXPONENT);
const tumblePoints = (dv: number): number => curve(dv, T.TUMBLE_SCALE, T.CRASH_DEADZONE, T.TUMBLE_EXPONENT);
const underbodyPoints = (dv: number): number =>
  curve(dv, T.UNDERBODY_SCALE, T.UNDERBODY_DEADZONE, T.UNDERBODY_EXPONENT);
const landingPoints = (dv: number): number => curve(dv, T.UNDERBODY_SCALE, T.LANDING_DEADZONE, T.UNDERBODY_EXPONENT);
const isRockFloor = (surface: SurfaceKind, normal: Vec3): boolean => surface === 'rock' && normal.y > 0.5;
/** Something the car runs into rather than lands on. */
export const isObstacle = (hit: ShellHit): boolean => !hit.isProp && Math.abs(hit.normal.y) < 0.5;
const above = (value: number, floor: number): number => Math.max(0, value - floor);

/**
 * The Totaled-% model. A crash usually spans several fixed steps, so hits add into a quickly
 * decaying velocity-change total and only the growth of points(total) is charged. The bill is
 * therefore the same however the solver splits the impact.
 */
export class DamageModel {
  readonly state: MutableDamageState = {
    totaledPercent: 0,
    zones: noDamage(),
    isWrecked: false,
    steeringPull: 0,
    enginePowerFactor: 1,
  };

  /** Points by the zone of the blow that earned them, and how much the roof's claims moved each. `state.zones` is the sum. */
  private readonly earned = noDamage();
  private readonly shifted = noDamage();
  /** Points the roof has a claim to, but can't have until there is enough damage to share out. */
  private roofOwed = 0;
  private readonly halfExtents: Vec3 = { x: 1, y: 1, z: 1 };
  /** Multiplies every point: durability and mass. */
  private pointScale = 1;
  /** Extra factor for walls and pillars. */
  private wallScale = 1;
  private durability = 1;
  /** Per zone, the share of damage that gets past bolt-on armour. */
  private armor: Readonly<Record<DamageZone, number>> = { front: 1, rear: 1, left: 1, right: 1, roof: 1, wheels: 1 };
  private readonly crash: Vec3 = { x: 0, y: 0, z: 0 };
  private underbody = 0;
  private readonly wheelStop = [0, 0, 0, 0];
  /** Height of the last wheel contact with anything but rock. */
  private roadHeight = -Infinity;
  private offRockFor = 0;
  /** Points paid up front for a fall onto rock, to be used up by its hits. */
  private fallCredit = 0;
  private pullSide = 0;
  private scrapeTimer = 0;
  private readonly scrapePoints = noDamage();
  private queue: ImpactEvent[] = [];

  reset(params: VehicleParams): void {
    const { state } = this;
    for (const zone of DAMAGE_ZONES) {
      state.zones[zone] = this.earned[zone] = this.shifted[zone] = this.scrapePoints[zone] = 0;
    }
    state.totaledPercent = 0;
    state.isWrecked = false;
    state.steeringPull = 0;
    state.enginePowerFactor = 1;
    Object.assign(this.halfExtents, params.spec.halfExtents);
    this.durability = params.config.chassisDurability;
    this.armor = params.loads.armor;
    this.pointScale =
      (Math.pow(params.mass / params.stockMass, T.DAMAGE_MASS_EXPONENT) * bounceDamageScale(params.config.crashBounce)) / this.durability;
    this.wallScale = Math.min(1, T.WALL_BOUNCE_DAMAGE / bounceDamageScale(params.config.crashBounce));
    this.crash.x = this.crash.y = this.crash.z = 0;
    this.underbody = 0;
    this.wheelStop.fill(0);
    this.roadHeight = -Infinity;
    this.offRockFor = this.fallCredit = this.roofOwed = 0;
    this.pullSide = 0;
    this.scrapeTimer = 0;
    this.queue = [];
  }

  drain(): ImpactEvent[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /** Charge one fixed step's worth of contacts. */
  update(dt: number, vehicle: Vehicle, hits: readonly ShellHit[], hitCount: number): void {
    const decay = Math.exp(-dt / T.CRASH_MERGE_SECONDS);
    const { crash } = this;
    crash.x *= decay; crash.y *= decay; crash.z *= decay;
    this.underbody *= decay;
    this.scrapeTimer = Math.max(0, this.scrapeTimer - dt);
    this.armor = vehicle.params.loads.armor;

    if (vehicle.touchdownAirTime > 0) this.reportTouchdown(vehicle);
    this.chargeFall(dt, vehicle, hits, hitCount);

    const crashBefore = Math.hypot(crash.x, crash.y, crash.z);
    const underBefore = this.underbody;
    let crashDv = 0;
    for (let i = 0; i < hitCount; i++) {
      const hit = hits[i]!;
      if (hit.isProp) continue;
      if (this.isUnderbody(hit)) {
        this.underbody += hit.dv;
      } else {
        crash.x += hit.normal.x * hit.dv; crash.y += hit.normal.y * hit.dv; crash.z += hit.normal.z * hit.dv;
        crashDv += hit.dv;
      }
    }
    this.underbody += vehicle.bumpStopDv;

    const crashAfter = Math.hypot(crash.x, crash.y, crash.z);
    const points = vehicle.isTumbling && crash.y > crashAfter * 0.5 ? tumblePoints : crashPoints;
    const crashGain = Math.max(0, points(crashAfter) - points(crashBefore)) * this.pointScale;
    const isLanding = vehicle.isLandingSquare;
    const under = isLanding ? landingPoints : underbodyPoints;
    const underGain = Math.max(0, under(this.underbody) - under(underBefore)) * this.pointScale;
    const underDv = this.underbody - underBefore;

    let strongest: ShellHit | null = null;
    for (let i = 0; i < hitCount; i++) {
      const hit = hits[i]!;
      const zone = this.zoneOf(hit);
      if (!hit.isProp && hit.localNormal.y < 0) {
        const onRoof = Math.min(1, -hit.localNormal.y / T.ROOF_FACING);
        // What a harder blow to the roof itself costs is already the roof's.
        const dv = zone === 'roof' ? Math.min(hit.dv, T.CRASH_DEADZONE) : hit.dv;
        this.roofOwed = Math.min(100, this.roofOwed + T.ROOF_CLAIM * onRoof * dv);
      }
      const isLandingHit = isLanding && !hit.isProp && this.isUnderbody(hit);
      let points = 0;
      let severityDv = hit.dv;
      if (hit.isProp) {
        points = T.PROP_SCALE * above(hit.dv, T.PROP_DEADZONE) * this.pointScale * hit.damageShare;
        severityDv = hit.dv * 3;
      } else if (this.isUnderbody(hit)) {
        points = underDv > 0 ? (underGain * hit.dv) / underDv : 0;
        severityDv = this.underbody;
      } else if (crashDv > 0) {
        const share = (hit.damageShare * (isObstacle(hit) ? this.wallScale : 1) * hit.dv) / crashDv;
        points = crashGain * share;
        severityDv = crashAfter;
        this.hurtWheels(vehicle, hit, (above(crashAfter, T.WHEEL_HIT_DEADZONE) - above(crashBefore, T.WHEEL_HIT_DEADZONE)) * share);
      }
      if (isRockFloor(hit.surface, hit.normal)) points = this.rockPoints(points);
      const added = this.addPoints(zone, points);
      if (isLandingHit) {
        if (added > 0.02) this.report('landing', zone, hit, clamp(severityDv / T.LANDING_FULL_SEVERITY_DV, 0.05, 1), added);
      } else if (hit.dv > 0.4 || added > 0.02) {
        this.report('crash', zone, hit, clamp(severityDv / T.CRASH_FULL_SEVERITY_DV, 0.02, 1), added);
      }
      if (!hit.isProp && hit.slideSpeed > T.SCRAPE_MIN_SPEED && (!strongest || hit.dv > strongest.dv)) strongest = hit;
    }
    if (vehicle.bumpStopDv > 0) this.chargeBumpStops(vehicle, underDv > 0 ? (underGain * vehicle.bumpStopDv) / underDv : 0, dt);
    else for (let i = 0; i < 4; i++) this.wheelStop[i]! *= decay;
    if (strongest) this.scrape(dt, strongest);
    if (this.roofOwed > 0) this.payRoof();

    this.refresh(vehicle);
  }

  /** Something has happened since the last `drain`. */
  get hasNews(): boolean {
    return this.queue.length > 0;
  }

  /** Damage worked out elsewhere: these points go on this bill, under the rear, and the event is passed on. */
  charge(event: ImpactEvent, points: number): void {
    event.damagePoints = this.addPoints('rear', points);
    this.merge(event) || this.push(event);
  }

  /** A bottle going up at a point on the car. `up` is the car's own. */
  explode(points: number, localPoint: Vec3, worldPoint: Vec3, up: Vec3): void {
    const zone = localPoint.y > this.halfExtents.y * 0.9 ? 'roof' : 'rear';
    const added = this.addPoints(zone, points / Math.sqrt(this.durability));
    this.push({
      kind: 'crash',
      zone,
      wheelIndex: null,
      severity: clamp(points / 14, 0.2, 1),
      damagePoints: added,
      worldPoint: { ...worldPoint },
      worldNormal: { x: -up.x, y: -up.y, z: -up.z },
      localPoint: { ...localPoint },
      surface: 'metal',
    });
  }

  // -------------------------------------------------------------- charging

  /** Adds points, never past 100. Returns what was actually added. */
  private addPoints(zone: DamageZone, points: number): number {
    const { state, earned } = this;
    if (points <= 0 || state.isWrecked) return 0;
    points *= this.armor[zone];
    const before = state.totaledPercent;
    earned[zone] += Math.min(points, 100 - before);
    let total = this.sumEarned();
    if (total > 100 - 1e-6) {
      earned[zone] += 100 - total;
      total = this.sumEarned();
      state.isWrecked = true;
    }
    state.totaledPercent = total;
    state.zones[zone] = earned[zone] + this.shifted[zone];
    return total - before;
  }

  private sumEarned(): number {
    let sum = 0;
    for (const zone of DAMAGE_ZONES) sum += this.earned[zone];
    return sum;
  }

  private payRoof(): void {
    const { shifted, earned, state: { zones, totaledPercent, isWrecked } } = this;
    const points = Math.min(this.roofOwed, T.ROOF_CLAIM_MOST * totaledPercent - zones.roof);
    if (points <= 0 || isWrecked) return;
    this.roofOwed -= points;
    const others = totaledPercent - zones.roof;
    for (const zone of DAMAGE_ZONES) {
      shifted[zone] += zone === 'roof' ? points : (-points * zones[zone]) / others;
      zones[zone] = earned[zone] + shifted[zone];
    }
  }

  /** Dropping off the road onto rock costs a set minimum, however softly the car gets down there. */
  private chargeFall(dt: number, vehicle: Vehicle, hits: readonly ShellHit[], hitCount: number): void {
    let floor = Infinity;
    let hit: ShellHit | null = null;
    let wheel: Wheel | null = null;
    for (let i = 0; i < hitCount; i++) {
      const h = hits[i]!;
      if (h.isProp || !isRockFloor(h.surface, h.normal) || h.worldPoint.y >= floor) continue;
      floor = h.worldPoint.y;
      hit = h;
    }
    for (const w of vehicle.wheels) {
      if (!w.isGrounded) continue;
      if (!isRockFloor(w.surface, w.normal)) this.roadHeight = w.contact.y;
      else if (w.contact.y < floor) {
        floor = w.contact.y;
        wheel = w;
      }
    }
    this.offRockFor += dt;
    if (this.offRockFor > T.ROCK_FALL_SECONDS) this.fallCredit = 0;
    if (floor === Infinity) return;
    const isFall = this.offRockFor > T.ROCK_FALL_SECONDS && this.roadHeight - floor > T.ROCK_FALL_HEIGHT;
    this.offRockFor = 0;
    if (!isFall) return;
    const zone = hit && !wheel ? this.zoneOf(hit) : 'wheels';
    this.fallCredit = this.addPoints(zone, T.ROCK_FALL_POINTS / Math.sqrt(this.durability));
    if (wheel) this.push(wheelEvent('landing', wheel, vehicle, 0.5, this.fallCredit));
    else if (hit) this.report('crash', zone, hit, 0.5, this.fallCredit);
  }

  private rockPoints(points: number): number {
    points *= T.ROCK_DAMAGE;
    const paid = Math.min(points, this.fallCredit);
    this.fallCredit -= paid;
    return points - paid;
  }

  private scrape(dt: number, hit: ShellHit): void {
    const pressure = clamp(hit.dv / dt / T.SCRAPE_FULL_PRESSURE, 0, 1);
    const speed = clamp(hit.slideSpeed / T.SCRAPE_FULL_SPEED, 0, 1.2);
    const rate = T.SCRAPE_RATE * speed * (T.SCRAPE_LIGHT_SHARE + (1 - T.SCRAPE_LIGHT_SHARE) * pressure);
    const zone = this.zoneOf(hit);
    this.scrapePoints[zone] += this.addPoints(zone, rate * dt * this.pointScale);
    if (this.scrapeTimer > 0) return;
    this.scrapeTimer = 1 / T.SCRAPE_EVENTS_PER_SECOND;
    this.push(this.makeEvent('scrape', zone, hit, clamp(0.55 * speed + 0.45 * pressure, 0.05, 1), this.scrapePoints[zone]));
    this.scrapePoints[zone] = 0;
  }

  private chargeBumpStops(vehicle: Vehicle, points: number, dt: number): void {
    const decay = Math.exp(-dt / T.CRASH_MERGE_SECONDS);
    let worst: Wheel = vehicle.wheels[0];
    for (const wheel of vehicle.wheels) {
      if (wheel.stopForce > worst.stopForce) worst = wheel;
      const before = this.wheelStop[wheel.index]! * decay;
      const after = before + (wheel.stopForce * dt) / (vehicle.params.mass * wheel.share);
      this.wheelStop[wheel.index] = after;
      const loss = above(after, T.WHEEL_BOTTOM_DEADZONE) - above(before, T.WHEEL_BOTTOM_DEADZONE);
      if (loss > 0) this.hurtWheel(vehicle, wheel, loss * T.WHEEL_BOTTOM_SCALE * this.pointScale);
    }
    if (isRockFloor(worst.surface, worst.normal)) points = this.rockPoints(points);
    const added = this.addPoints('wheels', points);
    if (added < 0.02 && this.underbody < 1.5) return;
    const event = wheelEvent('landing', worst, vehicle, clamp(this.underbody / T.LANDING_FULL_SEVERITY_DV, 0.05, 1), added);
    this.merge(event) || this.push(event);
  }

  private hurtWheels(vehicle: Vehicle, hit: ShellHit, dv: number): void {
    if (dv <= 0) return;
    // A blow spread over the whole bumper hurts each wheel less than one on the corner.
    const width = Math.hypot(hit.max.x - hit.min.x, hit.max.z - hit.min.z);
    dv *= Math.min(1, T.WHEEL_HIT_WIDTH / Math.max(width, 0.01));
    for (const wheel of vehicle.wheels) {
      if (wheel.isDetached) continue;
      const distance = Math.hypot(
        wheel.x - clamp(wheel.x, hit.min.x, hit.max.x),
        wheel.z - clamp(wheel.z, hit.min.z, hit.max.z),
      );
      const reach = hit.wheelIndex === wheel.index ? 1 : clamp((T.WHEEL_HIT_REACH - distance) / (T.WHEEL_HIT_REACH * 0.5), 0, 1);
      if (reach > 0) this.hurtWheel(vehicle, wheel, dv * reach * T.WHEEL_HIT_SCALE * this.pointScale * (vehicle.isTumbling ? T.TUMBLE_WHEEL_HURT : 1));
    }
  }

  private hurtWheel(vehicle: Vehicle, wheel: Wheel, loss: number): void {
    if (wheel.isDetached) return;
    wheel.health = Math.max(0, wheel.health - loss);
    if (wheel.health > 0) return;
    wheel.isDetached = true;
    this.push(wheelEvent('crash', wheel, vehicle, 0.85, this.addPoints('wheels', T.WHEEL_LOSS_POINTS * this.pointScale)));
  }

  private refresh(vehicle: Vehicle): void {
    const { state } = this;
    const total = state.totaledPercent;
    if (total <= T.PULL_START_PERCENT) {
      state.steeringPull = 0;
    } else {
      if (this.pullSide === 0) {
        const w = vehicle.wheels;
        const lean =
          this.earned.right - this.earned.left + 8 * (w[0].health + w[2].health - w[1].health - w[3].health);
        this.pullSide = lean < 0 ? -1 : 1;
      }
      const t = (total - T.PULL_START_PERCENT) / (100 - T.PULL_START_PERCENT);
      state.steeringPull = this.pullSide * (T.PULL_ONSET + (1 - T.PULL_ONSET) * t);
    }
    const loss = clamp((total - T.POWER_LOSS_START_PERCENT) / (100 - T.POWER_LOSS_START_PERCENT), 0, 1);
    state.enginePowerFactor = state.isWrecked ? 0 : 1 - loss * (1 - T.POWER_FACTOR_AT_100);
  }

  // -------------------------------------------------------------- classification

  /** Direction from the car to the obstacle, nudged by where on the body it touched. */
  private lean(hit: ShellHit, axis: 'x' | 'y' | 'z'): number {
    return -hit.localNormal[axis] + (0.5 * hit.localPoint[axis]) / this.halfExtents[axis];
  }

  private isUnderbody(hit: ShellHit): boolean {
    if (hit.localNormal.y <= 0) return false;
    const down = -this.lean(hit, 'y');
    return down >= Math.abs(this.lean(hit, 'x')) && down >= Math.abs(this.lean(hit, 'z'));
  }

  private zoneOf(hit: ShellHit): DamageZone {
    if (hit.wheelIndex !== null) return 'wheels';
    const x = this.lean(hit, 'x'), y = this.lean(hit, 'y'), z = this.lean(hit, 'z');
    if (Math.abs(y) >= Math.abs(x) && Math.abs(y) >= Math.abs(z)) return y > 0 ? 'roof' : 'wheels';
    if (Math.abs(x) > Math.abs(z)) return x < 0 ? 'left' : 'right';
    return z < 0 ? 'front' : 'rear';
  }

  // -------------------------------------------------------------- events

  private reportTouchdown(vehicle: Vehicle): void {
    const wheel = vehicle.wheels.find((w) => w.isGrounded);
    if (wheel && vehicle.touchdownAirTime >= T.LANDING_MIN_AIR_SECONDS) {
      this.push(wheelEvent('landing', wheel, vehicle, clamp(vehicle.touchdownSpeed / T.LANDING_FULL_SEVERITY_DV, 0.05, 1), 0));
    }
    vehicle.touchdownAirTime = 0;
  }

  private report(kind: ImpactEvent['kind'], zone: DamageZone, hit: ShellHit, severity: number, points: number): void {
    const event = this.makeEvent(kind, zone, hit, severity, points);
    this.merge(event) || this.push(event);
  }

  private makeEvent(kind: ImpactEvent['kind'], zone: DamageZone, hit: ShellHit, severity: number, points: number): ImpactEvent {
    return {
      kind,
      zone,
      wheelIndex: hit.wheelIndex,
      severity,
      damagePoints: points,
      worldPoint: { ...hit.worldPoint },
      worldNormal: { ...hit.normal },
      localPoint: { ...hit.localPoint },
      surface: hit.surface,
    };
  }

  /** Fold into an event of the same crash that nobody has seen yet. */
  private merge(event: ImpactEvent): boolean {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const queued = this.queue[i]!;
      if (queued.kind !== event.kind || queued.zone !== event.zone || queued.surface !== event.surface || queued.body !== event.body) continue;
      queued.damagePoints += event.damagePoints;
      queued.severity = Math.max(queued.severity, event.severity);
      return true;
    }
    return false;
  }

  private push(event: ImpactEvent): void {
    if (this.queue.length < T.MAX_QUEUED_IMPACTS) this.queue.push(event);
  }
}

function noDamage(): Record<DamageZone, number> {
  return { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };
}

function wheelEvent(kind: 'crash' | 'landing', wheel: Wheel, vehicle: Vehicle, severity: number, points: number): ImpactEvent {
  return {
    kind,
    zone: 'wheels',
    wheelIndex: wheel.index,
    severity,
    damagePoints: points,
    worldPoint: { ...wheel.contact },
    worldNormal: { ...wheel.normal },
    localPoint: { x: wheel.x, y: vehicle.hubY(wheel) - wheel.radius, z: wheel.z },
    surface: wheel.surface,
  };
}
