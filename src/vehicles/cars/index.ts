import type { CarModelId } from '../../shared/contract.ts';
import { specOf } from '../../shared/vehicle-catalog.ts';
import { buildBaja } from './baja-hauler.ts';
import type { CarBlueprint } from './blueprint.ts';
import { buildCoupe } from './coupe-86.ts';
import { buildCrewCab } from './crew-cab.ts';
import { buildBus } from './school-bus.ts';
import { buildSemi } from './semi.ts';
import { buildSuv } from './family-suv.ts';
import { buildFireEngine } from './fire-engine.ts';
import { buildHyper } from './hyper-halo.ts';
import { buildIceCream } from './ice-cream-truck.ts';
import { buildVan } from './micro-van.ts';
import { buildMotorhome } from './motorhome.ts';
import { buildMuscle } from './muscle-gt.ts';
import { buildLimo } from './stretch-limo.ts';
import { buildWedge } from './wedge-v12.ts';

type Builder = (color: number) => CarBlueprint;

const BUILDERS: Record<CarModelId, Builder> = {
  '86_coupe': buildCoupe,
  v12_wedge: buildWedge,
  muscle_gt: buildMuscle,
  hyper_halo: buildHyper,
  baja_hauler: buildBaja,
  micro_van: buildVan,
  family_suv: buildSuv,
  crew_cab: buildCrewCab,
  semi: buildSemi,
  school_bus: buildBus,
  motorhome: buildMotorhome,
  stretch_limo: buildLimo,
  fire_engine: buildFireEngine,
  ice_cream_truck: buildIceCream,
};

/** Plain arrays only (no GPU objects), so keeping them makes garage switching instant. */
const cache = new Map<CarModelId, CarBlueprint>();

export function blueprintFor(modelId: CarModelId): CarBlueprint {
  let bp = cache.get(modelId);
  if (!bp) {
    bp = BUILDERS[modelId](specOf(modelId).paint);
    cache.set(modelId, bp);
  }
  return bp;
}
