import { h } from '../ui/dom.ts';
import { findPlace } from '../ui/places.ts';
import { createBar } from './bar.ts';
import type { Bar } from './bar.ts';
import { tap } from './controls.ts';

/** The phone took the picture away while the game was in the background. The place and the machine are still known. */
export function createWayBack(placeId: string | null | undefined, onGo: () => void): Bar {
  const bar = createBar('Collecting the paperwork', tap('loud', onGo, 'Carry on'));
  const where = placeId === undefined ? 'the garage' : findPlace(placeId).name;
  const root = h('section', { class: 'cover' }, h('h1', {}, 'The picture fell off the wall'), h('p', {}, `Your phone needed the nail. Same machine, back to ${where}.`), bar.root);
  return { ...bar, root };
}
