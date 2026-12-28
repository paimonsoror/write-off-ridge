/** Screens that hide the game: on the way somewhere, held upright, and when it can't go on. */
import { h, svg } from '../ui/dom.ts';
import { picture, poster } from '../ui/pictures.ts';
import { findPlace } from '../ui/places.ts';
import { LINEUP } from '../shared/vehicle-catalog.ts';
import type { Trouble } from '../trouble.ts';
import { createBar } from './bar.ts';
import type { Bar } from './bar.ts';
import { tap } from './controls.ts';

/** Two frames: enough for whatever was just put up to be on the screen. */
export const breath = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

/**
 * Between two places: where it goes, and one line about it. `placeId` undefined is the yard. The bar only shows once
 * there is something to wait for.
 */
export function createTrip(placeId: string | null | undefined): Bar {
  const bar = createBar('');
  bar.root.classList.add('is-early');
  const progress: Bar['progress'] = (fraction, label) => {
    bar.root.classList.remove('is-early');
    bar.progress(fraction, label);
  };
  if (placeId === undefined) return { ...bar, progress, root: h('section', { class: 'cover' }, h('h1', {}, 'The Garage'), h('p', {}, `${LINEUP.length} machines. All of them ran when parked.`), bar.root) };
  const { name, brief } = findPlace(placeId);
  const image = picture(poster(placeId));
  image.loading = 'eager';
  return { ...bar, progress, root: h('section', { class: 'cover trip' }, image, h('h1', {}, name), h('p', {}, brief), bar.root) };
}

/** For a phone held upright. A jump doesn't fit through a letterbox. */
export function createTurnMe(): HTMLElement {
  const phone = svg(
    'svg',
    { viewBox: '0 0 180 180', 'aria-hidden': 'true' },
    svg('rect', { x: 52, y: 14, width: 76, height: 152, rx: 12, fill: '#0a3d30' }),
    svg('rect', { x: 59, y: 26, width: 62, height: 124, rx: 3, fill: '#fffaf0' }),
    svg('path', { d: 'M72 118h36l-5-15H80l-8 6z', fill: '#b3122a' }),
    svg('circle', { cx: 80, cy: 120, r: 6, fill: '#051a16' }),
    svg('circle', { cx: 101, cy: 120, r: 6, fill: '#051a16' }),
  );
  return h('section', { class: 'cover turn-me', role: 'status', hidden: true }, phone, h('h1', {}, 'Other way up'), h('p', { class: 'pen' }, 'The road is wide and the phone is not. Turn it sideways, like the last car.'));
}

export function createTroubleScreen({ title, message, advice }: Trouble): HTMLElement {
  return h('section', { class: 'cover trouble', role: 'alert' }, h('h1', {}, title), h('p', {}, message), h('p', {}, advice), tap('loud', () => location.reload(), 'Try again'));
}
