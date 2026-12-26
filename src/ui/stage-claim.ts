import type { RunSummary, StageRecord, StageReport } from '../shared/contract.ts';
import { isRide, nounOf, specOf } from '../shared/vehicle-catalog.ts';
import type { Breakdown } from './breakdown.ts';
import { damageDiagram } from './damage-diagram.ts';
import { h, svg } from './dom.ts';
import { group, jumpLength } from './format.ts';
import { stagePicture } from './stage-art.ts';
import { comparePoints, gradeJump, jumpHeadline } from './stage-grade.ts';
import { jumpEnding, jumpNote } from './stage-notes.ts';
import { claimHead, mark, newBest } from './claim-parts.ts';

const field = (label: string, value: string) => h('div', { class: 'field' }, h('dt', {}, label), h('dd', {}, value));

/** A loop of pen around the figure that matters. */
const penRing = () =>
  svg(
    'svg',
    { viewBox: '0 0 100 40', preserveAspectRatio: 'none', class: 'pen-ring', 'aria-hidden': 'true' },
    svg('path', {
      d: 'M16 9C34 1 78 0 92 12s2 25-32 26S2 34 4 20 30 3 62 4',
      pathLength: 1,
      class: 'pen',
      style: '--order:52',
      'vector-effect': 'non-scaling-stroke',
    }),
  );

function score({ lines, points }: StageReport, previousBest: StageRecord | null): HTMLElement {
  const comparison = comparePoints(points, previousBest);
  const label = h('th', { scope: 'row' }, 'Points');
  if (comparison?.isRecord) label.append(newBest());
  label.append(h('small', {}, comparison?.text ?? 'First attempt'));
  const total = h('td', {}, h('span', { class: 'points-total' }, group(points), ...(comparison?.isRecord ? [penRing()] : [])));
  return h(
    'table',
    { class: 'score' },
    h('caption', {}, 'What it was worth'),
    h(
      'tbody',
      {},
      ...(lines.length > 0
        ? lines.map((line) => h('tr', {}, h('th', { scope: 'row' }, line.label), h('td', {}, group(line.points))))
        : [h('tr', {}, h('th', { scope: 'row' }, 'Nothing to add up'), h('td', {}, '0'))]),
    ),
    h('tfoot', {}, h('tr', {}, label, total)),
  );
}

/** The damage claim for one enormous jump: the sketch, the damage and the points. */
export function stageClaim(summary: RunSummary, { report, previousBest }: NonNullable<RunSummary['stage']>, breakdown: Breakdown): Node[] {
  const { config, damage, outcome, longestAirSeconds } = summary;
  const { stage, jumpMeters, cleared, lipKmh, hasSurvived } = report;
  const ending = jumpEnding(report, outcome);
  const grade = gradeJump(report, ending, breakdown.total, damage.isWrecked, {
    noun: nounOf(config.modelId),
    isThrown: outcome === 'thrown',
  });
  const isJump = ending !== 'never';
  return [
    claimHead(specOf(config.modelId), stage.name),
    h('div', { class: 'outcome' }, h('div', {}, h('h2', {}, jumpHeadline(report, ending)), h('p', {}, grade.verdict)), mark(grade)),
    h('div', { class: 'incident-sketch' }, stagePicture(stage.id, { height: 54, attempt: isJump ? { jumpMeters, cleared } : undefined })),
    h(
      'div',
      { class: 'jump-sheet' },
      h(
        'div',
        { class: 'jump-facts' },
        h('div', { class: 'plan-box' }, damageDiagram(config.modelId, damage), h('p', {}, 'Totaled ', h('b', {}, `${breakdown.total.toFixed(1)}%`))),
        h(
          'dl',
          { class: 'fields' },
          field('Flew', isJump ? jumpLength(jumpMeters) : 'Nowhere'),
          field('Left the ramp at', lipKmh > 0 ? `${Math.round(lipKmh)} km/h` : 'Not at all'),
          field('In the air', `${longestAirSeconds.toFixed(1)} s`),
          field(isRide(config.modelId) ? 'Rider still on it' : 'Car survived', hasSurvived ? 'Yes' : isJump ? 'No' : 'Never in danger'),
        ),
      ),
      score(report, previousBest),
    ),
    h('p', { class: 'adjuster' }, h('span', {}, "Adjuster's note"), h('q', {}, jumpNote(report, ending, config))),
  ];
}
