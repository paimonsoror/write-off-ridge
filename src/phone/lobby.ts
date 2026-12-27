import type { VehicleConfig } from '../shared/contract.ts';
import { LINEUP } from '../shared/vehicle-catalog.ts';
import { h } from '../ui/dom.ts';
import { picture, portrait, shortName } from '../ui/pictures.ts';
import { findPlace } from '../ui/places.ts';
import { createBar } from './bar.ts';
import type { Bar } from './bar.ts';
import { choice, choices, tap } from './controls.ts';

const FIRST_WORDS = 'Collecting the paperwork';

export interface LobbyChoices {
  picks: readonly VehicleConfig[];
  placeId: string | null;
  /** The name of the game, if it is on the page already. */
  brand: Element | null;
  onGo(config: VehicleConfig): void;
  /** Straight to the yard. Only for whoever has been there. */
  onYard: (() => void) | null;
}

/** The first screen: pick what to write off while the rest loads. Only pictures, nothing that needs the game. */
export function createLobby({ picks, placeId, brand, onGo, onYard }: LobbyChoices): Bar {
  let picked = picks[0]!;
  const bar = createBar(FIRST_WORDS, ...(onYard ? [tap('quiet', onYard, 'Yard')] : []), tap('loud', () => onGo(picked), 'Launch'));
  const row = h('div', {});
  const draw = (): void => {
    row.replaceChildren(choices('Machine', ...picks.map((config) => choice(config === picked, () => {
      picked = config;
      draw();
    }, picture(portrait(config.modelId)), shortName(config.modelId)))));
  };
  draw();
  const root = h(
    'section',
    { class: 'cover lobby' },
    ...(brand ? [h('div', { class: 'brand', role: 'img', 'aria-label': 'Write-Off Ridge' }, brand)] : []),
    h('h1', {}, 'Which one won’t you miss?'),
    row,
    bar.root,
    h('p', { class: 'aside' }, `First stop: ${findPlace(placeId).name}. The other ${LINEUP.length - picks.length} machines wait in the Yard.`),
  );
  return { ...bar, root };
}

/** The phone took the picture away while the game was in the background. The place and the machine are still known. */
export function createWayBack(placeId: string | null | undefined, onGo: () => void): Bar {
  const bar = createBar(FIRST_WORDS, tap('loud', onGo, 'Carry on'));
  const where = placeId === undefined ? 'the Yard' : findPlace(placeId).name;
  const root = h('section', { class: 'cover' }, h('h1', {}, 'The picture fell off the wall'), h('p', {}, `Your phone needed the nail. Same machine, back to ${where}.`), bar.root);
  return { ...bar, root };
}
