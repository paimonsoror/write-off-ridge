import type { DriverInput, ObstacleInfo, TrackLayout, VehicleState } from '../shared/contract.ts';

/**
 * Test driver for balance simulations and the debug page. It plans one smooth line down the
 * whole course from `layout.obstacles`, then follows it with a configurable amount of clumsiness.
 */
export interface AutopilotOptions {
  /** Speed the driver tries to hold away from ramps, km/h. */
  cruiseKmh?: number;
  /** Minimum speed to carry into a ramp that leads to a gap, km/h. */
  rampKmh?: number;
  /** Typical steering error, metres of lateral wander. 0 = robot. */
  wander?: number;
  /** Space kept from solid obstacles beyond `halfWidth`, metres. */
  clearance?: number;
  /** Of the vehicle, metres. */
  halfWidth?: number;
  seed?: number;
}

export interface Autopilot {
  drive(state: VehicleState): DriverInput;
  /** Planned lateral offset at a distance, for debugging. */
  lineAt(distance: number): number;
}

const STATION_M = 4;
const LATERAL_STEP = 0.5;
const CAR_HALF_WIDTH = 1.0;
const BLOCKED = 1e6;

export function createAutopilot(track: TrackLayout, options: AutopilotOptions = {}): Autopilot {
  const { cruiseKmh = 105, rampKmh = 100, wander = 0, clearance = 0.5, halfWidth = CAR_HALF_WIDTH, seed = 1 } = options;
  const line = planLine(track, clearance, halfWidth);
  const lineAt = (distance: number) => {
    const f = Math.min(line.length - 1.001, Math.max(0, distance / STATION_M));
    const i = Math.floor(f);
    return line[i]! + (line[i + 1]! - line[i]!) * (f - i);
  };
  const jumps = track.obstacles.filter((o) => o.kind === 'gap').map((o) => o.distance);

  const input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const random = mulberry32(seed);
  let cursor = 0;
  let error = 0;
  let errorGoal = 0;
  let ticks = 0;
  let stuckTicks = 0;
  let reverseTicks = 0;

  return {
    lineAt,
    drive(state) {
      const at = track.locate(state.position, cursor);
      cursor = at.distance;
      if (ticks++ % 40 === 0) errorGoal = (random() + random() - 1) * 2 * wander;
      error += (errorGoal - error) * 0.03;

      // Nose against something solid: back out with the wheel turned, as a player would.
      stuckTicks = ticks > 240 && state.speedKmh < 3 && !state.isUpsideDown ? stuckTicks + 1 : 0;
      if (stuckTicks > 50) {
        stuckTicks = 0;
        reverseTicks = 110;
      }
      if (reverseTicks > 0) {
        reverseTicks--;
        input.throttle = 0;
        input.brake = 1;
        input.steer = at.lateral > lineAt(cursor + 12) ? 1 : -1;
        return input;
      }

      const speed = Math.max(4, state.forwardSpeed);
      const reach = Math.min(55, 7 + speed * 0.55);
      const aim = track.frameAt(cursor + reach);
      const lateral = lineAt(cursor + reach) + error;
      const tx = aim.position.x + aim.right.x * lateral - state.position.x;
      const tz = aim.position.z + aim.right.z * lateral - state.position.z;

      // Heading of the car's nose (-Z) and right side (+X), flattened.
      const q = state.rotation;
      const fx = -2 * (q.x * q.z + q.w * q.y);
      const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
      const bearing = Math.atan2(fx * tz - fz * tx, fx * tx + fz * tz);
      input.steer = Math.max(-1, Math.min(1, bearing * 5.5 - state.angularVelocity.y * -0.12));

      const nextJump = jumps.find((d) => d > cursor - 2);
      const isLiningUp = nextJump !== undefined && nextJump - cursor < 130;
      const target = isLiningUp ? Math.max(cruiseKmh, rampKmh) : cruiseKmh;
      const over = state.speedKmh - target;
      input.throttle = over < 0 ? Math.min(1, 0.25 - over / 12) : 0;
      input.brake = over > 6 && !state.isAirborne ? Math.min(1, (over - 6) / 25) : 0;
      if (state.isAirborne) input.throttle = 0.3;
      return input;
    },
  };
}

/** Viterbi search over lateral offsets: dodge solids, favour gentle ramps, avoid bumps, stay smooth. */
function planLine(track: TrackLayout, clearance: number, halfWidth: number): Float32Array {
  const stations = Math.ceil(track.lengthMeters / STATION_M) + 40;
  const edge = track.roadWidth / 2 - halfWidth - 0.6;
  const lanes: number[] = [];
  for (let x = -edge; x <= edge + 1e-6; x += LATERAL_STEP) lanes.push(x);
  const width = lanes.length;

  const cost = new Float64Array(stations * width);
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < width; j++) cost[i * width + j] = 0.004 * lanes[j]! * lanes[j]!;
  }
  for (const o of track.obstacles) applyCost(o, cost, stations, lanes, clearance, halfWidth);

  // At most one lateral step per station, i.e. 0.5 m across per 4 m along.
  const total = cost.slice(0, width);
  const from = new Int16Array(stations * width);
  for (let i = 1; i < stations; i++) {
    const prev = total.slice();
    for (let j = 0; j < width; j++) {
      let best = Infinity;
      for (let k = Math.max(0, j - 1); k <= Math.min(width - 1, j + 1); k++) {
        const c = prev[k]! + (k === j ? 0 : 0.35);
        if (c < best) {
          best = c;
          from[i * width + j] = k;
        }
      }
      total[j] = best + cost[i * width + j]!;
    }
  }
  let j = total.indexOf(Math.min(...total));
  const raw = new Float32Array(stations);
  for (let i = stations - 1; i >= 0; i--) {
    raw[i] = lanes[j]!;
    j = from[i * width + j]!;
  }
  // Smooth the staircase without cutting far into obstacle clearance.
  const smooth = raw.slice();
  for (let i = 2; i < stations - 2; i++) {
    smooth[i] = (raw[i - 2]! + raw[i - 1]! + raw[i]! + raw[i + 1]! + raw[i + 2]!) / 5;
  }
  return smooth;
}

function applyCost(
  o: ObstacleInfo, cost: Float64Array, stations: number, lanes: number[], clearance: number, halfWidth: number,
): void {
  const lead = o.isSolid ? 5 : 2;
  const first = Math.max(0, Math.floor((o.distance - lead) / STATION_M));
  const last = Math.min(stations - 1, Math.ceil((o.distance + o.length + lead) / STATION_M));
  for (let i = first; i <= last; i++) {
    for (let j = 0; j < lanes.length; j++) {
      const beyond = Math.abs(lanes[j]! - o.lateral) - o.halfWidth;
      const at = i * lanes.length + j;
      if (o.isSolid) {
        if (beyond < halfWidth + clearance * 0.4) cost[at]! += BLOCKED;
        else if (beyond < halfWidth + clearance) cost[at]! += 40;
      } else if (o.kind === 'ramp') {
        // Take ramps squarely: hanging a wheel off the side rolls the car.
        if (beyond > -halfWidth - 0.3 && beyond < halfWidth) cost[at]! += 60;
      } else if (o.kind !== 'gap' && beyond < halfWidth) {
        cost[at]! += o.kind === 'prop' ? 6 : 2;
      }
    }
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
