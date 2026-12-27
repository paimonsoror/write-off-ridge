import type { DeepWater, RoadConditions, SurfaceKind, Vec3 } from '../shared/contract.ts';
import { sampleKeys } from '../track/centerline.ts';
import type { Centerline } from '../track/centerline.ts';
import type { CoursePlan } from '../track/course-plan.ts';
import { clamp, noise1, smoothstep } from '../track/rng.ts';
import { patchCover, patchDepth } from './patches.ts';
import type { PatchPlan, WeatherSpec } from './patches.ts';
import { GustClock } from './gust-clock.ts';
import { FloodClock, floodClocks, floodSurface } from './flood-clock.ts';
import { SlideClock } from './slide-clock.ts';
import { StrikeClock } from './strike-clock.ts';
import type { EventClock } from './timeline.ts';

export const ICE_GRIP = 0.13;
/** Snow this deep takes this share of the wheel's load to push through. */
const DRIFT_DRAG_PER_M = 1.9;
/** The faster you hit it the harder it holds; crawling, you can always dig yourself out. */
const DIG_FULL_MS = 13;
const DIG_LEAST = 0.08;
/**
 * To the physics the wind blows this many times harder than it looks: a nudge on the road, where
 * more would sweep a bike into the rail, but something to reckon with once you have left it.
 */
const WIND_ON_ROAD = 1.2;
const WIND_ALOFT = 4.5;
/** Height of the car's middle over the road where the second starts to take over, and has. */
const ALOFT_FROM_M = 2;
const ALOFT_AT_M = 3.5;
/** What is left of a great gust for a car with its wheels on the road, and how soon it gets the rest once they are off. */
const GUST_ON_ROAD = 0.2;
const GUST_TAKES_S = 0.12;
const DRIFT_GRIP = 0.7;
/** Standing water starts to lift a tire at the first speed and carries it by the second, m/s. */
export const FLOAT_FROM = 17;
export const FLOAT_AT = 30;
const FLOATING_GRIP = 0.14;
const WATER_DRAG_PER_M = 2.2;
const BUCKET_M = 16;
/** Between the cliff and just past the rail. */
const FLOOD_HALF_M = 11;

/** What the scenery needs to keep step with the physics. */
export interface WeatherConditions extends RoadConditions {
  /** Everything that breaks loose, in the order of `eventClocks`. */
  readonly clocks: readonly EventClock[];
  /** Counts the calls of `advance`. */
  readonly steps: number;
}

/** A fresh set of clocks for a course: the physics runs one, the scenery another. */
export const eventClocks = (plan: CoursePlan): (SlideClock | FloodClock | GustClock | StrikeClock)[] => [
  ...plan.slides.map((slide) => new SlideClock(slide)),
  ...floodClocks(plan),
  ...plan.gusts.map((gust) => new GustClock(gust)),
  ...plan.strikes.map((strike) => new StrikeClock(strike)),
];

/** How hard it is blowing, 0..1, some seconds into a run. Every run has the same gusts. */
export const gustAt = (seconds: number): number => smoothstep(noise1(seconds / 1.7, 5) * 1.6);

