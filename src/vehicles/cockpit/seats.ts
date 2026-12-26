import type { VehicleModelId } from '../../shared/contract.ts';
import type { V3 } from '../mesh/geo.ts';

/** Camera positions, kept apart from the interiors so they are known before one has been built. */
interface Seat {
  eye: V3;
  /** Degrees below horizontal, and vertical field of view. */
  pitch: number;
  fov: number;
  hood: { eye: V3; pitch: number; fov: number };
}

export const SEATS: Readonly<Record<VehicleModelId, Seat>> = {
  '86_coupe': { eye: [-0.33, 0.325, 0.25], pitch: 5, fov: 66, hood: { eye: [0, 0.34, -1.15], pitch: 2, fov: 68 } },
  v12_wedge: { eye: [-0.34, 0.252, 0.29], pitch: 2.2, fov: 68, hood: { eye: [0, 0.33, -1.1], pitch: 2, fov: 68 } },
  muscle_gt: { eye: [-0.36, 0.372, 0.35], pitch: 4.5, fov: 66, hood: { eye: [0, 0.43, -0.98], pitch: 2, fov: 68 } },
  hyper_halo: { eye: [-0.3, 0.255, 0.26], pitch: 4, fov: 68, hood: { eye: [0, 0.32, -1.15], pitch: 2, fov: 68 } },
  baja_hauler: { eye: [-0.38, 0.405, 0.16], pitch: 4.5, fov: 66, hood: { eye: [0, 0.48, -1.3], pitch: 3, fov: 68 } },
  micro_van: { eye: [-0.29, 0.46, -0.42], pitch: 7, fov: 66, hood: { eye: [0, 0.12, -1.36], pitch: 9, fov: 74 } },
};
