import type { DriverInput, RideModelId, RiderState, VehicleConfig } from '../../shared/contract.ts';
import { stockConfig } from '../../shared/vehicle-catalog.ts';
import { createPhysics } from '../index.ts';
import type { LaunchMotion } from '../index.ts';
import { testTrack } from '../test-tracks.ts';
import type { TrackObject } from '../test-tracks.ts';
import { LINKS, pointOn } from './pose.ts';

/** What the ride tests share. */

export type Engine = Awaited<ReturnType<typeof createPhysics>>;

export const COAST: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
export const BIKES: readonly RideModelId[] = ['sport_bike', 'dirt_bike', 'moped', 'kick_scooter'];
export const DT = 1 / 60;

export const ride = (id: RideModelId, over: Partial<VehicleConfig> = {}): VehicleConfig =>
  ({ ...stockConfig(id), ...over });
export const rider = (p: Engine): RiderState => p.vehicle.rider!;

export async function flat(objects: readonly TrackObject[] = [], grade = 0): Promise<Engine> {
  return createPhysics(testTrack({ grade, length: 2500, width: 300, objects }));
}

export function start(p: Engine, id: RideModelId, speedKmh: number, motion?: LaunchMotion, over?: Partial<VehicleConfig>): void {
  p.reset(ride(id, over), { distanceMeters: 60, lateral: 0, speedKmh });
  if (motion) p.launch(motion);
}

export function run(p: Engine, seconds: number, input: Partial<DriverInput> = {}, each?: () => void): void {
  for (let i = 0; i < seconds * 60; i++) {
    p.step(DT, { ...COAST, ...input });
    each?.();
  }
}

/** Degrees to the right of upright. */
export function lean(p: Engine): number {
  const { x, y, z, w } = p.vehicle.rotation;
  return (-Math.asin(2 * (x * y + w * z)) * 180) / Math.PI;
}

export const upright = (p: Engine): number => 1 - 2 * (p.vehicle.rotation.x ** 2 + p.vehicle.rotation.z ** 2);

/** The widest gap in any of the rider's joints, m. */
export function gap(p: Engine): number {
  const { parts } = rider(p);
  return Math.max(
    ...LINKS.map(({ parent, limb, onParent, onLimb }) => {
      const a = pointOn(parts[parent]!, onParent), b = pointOn(parts[limb]!, onLimb);
      return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    }),
  );
}
