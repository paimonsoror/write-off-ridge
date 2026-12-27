import type { RunOutcome, RunSummary, VehicleModelId } from '../shared/contract.ts';
import { RIDE_CATALOG } from '../shared/ride-catalog.ts';
import { ROLLER_CATALOG } from '../shared/roller-catalog.ts';
import { isRide, isRoller, nounOf } from '../shared/vehicle-catalog.ts';
import { group } from './format.ts';

export type GradeTone = 'honour' | 'good' | 'fair' | 'bad';

export interface Grade {
  stamp: string;
  tone: GradeTone;
  verdict: string;
}

interface Tier extends Grade {
  /** Applies below this value. */
  below: number;
  /** The verdict on something without doors or a steering wheel. */
  rolled?: string;
}

/** Finishers, by displayed Totaled %. */
const FINISH_TIERS: readonly Tier[] = [
  { below: 0.05, stamp: 'No-claims bonus', tone: 'honour', verdict: 'Not a mark on it. There is nothing to claim for.' },
  { below: 5, stamp: 'No-claims bonus', tone: 'honour', verdict: 'Under 5% totaled. Almost nobody manages this.' },
  { below: 15, stamp: 'Minor claim', tone: 'good', verdict: 'A few panels and some paint.', rolled: 'A few scuffs. Turn that side to the wall.' },
  { below: 35, stamp: 'Repairable', tone: 'good', verdict: 'It needs a body shop, not a funeral.', rolled: 'Still round, if you are not strict about it.' },
  { below: 60, stamp: 'Major repair', tone: 'fair', verdict: 'The repair quote runs to three pages.' },
  { below: 80, stamp: 'Unroadworthy', tone: 'fair', verdict: 'It no longer drives straight, but it got here.', rolled: 'It is no longer round, but it got here.' },
  { below: Infinity, stamp: 'Scrap value', tone: 'bad', verdict: 'It crossed the line as a loose collection of parts.' },
];

/** Wrecks, by fraction of the course covered. */
const WRECK_VERDICTS: readonly { below: number; verdict: string }[] = [
  { below: 0.25, verdict: 'The ink on the policy was still wet.' },
  { below: 0.5, verdict: 'Totaled before halfway.' },
  { below: 0.75, verdict: 'Past halfway, then past saving.' },
  { below: 0.95, verdict: 'Most of the course is behind you, along with most of the {noun}.' },
  { below: Infinity, verdict: 'Totaled within sight of the finish.' },
];

/** What crashed, and who was on it or in it. */
export interface Party {
  noun: string;
  rider?: string;
  /** All of it is wheel. */
  isRolling?: boolean;
}

export function partyOf(modelId: VehicleModelId): Party {
  const noun = nounOf(modelId);
  if (isRoller(modelId)) return { noun, rider: ROLLER_CATALOG[modelId].riderName, isRolling: true };
  return isRide(modelId) ? { noun, rider: RIDE_CATALOG[modelId].riderName } : { noun };
}

/** `total` is the figure shown to the player, so the grade never contradicts it. */
export function gradeRun(outcome: RunOutcome, total: number, courseFraction: number, { noun, rider = 'The rider', isRolling }: Party = { noun: 'car' }): Grade {
  switch (outcome) {
    case 'finished': {
      const { stamp, tone, verdict, rolled } = FINISH_TIERS.find((tier) => total < tier.below)!;
      return { stamp, tone, verdict: (isRolling && rolled) || verdict };
    }
    case 'wrecked':
      return {
        stamp: 'Write-off',
        tone: 'bad',
        verdict: WRECK_VERDICTS.find((tier) => courseFraction < tier.below)!.verdict.replace('{noun}', noun),
      };
    case 'stranded':
      return {
        stamp: 'Tow required',
        tone: 'fair',
        verdict: total < 50 ? 'Mostly intact, but going nowhere.' : 'Stuck, and in poor shape.',
      };
    case 'overboard':
      return {
        stamp: 'Beyond recovery',
        tone: 'bad',
        verdict: total < 60 ? 'Last seen heading for the beach.' : 'It is down there in several places.',
      };
    case 'thrown':
      return {
        stamp: 'Personal injury',
        tone: 'bad',
        verdict:
          courseFraction >= 1
            ? `You crossed the line. The ${noun} is still on its way.`
            : total < 5
              ? `There is hardly a mark on the ${noun}. ${rider} is a separate form.`
              : `The ${noun} and ${rider} are filing separate claims.`,
      };
    case 'retired':
      return {
        stamp: 'Claim withdrawn',
        tone: 'fair',
        verdict: total < 5 ? `You ended the run with the ${noun} almost clean.` : 'You ended the run before the road did.',
      };
  }
}

export interface Comparison {
  text: string;
  isRecord: boolean;
}

export interface Comparisons {
  distance: Comparison;
  totaled: Comparison;
}

/** This run against earlier ones in the same car. */
export function compareBests(summary: RunSummary, total: number): Comparisons {
  const { previousBestMeters, previousBestTotaled } = summary;
  const isFinish = summary.outcome === 'finished';

  let distance: Comparison = { text: 'First run', isRecord: false };
  if (previousBestMeters !== null) {
    const best = Math.floor(previousBestMeters);
    const isRecord = Math.floor(summary.telemetry.distanceMeters) > best;
    distance = { text: `${isRecord ? 'Was ' : ''}${group(best)} m`, isRecord };
  }

  let totaled: Comparison = isFinish ? { text: 'First finish', isRecord: true } : { text: 'No finish yet', isRecord: false };
  if (previousBestTotaled !== null) {
    const best = Math.round(previousBestTotaled * 10) / 10;
    const isRecord = isFinish && total < best;
    totaled = { text: `${isRecord ? 'Was ' : ''}${best.toFixed(1)}%`, isRecord };
  }
  return { distance, totaled };
}
