import type { InputSource } from '../core/input.ts';
import type { DriverInput, StagePhase, VehicleState } from '../shared/contract.ts';
import { createScheme } from './steering.ts';
import type { Glass, SchemeId, TouchScheme } from './steering.ts';

/** On the way down the gas works up to this and the mountain does the rest: fast enough to be fun, slow enough to steer. */
export const DOWNHILL_KMH = 95;
const ROLLING_MPS = 0.5;

/** Turns two thumbs into a driver: which way of steering is on, and how much gas it gives by itself where. */
export class Thumbs implements InputSource {
  scheme: TouchScheme;
  private glass: Glass;

  constructor(id: SchemeId, glass: Glass) {
    this.glass = glass;
    this.scheme = createScheme(id, glass);
  }

  /** Change the way of steering. */
  use(id: SchemeId): void {
    if (id === this.scheme.id) return;
    const { hasBoost, isRoller } = this.scheme;
    this.scheme = createScheme(id, this.glass);
    this.scheme.hasBoost = hasBoost;
    this.scheme.isRoller = isRoller;
  }

  resize(glass: Glass): void {
    this.glass = glass;
    this.scheme.resize(glass);
  }

  begin(vehicle: VehicleState): void {
    this.scheme.hasBoost = vehicle.nitrous01 !== undefined;
    this.scheme.isRoller = vehicle.roller !== undefined;
  }

  read(dtSeconds: number, vehicle: VehicleState, phase: StagePhase | null): DriverInput {
    const { scheme } = this;
    const isDown = phase === 'aftermath' || phase === 'over';
    // A jump needs all the speed there is.
    scheme.paceKmh = phase === null ? DOWNHILL_KMH : isDown ? 0 : Infinity;
    const input = scheme.read(dtSeconds, vehicle);
    // Down and safe: the car stops by itself, as anybody would want it to.
    if (isDown && !vehicle.isAirborne && vehicle.forwardSpeed > ROLLING_MPS) {
      input.brake = 1;
      input.throttle = 0;
    }
    return input;
  }
}
