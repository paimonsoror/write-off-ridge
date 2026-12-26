import type { DamageState, RunOutcome, TrackLayout, VehicleState } from '../shared/contract.ts';

const STALL_SPEED_KMH = 4;
const STALL_LIMIT_S = 6;
const FLIPPED_SPEED_KMH = 10;
/** Long enough to rock the car back onto its wheels. */
const FLIPPED_LIMIT_S = 5;

/** Tracks progress and decides when a run is over. Shared by the game and the playtest simulator. */
export class RunJudge {
  /** Current distance along the course; also the lookup hint. */
  cursor = 0;
  /** Furthest distance reached, capped at the finish line. */
  distance = 0;
  elapsed = 0;
  topSpeedKmh = 0;
  longestAirSeconds = 0;
  private stalledFor = 0;
  /** Seconds spent on the roof and nearly stopped. */
  flippedFor = 0;
  private readonly track: TrackLayout;

  constructor(track: TrackLayout) {
    this.track = track;
  }

  reset(): void {
    this.cursor = 0;
    this.distance = 0;
    this.elapsed = 0;
    this.topSpeedKmh = 0;
    this.longestAirSeconds = 0;
    this.stalledFor = 0;
    this.flippedFor = 0;
  }

  /** Follow the car, or its rider once thrown, without scoring (countdown, coasting after the end). */
  follow(vehicle: VehicleState): void {
    this.cursor = this.track.locate(vehicle.position, this.cursor).distance;
  }

  /** Score one step of racing. Returns the outcome once the run is over. */
  update(dt: number, vehicle: VehicleState, damage: DamageState): RunOutcome | null {
    this.follow(vehicle);
    this.elapsed += dt;
    this.distance = Math.min(this.track.lengthMeters, Math.max(this.distance, this.cursor));
    this.topSpeedKmh = Math.max(this.topSpeedKmh, vehicle.speedKmh);
    this.longestAirSeconds = Math.max(this.longestAirSeconds, vehicle.airTimeSeconds);

    if (damage.isWrecked) return 'wrecked';
    if (this.cursor >= this.track.lengthMeters) return 'finished';
    if (this.track.isOutOfBounds(vehicle.position, this.cursor)) return 'overboard';

    const speed = Math.abs(vehicle.speedKmh);
    this.stalledFor = speed < STALL_SPEED_KMH ? this.stalledFor + dt : 0;
    this.flippedFor = vehicle.isUpsideDown && speed < FLIPPED_SPEED_KMH ? this.flippedFor + dt : 0;
    return this.stalledFor > STALL_LIMIT_S || this.flippedFor > FLIPPED_LIMIT_S ? 'stranded' : null;
  }
}
