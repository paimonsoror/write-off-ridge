import { modsFor, SLOT_LABELS } from '../mods/index.ts';
import { MOD_SLOTS } from '../shared/contract.ts';
import type { ModSlot, VehicleConfig } from '../shared/contract.ts';
import { isRide, isRoller } from '../shared/vehicle-catalog.ts';
import { choices } from './buttons.ts';
import { h, LiveText } from './dom.ts';
import { partPicture, picture } from './pictures.ts';
import { refusalFor } from './refusals.ts';
import { NO_PARTS, rollerParts } from './roller-parts.ts';

export interface PartsWall {
  readonly root: HTMLElement;
  update(config: VehicleConfig): void;
}

export interface Part {
  id: string | null;
  name: string;
  gist: string;
}

interface Actions {
  onFit(slot: ModSlot, id: string | null): void;
  /** The part under the pointer or the keyboard. Null once left. */
  onPoint(slot: ModSlot | null, part?: Part): void;
}

/** Six places to fit something, and the parts for the one that is open. Rides get a letter instead, and rollers a list of who is what. */
export function createPartsWall({ onFit, onPoint }: Actions): PartsWall {
  let open: ModSlot = MOD_SLOTS[0]!;
  let fitted: VehicleConfig['mods'] = {};
  const slots = MOD_SLOTS.map((slot) => {
    const { label, none, gist } = SLOT_LABELS[slot];
    const parts: Part[] = [{ id: null, name: none, gist }, ...modsFor(slot)];
    const current = new LiveText();
    const el = h('button', { type: 'button', class: 'slot' }, h('span', {}, label), h('b', {}, current.node));
    const choice = parts.map((part) => {
      const button = h('button', { type: 'button', class: 'part' }, picture(partPicture(slot, part.id)), h('span', {}, part.name));
      for (const type of ['pointerenter', 'focus']) button.addEventListener(type, () => onPoint(slot, part));
      for (const type of ['pointerleave', 'blur']) button.addEventListener(type, () => onPoint(null));
      return { id: part.id, el: button };
    });
    const row = choices<string | null>(h('div', { class: 'parts' }, h('b', {}, label), ...choice.map((item) => item.el)), label, choice, (id) => onFit(slot, id));
    return { id: slot, el, row, parts, current };
  });
  const mark = (): void => {
    tabs.mark(open);
    for (const { id, el, row, parts, current } of slots) {
      const part = parts.find((other) => other.id === (fitted?.[id] ?? null)) ?? parts[0]!;
      current.set(part.name);
      el.classList.toggle('is-changed', part.id !== null);
      row.mark(part.id);
      row.root.hidden = id !== open;
    }
  };
  const tabs = choices(h('div', { class: 'slots' }, ...slots.map(({ el }) => el)), 'What to change', slots, (slot) => {
    open = slot;
    mark();
  });
  const wall = h('div', { role: 'group', 'aria-label': 'Mods' }, tabs.root, ...slots.map(({ row }) => row.root));

  const stamp = new LiveText();
  const reason = new LiveText();
  const refusal = h('div', { class: 'refusal' }, h('strong', {}, stamp.node), h('p', {}, reason.node));
  const complete = h('div', { class: 'complete' });
  return {
    root: h('div', { class: 'mods' }, wall, refusal, complete),
    update({ modelId, mods }) {
      refusal.hidden = !isRide(modelId);
      complete.hidden = !isRoller(modelId);
      wall.hidden = isRide(modelId) || isRoller(modelId);
      if (isRoller(modelId)) {
        complete.replaceChildren(
          h('dl', { class: 'slots' }, ...rollerParts(modelId).map(({ place, part }) => h('div', { class: 'slot' }, h('dt', {}, place), h('dd', {}, part)))),
          h('p', {}, NO_PARTS),
        );
        return;
      }
      if (isRide(modelId)) {
        const letter = refusalFor(modelId);
        stamp.set(letter.stamp);
        reason.set(letter.reason);
        return;
      }
      fitted = mods;
      mark();
    },
  };
}
