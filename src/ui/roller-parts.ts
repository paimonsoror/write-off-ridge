import { MOD_SLOTS } from '../shared/contract.ts';
import type { ModSlot } from '../shared/contract.ts';
import type { RollerModelId } from '../shared/roller-catalog.ts';

export interface RollerPart {
  place: string;
  part: string;
}

/** Nothing fits on a wheel with somebody in it: whoever it is does the work of every part. */
export const NO_PARTS = 'Nothing bolts on. It came complete.';

const PLACES: Readonly<Record<ModSlot, string>> = { tires: 'Tires', suspension: 'Suspension', aero: 'Aero', body: 'Body', exhaust: 'Exhaust', nitrous: 'Nitrous' };

const PARTS: Readonly<Record<RollerModelId, Readonly<Record<ModSlot, string>>>> = {
  hamster_wheel: {
    tires: 'Colin’s good shoes',
    suspension: 'Colin’s knees',
    aero: 'One tie, polyester',
    body: 'Colin from Accounts',
    exhaust: 'Heavy breathing',
    nitrous: 'Coffee, black',
  },
  hamster_ball: {
    tires: 'Four small paws',
    suspension: 'One soft belly',
    aero: 'Two round ears',
    body: 'Professor Nibbles',
    exhaust: 'Best not to ask',
    nitrous: 'Sunflower seeds',
  },
  giant_tire: {
    tires: 'This is the tire',
    suspension: 'Walt’s knees',
    aero: 'Never heard of it',
    body: 'Walt Rounds',
    exhaust: 'Walt, after lunch',
    nitrous: 'A cheese sandwich',
  },
};

/** One for every place where a car has parts, in the same order. Nothing in here can be changed. */
export const rollerParts = (modelId: RollerModelId): readonly RollerPart[] => MOD_SLOTS.map((slot) => ({ place: PLACES[slot], part: PARTS[modelId][slot] }));
