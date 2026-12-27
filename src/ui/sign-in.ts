import { BOARD_SIZE, NAME_LONGEST } from '../core/leaderboard.ts';
import type { BoardOffer } from '../core/leaderboard.ts';
import { NOT_KEPT, placeText, shortText, WHO } from './board-words.ts';
import { button } from './buttons.ts';
import { h } from './dom.ts';
import { emptyLines, standing, standings } from './ten-best.ts';

export interface SignIn {
  readonly root: HTMLElement;
  show(offer: BoardOffer, points: number, placeName: string): void;
}

/** Names to click: the ones used last and a silly one, or a few silly ones when nobody has signed yet. */
const RECENT = 5;
const SILLY_AT_FIRST = 3;

function edit(input: HTMLInputElement): void {
  input.focus();
  input.select();
}

function suggestions(offer: BoardOffer, count: number): string[] {
  const names = new Set<string>();
  // They are drawn at random, so the same one may come up twice.
  for (let i = 0; i < 20 && names.size < count; i++) names.add(offer.suggest());
  return [...names];
}

/**
 * The ten best where this run was, with a line kept free for it. One click on a name signs. Nothing in here
 * takes the keyboard unasked: Enter and R are for another go.
 */
export function createSignIn(onDone: () => void): SignIn {
  const root = h('section', { class: 'sign-in', 'aria-label': 'The ten best' });

  function show(offer: BoardOffer, points: number, placeName: string): void {
    const { rank } = offer;
    /** Null: not signed yet. */
    let signed: number | null = null;

    const sign = (name: string): boolean => {
      const got = offer.enter(name);
      if (got === null) return false;
      signed = got;
      draw();
      onDone();
      return true;
    };

    const title = (): HTMLElement => h('h2', { role: 'status' }, placeText(signed ?? rank, placeName));

    /** Signed already, or not good enough for it. */
    const finished = (): HTMLElement[] => {
      const { entries } = offer;
      const short = rank === null ? shortText(entries, points) : '';
      const lines = [...standings(entries), ...emptyLines(entries.length)];
      if (signed !== null) {
        const mine = lines[signed - 1]!;
        mine.classList.add('is-mine');
        const undo = button('wrong-name', () => {
          const name = offer.undo();
          signed = null;
          draw(name ?? '');
        }, 'Wrong name?');
        mine.querySelector('small')!.replaceWith(undo);
      }
      return [...(short ? [h('p', {}, short)] : []), h('div', { class: 'ten' }, ...lines)];
    };

    /** `start`: a name to put right. */
    const unsigned = (at: number, start: string): HTMLElement[] => {
      const { entries, names } = offer;
      const pick = (name: string, className = ''): HTMLElement => button(`name ${className}`, () => sign(name), name);
      const silly = suggestions(offer, names.length > 0 ? 1 : SILLY_AT_FIRST);
      const input = h('input', { type: 'text', maxlength: NAME_LONGEST, placeholder: 'or type it here', 'aria-label': WHO, autocomplete: 'off', spellcheck: 'false', value: start });
      const done = h('button', { type: 'submit' }, 'OK');
      const form = h('form', { class: 'signature' }, input, done);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!sign(input.value)) edit(input);
      });
      const settle = (): void => {
        done.hidden = input.value.trim() === '';
      };
      input.addEventListener('input', settle);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') onDone();
      });
      settle();
      const mine = standing(at, form, '', points);
      mine.classList.add('is-mine');
      const lines = [...standings(entries.slice(0, at - 1)), mine, ...standings(entries.slice(at - 1)).map((line, i) => {
        line.querySelector('i')!.textContent = String(at + i + 1);
        return line;
      })].slice(0, BOARD_SIZE);
      if (start) queueMicrotask(() => edit(input));
      return [
        h('div', { class: 'names', role: 'group', 'aria-label': WHO }, h('p', {}, WHO), ...names.slice(0, RECENT).map((name) => pick(name)), ...silly.map((name) => pick(name, 'is-silly'))),
        h('div', { class: 'ten' }, ...lines, ...emptyLines(lines.length)),
      ];
    };

    const draw = (start = ''): void => {
      root.replaceChildren(title(), ...(rank !== null && signed === null ? unsigned(rank, start) : finished()), ...(rank !== null && !offer.isKept ? [h('small', {}, NOT_KEPT)] : []));
    };
    draw();
  }

  return { root, show };
}
