/**
 * The drawings behind the menus. All of them are made from the game's own models by
 * `scripts/render-menu-art.mjs`, so a new vehicle, part or place only needs that script run again.
 */
import { MODS } from '../mods/index.ts';
import type { ModSlot, VehicleModelId } from '../shared/contract.ts';
import { LINEUP, specOf } from '../shared/vehicle-catalog.ts';
import { STAGES } from '../stages/plans.ts';
import { h } from './dom.ts';

const FOLDER = '/assets/menu';
export const portrait = (id: VehicleModelId): string => `${FOLDER}/vehicles/${id}.webp`;
/** Side on, nose to the right, ink on white, with nothing around it. */
export const plan = (id: VehicleModelId): string => `${FOLDER}/plans/${id}.webp`;
export const partPicture = (slot: ModSlot, id: string | null): string => `${FOLDER}/parts/${slot}-${id ?? 'factory'}.webp`;
export const poster = (placeId: string | null): string => `${FOLDER}/stages/${placeId ?? 'downhill'}.webp`;

/** Not fetched until it is on a page somebody looks at. */
export const picture = (src: string): HTMLImageElement => h('img', { src, alt: '', draggable: 'false', loading: 'lazy', decoding: 'async' });

/** "Kestrel 1600" is a Kestrel to its friends. */
export const shortName = (id: VehicleModelId): string => specOf(id).name.replace(/ \S*\d\S*$/, '');

/** For names in big letters. All light enough to carry ink, and none the colour of sky, sea or grass. */
const LETTERS = ['#ffc629', '#ff6a4d', '#ff9a3d', '#ff8fc0', '#c39bff'] as const;

function hueOf(rgb: number): { hue: number; isGrey: boolean } {
  const [r, g, b] = [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255] as [number, number, number];
  const top = Math.max(r, g, b);
  const range = top - Math.min(r, g, b);
  if (range < 40) return { hue: 0, isGrey: true };
  const sixth = top === r ? ((g - b) / range + 6) % 6 : top === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { hue: sixth * 60, isGrey: false };
}

/** A colour for a vehicle's name that is not the colour of its paint, and differs from its neighbours'. */
export function letterColor(id: VehicleModelId): string {
  const paint = hueOf(specOf(id).paint);
  const fits = LETTERS.filter((color) => {
    const apart = Math.abs(hueOf(parseInt(color.slice(1), 16)).hue - paint.hue);
    return paint.isGrey || Math.min(apart, 360 - apart) > 32;
  });
  return fits[LINEUP.indexOf(id) % fits.length]!;
}

/** Everything the garage shows, one at a time, once the title has all it needs. */
export function warmPictures(): void {
  const wanted = [
    ...LINEUP.map(portrait),
    ...new Set(MODS.map(({ slot }) => partPicture(slot, null))),
    ...MODS.map(({ slot, id }) => partPicture(slot, id)),
    ...[null, ...STAGES.map(({ id }) => id)].map(poster),
  ];
  const next = (): void => {
    const src = wanted.shift();
    if (!src) return;
    const image = new Image();
    image.fetchPriority = 'low';
    image.onload = image.onerror = next;
    image.src = src;
  };
  next();
}
