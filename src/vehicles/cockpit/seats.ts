import type { CarModelId } from '../../shared/contract.ts';
import type { V3 } from '../mesh/geo.ts';

/** Camera positions, kept apart from the interiors so they are known before one has been built. */
interface Seat {
  eye: V3;
  /** Degrees below horizontal, and vertical field of view. */
  pitch: number;
  fov: number;
  hood: { eye: V3; pitch: number; fov: number };
}

export const SEATS: Readonly<Record<CarModelId, Seat>> = {
  '86_coupe': { eye: [-0.33, 0.325, 0.25], pitch: 5, fov: 66, hood: { eye: [0, 0.34, -1.15], pitch: 2, fov: 68 } },
  v12_wedge: { eye: [-0.34, 0.252, 0.29], pitch: 2.2, fov: 68, hood: { eye: [0, 0.33, -1.1], pitch: 2, fov: 68 } },
  muscle_gt: { eye: [-0.36, 0.372, 0.35], pitch: 4.5, fov: 66, hood: { eye: [0, 0.43, -0.98], pitch: 2, fov: 68 } },
  hyper_halo: { eye: [-0.3, 0.255, 0.26], pitch: 4, fov: 68, hood: { eye: [0, 0.32, -1.15], pitch: 2, fov: 68 } },
  baja_hauler: { eye: [-0.38, 0.405, 0.16], pitch: 4.5, fov: 66, hood: { eye: [0, 0.48, -1.3], pitch: 3, fov: 68 } },
  micro_van: { eye: [-0.29, 0.46, -0.42], pitch: 7, fov: 66, hood: { eye: [0, 0.12, -1.36], pitch: 9, fov: 74 } },
  crew_cab: { eye: [-0.42, 0.47, -0.38], pitch: 6, fov: 66, hood: { eye: [0, 0.46, -1.6], pitch: 4, fov: 68 } },
  semi: { eye: [-0.5, 0.6, -0.64], pitch: 8, fov: 68, hood: { eye: [0, 0.62, -1.75], pitch: 7, fov: 68 } },
  school_bus: { eye: [-0.55, 0.57, -2.36], pitch: 7, fov: 70, hood: { eye: [0, 0.62, -3.75], pitch: 7, fov: 68 } },
  motorhome: { eye: [-0.5, 0.5, -2.62], pitch: 9, fov: 70, hood: { eye: [0, 0.16, -3.72], pitch: 7, fov: 74 } },
  stretch_limo: { eye: [-0.37, 0.27, -1.7], pitch: 5, fov: 66, hood: { eye: [0, 0.34, -3.62], pitch: 3, fov: 68 } },
  fire_engine: { eye: [-0.52, 0.5, -3.1], pitch: 9, fov: 70, hood: { eye: [0, 0.2, -4.24], pitch: 7, fov: 74 } },
  ice_cream_truck: { eye: [-0.4, 0.42, -1.0], pitch: 7, fov: 68, hood: { eye: [0, 0.34, -1.95], pitch: 7, fov: 68 } },
  family_suv: { eye: [-0.4, 0.4, 0.0], pitch: 5, fov: 66, hood: { eye: [0, 0.4, -1.2], pitch: 3, fov: 68 } },
};
