import { NAME_LONGEST, cleanName } from '../core/leaderboard.ts';
import type { BoardOffer } from '../core/leaderboard.ts';
import { NOT_KEPT, WHO } from '../ui/board-words.ts';
import { h } from '../ui/dom.ts';
import { tap } from './controls.ts';
import { takeWholeScreen } from './whole-screen.ts';

/** Thumbs are still busy when a run ends, right where the names come up. */
const SETTLE_MS = 450;
/** Before anybody has a name here, there are a few silly ones to pick from. */
const SILLY_AT_FIRST = 3;

function sillyNames(board: BoardOffer, count: number): string[] {
  const found = new Set<string>();
  // Drawn at random, so the same one may come up twice.
  for (let i = 0; i < 20 && found.size < count; i++) found.add(board.suggest());
  return [...found];
}

/** Whose run it was: one tap on a name used before, or on a silly one. Typing is the last resort. */
export function createNames(board: BoardOffer, current: string | null, onName: (name: string) => void, onType: () => void): HTMLElement {
  const since = performance.now();
  const name = (className: string, text: string): HTMLButtonElement => {
    const el = tap(`quiet ${className}`, () => {
      if (performance.now() - since > SETTLE_MS) onName(text);
    }, text);
    if (text === current) el.setAttribute('aria-pressed', 'true');
    return el;
  };
  return h(
    'div',
    { class: 'names', role: 'group', 'aria-label': WHO },
    h('p', {}, WHO, ...(board.isKept ? [] : [h('small', {}, NOT_KEPT)])),
    h('div', {}, ...(board.names.length > 0 ? [h('div', { class: 'row' }, ...board.names.map((each) => name('', each)))] : []), ...sillyNames(board, board.names.length > 0 ? 1 : SILLY_AT_FIRST).map((each) => name('silly', each)), tap('quiet', onType, 'Somebody else')),
  );
}

/** One line at the very top, where no keyboard reaches. Append it, then `focus` it straight from the tap: only then a phone brings up its keys. */
export function createTyping(start: string, onName: (name: string) => void, onBack: () => void): { root: HTMLFormElement; focus(): void } {
  const wasWhole = document.fullscreenElement !== null;
  const input = h('input', {
    type: 'text', value: start, maxlength: NAME_LONGEST, 'aria-label': WHO, placeholder: WHO,
    autocomplete: 'off', autocapitalize: 'words', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
  });
  const root = h('form', { class: 'typing card' }, input, h('button', { type: 'submit', class: 'done' }, 'Done'), tap('', onBack, 'Back'));
  root.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = cleanName(input.value);
    if (!name) return input.focus();
    input.blur();
    // Some keyboards push the page out of the whole screen, and iPhones leave it scrolled.
    if (wasWhole) void takeWholeScreen();
    scrollTo(0, 0);
    onName(name);
  });
  return {
    root,
    focus() {
      input.focus();
      input.select();
    },
  };
}
