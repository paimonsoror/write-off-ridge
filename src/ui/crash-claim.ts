import type { RunSummary } from '../shared/contract.ts';
import { fact, newBest } from './claim-parts.ts';
import type { ClaimText } from './claim-parts.ts';
import { h } from './dom.ts';
import { group } from './format.ts';
import { crashHeadline, crashNote, gradeCrash } from './crash-grade.ts';

/** The claim for a few accidents in a row, all of them on purpose. */
export function crashClaim({ config, score }: RunSummary, { report, previousBest }: NonNullable<RunSummary['crash']>): ClaimText {
  const { spec, rounds, formCount } = report;
  const points = score?.points ?? 0;
  const [forms, things] = [rounds.reduce((n, { times }) => n + times - 1, 0), rounds.reduce((n, round) => n + round.things, 0)];
  const best = Math.max(0, ...rounds.map((round) => round.points));
  const isRecord = points > (previousBest?.points ?? 0);
  return {
    headline: crashHeadline(report),
    where: ['at ', h('b', {}, spec.name)],
    grade: gradeCrash(points),
    note: crashNote(report, config.modelId),
    facts: [
      fact('Best round', group(best)),
      fact('Forms', `${forms} of ${formCount * rounds.length}`),
      fact('Things hit', String(things)),
      fact('Best here', previousBest ? `${isRecord ? 'Was ' : ''}${group(previousBest.points)}` : 'First test', isRecord && points > 0 ? newBest() : undefined),
    ],
  };
}
