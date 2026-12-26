import type { RollingStart, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import type { AutopilotOptions } from './autopilot.ts';

/** One staged moment for the title screen: a car already at speed, seconds from trouble. */
export interface TitleShot {
  config: VehicleConfig;
  start: RollingStart;
  driver: AutopilotOptions;
  camera: 'trackside' | 'tracking';
  seconds: number;
}

const RECKLESS: Partial<VehicleConfig> = { crashBounce: 1, suspensionDamping: 2, chassisDurability: 1.4 };

function shot(
  modelId: VehicleModelId,
  distanceMeters: number,
  speedKmh: number,
  camera: TitleShot['camera'],
  seconds: number,
  tune: Partial<VehicleConfig> = {},
  wander = 0.6,
): TitleShot {
  return {
    config: { ...stockConfig(modelId), ...tune },
    start: { distanceMeters, lateral: 0, speedKmh },
    driver: { cruiseKmh: speedKmh, rampKmh: speedKmh, wander, clearance: 0.3, seed: distanceMeters },
    camera,
    seconds,
  };
}

/** Cut together like a trailer: a clean jump first, then things get worse. */
export const TITLE_SHOTS: readonly TitleShot[] = [
  shot('v12_wedge', 1335, 150, 'trackside', 7, {}, 0),
  shot('micro_van', 560, 135, 'tracking', 8, { ...RECKLESS, rideHeight: 0.7, tireGrip: 2.6 }, 1.6),
  shot('muscle_gt', 905, 165, 'trackside', 8, RECKLESS, 0.8),
  shot('hyper_halo', 1640, 190, 'tracking', 7, { crashBounce: 0.9 }, 1.2),
  shot('baja_hauler', 2835, 140, 'trackside', 8, { ...RECKLESS, rideHeight: 0.95, suspensionStiffness: 14 }, 0.6),
  shot('86_coupe', 2590, 150, 'tracking', 8, RECKLESS, 1.4),
];
