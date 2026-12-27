import type { StageChoice } from '../shared/contract.ts';
import { button } from './comic.ts';
import { h, LiveText } from './dom.ts';
import { picture, poster } from './pictures.ts';
import { JUMPS, PLACES } from './places.ts';
import type { Place } from './places.ts';
import { targetStrip } from './stage-art.ts';

export interface StageBoard {
  readonly root: HTMLElement;
  open(choice: StageChoice): void;
  close(): void;
}

interface Poster {
  readonly root: HTMLButtonElement;
  update(choice: StageChoice): void;
}

function createPoster(place: Place, onPick: () => void): Poster {
  const facts = new LiveText();
  const best = h('em', { hidden: true });
  const { jump } = place;
  const strip = jump && targetStrip(place.id!, jump.count);
  const root = button(
    'poster',
    onPick,
    h('span', { class: 'poster-name' }, h('strong', {}, place.name), h('span', {}, facts.node)),
    ...(strip ? [strip.root] : []),
    h('span', { class: 'poster-picture' }, picture(poster(place.id)), h('span', { class: 'poster-brief' }, place.brief)),
    best,
    ...(jump ? [h('span', { class: 'poster-speed' }, 'Minimum ', h('b', {}, String(jump.minimumKmh)), ' km/h')] : []),
  );
  return {
    root,
    update(choice) {
      facts.set(place.facts(choice));
      const record = place.best(choice);
      strip?.tick(record?.cleared ?? 0);
      best.hidden = record === null;
      best.textContent = record?.text ?? '';
      best.className = record?.isSwept ? 'poster-stamp' : 'poster-best';
      root.setAttribute('aria-pressed', String(place.id === choice.selected));
    },
  };
}

/** From the last poster, Tab goes round to the first button and not out of the page. */
function keepInside(root: HTMLElement, event: KeyboardEvent): void {
  const stops = [...root.querySelectorAll('button')];
  const [from, to] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]];
  if (document.activeElement !== from) return;
  event.preventDefault();
  to!.focus();
}

/** A wall of travel posters, over the whole garage. Picking one puts it away. */
export function createStageBoard(onPick: (id: string | null) => void, onClose: () => void): StageBoard {
  const posters = new Map(PLACES.map((place) => [place.id, createPoster(place, () => onPick(place.id))]));
  const swept = new LiveText();
  // Always two rows, so posters stay upright however many there are. The question gets what is left over.
  const columns = Math.ceil((posters.size + 1) / 2);
  const spare = columns * 2 - posters.size;
  const root = h(
    'section',
    { class: 'board', 'aria-label': 'Where to', style: `--columns:${columns};--spare:${spare}`, hidden: true },
    h('header', {}, h('h2', {}, 'Where should we look for you?'), h('p', {}, swept.node), button('board-back', onClose, 'Back to the car', h('kbd', {}, 'Esc'))),
    ...[...posters.values()].map((card) => card.root),
  );
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') keepInside(root, event);
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  });
  return {
    root,
    open(choice) {
      for (const card of posters.values()) card.update(choice);
      swept.set(`${JUMPS.filter((jump) => jump.best(choice)?.isSwept).length} of ${JUMPS.length} jumps cleared`);
      root.hidden = false;
      posters.get(choice.selected)?.root.focus({ preventScroll: true });
    },
    close() {
      root.hidden = true;
    },
  };
}
