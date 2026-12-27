import type { RunSummary, StageReport } from '../shared/contract.ts';
import type { Breakdown } from './breakdown.ts';
import { fact, newBest, penRing } from './claim-parts.ts';
import type { ClaimText } from './claim-parts.ts';
import { h } from './dom.ts';
import { group, jumpLength } from './format.ts';
import { partyOf } from './grade.ts';
import { stagePicture } from './stage-art.ts';
import { comparePoints, gradeJump } from './stage-grade.ts';
import { jumpEnding, jumpNote } from './stage-notes.ts';

const SHOWN_LINES = 3;

/** What the points were for. The small change is added up. */
function worth(lines: StageReport['lines']): HTMLElement[] {
  if (lines.length === 0) return [fact('Nothing to add up', '0')];
  const shown = lines.length > SHOWN_LINES + 1 ? lines.slice(0, SHOWN_LINES) : lines;
  const rest = lines.slice(shown.length);
  return [
    ...shown.map((line) => fact(line.label, group(line.points))),
    ...(rest.length > 0 ? [fact(`${rest.length} smaller things`, group(rest.reduce((sum, { points }) => sum + points, 0)))] : []),
  ];
}

/** The claim for one enormous jump: the flight, the damage and the points. */
export function stageClaim(summary: RunSummary, { report, previousBest }: NonNullable<RunSummary['stage']>, breakdown: Breakdown): ClaimText {
  const { config, damage, outcome, longestAirSeconds } = summary;
  const { stage, jumpMeters, cleared, lines, points, isCleanSweep } = report;
  const ending = jumpEnding(report, outcome);
  const isJump = ending !== 'never';
  const isThrown = outcome === 'thrown';
  const best = comparePoints(points, previousBest);
  const total = h('span', { class: 'points-total' }, group(points), ...(best?.isRecord ? [penRing()] : []));
  const score = fact('Points', total, best?.isRecord ? newBest() : (best?.text ?? 'First attempt'));
  score.className = 'is-total';
  return {
    headline: !isJump ? 'Never left' : isCleanSweep ? `All ${stage.count}!` : isThrown ? 'Unseated' : `${cleared} of ${stage.count}`,
    where: [isJump ? 'at ' : 'the ramp at ', h('b', {}, stage.name)],
    grade: gradeJump(report, ending, breakdown.total, damage.isWrecked, { ...partyOf(config.modelId), isThrown }),
    note: jumpNote(report, ending, config),
    facts: [...worth(lines), score],
    sketch: h(
      'figure',
      { class: 'sketch' },
      stagePicture(stage.id, { height: 86, attempt: isJump ? { jumpMeters, cleared } : undefined }),
      h('figcaption', {}, h('b', {}, isJump ? `Flew ${jumpLength(jumpMeters)}` : 'Flew nowhere'), h('span', {}, `${longestAirSeconds.toFixed(1)} s in the air`)),
    ),
  };
}
