import type { StageChoice } from '../shared/contract.ts';
import { button } from './comic.ts';
import { h, LiveText } from './dom.ts';
import { skySign } from './emblems.ts';
import { picture, poster } from './pictures.ts';
import { JUMPS, PLACES, RUNS } from './places.ts';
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
  const { id, name, facts, brief, sky, jump } = place;
  const best = h('em', { hidden: true });
  const strip = jump && targetStrip(id!, jump.count);
  const root = button(
    'poster',
    onPick,
    h('span', { class: 'poster-text' }, h('strong', {}, name), h('small', {}, facts), ...(sky ? [h('span', { class: 'poster-brief' }, brief)] : [])),
    h(
      'span',
      { class: 'poster-picture', style: sky && `background: ${sky.color}` },
      // Behind the picture, for as long as there isn't one.
      ...(sky ? [skySign(sky.sign)] : []),
      picture(poster(id)),
      ...(sky ? [h('span', { class: 'poster-sky' }, skySign(sky.sign))] : []),
      ...(jump ? [h('span', { class: 'poster-speed' }, 'Minimum ', h('b', {}, String(jump.minimumKmh)), ' km/h'), h('span', { class: 'poster-brief' }, brief)] : []),
      best,
    ),
    ...(strip ? [strip.root] : []),
  );
  return {
    root,
    update(choice) {
      const record = place.best(choice);
      strip?.tick(record?.cleared ?? 0);
      best.hidden = record === null;
      best.textContent = record?.text ?? '';
      best.className = record?.isSwept ? 'poster-stamp' : 'poster-best';
      root.setAttribute('aria-pressed', String(id === choice.selected));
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

/** Arrows go to the nearest poster on that side. */
function walk(posters: readonly HTMLElement[], key: string): void {
  const at = document.activeElement as HTMLElement;
  const index = posters.indexOf(at);
  if (index < 0) return;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    posters.at((index + (key === 'ArrowLeft' ? -1 : 1)) % posters.length)!.focus();
    return;
  }
  const middle = (el: HTMLElement): number => el.getBoundingClientRect().left + el.offsetWidth / 2;
  const other = posters.filter((el) => el.parentElement !== at.parentElement);
  other.reduce((a, b) => (Math.abs(middle(b) - middle(at)) < Math.abs(middle(a) - middle(at)) ? b : a)).focus();
}

/** A wall of posters, over the whole garage: the ways down above, the jumps under them. Picking one puts it away. */
export function createStageBoard(onPick: (id: string | null) => void, onClose: () => void): StageBoard {
  const posters = new Map(PLACES.map((place) => [place.id, createPoster(place, () => onPick(place.id))]));
  const row = (places: readonly Place[], className: string): HTMLElement => h('div', { class: `posters ${className}` }, ...places.map(({ id }) => posters.get(id)!.root));
  const swept = new LiveText();
  const root = h(
    'section',
    { class: 'board', 'aria-label': 'Where to', hidden: true },
    h('header', {}, h('h2', {}, 'Where should we look for you?'), button('board-back', onClose, 'Back to the car', h('kbd', {}, 'Esc'))),
    h('h3', {}, 'Downhill'),
    // One or two posters across the page would be all sky, so the words go beside the picture.
    row(RUNS, RUNS.length < 3 ? 'runs is-wide' : 'runs'),
    h('h3', {}, 'Jumps, ', swept.node),
    row(JUMPS, 'jumps'),
  );
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') keepInside(root, event);
    if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      walk([...posters.values()].map((card) => card.root), event.key);
    }
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  });
  return {
    root,
    open(choice) {
      for (const card of posters.values()) card.update(choice);
      swept.set(`${JUMPS.filter((jump) => jump.best(choice)?.isSwept).length} of ${JUMPS.length} cleared`);
      root.hidden = false;
      posters.get(choice.selected)?.root.focus({ preventScroll: true });
    },
    close() {
      root.hidden = true;
    },
  };
}
