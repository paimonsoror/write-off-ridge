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

/** "Kestrel 1600" is a Kestrel to its friends. "Ladder 13" is still Ladder 13. */
export const shortName = (id: VehicleModelId): string => specOf(id).name.replace(/ (?!\d\d?$)\S*\d\S*$/, '');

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
