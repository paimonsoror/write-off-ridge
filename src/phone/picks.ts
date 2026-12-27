import type { VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';

/** Where somebody's very first run is: over in twenty seconds, and nothing to steer around. */
export const FIRST_PLACE = 'forty_cars';

const FIRST_PICKS: readonly VehicleModelId[] = ['86_coupe', 'micro_van', 'hamster_ball'];

/** Three to choose from while the rest loads. Whoever has been here before finds their own machine first, as they left it. */
export function pickThree(last: VehicleConfig | null): readonly VehicleConfig[] {
  const others = FIRST_PICKS.filter((id) => id !== last?.modelId).map((id) => stockConfig(id));
  return last ? [last, ...others].slice(0, 3) : others;
}
