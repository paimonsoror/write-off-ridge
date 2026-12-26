import type { RunOutcome, RunSummary, UiCallbacks } from '../shared/contract.ts';
import { isRide, nounOf, specOf } from '../shared/vehicle-catalog.ts';
import { splitBreakdown } from './breakdown.ts';
import type { Breakdown } from './breakdown.ts';
import { damageDiagram } from './damage-diagram.ts';
import { claimHead, mark, newBest } from './claim-parts.ts';
import { keyButton } from './controls.ts';
import { h, LiveText, svg } from './dom.ts';
import { group, lapTime, metres } from './format.ts';
import { compareBests, gradeRun } from './grade.ts';
import type { Comparison } from './grade.ts';
import { stageClaim } from './stage-claim.ts';
import { incidentText } from './stunts.ts';
import { pickTip } from './tip.ts';

export interface PostRun {
  readonly root: HTMLElement;
  show(summary: RunSummary): void;
}

const HEADLINES: Readonly<Record<RunOutcome, string>> = {
  finished: 'Finished',
  wrecked: 'Wrecked',
  stranded: 'Stranded',
  overboard: 'Over the edge',
  thrown: 'Unseated',
  retired: 'Retired',
};

/** Breaks up the stamp's ink so it doesn't look typeset. */
function inkFilter(): SVGSVGElement {
  return svg(
    'svg',
    { width: 0, height: 0, class: 'defs', 'aria-hidden': 'true' },
    svg(
      'filter',
      { id: 'stamp-ink', x: '-5%', y: '-10%', width: '110%', height: '120%' },
      svg('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.09 0.13', numOctaves: 3, seed: 11, result: 'noise' }),
      svg('feColorMatrix', { in: 'noise', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.75', result: 'holes' }),
      svg('feComposite', { in: 'SourceGraphic', in2: 'holes', operator: 'in' }),
    ),
  );
}

const SHOWN_INCIDENTS = 3;

function incidents(summary: RunSummary, comparison: Comparison | null): HTMLElement {
  const { stunts, stuntPoints } = summary;
  const shown = stunts.slice(0, SHOWN_INCIDENTS);
  const total = h('th', { scope: 'row', colspan: 2 }, 'Stunt points');
  if (comparison) total.append(h('small', {}, comparison.text));
  if (comparison?.isRecord) total.append(newBest());
  return h(
    'table',
    { class: 'incidents' },
    h('caption', {}, stunts.length > shown.length ? `Incidents, top ${shown.length} of ${stunts.length}` : 'Incidents'),
    h('tbody', {}, ...shown.map((stunt) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row' }, incidentText(stunt)),
        h('td', { class: 'where' }, metres(stunt.distanceMeters)),
        h('td', {}, group(Math.round(stunt.points))),
      ),
    )),
    h('tfoot', {}, h('tr', {}, total, h('td', {}, group(Math.round(stuntPoints))))),
  );
}

function field(label: string, value: string, comparison?: Comparison): HTMLElement {
  const entry = h('dd', {}, value);
  if (comparison?.isRecord) entry.append(newBest());
  return h('div', { class: 'field' }, h('dt', {}, label), entry);
}

