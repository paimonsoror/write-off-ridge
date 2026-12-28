import type { CrashProgress } from '../shared/contract.ts';

/** A crash test for somebody who has never seen one. `airbag`: what sets it off here. */
export const crashRules = (airbag: string): readonly (readonly [what: string, how: string])[] => [
  ['Steer', 'Through the pink forms. The gas is not your department.'],
  ['Crash', 'Every form you got makes it count once more.'],
  ['Airbag', `${airbag} once it slows down, and off you go again.`],
];

/** What to do now, in as few words as it takes. */
export function crashRemark({ phase, times, forms, formCount, hasAirbag }: CrashProgress): string {
  if (phase === 'drive') return forms === formCount ? 'Every form. Now crash.' : 'Steer through the pink forms';
  if (phase === 'over') return 'That will do';
  return hasAirbag ? 'Slowing down? Airbag!' : times > 1 ? `All of this counts ${times} times` : 'All of this counts';
}
