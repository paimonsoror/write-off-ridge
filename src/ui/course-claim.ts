import type { RunOutcome, RunSummary } from '../shared/contract.ts';
import type { Breakdown } from './breakdown.ts';
import { fact, newBest } from './claim-parts.ts';
import type { ClaimText } from './claim-parts.ts';
import { h } from './dom.ts';
import { group, lapTime, metres } from './format.ts';
import { compareBests, gradeRun, partyOf } from './grade.ts';
import type { Comparison } from './grade.ts';
import { pickTip } from './tip.ts';

const HEADLINES: Readonly<Record<RunOutcome, string>> = {
  finished: 'Finished',
  wrecked: 'Wrecked',
  stranded: 'Stranded',
  overboard: 'Over the edge',
  thrown: 'Unseated',
  retired: 'Retired',
};

const compared = (label: string, { text, isRecord }: Comparison): HTMLElement => fact(label, text, isRecord ? newBest() : undefined);

/** The claim for the way down: how far it got, what broke, what it did on the way. */
export function courseClaim(summary: RunSummary, breakdown: Breakdown): ClaimText {
  const { telemetry, outcome, config } = summary;
  const isFinish = outcome === 'finished';
  const covered = isFinish ? 1 : Math.min(1, Math.max(0, telemetry.distanceMeters / Math.max(1, telemetry.trackLengthMeters)));
  const { stunts, distance, totaled } = compareBests(summary, breakdown.total);
  return {
    headline: HEADLINES[outcome],
    where: isFinish
      ? [h('b', {}, `all ${metres(telemetry.trackLengthMeters)}`), ' of it']
      : [h('b', {}, `at ${metres(telemetry.distanceMeters)}`), `, ${Math.floor(covered * 100)}% of the way down`],
    grade: gradeRun(outcome, breakdown.total, covered, partyOf(config.modelId)),
    note: pickTip(summary, breakdown),
    facts: [
      fact('Time', lapTime(summary.elapsedSeconds)),
      fact('Top speed', `${Math.round(summary.topSpeedKmh)} km/h`),
      fact('Longest air', `${summary.longestAirSeconds.toFixed(1)} s`),
      isFinish ? compared('Lowest totaled', totaled) : compared('Best distance', distance),
      fact('Stunt points', group(Math.round(summary.stuntPoints)), stunts?.isRecord ? newBest() : stunts?.text),
    ],
  };
}
