import { button } from './buttons.ts';
import { h } from './dom.ts';

export interface DrivingKeys {
  readonly root: HTMLElement;
  /** The garage opens: the list is there on the very first visit of somebody with a keyboard, and otherwise away. */
  greet(): void;
  setNitrous(isFitted: boolean): void;
}

const SEEN = 'write-off-ridge:keys-seen';

function isFirstVisit(): boolean {
  try {
    const isFirst = localStorage.getItem(SEEN) === null;
    localStorage.setItem(SEEN, '1');
    return isFirst;
  } catch {
    // No storage, so nothing to remember it by.
    return false;
  }
}

/** Keys first, then what they do. */
const hint = (action: string, ...keys: string[]): HTMLElement => h('li', {}, h('span', {}, ...keys.map((key) => h('kbd', {}, key))), action);

/** A small button with the list of keys under it, for whoever needs them. */
export function createDrivingKeys(): DrivingKeys {
  const nitrous = hint('Nitrous', 'F');
  const list = h(
    'ul',
    { id: 'driving-keys' },
    hint('Drive', 'W', 'A', 'S', 'D'),
    hint('Handbrake, and tricks in the air', 'Space'),
    nitrous,
    hint('Camera', 'C'),
    hint('Pause', 'P'),
    hint('Restart', 'R'),
    hint('Mute', 'M'),
  );
  const setOpen = (isOpen: boolean): void => {
    list.hidden = !isOpen;
    toggle.setAttribute('aria-expanded', String(isOpen));
  };
  const toggle = button('keys-toggle', () => setOpen(Boolean(list.hidden)), 'Controls');
  toggle.setAttribute('aria-controls', list.id);
  setOpen(false);
  const root = h('div', { class: 'keys' }, toggle, list);
  // On the page, as nothing in particular has the focus when the list is there by itself.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && root.isConnected) setOpen(false);
  });
  return {
    root,
    greet: () => setOpen(!matchMedia('(pointer: coarse)').matches && isFirstVisit()),
    setNitrous(isFitted) {
      nitrous.hidden = !isFitted;
    },
  };
}
