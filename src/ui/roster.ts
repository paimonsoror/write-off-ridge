import type { VehicleModelId } from '../shared/contract.ts';
import { LINEUP, specOf } from '../shared/vehicle-catalog.ts';
import type { VehicleGroupId } from '../shared/vehicle-catalog.ts';
import { choices } from './buttons.ts';
import { h } from './dom.ts';
import { picture, portrait, shortName } from './pictures.ts';

export interface Roster {
  readonly root: HTMLElement;
  set(id: VehicleModelId): void;
}

const GROUPS: Readonly<Record<VehicleGroupId, string>> = { cars: 'Cars', heavies: 'Heavies', rides: 'Rides', rollers: 'Rollers' };

/** The whole fleet in one line, in groups. Only the one that is picked says its name. */
export function createRoster(onPick: (id: VehicleModelId) => void): Roster {
  const seats = LINEUP.map((id) => {
    const { name, style } = specOf(id);
    return { id, el: h('button', { type: 'button', class: 'seat', title: name, 'aria-label': `${name}, ${style}` }, picture(portrait(id)), h('span', {}, shortName(id))) };
  });
  const groups = [...new Set(LINEUP.map((id) => specOf(id).group))].map((group) => {
    const members = seats.filter(({ id }) => specOf(id).group === group);
    return h('div', { class: 'seats' }, h('b', { 'aria-hidden': 'true' }, GROUPS[group]), ...members.map(({ el }) => el));
  });
  const row = choices(h('nav', { class: 'roster' }, ...groups), 'Vehicle', seats, onPick);
  return { root: row.root, set: (id) => row.mark(id) };
}
