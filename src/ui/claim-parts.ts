/** Pieces both damage claims are made of. */
import { honourSeal } from './emblems.ts';
import { h, svg } from './dom.ts';
import type { Grade } from './grade.ts';

/** What one mode has to say. The page around it is the same for both. */
export interface ClaimText {
  /** In giant letters behind the wreck. */
  headline: string;
  /** Where it happened, starting in lower case. */
  where: readonly (Node | string)[];
  grade: Grade;
  /** The adjuster's advice. */
  note: string;
  facts: readonly HTMLElement[];
  /** The first panel of the strip, if it isn't a photograph. */
  sketch?: HTMLElement;
}

export const newBest = (): HTMLElement => h('small', { class: 'pen-note' }, 'New best');

/** One line of figures. `note` is what it is compared with, or a new best. */
export const fact = (label: string, value: string | Node, note?: string | Node): HTMLElement =>
  h('div', {}, h('dt', {}, label), h('dd', {}, h('b', {}, value), ...(note ? [typeof note === 'string' ? h('small', {}, note) : note] : [])));

/** A loop of pen around the figure that matters. */
export const penRing = (): SVGSVGElement =>
  svg(
    'svg',
    { viewBox: '0 0 100 40', preserveAspectRatio: 'none', class: 'pen-ring', 'aria-hidden': 'true' },
    svg('path', {
      d: 'M16 9C34 1 78 0 92 12s2 25-32 26S2 34 4 20 30 3 62 4',
      pathLength: 1,
      class: 'pen',
      style: '--order:52',
      'vector-effect': 'non-scaling-stroke',
    }),
  );

/** A gold seal for the best results, an ink stamp for the rest. */
export function mark({ tone, stamp }: Grade): HTMLElement {
  // A word joiner after each hyphen keeps "No-claims" in one piece.
  const words = stamp.replaceAll('-', '-\u2060');
  return tone === 'honour' ? h('div', { class: 'seal' }, honourSeal(), h('span', {}, words)) : h('div', { class: `stamp stamp-${tone}` }, words);
}
