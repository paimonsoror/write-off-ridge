import type { StageReport } from '../shared/contract.ts';
import type { Grade, Party } from './grade.ts';
import type { JumpEnding } from './stage-notes.ts';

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
  { noun, rider = 'the rider', isRolling, isThrown }: Jumper = { noun: 'car', isThrown: false },
): Grade {
  const left = stage.count - cleared;
  const missed = left === 1 ? `One ${stage.unit.one} short` : `${left} ${stage.unit.many} short`;
  const away = isRolling ? 'rolled away' : 'drove away';
  switch (ending) {
    case 'never':
      return { stamp: 'Stage fright', tone: 'fair', verdict: 'Nothing jumped, nothing owed.' };
    case 'swept':
      return {
        stamp: 'Clean sweep',
        tone: 'honour',
        verdict: total < 5 ? 'And there is hardly a mark on it.' : total < 50 ? `And it ${away} afterward.` : `And what was left of it ${away}.`,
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
      if (hasSurvived) return { stamp: 'At fault', tone: 'fair', verdict: `${missed}, but it ${away}.` };
      if (isThrown && !isWrecked) return { stamp: 'Personal injury', tone: 'bad', verdict: `${missed}, and ${rider} went on without the ${noun}.` };
      return isWrecked
        ? { stamp: 'Write-off', tone: 'bad', verdict: `${missed}, and that was the end of it.` }
        : { stamp: 'Tow required', tone: 'fair', verdict: `${missed}, and stuck there.` };
  }
}
