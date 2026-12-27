import { DAMAGE_ZONES } from '../../shared/contract.ts';
import type { DamageState, DamageZone, ImpactEvent, SurfaceKind, Vec3 } from '../../shared/contract.ts';
import { clamp, lerp } from '../math.ts';
import type { RollerBody } from './body.ts';
import type { RollerParams } from './setup.ts';
import type { Touch } from './touch.ts';
import * as T from './tuning.ts';
import { add, dot, toLocal, vec } from './vectors.ts';

export type RollerDamage = { -readonly [K in keyof DamageState]: DamageState[K] } & { zones: Record<DamageZone, number> };

const noDamage = (): Record<DamageZone, number> => ({ front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 });
export const createDamage = (): RollerDamage => ({ totaledPercent: 0, zones: noDamage(), isWrecked: false, steeringPull: 0, enginePowerFactor: 1 });

/**
 * What it costs. Like a car's bill, knocks close together count as one and only the growth is charged.
 * The tread is made for being landed on, the sides aren't, and running into things is dearer than
 * landing on them. The zones are places on the carriage: `wheels` is the tread coming down.
 */
export class Harm {
  readonly state: RollerDamage;
  private params!: RollerParams;
  private knock = 0;
  private quiet = 0;
  private pullSide = 0;
  private scrapeFor = 0;
  private scraped = 0;
  private queue: ImpactEvent[] = [];
  private readonly arm = vec();
  private readonly at = vec();
  private readonly local = vec();

  constructor(state: RollerDamage) {
    this.state = state;
  }

  reset(params: RollerParams): void {
    this.params = params;
    Object.assign(this.state, { totaledPercent: 0, isWrecked: false, steeringPull: 0, enginePowerFactor: 1 });
    Object.assign(this.state.zones, noDamage());
    this.knock = this.pullSide = this.scrapeFor = this.scraped = 0;
    this.quiet = Infinity;
    this.queue = [];
  }

  drain(): ImpactEvent[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /** Charge a step's worth of contacts. `airTime` is how long it had been off the ground, or 0. */
  update(dt: number, body: RollerBody, touches: readonly Touch[], count: number, airTime: number): void {
    const { tune, frailty } = this.params;
    const decay = Math.exp(-dt / T.MERGE_SECONDS);
    this.knock *= decay;
    this.quiet += dt;
    let sum = 0;
    let worst: Touch | null = null;
    let free = 0;
    for (let i = 0; i < count; i++) {
      const touch = touches[i]!;
      if (touch.prop) {
        this.hitProp(body, touch);
        continue;
      }
      sum += touch.dv;
      if (worst && touch.dv <= worst.dv) continue;
      worst = touch;
      const { normal: n } = touch;
      free = Math.abs(dot(n, body.right)) > 0.7 ? tune.sideFree : n.y < 0.5 ? tune.wallFree : tune.treadFree;
    }
    if (!worst) return this.refresh();

    const before = this.knock, after = before + sum;
    this.knock = after;
    const rock = worst.surface === 'bump' ? T.BUMP_DAMAGE : worst.surface === 'rock' && worst.normal.y > 0.5 ? T.ROCK_DAMAGE : 1;
    const gain = this.addPoints(this.zoneOf(body, worst.normal), Math.max(0, cost(after - free) - cost(before - free)) * frailty * rock);
    const isLanding = airTime > T.LANDING_AFTER && worst.normal.y > 0.5;
    if (isLanding || gain > 0.02 || sum > 1.2) {
      const full = isLanding ? T.LANDING_FULL_SEVERITY : T.FULL_SEVERITY;
      // A tread always hums; only what stands out is worth telling, and one blow only once.
      if (isLanding || gain > 0.02 || this.quiet > 0.12) this.report(isLanding ? 'landing' : 'crash', body, worst, clamp(after / full, 0.04, 1), gain);
      this.quiet = 0;
    }
    this.scrape(dt, body, worst);
    this.refresh();
  }

  /** Damage from somewhere else, such as a bottle going up. */
  explode(points: number, body: RollerBody): void {
    const gain = this.addPoints('rear', points / Math.sqrt(this.params.config.chassisDurability));
    const { position: p, up } = body;
    this.push({
      kind: 'crash', zone: 'rear', wheelIndex: null, severity: clamp(points / 14, 0.2, 1), damagePoints: gain,
      worldPoint: { ...p }, worldNormal: { x: -up.x, y: -up.y, z: -up.z }, localPoint: vec(), surface: 'metal',
    });
    this.refresh();
  }

  private hitProp(body: RollerBody, touch: Touch): void {
    const points = T.PROP_POINTS * Math.max(0, touch.dv - T.PROP_FREE) * this.params.frailty * touch.prop!.nature.harm;
    const gain = this.addPoints(this.zoneOf(body, touch.normal), points);
    if (touch.dv > 0.3 || gain > 0.02) this.report('crash', body, touch, clamp((touch.dv * 2) / T.FULL_SEVERITY, 0.04, 1), gain);
  }

  /** Sliding along on its side. */
  private scrape(dt: number, body: RollerBody, touch: Touch): void {
    if (this.params.isBall || Math.abs(dot(touch.normal, body.right)) < 0.7) return;
    const { velocity: v } = body;
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < 1.5) return;
    const hard = Math.min(1, speed / T.SCRAPE_FULL_SPEED);
    this.scraped += this.addPoints(this.zoneOf(body, touch.normal), T.SCRAPE_POINTS * hard * dt * this.params.frailty);
    this.scrapeFor += dt;
    if (this.scrapeFor < 1 / 15) return;
    this.report('scrape', body, touch, clamp(hard, 0.05, 1), this.scraped);
    this.scrapeFor = this.scraped = 0;
  }

