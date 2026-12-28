import type { StageChoice } from '../shared/contract.ts';
import { leaderText, placeText } from '../ui/board-words.ts';
import { h } from '../ui/dom.ts';
import { crashRules } from '../ui/crash-words.ts';
import { picture, poster } from '../ui/pictures.ts';
import { JUMPS, RUNS, TESTS, boardAt } from '../ui/places.ts';
import type { Place } from '../ui/places.ts';
import { tenBest } from './board.ts';
import { tap } from './controls.ts';

export interface Places {
  readonly root: HTMLElement;
  show(stages: StageChoice, placeId: string | null): void;
}

type Kind = 'jumps' | 'tests' | 'runs';
const KINDS: readonly { id: Kind; label: string; places: readonly Place[] }[] = [
  { id: 'jumps', label: 'Jumps', places: JUMPS },
  { id: 'tests', label: 'Crash tests', places: TESTS },
  { id: 'runs', label: 'The long way down', places: RUNS },
];

/** With only one poster there is room to say what it is about. */
const rules = (): HTMLElement => h('ol', { class: 'rules' }, ...crashRules('Hit the red button').map(([what, how]) => h('li', {}, h('b', {}, what), how)));

/** Where to: big posters, one swipe. Jumps come first, because a phone comes out for a minute at a time. */
export function createPlaces(onPick: (placeId: string | null) => void, onBack: () => void): Places {
  const root = h('section', { class: 'places' });

  function draw(stages: StageChoice, placeId: string | null, kind: Kind, lookAt = placeId): void {
    const tabs = KINDS.map(({ id, label }) => {
      const el = tap('', () => draw(stages, placeId, id), label);
      el.setAttribute('aria-pressed', String(id === kind));
      return el;
    });
    const posters = KINDS.find(({ id }) => id === kind)!.places.map((place) => {
      const { id, name, facts } = place;
      const leader = leaderText(boardAt(stages, id));
      const pick = tap('pick', () => onPick(id), picture(poster(id)), h('span', {}, h('b', {}, name), h('small', {}, place.best(stages)?.text ?? facts)));
      if (id === placeId) pick.setAttribute('aria-current', 'true');
      const el = h('article', { class: 'poster' }, pick, leader ? tap('leader', () => drawBoard(stages, placeId, kind, place), leader, h('i', {}, '›')) : h('p', { class: 'leader' }, 'No names yet'));
      return { id, el };
    });
    root.replaceChildren(h('header', {}, h('b', {}, 'Where to?'), ...tabs, tap('back', onBack, 'Back')), h('div', { class: 'posters' }, ...posters.map(({ el }) => el), ...(kind === 'tests' ? [rules()] : [])));
    posters.find(({ id }) => id === lookAt)?.el.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  function drawBoard(stages: StageChoice, placeId: string | null, kind: Kind, { id, name }: Place): void {
    root.replaceChildren(
      h('header', {}, h('b', {}, placeText(null, name)), tap('back', () => draw(stages, placeId, kind, id), 'Back'), tap('there', () => onPick(id), 'Go there')),
      tenBest(boardAt(stages, id), null, true),
    );
  }

  return {
    root,
    show: (stages, placeId) => draw(stages, placeId, KINDS.find(({ places }) => places.some(({ id }) => id === placeId))?.id ?? 'jumps'),
  };
}
