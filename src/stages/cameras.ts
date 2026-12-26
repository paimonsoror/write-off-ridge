import type { Vec3 } from '../shared/contract.ts';
import type { StageCourse } from './layout.ts';

/** A camera on a tripod somewhere along a stage. */
export interface StageCamera {
  id: 'run_in' | 'lip' | 'targets' | 'landing';
  position: Vec3;
  /** Point to hold on, or null to pan with the car. */
  target: Vec3 | null;
  /** Widest vertical field of view, degrees. `stageShot` zooms in from here. */
  fov: number;
  /** Metres of scene to fit top to bottom around the car when panning with it. */
  frameMeters: number;
  /** How much of the drop under the car to keep in the picture: 0 = just the car, 1 = down to the ground. */
  groundShare: number;
  /** Use it while the car is between these distances. The four together cover the whole stage. */
  fromMeters: number;
  toMeters: number;
}

/**
 * Four places to watch from, in running order: over the start with the jump laid out below, beside
 * the lip, side-on to whatever is being cleared, and past the landing looking back at the car.
 */
export function stageCameras(stage: StageCourse): StageCamera[] {
  const { lipMeters: lip, landingMeters: landing, plan } = stage;
  const { inRun, stripHalf } = plan;
  const span = landing - lip;
  /** Clear of the ground, wherever that is out there. */
  const at = (s: number, x: number, y: number, above = 1.8): Vec3 => ({ x, y: Math.max(y, stage.groundHeight({ x, y: 1e4, z: -s }) + above), z: -s });
  const lipY = inRun.line.y(lip);
  const landY = stage.frameAt(landing).position.y;
  const start = stage.frameAt(0).position.y;
  // About as high as a car gets that only just makes it, so the targets are seen below it and not the sky above.
  const apex = Math.max(lipY + (span * Math.max(0, inRun.line.slope(lip))) / 4, landY);
  // Between the course and the grandstands; at the harbour, between the course and the ship.
  const beside = stripHalf + (plan.setting === 'harbour' ? 10 : 19);
  return [
    {
      id: 'run_in', position: at(-6, 2.6, start + 4.6), target: { x: 0, y: (lipY + landY) / 2, z: -(lip + span * 0.35) },
      fov: 58, frameMeters: 0, groundShare: 0, fromMeters: -Infinity, toMeters: lip * 0.26,
    },
    { id: 'lip', position: at(lip + 9, inRun.half + 3.5, lipY + 0.9), target: null, fov: 56, frameMeters: 9, groundShare: 0, fromMeters: lip * 0.26, toMeters: lip + 10 },
    { id: 'targets', position: at(lip + span * 0.62, -beside, apex + 5), target: null, fov: 62, frameMeters: 11, groundShare: 1, fromMeters: lip + 10, toMeters: landing - 2 },
    { id: 'landing', position: landingSpot(stage), target: null, fov: 50, frameMeters: 11, groundShare: 0.35, fromMeters: landing - 2, toMeters: Infinity },
  ];
}

/** The spot beside the run-out that sees most of the landing, the lower the better: hills hide a car that stops over the crest. */
function landingSpot(stage: StageCourse): Vec3 {
  const { landingMeters: landing, plan } = stage;
  const ground = (x: number, z: number): number => Math.max(plan.seaLevel, stage.groundHeight({ x, y: 1e4, z }));
  const stops = Array.from({ length: 12 }, (_, i) => -(landing + i * 9)).filter((z) => -z < stage.lengthMeters);
  const watched: Vec3[] = [-3, 3].flatMap((x) => stops.map((z) => ({ x, y: ground(x, z) + 0.7, z })));
  const canSee = (from: Vec3, to: Vec3): boolean => {
    for (let t = 0.04; t < 0.99; t += 0.04) {
      const [x, y, z] = [from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t];
      if (y < ground(x, z) + 0.15) return false;
    }
    return true;
  };
  let best: Vec3 = { x: 0, y: 0, z: 0 };
  let most = -Infinity;
  // Halfway between the flags, which stand every 25 m from 12 m in.
  for (let s = landing + 24.5; s <= Math.min(landing + 90, stage.lengthMeters); s += 25) {
    for (const above of [5, 7.5, 10, 14, 19]) {
      const x = plan.stripHalf + 6;
      const spot = { x, y: ground(x, -s) + above, z: -s };
      const score = watched.filter((p) => canSee(spot, p)).length / watched.length - above * 0.012 - Math.abs(s - landing - 60) * 0.001;
      if (score > most) [best, most] = [spot, score];
    }
  }
  return best;
}

export interface StageShot {
  position: Vec3;
  target: Vec3;
  fov: number;
}

const NARROWEST_FOV = 13;
/** Any more than this and the car becomes a dot. */
const MOST_DROP_M = 38;
const RAD = Math.PI / 180;

/** Where a camera points and how far it zooms for a car at `car`, over ground at `groundY`. */
export function stageShot({ position, target, fov, frameMeters, groundShare }: StageCamera, car: Vec3, groundY: number): StageShot {
  if (target) return { position, target, fov };
  // A car that has gone into the sea is not worth following down.
  const y = Math.max(car.y, groundY);
  const away = Math.max(1, Math.hypot(car.x - position.x, y - position.y, car.z - position.z));
  // As much of the ground below as the lens takes in without losing the car off the top.
  const mostInFrame = 2 * away * Math.tan((fov / 2) * RAD);
  const drop = Math.max(0, Math.min((y - groundY) * groundShare, MOST_DROP_M, mostInFrame - frameMeters));
  const wanted = (2 * Math.atan((frameMeters + drop) / 2 / away)) / RAD;
  return { position, target: { x: car.x, y: y - drop / 2, z: car.z }, fov: Math.min(fov, Math.max(NARROWEST_FOV, wanted)) };
}

/** Which of them has the best view of a car at this distance. */
export function stageCameraAt(cameras: readonly StageCamera[], distance: number): StageCamera {
  return cameras.find((camera) => distance < camera.toMeters) ?? cameras[cameras.length - 1]!;
}
