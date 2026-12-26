import type { ModLoadout, RideModelId } from '../../shared/contract.ts';
import { MachineView } from './ride-view.ts';
import type { RideView } from './ride-view.ts';

export type { RideView } from './ride-view.ts';
/** Limb sizes and where they sit on a standing rider, for whoever builds the ragdoll. */
export { JOINTS, RIDER_BODY } from './rider/skeleton.ts';
export type { LimbSize } from './rider/skeleton.ts';

export function createRideView(modelId: RideModelId, mods: ModLoadout = {}): RideView {
  return new MachineView(modelId, mods);
}
