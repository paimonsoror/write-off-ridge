import type { RideModelId, VehicleModelId } from '../shared/contract.ts';
import { RIDE_CATALOG, RIDE_ORDER } from '../shared/ride-catalog.ts';
import { VEHICLE_CATALOG, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { carSilhouette } from './car-art.ts';
import { h, LiveText, releaseAfterClick } from './dom.ts';
import { rideSilhouette } from './ride-art.ts';

interface VehicleEntry<Id extends string> {
  id: Id;
  name: string;
  style: string;
  power: string;
  topSpeed: string;
  /** A line of character for the one that is picked. */
  about: string;
  draw(): SVGSVGElement;
}

export interface VehicleGroup<Id extends string> {
  label: string;
  vehicles: readonly VehicleEntry<Id>[];
}

type Figures = Pick<VehicleSpec, 'name' | 'style' | 'blurb' | 'enginePowerKw' | 'topSpeedKmh'>;

const entry = <Id extends string>(id: Id, spec: Figures, extra: string, draw: (id: Id) => SVGSVGElement): VehicleEntry<Id> => ({
  id,
  name: spec.name,
  style: spec.style,
  power: `${spec.enginePowerKw} kW`,
  topSpeed: `${spec.topSpeedKmh} km/h`,
  about: `${spec.blurb} ${extra}.`,
  draw: () => draw(id),
});

function driveLayout({ frontDriveShare }: VehicleSpec): string {
  if (frontDriveShare === 0) return 'Rear-wheel drive';
  return frontDriveShare === 1 ? 'Front-wheel drive' : 'All-wheel drive';
}

export const CARS: VehicleGroup<VehicleModelId> = {
  label: 'Cars',
  vehicles: VEHICLE_ORDER.map((id) => entry(id, VEHICLE_CATALOG[id], driveLayout(VEHICLE_CATALOG[id]), carSilhouette)),
};

/** Not in the garage yet: joins `CARS` there once `VehicleModelId` includes them. */
export const RIDES: VehicleGroup<RideModelId> = {
  label: 'Rides',
  vehicles: RIDE_ORDER.map((id) => entry(id, RIDE_CATALOG[id], `Rider: ${RIDE_CATALOG[id].rider.toLowerCase()}`, rideSilhouette)),
};

export interface VehiclePicker<Id extends string> {
  readonly root: HTMLElement;
  set(id: Id): void;
}

/** Cards in groups of six. With a single group there is nothing to switch between, so no tabs. */
export function createVehiclePicker<Id extends string>(groups: readonly VehicleGroup<Id>[], onPick: (id: Id) => void): VehiclePicker<Id> {
  const about = new LiveText();
  const cards = new Map<Id, HTMLButtonElement>();
  let picked: Id | null = null;

  const createCard = ({ id, name, style, power, topSpeed, draw }: VehicleEntry<Id>): HTMLButtonElement => {
    const card = h(
      'button',
      { type: 'button', class: 'car-card', 'aria-pressed': 'false' },
      draw(),
      h('strong', {}, name),
      h('span', { class: 'car-style' }, style),
      h('span', { class: 'car-stats' }, h('span', {}, power), h('span', {}, topSpeed)),
    );
    card.addEventListener('click', (event) => {
      onPick(id);
      releaseAfterClick(event);
    });
    cards.set(id, card);
    return card;
  };

  const pages = groups.map((group) => {
    const tab = h('button', { type: 'button', 'aria-pressed': 'false' }, group.label);
    // The longest names in a group decide the size of all of them.
    const isWordy = group.vehicles.some(({ name }) => name.length > 13);
    const page = h('div', { class: isWordy ? 'cars is-wordy' : 'cars', role: 'group', 'aria-label': group.label }, ...group.vehicles.map(createCard));
    tab.addEventListener('click', (event) => {
      open(group);
      releaseAfterClick(event);
    });
    return { group, tab, page };
  });
  const open = (group: VehicleGroup<Id>): void => {
    for (const { group: other, tab, page } of pages) {
      tab.setAttribute('aria-pressed', String(other === group));
      page.hidden = other !== group;
    }
  };
  open(groups[0]!);

  const tabs = h('div', { class: 'pages', role: 'group', 'aria-label': 'Kind of vehicle', hidden: groups.length < 2 }, ...pages.map(({ tab }) => tab));
  return {
    root: h('div', { class: 'picker' }, h('div', { class: 'picker-head' }, tabs, h('p', {}, about.node)), ...pages.map(({ page }) => page)),
    set(id) {
      if (id === picked) return;
      picked = id;
      for (const [other, card] of cards) card.setAttribute('aria-pressed', String(other === id));
      const group = groups.find(({ vehicles }) => vehicles.some((vehicle) => vehicle.id === id))!;
      about.set(group.vehicles.find((vehicle) => vehicle.id === id)!.about);
      open(group);
    },
  };
}
