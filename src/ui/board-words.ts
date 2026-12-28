/** The score and the board of a place in words, the same on a phone and on a computer. */
import { BOARD_SIZE } from '../core/leaderboard.ts';
import type { BoardEntry } from '../core/leaderboard.ts';
import type { ScoreEntry, ScoreReport } from '../core/score.ts';
import { group } from './format.ts';

export const WHO = 'Who was driving?';
export const NOT_KEPT = 'This browser forgets names when the page is closed.';

/** Where a run gets in. Null: it doesn't. */
export function placeText(rank: number | null, placeName: string): string {
  if (rank === null) return `The ten best at ${placeName}`;
  return rank === 1 ? `Best ever at ${placeName}` : `No. ${rank} at ${placeName}`;
}

/** How far off the board a run was. Empty while there is room for anybody. */
export function shortText(entries: readonly BoardEntry[], points: number): string {
  const last = entries[BOARD_SIZE - 1];
  // Points come in tens, and the same number isn't enough: whoever was there first keeps the place.
  return last && points > 0 && points <= last.points ? `${group(last.points + 10 - points)} short of the ten best` : '';
}

/** Not everything that is remembered is a noun: "Drove away", "Not a scratch". */
export const rememberedText = (name: string): string => `Remembered for: ${name}`;

/** Who has to be beaten, or null for nobody. */
export const leaderText = ([first]: readonly BoardEntry[]): string | null => (first ? `${first.name} leads, ${group(first.points)}` : null);

/** What brought in the most. If there is room for everything, in the order it happened. */
export const bestLines = ({ lines }: ScoreReport, count: number, isInOrder = false): ScoreEntry[] =>
  isInOrder && lines.length <= count ? [...lines] : lines.toSorted((a, b) => b.points - a.points).slice(0, count);

/** Somebody's place on the board with whoever is just above and below. */
export function neighbours(entries: readonly BoardEntry[], rank: number, count = 3): { rank: number; entry: BoardEntry }[] {
  const from = Math.max(0, Math.min(rank - 2, entries.length - count));
  return entries.slice(from, from + count).map((entry, i) => ({ rank: from + i + 1, entry }));
}
