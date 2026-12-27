import type { Evidence } from '../look/evidence.ts';
import type { RunSummary } from '../shared/contract.ts';
import { h } from './dom.ts';
import { group } from './format.ts';
import { picture, portrait } from './pictures.ts';
import { incidentText } from './stunts.ts';

/** Totaled-% points from which a hit counts as expensive. */
const DEAR = 5;

/** Only the dearest hit of the whole run is *the* expensive bit. */
function bill({ rank, points = 0 }: Evidence): string {
  if (rank === 0) return 'The expensive bit';
  return points >= DEAR ? 'Also expensive' : 'This did not help';
}

/** What it shows, and what that was worth. */
function describe(photo: Evidence, { stunts, stage }: RunSummary): readonly [caption: string, worth: string] {
  const { kind, stunt, points = 0, amount = 0 } = photo;
  const report = stage?.report;
  switch (kind) {
    case 'stunt':
      return [incidentText(stunts[stunt!]!), `${group(Math.round(stunts[stunt!]!.points))} pts`];
    case 'hit':
      return [bill(photo), `${points.toFixed(1)}%`];
    case 'flight':
      return ['As planned', `${Math.round(report?.lipKmh ?? 0)} km/h`];
    case 'landing':
      return [report?.hasSurvived ? 'Still as planned' : 'Not as planned', `${Math.round(report?.jumpMeters ?? 0)} m`];
    case 'air':
      return ['Not touching the road', `${amount.toFixed(1)} s`];
    case 'fast':
      return ['Not touching the brakes', `${Math.round(amount)} km/h`];
    case 'start':
      return ['Before', 'Mint'];
  }
}

function exhibit(shot: Node, caption: string, worth: string, tag: string): HTMLElement {
  return h('figure', { class: 'exhibit' }, shot, h('figcaption', {}, h('span', {}, tag), h('b', {}, caption), h('span', {}, worth)));
}

/** The photographs of a run, with what the adjuster wrote under them. */
export function exhibits(summary: RunSummary, count: number): HTMLElement[] {
  const photos = (summary.evidence ?? []).slice(0, count);
  if (photos.length === 0) return [exhibit(picture(portrait(summary.config.modelId)), 'Nobody took a photograph', 'File copy', 'Exhibit A')];
  return photos.map((photo, i) => exhibit(photo.picture, ...describe(photo, summary), `Exhibit ${'ABC'[i]}`));
}
