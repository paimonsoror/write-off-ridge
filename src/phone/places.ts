import type { StageChoice } from '../shared/contract.ts';
import { h } from '../ui/dom.ts';
import { picture, poster } from '../ui/pictures.ts';
import { JUMPS, RUNS } from '../ui/places.ts';
import { tap } from './controls.ts';

export interface Places {
  readonly root: HTMLElement;
  show(stages: StageChoice, placeId: string | null): void;
}

type Kind = 'jumps' | 'runs';
const KINDS: readonly { id: Kind; label: string }[] = [
  { id: 'jumps', label: 'Jumps, 20 seconds' },
  { id: 'runs', label: 'The long way down' },
];

/** Where to: big posters, one swipe. Jumps come first, because a phone comes out for a minute at a time. */
export function createPlaces(onPick: (placeId: string | null) => void, onBack: () => void): Places {
  const root = h('section', { class: 'places' });

  function draw(stages: StageChoice, placeId: string | null, kind: Kind): void {
    const tabs = KINDS.map(({ id, label }) => {
      const el = tap('', () => draw(stages, placeId, id), label);
      el.setAttribute('aria-pressed', String(id === kind));
      return el;
    });
    const posters = (kind === 'jumps' ? JUMPS : RUNS).map((place) => {
      const el = tap('poster', () => onPick(place.id), picture(poster(place.id)), h('span', {}, h('b', {}, place.name), h('small', {}, place.best(stages)?.text ?? place.facts)));
      if (place.id === placeId) el.setAttribute('aria-current', 'true');
      return el;
    });
    root.replaceChildren(h('header', {}, h('b', {}, 'Where to?'), ...tabs, tap('back', onBack, 'Back')), h('div', { class: 'posters' }, ...posters));
    root.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  return {
    root,
    show: (stages, placeId) => draw(stages, placeId, RUNS.some(({ id }) => id === placeId) ? 'runs' : 'jumps'),
  };
}
