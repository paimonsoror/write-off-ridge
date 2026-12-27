import { BOARD_SIZE } from '../core/leaderboard.ts';
import type { BoardEntry } from '../core/leaderboard.ts';
import { h } from './dom.ts';
import { group } from './format.ts';

/** One line on a board. Names are typed by people: they only ever become text. */
export const standing = (rank: number, name: Node | string, remembered: string, points: number | null): HTMLElement =>
  h(
    'span',
    { class: 'standing' },
    h('i', {}, String(rank)),
    typeof name === 'string' ? h('span', { class: 'signature' }, name) : name,
    h('small', {}, remembered),
    h('b', {}, points === null ? '' : group(points)),
  );

/** Everybody on a board, best first. Spans, so that it can hang on a poster, which is a button. */
export const standings = (entries: readonly BoardEntry[]): HTMLElement[] => entries.map(({ name, remembered, points }, i) => standing(i + 1, name, remembered, points));

/** What is left of a board for others to sign. */
export const emptyLines = (from: number): HTMLElement[] => Array.from({ length: Math.max(0, BOARD_SIZE - from) }, (_, i) => standing(from + i + 1, '', '', null));
