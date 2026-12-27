import type { ScoreEntry } from '../core/score.ts';

export type BillRow = Pick<ScoreEntry, 'kind' | 'what' | 'why' | 'points'>;

/** What several of a kind are called together: all of them, or those that are left after the big ones. */
const TOGETHER: Readonly<Record<Exclude<ScoreEntry['kind'], 'chain'>, { all(n: number): string; rest(n: number): string }>> = {
  drive: { all: () => 'Getting there', rest: (n) => `${n} more things` },
  trick: { all: (n) => `${n} tricks`, rest: (n) => `${n} more tricks` },
  accident: { all: (n) => `${n} mishaps`, rest: (n) => `${n} smaller mishaps` },
};

const sum = (lines: readonly ScoreEntry[]): number => lines.reduce((total, { points }) => total + points, 0);

/** The biggest ones by themselves, in the order they happened, and one row for all the others. */
function fold(lines: readonly ScoreEntry[], room: number, kind: keyof typeof TOGETHER): BillRow[] {
  if (lines.length <= room) return [...lines];
  const big = new Set(lines.toSorted((a, b) => b.points - a.points).slice(0, room - 1));
  const rest = lines.filter((line) => !big.has(line));
  const { all, rest: others } = TOGETHER[kind];
  return [...lines.filter((line) => big.has(line)), { kind, what: big.size > 0 ? others(rest.length) : all(rest.length), why: '', points: sum(rest) }];
}

/** Every disaster in one row: what the best of them was, and what they came to. */
function foldChains(chains: readonly ScoreEntry[]): BillRow[] {
  const best = chains.toSorted((a, b) => b.points - a.points)[0];
  if (!best) return [];
  const more = chains.length - 1;
  return [{ ...best, what: more ? `${best.what}, and ${more} more` : best.what, points: sum(chains) }];
}

/**
 * The lines of a score on at most `most` rows, four or more. They always come to the same total. Whatever
 * went wrong has the most to say, so it gets the room first.
 */
export function billRows(lines: readonly ScoreEntry[], most: number): BillRow[] {
  const of = (kind: ScoreEntry['kind']): ScoreEntry[] => lines.filter((line) => line.kind === kind);
  const [drive, tricks, accidents] = [of('drive'), of('trick'), of('accident')];
  const chains = foldChains(of('chain'));
  let room = most - chains.length;
  const forAccidents = Math.min(accidents.length, Math.max(1, room - Math.min(2, drive.length) - Math.min(1, tricks.length)));
  room -= forAccidents;
  const forTricks = Math.min(tricks.length, Math.max(1, room - Math.min(3, drive.length)));
  return [...fold(drive, room - forTricks, 'drive'), ...fold(tricks, forTricks, 'trick'), ...fold(accidents, forAccidents, 'accident'), ...chains];
}
