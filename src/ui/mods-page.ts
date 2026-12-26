import { modsFor, SLOT_LABELS } from '../mods/index.ts';
import { MOD_SLOTS } from '../shared/contract.ts';
import type { ModLoadout, ModSlot } from '../shared/contract.ts';
import { BUILDS, matchBuild, withPart } from './builds.ts';
import { h, LiveText, releaseAfterClick } from './dom.ts';

export interface ModsPage {
  readonly root: HTMLElement;
  /** `canFit` is false for anything too small to bolt parts to. */
  update(mods: ModLoadout, canFit: boolean): void;
}

interface SlotRow {
  readonly root: HTMLElement;
  update(id: string | undefined): void;
}

function createSlot(slot: ModSlot, onPick: (id: string | null) => void): SlotRow {
  const { label, none, gist } = SLOT_LABELS[slot];
  const choices = [{ id: '', name: none, gist, blurb: undefined }, ...modsFor(slot)];
  const inputs = new Map<string, HTMLInputElement>();
  const note = new LiveText();
  let fitted = '';
  const describe = (id: string): void => note.set(choices.find((choice) => choice.id === id)!.gist);
  const options = choices.map(({ id, name, blurb }) => {
    const input = h('input', { type: 'radio', name: `mod-${slot}`, value: id, 'aria-describedby': `mod-${slot}-note` });
    inputs.set(id, input);
    input.addEventListener('change', () => onPick(id || null));
    const option = h('label', { title: blurb }, input, name);
    // Read what a part does before fitting it.
    option.addEventListener('pointerenter', () => describe(id));
    return option;
  });
  const row = h('div', { class: 'slot-options' }, ...options);
  row.addEventListener('pointerleave', () => describe(fitted));
  return {
    root: h('fieldset', { class: 'slot' }, h('legend', {}, label), h('p', { id: `mod-${slot}-note`, class: 'note' }, note.node), row),
    update(id = '') {
      fitted = id;
      inputs.get(id)!.checked = true;
      describe(id);
    },
  };
}

/** The sheet's second page: the modifications every insurer asks about. */
export function createModsPage(onChange: (mods: ModLoadout) => void): ModsPage {
  let mods: ModLoadout = {};
  const builds = BUILDS.map((build) => {
    const button = h('button', { type: 'button', class: 'tick', 'aria-pressed': 'false' }, h('i', { class: 'tick-box' }), build.label);
    button.addEventListener('click', (event) => {
      onChange(build.mods);
      releaseAfterClick(event);
    });
    return { build, button };
  });
  const slots = MOD_SLOTS.map((slot) => ({ slot, row: createSlot(slot, (id) => onChange(withPart(mods, slot, id))) }));
  const parts = h(
    'div',
    { class: 'mods-page' },
    h('div', { class: 'builds', role: 'group', 'aria-label': 'Complete builds' }, ...builds.map(({ button }) => button)),
    h('h2', {}, 'Modifications to declare', h('span', {}, 'Circle one per line')),
    ...slots.map(({ row }) => row.root),
  );
  const refusal = h('p', { class: 'mods-refusal', hidden: true }, 'Parts are for cars only. The insurer has seen what you did to those.');
  return {
    root: h('div', {}, parts, refusal),
    update(next, canFit) {
      parts.hidden = !canFit;
      refusal.hidden = canFit;
      mods = next;
      const match = matchBuild(mods);
      for (const { build, button } of builds) button.setAttribute('aria-pressed', String(build === match));
      for (const { slot, row } of slots) row.update(mods[slot]);
    },
  };
}
