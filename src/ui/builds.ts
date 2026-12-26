import { MOD_SLOTS } from '../shared/contract.ts';
import type { ModLoadout, ModSlot } from '../shared/contract.ts';

export interface Build {
  label: string;
  mods: ModLoadout;
}

/** Complete sets of parts. The first one is the car as it was sold. */
export const BUILDS: readonly Build[] = [
  { label: 'All factory', mods: {} },
  {
    label: 'Track Day',
    mods: { tires: 'slicks', suspension: 'slammed', aero: 'big_wing', body: 'widebody', exhaust: 'side_pipes', nitrous: 'pocket_shot' },
  },
  {
    label: 'Show Car',
    mods: { suspension: 'slammed', aero: 'ducktail', body: 'street_kit', exhaust: 'straight', nitrous: 'double_shot' },
  },
  { label: 'Bog Standard', mods: { tires: 'mud', suspension: 'lift', body: 'trail_armor', exhaust: 'sport' } },
  { label: 'Parade Float', mods: { tires: 'balloons', suspension: 'stilts', aero: 'picnic_table', exhaust: 'stacks' } },
  { label: 'Final Notice', mods: { tires: 'spares', aero: 'big_wing', body: 'street_kit', exhaust: 'straight', nitrous: 'bad_idea' } },
];

export function matchBuild(mods: ModLoadout = {}): Build | null {
  return BUILDS.find((build) => MOD_SLOTS.every((slot) => build.mods[slot] === mods[slot])) ?? null;
}

export function withPart(mods: ModLoadout = {}, slot: ModSlot, id: string | null): ModLoadout {
  const { [slot]: _old, ...rest } = mods;
  return id === null ? rest : { ...rest, [slot]: id };
}