/** The claim for the way down: how far it got, what broke, what it did on the way. */
function courseClaim(summary: RunSummary, breakdown: Breakdown): Node[] {
  const { telemetry, damage, outcome, config } = summary;
  const isFinish = outcome === 'finished';
  const covered = isFinish ? 1 : Math.min(1, Math.max(0, telemetry.distanceMeters / Math.max(1, telemetry.trackLengthMeters)));
  const grade = gradeRun(outcome, breakdown.total, covered, nounOf(config.modelId));
  const bests = compareBests(summary, breakdown.total);
  const reached = metres(isFinish ? telemetry.trackLengthMeters : telemetry.distanceMeters);
  const course = metres(telemetry.trackLengthMeters);
  const hasIncidents = summary.stunts.length > 0;

  return [
    claimHead(specOf(config.modelId)),
    h(
      'div',
      { class: 'outcome' },
      h(
        'div',
        {},
        h('h2', {}, isFinish ? `${HEADLINES[outcome]} all ${reached}` : `${HEADLINES[outcome]} at ${reached}`),
        h('p', {}, grade.verdict),
      ),
      mark(grade),
    ),
    h(
      'div',
      { class: 'course' },
      h('div', { class: 'course-bar' }, h('i', { style: `width:${(covered * 100).toFixed(2)}%` })),
      h('span', {}, isFinish ? 'Full course' : `${Math.floor(covered * 100)}% of ${course}`),
    ),
    h(
      'div',
      { class: 'assessment' },
      h('div', { class: 'plan-box' }, damageDiagram(config.modelId, damage)),
      h(
        'table',
        {},
        h('caption', {}, 'Totaled % by section'),
        h('tbody', {}, ...breakdown.rows.map((row) =>
          h('tr', { class: row.points === 0 ? 'is-zero' : undefined }, h('th', { scope: 'row' }, row.label), h('td', {}, row.points.toFixed(1))),
        )),
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Totaled'), h('td', {}, `${breakdown.total.toFixed(1)}%`))),
      ),
    ),
    h(
      'div',
      { class: hasIncidents ? 'ledger' : 'ledger is-quiet' },
      hasIncidents
        ? incidents(summary, bests.stunts)
        : h('p', { class: 'no-incidents' }, h('b', {}, 'Incidents'), ' No flips, rolls or tumbles to report.'),
      h(
        'dl',
        { class: 'fields' },
        field('Time', lapTime(summary.elapsedSeconds)),
        field('Top speed', `${Math.round(summary.topSpeedKmh)} km/h`),
        field('Longest air', `${summary.longestAirSeconds.toFixed(1)} s`),
        field('Best distance', bests.distance.text, bests.distance),
        field('Lowest totaled', bests.totaled.text, bests.totaled),
      ),
    ),
    h('p', { class: 'adjuster' }, h('span', {}, "Adjuster's note"), h('q', {}, pickTip(summary, breakdown))),
  ];
}

export function createPostRun(callbacks: UiCallbacks, onAnotherStage: () => void): PostRun {
  const body = h('div', { class: 'claim-body' });
  const tweak = h('button', { type: 'button', class: 'act act-primary' }, 'Tweak & Retry');
  tweak.addEventListener('click', () => callbacks.onTweak());
  const again = new LiveText();
  const restart = keyButton(again.node, 'Enter', 'Run again without changing anything', () => callbacks.onRestart());
  const other = h('button', { type: 'button', class: 'act act-plain' }, 'Another stage');
  other.addEventListener('click', () => onAnotherStage());
  const replay = keyButton('Watch replay', 'V', "See the run's best moment again", () => callbacks.onWatchReplay());
  const claim = h(
    'section',
    { class: 'paper claim', 'aria-label': 'Run summary' },
    body,
    h('footer', { class: 'claim-foot' }, tweak, restart, other, replay),
  );
  const root = h('div', { class: 'screen post-run' }, inkFilter(), claim);

  let shown: RunSummary | null = null;

  return {
    root,
    show(summary) {
      // Back from a replay: the claim is already filled in and stamped, so it just reappears.
      claim.classList.toggle('is-settled', summary === shown);
      if (summary === shown) return;
      shown = summary;
      replay.hidden = !summary.canReplay;

      const breakdown = splitBreakdown(summary.damage, !isRide(summary.config.modelId));
      const { stage } = summary;
      other.hidden = !stage;
      again.set(stage ? 'Same again' : 'Restart, same setup');
      claim.classList.toggle('is-jump', stage !== undefined);
      body.replaceChildren(...(stage ? stageClaim(summary, stage, breakdown) : courseClaim(summary, breakdown)));
      claim.scrollTop = 0;
    },
  };
}
