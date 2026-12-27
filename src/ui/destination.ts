import type { StageChoice } from '../shared/contract.ts';
import { leaderText } from './board-words.ts';
import { button } from './buttons.ts';
import { h, LiveText } from './dom.ts';
import { picture, poster } from './pictures.ts';
import { boardAt, findPlace, PLACES } from './places.ts';

export interface Destination {
  readonly root: HTMLButtonElement;
  show(choice: StageChoice): void;
}

/** Where the car is about to go. The whole card opens the wall of posters. */
export function createDestination(onChange: () => void): Destination {
  const image = picture('');
  const name = new LiveText();
  const print = new LiveText();
  const root = button(
    'destination',
    onChange,
    image,
    h('span', {}, h('small', {}, print.node), h('strong', {}, name.node)),
    h('span', { class: 'destination-change' }, 'Change'),
  );
  return {
    root,
    show(choice) {
      const place = findPlace(choice.selected);
      name.set(place.name);
      print.set(leaderText(boardAt(choice, place.id)) ?? `Next stop, one of ${PLACES.length}`);
      root.setAttribute('aria-label', `Where to: ${place.name}. Change`);
      image.style.background = place.sky?.color ?? '';
      const src = poster(place.id);
      if (image.getAttribute('src') !== src) image.src = src;
    },
  };
}
