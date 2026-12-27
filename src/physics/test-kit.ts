import { after } from 'node:test';
import type { DriverInput, Quat, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { specOf, stockConfig, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { createPhysics } from './index.ts';
import { testTrack } from './test-tracks.ts';
import type { TestTrackOptions } from './test-tracks.ts';

/** What the physics tests share. Engines made with `on` are disposed of once a file's tests are done. */

export type Engine = Awaited<ReturnType<typeof createPhysics>>;

export const FRAME = 1 / 60;
const engines: Engine[] = [];
export const on = async (options?: TestTrackOptions): Promise<Engine> => {
  const engine = await createPhysics(testTrack(options));
  engines.push(engine);
  return engine;
};
after(() => engines.forEach((engine) => engine.dispose()));

export const drive = (throttle = 0, brake = 0, steer = 0, handbrake = false): DriverInput => ({ throttle, brake, steer, handbrake });
export const coast = drive();
export const kmh = (value: number): number => value / 3.6;
export const stock = (id: VehicleModelId, changes: Partial<VehicleConfig> = {}): VehicleConfig => ({ ...stockConfig(id), ...changes });

/** Everything with the size and pace of a car. The rest is held to other standards, see fleet.test.ts. */
export const CARS = VEHICLE_ORDER.filter((id) => specOf(id).halfExtents.z < 3.05 && specOf(id).topSpeedKmh > 150);

/** Steps until `seconds` pass or `stop` says so; returns the time taken. */
export function run(p: Engine, seconds: number, input: DriverInput | (() => DriverInput), stop?: () => boolean): number {
  const frames = Math.round(seconds / FRAME);
  for (let i = 0; i < frames; i++) {
    p.step(FRAME, typeof input === 'function' ? input() : input);
    if (stop?.()) return (i + 1) * FRAME;
  }
  return seconds;
}

export const rollDeg = (q: Quat): number => (Math.asin(-2 * (q.x * q.y + q.w * q.z)) * 180) / Math.PI;
export const pitchDeg = (q: Quat): number => (Math.asin(-2 * (q.y * q.z - q.w * q.x)) * 180) / Math.PI;
export const zoneSum = (p: Engine): number => Object.values(p.damage.zones).reduce((a, b) => a + b, 0);

export const upright = (q: Quat): number => 1 - 2 * (q.x * q.x + q.z * q.z);
export const tiltDeg = (p: Engine): number => (Math.acos(Math.max(-1, Math.min(1, upright(p.vehicle.rotation)))) * 180) / Math.PI;

/** Turning about the car's own axes, rad/s: nose up +, right side up +. */
export function turning(p: Engine): { pitch: number; roll: number } {
  const { rotation: q, angularVelocity: w } = p.vehicle;
  return {
    pitch: w.x * (1 - 2 * (q.y * q.y + q.z * q.z)) + w.y * 2 * (q.x * q.y + q.w * q.z) + w.z * 2 * (q.x * q.z - q.w * q.y),
    roll: w.x * 2 * (q.x * q.z + q.w * q.y) + w.y * 2 * (q.y * q.z - q.w * q.x) + w.z * (1 - 2 * (q.x * q.x + q.y * q.y)),
  };
}
