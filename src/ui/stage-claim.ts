import type { RunSummary } from '../shared/contract.ts';
import type { Breakdown } from './breakdown.ts';
import { fact } from './claim-parts.ts';
import type { ClaimText } from './claim-parts.ts';
import { h } from './dom.ts';
import { jumpLength } from './format.ts';
import { partyOf } from './grade.ts';
import { stagePicture } from './stage-art.ts';
import { gradeJump } from './stage-grade.ts';
import { jumpEnding, jumpNote } from './stage-notes.ts';

/** The claim for one enormous jump: the flight and the damage. */
export function stageClaim(summary: RunSummary, { report }: NonNullable<RunSummary['stage']>, breakdown: Breakdown): ClaimText {
  const { config, damage, outcome, longestAirSeconds } = summary;
  const { stage, jumpMeters, cleared, isCleanSweep } = report;
  const ending = jumpEnding(report, outcome);
  const isJump = ending !== 'never';
  const isThrown = outcome === 'thrown';
  return {
    headline: !isJump ? 'Never left' : isCleanSweep ? `All ${stage.count}!` : isThrown ? 'Unseated' : `${cleared} of ${stage.count}`,
    where: [isJump ? 'at ' : 'the ramp at ', h('b', {}, stage.name)],
    grade: gradeJump(report, ending, breakdown.total, damage.isWrecked, { ...partyOf(config.modelId), isThrown }),
    note: jumpNote(report, ending, config),
    facts: [
      fact('Off the ramp', isJump ? `${Math.round(report.lipKmh)} km/h` : 'Never'),
      fact('Top speed', `${Math.round(summary.topSpeedKmh)} km/h`),
      fact('Longest air', `${longestAirSeconds.toFixed(1)} s`),
    ],
    sketch: h(
      'figure',
      { class: 'sketch' },
      stagePicture(stage.id, { height: 86, attempt: isJump ? { jumpMeters, cleared } : undefined }),
      h('figcaption', {}, h('b', {}, isJump ? `Flew ${jumpLength(jumpMeters)}` : 'Flew nowhere'), h('span', {}, `${longestAirSeconds.toFixed(1)} s in the air`)),
    ),
  };
}
