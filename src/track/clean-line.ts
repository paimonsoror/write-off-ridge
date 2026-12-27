import type { ObstacleInfo } from '../shared/contract.ts';
import type { CoursePlan } from './course-plan.ts';
import { RAIL_LATERAL, ROAD_HALF } from './course-plan.ts';
import { rampHeight, rampStart } from './hazard-shapes.ts';

export interface CleanLineOptions {
  speedKmh: number;
  /** Full width of the car plus whatever margin should be kept. */
  carWidth: number;
  carLength: number;
  /** How hard the car may be asked to turn, m/s^2. Steps get longer as this gets smaller. */
  lateralAccel?: number;
}

export interface CleanLine {
  /** Lateral position every `stepM` metres from `startM`. */
  startM: number;
  stepM: number;
  lateral: Float32Array;
  /** Highest lateral speed used, m/s. */
  maxLateralSpeed: number;
}

/**
 * Searches for a line that touches nothing solid, takes every gap on a ramp, never climbs a
 * ramp's side and never steers in the air. Lateral velocity changes by at most one grid step per
 * station, which caps lateral acceleration at `lateralAccel`, or about 4.6 m/s^2. Nor does it turn
 * on ice or on water deep enough to float. Returns null and the distance reached when no such line
 * exists, so it doubles as the "is this course fair?" check.
 */
