import type { VehicleModelId } from '../../shared/contract.ts';
import { VEHICLE_CATALOG } from '../../shared/vehicle-catalog.ts';
import { buildBaja } from './baja-hauler.ts';
import type { CarBlueprint } from './blueprint.ts';
import { buildCoupe } from './coupe-86.ts';
import { buildHyper } from './hyper-halo.ts';
import { buildVan } from './micro-van.ts';
import { buildMuscle } from './muscle-gt.ts';
import { buildWedge } from './wedge-v12.ts';

const BUILDERS: Record<VehicleModelId, (color: number) => CarBlueprint> = {
  '86_coupe': buildCoupe,
  v12_wedge: buildWedge,
  muscle_gt: buildMuscle,
  hyper_halo: buildHyper,
  baja_hauler: buildBaja,
  micro_van: buildVan,
};

/** Plain arrays only (no GPU objects), so keeping them makes garage switching instant. */
const cache = new Map<VehicleModelId, CarBlueprint>();

export function blueprintFor(modelId: VehicleModelId): CarBlueprint {
  let bp = cache.get(modelId);
  if (!bp) {
    bp = BUILDERS[modelId](VEHICLE_CATALOG[modelId].paint);
    cache.set(modelId, bp);
  }
  return bp;
}
