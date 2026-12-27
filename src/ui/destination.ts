import type { StageChoice } from '../shared/contract.ts';
import { button } from './buttons.ts';
import { h, LiveText } from './dom.ts';
import { picture, poster } from './pictures.ts';
import { findPlace, PLACES } from './places.ts';

export interface Destination {
  readonly root: HTMLButtonElement;
  show(choice: StageChoice): void;
}

/** Where the car is about to go. The whole card opens the wall of posters. */
export function createDestination(onChange: () => void): Destination {
  const image = picture('');
  const name = new LiveText();
  const root = button(
    'destination',
    onChange,
    image,
    h('span', {}, h('small', {}, `Next stop, one of ${PLACES.length}`), h('strong', {}, name.node)),
    h('span', { class: 'destination-change' }, 'Change'),
  );
  return {
    root,
    show({ selected }) {
      const place = findPlace(selected);
      name.set(place.name);
      root.setAttribute('aria-label', `Where to: ${place.name}. Change`);
      image.style.background = place.sky?.color ?? '';
      const src = poster(place.id);
      if (image.getAttribute('src') !== src) image.src = src;
    },
  };
}
