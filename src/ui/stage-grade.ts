import type { StageRecord, StageReport } from '../shared/contract.ts';
import { group } from './format.ts';
import type { Comparison, Grade, Party } from './grade.ts';
import type { JumpEnding } from './stage-notes.ts';

export function jumpHeadline({ stage, cleared, isCleanSweep }: StageReport, ending: JumpEnding): string {
  if (ending === 'never') return 'Never left the ramp';
  if (isCleanSweep) return `All ${stage.count} ${stage.unit.many} cleared`;
  return `${cleared === 0 ? 'None' : cleared} of ${stage.count} ${stage.unit.many} cleared`;
}

/** What was jumping, and whether it still had somebody on it at the end. */
export interface Jumper extends Party {
  isThrown: boolean;
}

/** Stamp and one-line verdict. `total` is the totaled figure as shown to the player. */
export function gradeJump(
  { stage, cleared, hasSurvived }: StageReport,
  ending: JumpEnding,
  total: number,
  isWrecked: boolean,
  { noun, rider = 'the rider', isThrown }: Jumper = { noun: 'car', isThrown: false },
): Grade {
  const left = stage.count - cleared;
  const missed = left === 1 ? `One ${stage.unit.one} short` : `${left} ${stage.unit.many} short`;
  switch (ending) {
    case 'never':
      return { stamp: 'Stage fright', tone: 'fair', verdict: 'Nothing jumped, nothing owed.' };
    case 'swept':
      return {
        stamp: 'Clean sweep',
        tone: 'honour',
        verdict: total < 5 ? 'And there is hardly a mark on it.' : total < 50 ? 'And it drove away afterward.' : 'And what was left of it drove away.',
      };
    case 'lost':
      return {
        stamp: 'Cleared, not kept',
        tone: 'good',
        verdict: `Every one of them safe. ${isThrown ? `${rider} went on without the ${noun}.` : `The ${noun} ${isWrecked ? 'is not' : 'will need turning over'}.`}`,
      };
    case 'gone':
      return { stamp: 'Beyond recovery', tone: 'bad', verdict: left === 0 ? 'Over all of them, and then some.' : `${missed}, and nowhere to be found.` };
    default:
      if (hasSurvived) return { stamp: 'At fault', tone: 'fair', verdict: `${missed}, but it drove away.` };
      if (isThrown && !isWrecked) return { stamp: 'Personal injury', tone: 'bad', verdict: `${missed}, and ${rider} went on without the ${noun}.` };
      return isWrecked
        ? { stamp: 'Write-off', tone: 'bad', verdict: `${missed}, and that was the end of it.` }
        : { stamp: 'Tow required', tone: 'fair', verdict: `${missed}, and stuck there.` };
  }
}

/** This score against the best before it, or null on a first attempt. */
export function comparePoints(points: number, previousBest: StageRecord | null): Comparison | null {
  if (!previousBest) return null;
  const isRecord = points > previousBest.points;
  return { text: `${isRecord ? 'was' : 'best is'} ${group(previousBest.points)}`, isRecord };
}