export function findCleanLine(
  plan: CoursePlan,
  obstacles: readonly ObstacleInfo[],
  endM: number,
  options: CleanLineOptions,
): { line: CleanLine | null; reachedM: number } {
  const speed = options.speedKmh / 3.6;
  const dv = 0.5;
  const stepM = options.lateralAccel ? Math.max(3, (dv * speed) / options.lateralAccel) : 3;
  const dt = stepM / speed;
  const speeds = 21;
  const middle = 10;
  const cell = dv * dt;
  const minLateral = -ROAD_HALF - 1;
  const cells = Math.floor((RAIL_LATERAL + ROAD_HALF + 1) / cell);
  const stations = Math.floor(endM / stepM);
  const half = options.carWidth / 2;
  const nose = options.carLength / 2;

  const states = cells * speeds;
  let cost = new Float32Array(states).fill(Infinity);
  let next = new Float32Array(states);
  const from = new Int8Array(states * (stations + 1));
  cost[Math.round(-minLateral / cell) * speeds + middle] = 0;

  const flights = [
    ...plan.gaps.map((g) => ({ s0: g.s0, s1: g.s1 + 8 })),
    ...plan.drops.map((d) => ({ s0: d.s0, s1: d.s0 + speed * Math.sqrt(d.drop / 4.9) + 4 })),
  ];
  const penalty = new Float32Array(cells);
  /** Cells where the wheels have nothing to turn with. */
  const slick = new Uint8Array(cells);

  for (let k = 1; k <= stations; k++) {
    const s = k * stepM;
    penalty.fill(0);
    const block = (left: number, right: number, amount: number): void => {
      const a = Math.max(0, Math.ceil((left - minLateral) / cell));
      const b = Math.min(cells - 1, Math.floor((right - minLateral) / cell));
      for (let i = a; i <= b; i++) penalty[i] += amount;
    };
    block(minLateral, -ROAD_HALF + half, 4);
    block(ROAD_HALF - half, RAIL_LATERAL, 4);
    block(RAIL_LATERAL - half, RAIL_LATERAL + 1, Infinity);
    for (const o of obstacles) {
      if (o.distance > s + nose + stepM) break;
      if (o.distance + o.length < s - nose - stepM) continue;
      const left = o.lateral - o.halfWidth;
      const right = o.lateral + o.halfWidth;
      if (o.isSolid) {
        block(left - half, right + half, Infinity);
        block(left - half - 0.5, right + half + 0.5, 0.6);
      } else if (o.kind === 'speed_bump') block(left - half, right + half, 1.5);
      else if (o.kind === 'washboard') block(left - half, right + half, 0.5);
      else if (o.kind === 'prop') block(left - half, right + half, 3);
    }
    for (const ramp of plan.ramps) {
      const start = rampStart(ramp);
      if (s < start || s > ramp.lip) continue;
      const u = (s - start) / (ramp.lip - start);
      if (rampHeight(ramp) * u * u < 0.12) continue;
      // Straddling a ramp's edge rolls the car.
      for (const edge of [ramp.lateral - ramp.halfWidth, ramp.lateral + ramp.halfWidth]) {
        block(edge - half + 0.15, edge + half - 0.15, Infinity);
      }
      block(ramp.lateral - ramp.halfWidth, ramp.lateral + ramp.halfWidth, 0.4);
    }
    for (const gap of plan.gaps) {
      if (Math.abs(s - gap.s0) > stepM / 2) continue;
      // The flood takes the car across this one.
      if (plan.floods.some((flood) => gap.s0 > flood.s && gap.s1 < flood.endS)) continue;
      // Everything that isn't fully on a ramp is a miss.
      const onRamp = new Uint8Array(cells);
      for (const ramp of plan.ramps) {
        if (Math.abs(ramp.lip - gap.s0) > 1) continue;
        for (let i = 0; i < cells; i++) {
          if (Math.abs(minLateral + i * cell - ramp.lateral) <= ramp.halfWidth - half + 0.15) onRamp[i] = 1;
        }
      }
      for (let i = 0; i < cells; i++) if (!onRamp[i]) penalty[i] = Infinity;
    }
    slick.fill(0);
    for (const patch of plan.patches) {
      const u = Math.abs(s - patch.s) - nose * 0.6;
      if (u > patch.halfLength) continue;
      const reach = patch.halfWidth * Math.sqrt(1 - (Math.max(0, u) / patch.halfLength) ** 2);
      const a = Math.max(0, Math.ceil((patch.lateral - reach - half * 0.4 - minLateral) / cell));
      const b = Math.min(cells - 1, Math.floor((patch.lateral + reach + half * 0.4 - minLateral) / cell));
      const isSlick = patch.kind === 'ice' || (patch.kind === 'water' && patch.depth > 0.03);
      for (let i = a; i <= b; i++) {
        penalty[i]! += patch.kind === 'drift' ? 2.5 * patch.depth : isSlick ? 0.5 : 0.1;
        if (isSlick) slick[i] = 1;
      }
    }
    const isFlying = flights.some((f) => s > f.s0 && s < f.s1);

    next.fill(Infinity);
    let alive = false;
    for (let i = 0; i < cells; i++) {
      for (let v = 0; v < speeds; v++) {
        const base = cost[i * speeds + v];
        if (base === Infinity) continue;
        const canTurn = !isFlying && !slick[i];
        for (let turn = canTurn ? -1 : 0; turn <= (canTurn ? 1 : 0); turn++) {
          const nv = v + turn;
          const ni = i + nv - middle;
          if (nv < 0 || nv >= speeds || ni < 0 || ni >= cells) continue;
          const total = base + penalty[ni] + Math.abs(turn) * 0.05 + ((nv - middle) * (nv - middle)) * 0.003;
          const state = ni * speeds + nv;
          if (total < next[state]) {
            next[state] = total;
            from[k * states + state] = turn;
            alive = true;
          }
        }
      }
    }
    if (!alive) return { line: null, reachedM: s };
    [cost, next] = [next, cost];
  }

  let best = 0;
  for (let i = 1; i < states; i++) if (cost[i] < cost[best]) best = i;
  const lateral = new Float32Array(stations + 1);
  let maxLateralSpeed = 0;
  let i = Math.floor(best / speeds);
  let v = best % speeds;
  for (let k = stations; k >= 0; k--) {
    lateral[k] = minLateral + i * cell;
    maxLateralSpeed = Math.max(maxLateralSpeed, Math.abs(v - middle) * dv);
    if (k === 0) break;
    const turn = from[k * states + i * speeds + v];
    i -= v - middle;
    v -= turn;
  }
  return { line: { startM: 0, stepM, lateral, maxLateralSpeed }, reachedM: endM };
}
