import type { StageChoice } from '../shared/contract.ts';
import { leaderText } from './board-words.ts';
import { button, choices, words } from './buttons.ts';
import { crashRules } from './crash-words.ts';
import { h, LiveText } from './dom.ts';
import { skySign } from './emblems.ts';
import { picture, poster } from './pictures.ts';
import { boardAt, JUMPS, PLACES, RUNS, TESTS } from './places.ts';
import type { Place } from './places.ts';
import { targetStrip } from './stage-art.ts';
import { standings } from './ten-best.ts';

export interface StageBoard {
  readonly root: HTMLElement;
  open(choice: StageChoice): void;
  close(): void;
}

interface Poster {
  readonly root: HTMLButtonElement;
  update(choice: StageChoice): void;
}

type Page = 'runs' | 'jumps' | 'tests';

/** A way down hangs over its words. A jump is upright, and stands beside them. */
function createPoster(place: Place, onPick: () => void): Poster {
  const { id, name, facts, brief, sky, jump } = place;
  const best = h('em', { hidden: true });
  const leader = h('em', { class: 'poster-leader', hidden: true });
  const ten = h('span', { class: 'poster-ten' });
  const strip = jump && targetStrip(id!, jump.count);
  const root = button(
    'poster',
    onPick,
    h(
      'span',
      { class: 'poster-picture', style: sky && `background: ${sky.color}` },
      // Behind the picture, for as long as there isn't one.
      ...(sky ? [skySign(sky.sign)] : []),
      picture(poster(id)),
      ...(sky ? [h('span', { class: 'poster-sky' }, skySign(sky.sign))] : []),
      best,
      leader,
    ),
    h(
      'span',
      { class: 'poster-text' },
      h('strong', {}, name),
      h('small', {}, facts),
      h('span', {}, brief),
      ...(jump ? [h('span', { class: 'poster-speed' }, 'Minimum ', h('b', {}, String(jump.minimumKmh)), '\u00a0km/h'), strip!.root] : []),
    ),
    ten,
  );
  return {
    root,
    update(choice) {
      const record = place.best(choice);
      const entries = boardAt(choice, id);
      const leading = leaderText(entries);
      strip?.tick(record?.cleared ?? 0);
      leader.hidden = leading === null;
      // Upright pictures are too narrow for a long name and its points in one line.
      leader.replaceChildren(...(leading === null ? [] : [h('span', {}, entries[0]!.name), leading.slice(entries[0]!.name.length)]));
      // Whoever leads is the one to beat. Until somebody does, it is one's own best.
      best.hidden = record === null || (leading !== null && !record.isSwept);
      best.textContent = record?.text ?? '';
      best.className = record?.isSwept ? 'poster-stamp' : 'poster-best';
      ten.replaceChildren(...(entries.length > 0 ? standings(entries) : [h('span', { class: 'nobody' }, 'No names yet. It could be anybody\u2019s.')]));
      root.setAttribute('aria-pressed', String(id === choice.selected));
    },
  };
}

/** From the last poster, Tab goes round to the first button and not out of the page. */
function keepInside(root: HTMLElement, event: KeyboardEvent): void {
  const stops = [...root.querySelectorAll('button')].filter((el) => el.tabIndex === 0 && !el.closest('[hidden]'));
  const [from, to] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]];
  if (document.activeElement !== from) return;
  event.preventDefault();
  to!.focus();
}

/** Arrows go to the next poster along, or to the nearest one in the other row. */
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
  if (other.length === 0) return;
  other.reduce((a, b) => (Math.abs(middle(b) - middle(at)) < Math.abs(middle(a) - middle(at)) ? b : a)).focus();
}

/** Up to three hang in one row. More than that take two, the longer one below. */
function inRows(all: readonly Place[]): (readonly Place[])[] {
  if (all.length < 4) return [all];
  const above = Math.floor(all.length / 2);
  return [all.slice(0, above), all.slice(above)];
}

/** A wall of posters, over the whole garage: one for the ways down, one for the jumps, one for the crash tests. Picking a place puts it away. */
export function createStageBoard(onPick: (id: string | null) => void, onClose: () => void): StageBoard {
  const posters = new Map(PLACES.map((place) => [place.id, createPoster(place, () => onPick(place.id))]));
  const wall = (label: string, className: Page, places: readonly Place[]): HTMLElement =>
    h(
      'div',
      { class: `wall ${className}`, role: 'group', 'aria-label': label },
      ...inRows(places).map((row) => h('div', { class: 'posters' }, ...row.map(({ id }) => posters.get(id)!.root))),
    );
  const walls: Readonly<Record<Page, HTMLElement>> = { runs: wall('Downhill', 'runs', RUNS), jumps: wall('Jumps', 'jumps', JUMPS), tests: wall('Crash tests', 'tests', TESTS) };
  walls.tests.append(h('ol', { class: 'rules' }, ...crashRules('Space').map(([what, how]) => h('li', {}, h('b', {}, what), how))));
  let page: Page = 'runs';
  const swept = new LiveText();
  const tabs = words<Page>('tab', [{ id: 'runs', label: 'Downhill' }, { id: 'jumps', label: 'Jumps' }, { id: 'tests', label: 'Crash tests' }]);
  tabs[1]!.el.append(h('small', {}, swept.node));
  const turnTo = (next: Page): void => {
    page = next;
    pages.mark(page);
    for (const [name, el] of Object.entries(walls)) el.hidden = name !== page;
  };
  const pages = choices(h('div', { class: 'tabs' }, ...tabs.map(({ el }) => el)), 'Kind of place', tabs, turnTo);
  const names = button('board-names', () => showNames(!isNaming), 'The ten best');
  let isNaming = false;
  /** Turns every poster round: on the back is who did best there. */
  const showNames = (isOn: boolean): void => {
    isNaming = isOn;
    names.setAttribute('aria-pressed', String(isOn));
    root.classList.toggle('is-naming', isOn);
  };
  const root = h(
    'section',
    { class: 'board', 'aria-label': 'Where to', hidden: true },
    h('header', {}, h('h2', {}, 'Where should we look for you?'), pages.root, names, button('board-back', onClose, 'Back to the car', h('kbd', {}, 'Esc'))),
    ...Object.values(walls),
  );
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') keepInside(root, event);
    if (event.key.startsWith('Arrow') && walls[page].contains(document.activeElement)) {
      event.preventDefault();
      walk([...walls[page].querySelectorAll<HTMLElement>('.poster')], event.key);
    }
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  });
  return {
    root,
    open(choice) {
      for (const card of posters.values()) card.update(choice);
      showNames(false);
      swept.set(`${JUMPS.filter((jump) => jump.best(choice)?.isSwept).length} of ${JUMPS.length} cleared`);
      const isAmong = (places: readonly Place[]): boolean => places.some(({ id }) => id === choice.selected);
      turnTo(isAmong(JUMPS) ? 'jumps' : isAmong(TESTS) ? 'tests' : 'runs');
      root.hidden = false;
      posters.get(choice.selected)?.root.focus({ preventScroll: true });
    },
    close() {
      root.hidden = true;
    },
  };
}
