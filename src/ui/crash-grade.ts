import type { CrashReport, VehicleModelId } from '../shared/contract.ts';
import { nounOf } from '../shared/vehicle-catalog.ts';
import type { Grade } from './grade.ts';

/** By the points of all rounds together. */
const TIERS: readonly (Grade & { below: number })[] = [
  { below: 1, stamp: 'No claim', tone: 'fair', verdict: 'Nothing happened. Please try harder.' },
  { below: 5000, stamp: 'Fender bender', tone: 'fair', verdict: 'The forms took longer than the accidents.' },
  { below: 12000, stamp: 'Incident', tone: 'good', verdict: 'The adjuster has asked for a second pen.' },
  { below: 22000, stamp: 'Major incident', tone: 'good', verdict: 'It took two adjusters and a broom.' },
  { below: 35000, stamp: 'Total loss', tone: 'good', verdict: 'The paperwork left in a van of its own.' },
  { below: Infinity, stamp: 'Fraud suspected', tone: 'honour', verdict: 'Nobody crashes this well by accident.' },
];

export function gradeCrash(points: number): Grade {
  const { stamp, tone, verdict } = TIERS.find(({ below }) => points < below)!;
  return { stamp, tone, verdict };
}

export function crashHeadline({ rounds }: CrashReport): string {
  const count = rounds.filter(({ points }) => points > 0).length;
  return ['No accidents', 'One accident', 'Two accidents', 'Three accidents'][count] ?? `${count} accidents`;
}

/** What would have been worth the most. */
export function crashNote({ rounds, formCount }: CrashReport, modelId: VehicleModelId): string {
  if (rounds.length === 0) return 'A crash test needs a crash. It is in the name.';
  const average = (of: (round: (typeof rounds)[number]) => number): number => rounds.reduce((sum, round) => sum + of(round), 0) / rounds.length;
  if (average(({ times }) => times - 1) < formCount / 2) return `Collect the pink forms before you touch anything. All ${formCount} of them make the crash count ${formCount + 1} times.`;
  if (rounds.some(({ hasAirbagLeft }) => hasAirbagLeft)) return 'You brought an airbag home. There is one in every round: set it off once the tumbling slows down.';
  if (average(({ things }) => things) < 3) return 'Everything you hit is worth 150 on its own. Hold left or right as the airbag goes off to aim for more.';
  if (rounds.some(({ times }) => times <= formCount)) return `Not every form got signed. Each one would have paid for the whole ${nounOf(modelId)} again.`;
  return 'All in order. Hit the last ones off-centre, and it will roll instead of stop.';
}
