import type { StageChoice } from '../shared/contract.ts';
import { button, choices } from './comic.ts';
import { h, LiveText } from './dom.ts';
import { picture, poster } from './pictures.ts';
import { findPlace, JUMPS } from './places.ts';
import type { Place } from './places.ts';

export interface Tickets {
  readonly root: HTMLElement;
  /** The button that opens the wall of posters. */
  readonly browse: HTMLButtonElement;
  show(choice: StageChoice): void;
}

interface Ticket {
  readonly el: HTMLElement;
  show(place: Place): void;
}

function createTicket(kind: Place['kind']): Ticket {
  const image = picture('');
  const name = new LiveText();
  const gist = new LiveText();
  return {
    el: h('button', { type: 'button', class: `ticket is-${kind}` }, image, h('span', {}, h('strong', {}, name.node), h('small', {}, gist.node))),
    show(place) {
      name.set(place.name);
      gist.set(place.gist);
      const src = poster(place.id);
      if (image.getAttribute('src') !== src) image.src = src;
    },
  };
}

/** The two ways to play, side by side: the last run and the last jump that were looked at. */
export function createTickets(onGo: (id: string | null) => void, onBrowse: () => void): Tickets {
  const tickets = { run: createTicket('run'), jump: createTicket('jump') };
  const last: Record<Place['kind'], Place> = { run: findPlace(null), jump: JUMPS[0]! };
  const items = (['run', 'jump'] as const).map((id) => ({ id, el: tickets[id].el }));
  const pair = choices(h('div', { class: 'tickets' }, tickets.run.el, tickets.jump.el), 'Where to', items, (kind) => onGo(last[kind].id));
  const browse = button('browse', onBrowse, `All ${JUMPS.length} jumps`);
  return {
    root: h('div', { class: 'where-to' }, pair.root, browse),
    browse,
    show({ selected }) {
      const place = findPlace(selected);
      last[place.kind] = place;
      tickets.run.show(last.run);
      tickets.jump.show(last.jump);
      pair.mark(place.kind);
    },
  };
}
