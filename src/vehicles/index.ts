import type { ModLoadout, VehicleModelId } from '../shared/contract.ts';
import type { VehicleView } from '../shared/view-contract.ts';
import { isRide, isRoller } from '../shared/vehicle-catalog.ts';
import { createRideView } from './rides/index.ts';
import { RollerView } from './rollers/roller-view.ts';
import { CarView } from './vehicle-view.ts';

/** A loadout cannot be changed afterwards; build a new view for a new one. */
export function createVehicleView(modelId: VehicleModelId, mods: ModLoadout = {}): VehicleView {
  if (isRoller(modelId)) return new RollerView(modelId);
  return isRide(modelId) ? createRideView(modelId, mods) : new CarView(modelId, mods);
}
