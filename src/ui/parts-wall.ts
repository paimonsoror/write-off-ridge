import { modsFor, SLOT_LABELS } from '../mods/index.ts';
import { MOD_SLOTS } from '../shared/contract.ts';
import type { ModSlot, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { isRide } from '../shared/vehicle-catalog.ts';
import { choices } from './comic.ts';
import { h, LiveText } from './dom.ts';
import { partPicture, picture, portrait } from './pictures.ts';

export interface PartsWall {
  readonly root: HTMLElement;
  update(config: VehicleConfig): void;
}

interface Actions {
  onFit(slot: ModSlot, id: string | null): void;
  /** The slot being looked at, and the element that names it. Null once left. */
  onPoint(slot: ModSlot | null, from: HTMLElement | null): void;
  /** What the part under the pointer or the keyboard does. */
  onHint(name: string, gist: string): void;
}

/** Nobody fits parts to these, and the adjuster has views about anybody who asks. */
const REFUSALS: Partial<Record<VehicleModelId, readonly [stamp: string, reason: string]>> = {
  sport_bike: ['Declined', 'You asked for a picnic table. On a motorcycle. We framed the letter.'],
  dirt_bike: ['Declined', 'It already leaves the ground without help. That is the whole complaint.'],
  quad: ['Declined', 'There is a hay bale on the back. We consider it modified.'],
  moped: ['Declined', 'Nitrous, for a scooter. The waiter still had soup on the tray.'],
  kick_scooter: ['Not yours', 'It is rented. Please stop unscrewing it.'],
  tricycle: ['Absolutely not', 'That is my tricycle.'],
};
const REFUSAL = ['Declined', 'We looked at the photographs for some time. No.'] as const;

/** Every part there is, as pictures on six shelves. Rides get a letter instead. */
export function createPartsWall({ onFit, onPoint, onHint }: Actions): PartsWall {
  const shelves = MOD_SLOTS.map((slot) => {
    const { label, none, gist } = SLOT_LABELS[slot];
    const title = h('h3', {}, label);
    const parts = [{ id: null, name: none, gist }, ...modsFor(slot)].map((part) => {
      const el = h('button', { type: 'button', class: 'part' }, picture(partPicture(slot, part.id)), h('span', {}, part.name));
      const look = (): void => {
        onPoint(slot, title);
        onHint(part.name, part.gist);
      };
      el.addEventListener('pointerenter', look);
      el.addEventListener('focus', look);
      el.addEventListener('blur', () => onPoint(null, null));
      return { id: part.id, el };
    });
    const row = choices<string | null>(h('div', {}, ...parts.map(({ el }) => el)), label, parts, (id) => onFit(slot, id));
    const root = h('div', { class: 'shelf', style: `--columns:${Math.ceil(parts.length / 2)}` }, title, row.root);
    root.addEventListener('pointerleave', () => onPoint(null, null));
    return { slot, root, row };
  });
  const wall = h('div', { class: 'strip parts-wall', role: 'group', 'aria-label': 'Mods', style: `grid-template-columns:${shelves.map(({ row }) => `minmax(0,${Math.ceil(row.root.childElementCount / 2) + 0.2}fr)`).join(' ')}` }, ...shelves.map(({ root }) => root));

  const stamp = new LiveText();
  const reason = new LiveText();
  const face = picture('');
  const refusal = h('div', { class: 'strip refusal' }, face, h('strong', {}, stamp.node), h('p', {}, reason.node));
  return {
    root: h('div', {}, wall, refusal),
    update({ modelId, mods = {} }) {
      const isRefused = isRide(modelId);
      wall.hidden = isRefused;
      refusal.hidden = !isRefused;
      if (isRefused) {
        const [word, why] = REFUSALS[modelId] ?? REFUSAL;
        stamp.set(word);
        reason.set(why);
        if (face.getAttribute('src') !== portrait(modelId)) face.src = portrait(modelId);
        return;
      }
      for (const { slot, row } of shelves) row.mark(mods[slot] ?? null);
    },
  };
}
