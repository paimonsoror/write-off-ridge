import type { Group, Texture } from 'three';
import type {
  DamageState,
  ImpactEvent,
  LostPartEvent,
  ModLoadout,
  Pose,
  PropState,
  Quat,
  Vec3,
  VehicleConfig,
  VehicleModelId,
  VehicleState,
} from './contract.ts';

/** Three.js-side interfaces. Implemented in src/vehicles and src/track, consumed by src/core. */

/** A camera position fixed to the car, in chassis space. */
export interface CameraMount {
  eye: Vec3;
  /** A point the camera looks at with the car at rest. */
  target: Vec3;
  /** Vertical field of view, degrees. */
  fov: number;
}

export interface VehicleView {
  readonly modelId: VehicleModelId;
  /** The parts it was built with. A different loadout needs a new view. */
  readonly mods: ModLoadout;
  /** The car, in chassis space. The game adds it to the scene. */
  readonly root: Group;
  /** World-space effects: sparks, smoke, dust, loose parts. The game adds it to the scene. */
  readonly effects: Group;
  /** Set by the game: the course is under snow, so wheels and wrecks throw up powder. */
  isOnSnow: boolean;
  /** Likewise: rain has left the road wet. */
  isWet?: boolean;
  /** Likewise: how many runs whoever is inside has been through. */
  runs?: number;
  /** Garage display: stand the car on a ground pose at its configured ride height, wheels at rest. */
  showStatic(ground: Pose, config: VehicleConfig): void;
  /** Apply pose, wheels, lights and ongoing effects. Called once per rendered frame. */
  update(dtSeconds: number, state: VehicleState, damage: DamageState): void;
  /** Dents, loose panels, sparks and debris for one impact. */
  applyImpact(event: ImpactEvent): void;
  /** A bolt-on tears off and tumbles away; with `blast01` set, the nitrous bottle goes up. */
  losePart(event: LostPartEvent): void;
  /** Driver's eye and a bonnet camera, per car. */
  readonly mounts: { readonly cockpit: CameraMount; readonly hood: CameraMount };
  /** Where the driver looks from in the world, for a machine that turns round its driver. Used instead of the cockpit mount. */
  readonly eye?: { readonly position: Vec3; readonly rotation: Quat };
  /**
   * True while the camera sits in the driver's seat: show the detailed interior and hide or thin
   * whatever would block the view. False: the cheap interior seen through the glass is enough.
   */
  setCockpitView(isInside: boolean): void;
  /** Back to showroom condition; clears all effects. */
  repair(): void;
  dispose(): void;
}

export interface TrackView {
  /** Terrain, road, obstacles, scenery, sky and lights. */
  readonly root: Group;
  /** Prefiltered sky for `scene.environment`, so paint and glass have something to reflect. Slow the first time; leave it alone if the look has no use for it. */
  readonly environment: Texture;
  /** Horizon colour and range for `scene.fog`. */
  readonly fog: { color: number; near: number; far: number };
  /** Unit vector toward this course's sun. */
  readonly toSun?: Vec3;
  /** Move the shadow frustum and sky with the car, cull far chunks, animate scenery. `vehicle` leaves tracks in snow. */
  update(dtSeconds: number, focus: Vec3, distanceMeters: number, vehicle?: VehicleState): void;
  /** Set by the game. Called as lightning strikes, with how far off it is. */
  onLightning?: (distanceMeters: number) => void;
  /** Set by the game. Called once in a run as something big breaks loose, with how far off it is: time for a rumble. */
  onSlide?: (distanceMeters: number, kind: 'snow' | 'water') => void;
  /** Set by the game. Somebody woolly was hit half a second ago and has an opinion. At most one every three seconds, and none in replays. */
  onBaa?: (at: Vec3, who: 'ewe' | 'boss' | 'winker' | 'lamb' | 'shorn') => void;
  /** Weather that moves, for replays and photographs. Absent on courses without any. */
  readonly moments?: {
    /** When each thing broke loose, in seconds of `update` since the last `resetProps`; Infinity if it never did. */
    history(): readonly number[];
    /** Show everything as it was after this many seconds. Holds until the next `update` or `seek`. */
    seek(seconds: number, history: readonly number[]): void;
  };
  syncProps(moved: readonly PropState[]): void;
  resetProps(): void;
  dispose(): void;
}
