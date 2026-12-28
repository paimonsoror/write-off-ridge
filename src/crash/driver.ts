import type { DriverInput, VehicleState } from '../shared/contract.ts';
import type { CrashJudge } from './judge.ts';
import type { CrashCourse } from './layout.ts';

/** When whoever tests this remembers the airbag: seconds after the crash, and km/h it has slowed down to. */
const AIRBAG_AFTER_S = 1.3;
const AIRBAG_BELOW_KMH = 40;

const clamp = (x: number, most: number): number => Math.max(-most, Math.min(most, x));

/** Through every form, and then into something else every round. For the test driver. */
export function driveToCrash(v: VehicleState, { plan, slope }: CrashCourse, judge: CrashJudge, round: number, input: DriverInput): DriverInput {
  const { distance, lateral } = slope.locate(v.position);
  const last = plan.things.filter(({ d }) => d === plan.finaleM);
  const goals = [{ d: 0, x: 0 }, ...plan.forms, last[round % last.length]!];
  const reach = 6 + v.speedKmh * 0.06, ahead = distance + reach;
  const from = goals.findLast(({ d }) => d <= ahead) ?? goals[0]!, to = goals.find(({ d }) => d > ahead) ?? from;
  const share = to === from ? 0 : (ahead - from.d) / (to.d - from.d);
  const x = from.x + (to.x - from.x) * share * share * (3 - 2 * share);
  // Where the nose points off straight ahead, + = right.
  const q = v.rotation, nose = -2 * (q.x * q.z + q.w * q.y);
  input.throttle = input.brake = 0;
  input.steer = clamp((clamp((x - lateral) / reach, 0.5) - nose) * 5, 1);
  input.handbrake = judge.crashS !== null && judge.elapsed - judge.crashS > AIRBAG_AFTER_S && v.speedKmh < AIRBAG_BELOW_KMH;
  return input;
}
