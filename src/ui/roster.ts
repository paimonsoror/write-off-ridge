import type { VehicleModelId } from '../shared/contract.ts';
import { LINEUP, specOf } from '../shared/vehicle-catalog.ts';
import type { VehicleGroupId } from '../shared/vehicle-catalog.ts';
import { choices } from './comic.ts';
import { h } from './dom.ts';
import { letterColor, picture, portrait, shortName } from './pictures.ts';

export interface Roster {
  readonly root: HTMLElement;
  set(id: VehicleModelId): void;
}

const GROUPS: Readonly<Record<VehicleGroupId, string>> = { cars: 'Cars', heavies: 'Heavies', rides: 'Rides' };

/**
 * The whole fleet along the top of the page, in groups. The group of the one that is picked stands
 * wide with names underneath; the others wait beside it as slices, one click or arrow key away.
 */
export function createRoster(onPick: (id: VehicleModelId) => void): Roster {
  const seats = LINEUP.map((id) => ({
    id,
    el: h('button', { type: 'button', class: 'seat', title: specOf(id).name, 'aria-label': `${specOf(id).name}, ${specOf(id).style}`, style: `--letters:${letterColor(id)}` }, picture(portrait(id)), h('span', {}, shortName(id))),
  }));
  const groups = [...new Set(LINEUP.map((id) => specOf(id).group))].map((group) => {
    const members = seats.filter(({ id }) => specOf(id).group === group);
    return { group, root: h('div', { class: 'seats', style: `--count:${members.length}` }, ...members.map(({ el }) => el), h('b', { 'aria-hidden': 'true' }, GROUPS[group])) };
  });
  const row = choices(h('nav', { class: 'roster' }, ...groups.map(({ root }) => root)), 'Vehicle', seats, onPick);
  return {
    root: row.root,
    set(id) {
      row.mark(id);
      for (const { group, root } of groups) root.classList.toggle('is-open', group === specOf(id).group);
    },
  };
}
