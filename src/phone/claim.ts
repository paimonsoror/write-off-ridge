import type { CarArea, RunSummary, UiCallbacks } from '../shared/contract.ts';
import { isRide } from '../shared/vehicle-catalog.ts';
import { splitBreakdown } from '../ui/breakdown.ts';
import { courseClaim } from '../ui/course-claim.ts';
import { h } from '../ui/dom.ts';
import { group, metres } from '../ui/format.ts';
import { compareBests } from '../ui/grade.ts';
import { stageClaim } from '../ui/stage-claim.ts';
import { comparePoints } from '../ui/stage-grade.ts';
import { tap } from './controls.ts';
import { isBoxy, pageShape } from './shape.ts';

export interface Claim {
  readonly root: HTMLElement;
  show(summary: RunSummary): void;
  carArea(): CarArea;
}

const PHOTOS = 3;

/** What it cost, one line about it, the pictures, and Again. */
export function createClaim(callbacks: UiCallbacks): Claim {
  const root = h('section', { class: 'claim' });
  return {
    root,
    show(summary) {
      const { stage, telemetry, damage, config, evidence = [], canReplay } = summary;
      const breakdown = splitBreakdown(damage, !isRide(config.modelId));
      const { headline, note } = stage ? stageClaim(summary, stage, breakdown) : courseClaim(summary, breakdown);
      const isBest = stage ? comparePoints(stage.report.points, stage.previousBest)?.isRecord : compareBests(summary, breakdown.total)[summary.outcome === 'finished' ? 'totaled' : 'distance'].isRecord;
      const total = `${breakdown.total.toFixed(breakdown.total === 100 ? 0 : 1)}% totaled`;
      const facts = [...(stage ? [total, `${group(stage.report.points)} points`] : [metres(telemetry.distanceMeters), total]), ...(isBest ? ['your best yet'] : [])];
      root.replaceChildren(
        h('div', { class: 'verdict card' }, h('strong', {}, headline), facts.join(', '), h('q', {}, note)),
        h('div', { class: 'photos' }, ...evidence.slice(-PHOTOS).map(({ picture }) => picture)),
        h(
          'div',
          { class: 'acts' },
          h('div', {}, tap('quiet', () => callbacks.onTweak(), 'Yard'), ...(canReplay ? [tap('quiet', () => callbacks.onWatchReplay(), 'Watch it')] : [])),
          tap('loud', () => callbacks.onRestart(), 'Again'),
        ),
      );
    },
    // Beside the card, or below it where there is no beside.
    carArea: () => (isBoxy(pageShape()) ? { left: 0.05, top: 0.3, right: 0.95, bottom: 0.8, distance: 8 } : { left: 0.42, top: 0.05, right: 1, bottom: 0.85, distance: 8 }),
  };
}
