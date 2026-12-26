import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { honourSeal } from './car-art.ts';
import { h } from './dom.ts';
import type { Grade } from './grade.ts';

export const newBest = () => h('span', { class: 'pen-note' }, 'New best');

export const claimHead = ({ name, style }: Pick<VehicleSpec, 'name' | 'style'>, place?: string) =>
  h('header', { class: 'claim-head' }, h('h1', {}, 'Damage claim'), h('p', {}, h('b', {}, name), place ? ` at ${place}` : ` ${style}`));

/** A gold seal for the best results, an ink stamp for the rest. */
export const mark = ({ tone, stamp }: Grade) =>
  tone === 'honour'
    ? h('div', { class: 'seal' }, honourSeal(), h('span', {}, stamp))
    : h('div', { class: `stamp stamp-${tone}` }, stamp);
