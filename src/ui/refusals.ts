import type { VehicleModelId } from '../shared/contract.ts';

export interface Refusal {
  stamp: string;
  reason: string;
}

/** Nobody fits parts to these, and the adjuster has views about anybody who asks. */
const REFUSALS: Partial<Record<VehicleModelId, Refusal>> = {
  sport_bike: { stamp: 'Declined', reason: 'You asked for a picnic table. On a motorcycle. We framed the letter.' },
  dirt_bike: { stamp: 'Declined', reason: 'It already leaves the ground without help. That is the whole complaint.' },
  quad: { stamp: 'Declined', reason: 'There is a hay bale on the back. We consider it modified.' },
  moped: { stamp: 'Declined', reason: 'Nitrous, for a scooter. The waiter still had soup on the tray.' },
  kick_scooter: { stamp: 'Not yours', reason: 'It is rented. Please stop unscrewing it.' },
  tricycle: { stamp: 'Absolutely not', reason: 'That is my tricycle.' },
};
const REFUSAL: Refusal = { stamp: 'Declined', reason: 'We looked at the photographs for some time. No.' };

export const refusalFor = (modelId: VehicleModelId): Refusal => REFUSALS[modelId] ?? REFUSAL;
