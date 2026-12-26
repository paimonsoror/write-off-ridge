import type { ModLoadout, VehicleModelId } from '../shared/contract.ts';
import type { VehicleView } from '../shared/view-contract.ts';
import { CarView } from './vehicle-view.ts';

/** A loadout cannot be changed afterwards; build a new view for a new one. */
export function createVehicleView(modelId: VehicleModelId, mods: ModLoadout = {}): VehicleView {
  return new CarView(modelId, mods);
}
