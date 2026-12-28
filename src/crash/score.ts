import type { ScoreReport } from '../core/score.ts';
import type { ScoreEntry } from '../core/score-chain.ts';

/** For everything that was hit, once. */
export const THING_POINTS = 150;

export interface CrashRound {
  /** What the accidents came to, and everything that was hit. */
  accidents: number;
  things: number;
  times: number;
  /** Nobody thought of the airbag. */
  hasAirbagLeft: boolean;
  /** One times the other. */
  points: number;
  /** What will be remembered of it. */
  remembered: ScoreReport['remembered'];
}

/** What some accidents are called where having one is the point. */
const HERE: Readonly<Record<string, string>> = { nothing_to_see: 'Back on its wheels' };

const called = ({ id, name }: ScoreReport['remembered']): ScoreReport['remembered'] => ({ id, name: HERE[id] ?? name });

export function scoreRound({ points, remembered }: ScoreReport, { times, hit, hasAirbag }: { times: number; hit: ReadonlySet<number>; hasAirbag: boolean }): CrashRound {
  const things = hit.size, accidents = points + things * THING_POINTS;
  return { accidents, things, times, hasAirbagLeft: hasAirbag, points: accidents * times, remembered: points > 0 || things === 0 ? called(remembered) : { id: 'visitor', name: 'Just passing through' } };
}

const figure = (n: number): string => Math.round(n).toLocaleString('en-US');

/** All rounds as one score. It will be remembered for its best one. */
export function scoreSession(rounds: readonly CrashRound[]): ScoreReport {
  const lines = rounds.map(({ accidents, things, times, points, remembered }, i): ScoreEntry => ({
    kind: 'accident',
    id: `round_${i + 1}`,
    what: `Round ${i + 1}: ${points > 0 ? remembered.name : 'Nothing much'}`,
    points,
    why: `${figure(accidents)} for the accident and ${things} ${things === 1 ? 'thing' : 'things'} hit, times ${times}.`,
  }));
  const points = lines.reduce((sum, line) => sum + line.points, 0);
  const best = rounds.toSorted((a, b) => b.points - a.points)[0];
  return { points, lines, ways: { drive: 0, tricks: 0, disaster: points }, remembered: best?.points ? best.remembered : { id: 'nothing', name: 'Nothing much' } };
}