/** The road's grip, drag and wind, read from the same plan the scenery is drawn from. */
export function createConditions(spec: WeatherSpec, plan: CoursePlan, line: Centerline): WeatherConditions {
  const { cleared } = plan;
  const buckets: PatchPlan[][] = [];
  for (const patch of plan.patches) {
    const first = bucketOf(patch.s - patch.halfLength);
    const last = bucketOf(patch.s + patch.halfLength);
    for (let i = first; i <= last; i++) (buckets[i] ??= []).push(patch);
  }
  const NONE: PatchPlan[] = [];
  const wind: Vec3 = { x: spec.wind * WIND_ON_ROAD, y: 0, z: 0 };
  const clocks = eventClocks(plan);
  const slides = clocks.filter((clock) => clock instanceof SlideClock);
  const flood = clocks.find((clock) => clock instanceof FloodClock);
  const gusts = clocks.filter((clock) => clock instanceof GustClock);
  const strikes = clocks.filter((clock) => clock instanceof StrikeClock);
  const push: Vec3 = { x: 0, y: 0, z: 0 };

  // Both questions come for the same contact point, one after the other: find it once.
  let lastX = NaN;
  let lastZ = NaN;
  let s = 0;
  let lateral = 0;
  let patches = NONE;
  const find = (p: Vec3): void => {
    if (p.x === lastX && p.z === lastZ) return;
    lastX = p.x;
    lastZ = p.z;
    s = line.project(p, s);
    lateral = line.across(p, s);
    patches = buckets[bucketOf(s)] ?? NONE;
  };

  let carS = 0;
  let dig = 1;
  let isFresh = true;
  let time = 0;
  const velocities = plan.throws.map(({ s: at, along, across, up = 0 }): Vec3 => {
    const [sin, cos] = [Math.sin(line.heading(at)), Math.cos(line.heading(at))];
    return { x: sin * along + cos * across, y: up, z: sin * across - cos * along };
  });
  const isThrown = new Uint8Array(plan.throws.length);
  let gust01 = 0;
  /** Only a wheel on the ground asks for its drag, so silence means the car is in the air. */
  let isRolling = true;
  let flying = 0;
  let steps = 0;
  /** Which way the road runs where the last question was asked. */
  const water: DeepWater | null = flood
    ? {
        surfaceAt(position) {
          find(position);
          return Math.abs(lateral) > FLOOD_HALF_M ? -Infinity : floodSurface(line, flood, s, lateral);
        },
        currentAt(position, out) {
          find(position);
          const { along, across } = flood.runAt(s, lateral);
          const heading = line.heading(s);
          const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
          out.x = sin * along + cos * across;
          out.y = -line.grade(s) * along;
          out.z = sin * across - cos * along;
        },
      }
    : null;
  return {
    ...(water && { water }),
    ...(gusts.length > 0 && { push }),
    clocks,
    get steps() {
      return steps;
    },
    wind,
    get gust01() {
      return gust01;
    },
    gripAt(surface, position, speed) {
      find(position);
      let grip = spec.grip[surface] ?? 1;
      if (surface === 'asphalt' && cleared && s < cleared.endS && Math.abs(lateral - sampleKeys(cleared.center, s)) < cleared.halfWidth) grip = spec.clearedGrip;
      if (isLoose(surface)) return grip;
      for (const patch of patches) {
        const cover = patchCover(patch, s - patch.s, lateral - patch.lateral);
        if (cover <= 0) continue;
        if (patch.kind === 'ice') grip = Math.min(grip, ICE_GRIP + (grip - ICE_GRIP) * smoothstep(1 - cover * 12));
        else if (patch.kind === 'drift') grip = Math.min(grip, DRIFT_GRIP);
        else {
          // A puddle is only wet to a slow car. Deep and fast, the tire rides on top of it.
          const float = smoothstep((speed - FLOAT_FROM) / (FLOAT_AT - FLOAT_FROM)) * clamp(patchDepth(patch, cover) / 0.05, 0, 1);
          grip = Math.min(grip, grip + (FLOATING_GRIP - grip) * float);
        }
      }
      for (const slide of slides) if (slide.covers(s, lateral)) grip = Math.min(grip, slide.isMoving ? 0.12 : 0.45);
      if (flood) grip = Math.min(grip, 1 - 0.75 * flood.fillAt(s) * flood.fullDepthAt(s));
      return grip;
    },
    dragAt(surface, position) {
      isRolling = true;
      find(position);
      let drag = spec.drag[surface] ?? 0;
      if (isLoose(surface)) return drag;
      for (const patch of patches) {
        if (patch.kind === 'ice') continue;
        const depth = patchDepth(patch, patchCover(patch, s - patch.s, lateral - patch.lateral));
        drag = Math.max(drag, depth * (patch.kind === 'drift' ? DRIFT_DRAG_PER_M : WATER_DRAG_PER_M) * dig);
      }
      for (const slide of slides) if (slide.covers(s, lateral)) drag = Math.max(drag, slide.plan.depth * DRIFT_DRAG_PER_M * dig);
      return drag;
    },
    advance(dt, car, throwProp) {
      steps++;
      time += dt;
      const before = isFresh ? line.project(car) : carS;
      isFresh = false;
      carS = line.project(car, before);
      const speed = Math.max(0, (carS - before) / dt);
      gust01 = spec.gust > 0 ? gustAt(time) : 0;
      const aloft = clamp((car.y - line.surfaceY(carS) - ALOFT_FROM_M) / (ALOFT_AT_M - ALOFT_FROM_M), 0, 1);
      wind.x = (spec.wind + spec.gust * gust01) * (WIND_ON_ROAD + (WIND_ALOFT - WIND_ON_ROAD) * aloft);
      dig = clamp(speed / DIG_FULL_MS, DIG_LEAST, 1);
      flood?.advance(dt, carS, speed);
      for (const strike of strikes) strike.advance(dt, carS, speed);
      let across = 0;
      for (const gust of gusts) {
        gust.advance(dt, carS, speed);
        across += gust.pushAt(carS);
        gust01 = Math.max(gust01, gust.blow);
      }
      if (gusts.length > 0) {
        const heading = line.heading(carS);
        flying = clamp(flying + (isRolling ? -dt : dt) / GUST_TAKES_S, 0, 1);
        const share = GUST_ON_ROAD + (1 - GUST_ON_ROAD) * flying;
        push.x = Math.cos(heading) * across * share;
        push.z = Math.sin(heading) * across * share;
        isRolling = false;
      }
      for (const slide of slides) {
        slide.advance(dt, carS, speed);
        const push = slide.pushAt(carS, line.across(car, carS));
        if (push > 0) wind.x += push;
      }
      for (let i = 0; i < plan.throws.length; i++) {
        const t = plan.throws[i]!;
        const ahead = t.s - carS;
        if (isThrown[i] || ahead < 0 || ahead > speed * t.leadSeconds) continue;
        isThrown[i] = 1;
        throwProp(t.prop, velocities[i]!);
      }
    },
    reset() {
      time = 0;
      gust01 = 0;
      push.x = push.z = 0;
      flying = 0;
      isRolling = true;
      isFresh = true;
      lastX = NaN;
      isThrown.fill(0);
      wind.x = spec.wind * WIND_ON_ROAD;
      dig = 1;
      for (const clock of clocks) clock.reset();
    },
  };
}

const bucketOf = (s: number): number => Math.max(0, Math.floor((s + 80) / BUCKET_M));

/** Off the road, where patches do not lie. */
const isLoose = (surface: SurfaceKind): boolean => surface === 'grass' || surface === 'rock' || surface === 'metal' || surface === 'prop';
