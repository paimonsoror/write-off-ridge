import { BOARD_SIZE } from '../core/leaderboard.ts';
import type { BoardEntry } from '../core/leaderboard.ts';
import { h } from '../ui/dom.ts';
import { group } from '../ui/format.ts';
import { picture, portrait } from '../ui/pictures.ts';

interface Standing {
  rank: number;
  entry: BoardEntry;
}

/** One name on a board. Names are typed by people: they only ever become text. */
export const standing = ({ rank, entry }: Standing, isMine: boolean, ...more: (Node | string)[]): HTMLElement =>
  h('li', { class: isMine ? 'is-mine' : undefined }, h('i', {}, String(rank)), ...more, h('span', {}, entry.name), h('b', {}, group(entry.points)));

/** The ten best somewhere, and room for whoever is still to come. `mine` is a rank. */
export function tenBest(entries: readonly BoardEntry[], mine: number | null, hasPictures = false): HTMLElement {
  if (entries.length === 0) return h('p', { class: 'nobody' }, 'No names yet. It could be anybody’s.');
  return h(
    'ol',
    { class: hasPictures ? 'ten is-big' : 'ten' },
    ...entries.map((entry, i) => {
      const row = standing({ rank: i + 1, entry }, i + 1 === mine, ...(hasPictures ? [picture(portrait(entry.modelId))] : []));
      row.querySelector('span')!.append(h('small', {}, entry.remembered));
      return row;
    }),
    ...Array.from({ length: BOARD_SIZE - entries.length }, (_, i) => h('li', { class: 'is-free' }, h('i', {}, String(entries.length + i + 1)))),
  );
}
