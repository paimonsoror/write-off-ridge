import { createAutopilot } from '../../core/autopilot.ts';
import type { DriverInput, TrackLayout } from '../../shared/contract.ts';
import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import type { RollerModelId } from '../../shared/roller-catalog.ts';
import { clamp } from '../math.ts';
import type { RollerState } from './index.ts';
import { ROLLER_TUNING } from './tuning.ts';

export interface RollerAutopilotOptions {
  /** Speed it tries to hold, and the least it takes into a jump, km/h. */
  cruiseKmh?: number;
  rampKmh?: number;
  /** Typical steering error, m. */
  wander?: number;
  seed?: number;
  /** What it does with a jump: nothing, wind up, or brake for a backspin. */
  inAir?: 'nothing' | 'gas' | 'brake';
  /** Follow this line instead of planning one, m right of the middle. */
  lane?: number;
}

/** Hanging back for this long out of every PERIOD, s, brakes a runner without throwing them over the top. */
const BRAKE_ON = 0.5;
const BRAKE_PERIOD = 0.95;

/** Test driver for the rolling machines: the cars' planned line, their own steering, brakes in bursts, and up again when toppled. */
export function createRollerAutopilot(track: TrackLayout, modelId: RollerModelId, options: RollerAutopilotOptions = {}): { drive(state: RollerState, dt?: number): DriverInput } {
  const { cruiseKmh = 105, rampKmh = 100, wander = 0, seed = 1, inAir = 'nothing', lane } = options;
  const { radius, width } = ROLLER_CATALOG[modelId];
  const tune = ROLLER_TUNING[modelId];
  const lineAt = lane === undefined ? createAutopilot(track, { halfWidth: modelId === 'hamster_ball' ? radius : width / 2 + 0.25 }).lineAt : () => lane;
  const jumps = track.obstacles.filter((o) => o.kind === 'gap').map((o) => o.distance);
  const input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  let cursor = 0, clock = 0, stuckFor = 0, backFor = 0, state32 = seed >>> 0, error = 0, goal = 0, nextError = 0;
  // Enough of a random number for a wobbly hand.
  const random = (): number => (state32 = (Math.imul(state32, 1664525) + 1013904223) >>> 0) / 4294967296;

  return {
    drive(v, dt = 1 / 60) {
      clock += dt;
      const at = track.locate(v.position, cursor);
      cursor = at.distance;
      if (clock >= nextError) {
        nextError = clock + 0.66;
        goal = (random() + random() - 1) * 2 * wander;
      }
      error += (goal - error) * Math.min(1, dt * 1.8);
      input.throttle = input.brake = input.steer = 0;

      if (v.isUpsideDown) {
        input.steer = 1;
        return input;
      }
      const isDown = v.roller.passenger === 'tumbling';
      stuckFor = clock > 4 && v.speedKmh < 3 && !isDown ? stuckFor + dt : 0;
      if (stuckFor > 0.9) {
        stuckFor = 0;
        backFor = 1.6;
      }
      if (backFor > 0) {
        backFor -= dt;
        const isRightOfLine = at.lateral > lineAt(cursor + 12);
        if (modelId === 'hamster_ball') {
          // Back a little, then round it sideways: a ball can.
          input.brake = backFor > 1 ? 1 : 0;
          input.throttle = backFor > 1 ? 0 : 0.3;
          input.steer = backFor > 1 ? 0 : isRightOfLine ? -1 : 1;
          return input;
        }
        input.brake = 1;
        input.steer = isRightOfLine ? 0.6 : -0.6;
        return input;
      }

      const speed = Math.max(3, v.forwardSpeed);
      // Whatever takes a turn slowly has to look further ahead.
      const reach = Math.min(70, 5 + speed * (0.55 + 1.1 / tune.agility));
      const aim = track.frameAt(cursor + reach);
      const lateral = lineAt(cursor + reach) + error;
      const tx = aim.position.x + aim.right.x * lateral - v.position.x, tz = aim.position.z + aim.right.z * lateral - v.position.z;
      const q = v.rotation;
      const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
      // Where it will point once it has done what it was last told.
      const late = modelId === 'hamster_ball' ? 0 : v.angularVelocity.y / tune.agility;
      const bearing = Math.atan2(fx * tz - fz * tx, fx * tx + fz * tz) + late;
      const turn = (2 * speed * Math.sin(clamp(bearing, -1.5, 1.5))) / Math.max(4, Math.hypot(tx, tz));

      if (v.isAirborne) {
        input.throttle = inAir === 'gas' ? 1 : 0;
        input.brake = inAir === 'brake' ? 1 : 0;
        // It leaves the ground again the way it points, or the way it spins, so aim now.
        input.steer = modelId === 'hamster_ball' ? clamp(bearing * 4, -1, 1) : clamp(bearing * 3, -1, 1);
        return input;
      }
      input.steer = clamp((turn / Math.min(tune.turnRate, tune.corner / speed)) * 1.15, -1, 1);
      const jump = jumps.find((d) => d > cursor - 2);
      const target = jump !== undefined && jump - cursor < 130 ? Math.max(cruiseKmh, rampKmh) : cruiseKmh;
      const over = v.speedKmh - target;
      input.throttle = over < 0 ? Math.min(1, 0.25 - over / 12) : 0;
      if (over > 6 && (!tune.runner || clock % BRAKE_PERIOD < BRAKE_ON)) input.brake = Math.min(1, (over - 6) / 25);
      return input;
    },
  };
}