  private addPoints(zone: DamageZone, points: number): number {
    const { state } = this;
    if (points <= 0 || state.isWrecked) return 0;
    const added = Math.min(points, 100 - state.totaledPercent);
    state.zones[zone] += added;
    let total = 0;
    for (const key of DAMAGE_ZONES) total += state.zones[key];
    if (total > 100 - 1e-6) {
      state.zones[zone] += 100 - total;
      total = 100;
      state.isWrecked = true;
    }
    state.totaledPercent = total;
    return added;
  }

  private zoneOf(body: RollerBody, normal: Vec3): DamageZone {
    const x = dot(normal, body.right), y = dot(normal, body.up), z = dot(normal, body.ahead);
    if (Math.abs(x) > 0.7) return x > 0 ? 'left' : 'right';
    if (y > 0.6) return 'wheels';
    if (y < -0.6) return 'roof';
    return z < 0 ? 'front' : 'rear';
  }

  private refresh(): void {
    const { state } = this;
    const p = state.totaledPercent;
    // Bent rims and gashed treads pull one way; a cracked ball goes wherever it likes anyway.
    if (p > T.PULL_FROM && !this.params.isBall) {
      if (this.pullSide === 0) this.pullSide = state.zones.right > state.zones.left ? 1 : -1;
      state.steeringPull = this.pullSide * T.PULL_MOST * ((p - T.PULL_FROM) / (100 - T.PULL_FROM));
    }
    state.enginePowerFactor = p > T.POWER_FROM ? lerp(1, T.POWER_LEAST, (p - T.POWER_FROM) / (100 - T.POWER_FROM)) : 1;
  }

  private report(kind: ImpactEvent['kind'], body: RollerBody, touch: Touch, severity: number, damagePoints: number): void {
    const { arm, at } = this;
    body.armTo(touch.normal, arm);
    Object.assign(at, body.position);
    add(at, arm, 1);
    this.push({
      kind, zone: this.zoneOf(body, touch.normal), wheelIndex: null, severity, damagePoints,
      worldPoint: { ...at }, worldNormal: { ...touch.normal },
      // On the shell itself, so a crack stays where it was made.
      localPoint: { ...toLocal(body.position, body.shell, at, this.local) },
      surface: touch.surface as SurfaceKind,
    });
  }

  private push(event: ImpactEvent): void {
    if (this.queue.length < T.MOST_EVENTS) this.queue.push(event);
  }
}

const cost = (excess: number): number => (excess > 0 ? Math.pow(excess, T.DAMAGE_EXPONENT) : 0);
