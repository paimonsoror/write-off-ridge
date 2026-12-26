import type { DamageState, VehicleModelId } from '../shared/contract.ts';
import { isRide } from '../shared/vehicle-catalog.ts';
import { carDiagram } from './car-art.ts';
import { rideDiagram } from './ride-art.ts';

/** The claim form's drawing of what was damaged: a plan of a car, or a side view of a ride. */
export const damageDiagram = (modelId: VehicleModelId, damage: DamageState): SVGSVGElement =>
  isRide(modelId) ? rideDiagram(modelId, damage) : carDiagram(modelId, damage);
