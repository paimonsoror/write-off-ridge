import type { EngineSound, VehicleModelId } from '../shared/contract.ts';
import type { ExhaustEffect } from './types.ts';

/** How each car sounds from the factory. */
export const ENGINE_SOUNDS: Readonly<Record<VehicleModelId, EngineSound>> = {
  '86_coupe': { cylinders: 4, idleRpm: 900, redlineRpm: 7600, loudness: 0.85, rasp: 0.45, burble: 0.12, crackle: 0.2, whine: 0 },
  v12_wedge: { cylinders: 12, idleRpm: 950, redlineRpm: 8200, loudness: 1.05, rasp: 0.55, burble: 0.05, crackle: 0.3, whine: 0.05 },
  muscle_gt: { cylinders: 8, idleRpm: 680, redlineRpm: 5800, loudness: 1.1, rasp: 0.4, burble: 0.7, crackle: 0.25, whine: 0 },
  hyper_halo: { cylinders: 8, idleRpm: 950, redlineRpm: 8600, loudness: 0.95, rasp: 0.32, burble: 0.04, crackle: 0.35, whine: 0.85 },
  baja_hauler: { cylinders: 8, idleRpm: 760, redlineRpm: 6400, loudness: 1.1, rasp: 0.55, burble: 0.42, crackle: 0.15, whine: 0.25 },
  micro_van: { cylinders: 3, idleRpm: 1050, redlineRpm: 7800, loudness: 0.65, rasp: 0.5, burble: 0.22, crackle: 0.05, whine: 0 },
};

const MAX_LOUDNESS = 1.5;
const unit = (value: number): number => Math.min(1, Math.max(0, value));

export function reshapeSound(base: EngineSound, by: ExhaustEffect['sound']): EngineSound {
  return {
    ...base,
    loudness: Math.min(MAX_LOUDNESS, base.loudness * by.loudness),
    rasp: unit(base.rasp + by.rasp),
    burble: unit(base.burble + by.burble),
    crackle: unit(base.crackle + by.crackle),
    whine: unit(base.whine * by.whine),
  };
}

/** Nothing left behind the manifold: always louder and raspier than the exhaust that fell off. */
export function openSound(fitted: EngineSound): EngineSound {
  return {
    ...fitted,
    loudness: Math.min(MAX_LOUDNESS, Math.max(1.2, fitted.loudness * 1.3)),
    rasp: unit(Math.max(0.6, fitted.rasp + 0.3)),
    burble: unit(fitted.burble + 0.12),
    crackle: unit(fitted.crackle + 0.25),
  };
}
