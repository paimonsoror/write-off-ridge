import type { ColliderShape, ColliderSpec, DynamicPropSpec, ObstacleInfo, Quat, SurfaceKind, TrackLayout, TrackZone, Vec3 } from '../shared/contract.ts';
import { STAGE_PROPS } from '../stages/prop-shapes.ts';
import { BALL, BOLLARD, HALF_RAMP, KERB, SLANT_WALL, Slope, bankAt, crashPlan, halfRampProfile, isLoose, reachOfBanks } from './plan.ts';
import type { CrashPlan, ThingPlan } from './plan.ts';

export interface CrashCourse extends TrackLayout {
  readonly plan: CrashPlan;
  readonly slope: Slope;
  /** Turns something upright to stand square on the slope. */
  readonly tilt: Quat;
}

/** Ground before the start and after the end, metres. */
export const APRON = { before: 30, after: 30 } as const;
export const END_WALL_AFTER_M = 14;
const ROW_M = 4;
const COLUMNS = 28;
/** Deeper than this below the ground is fallen through. */
const LOST_BELOW_M = 15;

export const turned = (tilt: Quat, yaw: number): Quat => {
  const [s, c] = [Math.sin(yaw / 2), Math.cos(yaw / 2)];
  return { x: tilt.x * c - tilt.z * s, y: tilt.w * s + tilt.y * c, z: tilt.z * c + tilt.x * s, w: tilt.w * c - tilt.y * s };
};

const box = (x: number, y: number, z: number): ColliderShape => ({ type: 'box', halfExtents: { x, y, z } });

/** Points spread evenly over a ball. */
function ballHull(radius: number): Float32Array {
  const count = 60;
  const points: number[] = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    points.push(Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius);
  }
  return new Float32Array(points);
}

/** Everything physics and scoring need to know about a crash test. */
export function createCrashLayout(id: string): CrashCourse {
  const plan = crashPlan(id);
  const { grade, lengthM, half } = plan;
  const slope = new Slope(grade);
  const { sin, cos } = slope;
  const angle = Math.atan(grade);
  const tilt: Quat = { x: -Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) };
  const reach = reachOfBanks(plan);
  const endM = lengthM + APRON.after;

  const zones: TrackZone[] = [
    { id: 'run_in', name: 'Paperwork', startM: 0, endM: plan.finaleM - 16 },
    { id: 'run_out', name: 'Accident', startM: plan.finaleM - 16, endM },
  ];
  return {
    plan,
    slope,
    tilt,
    lengthMeters: lengthM,
    roadWidth: half * 2,
    spawn: { position: { x: 0, y: 0, z: 0 }, rotation: tilt },
    zones,
    ...buildSolids(plan, slope, tilt, reach),
    obstacles: obstacleList(plan),
    frameAt: (distance) => ({
      position: slope.at(Math.min(endM, Math.max(-APRON.before, distance)), 0, 0),
      tangent: { x: 0, y: -sin, z: -cos },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: cos, z: -sin },
    }),
    locate: (p) => {
      const at = slope.locate(p);
      return { ...at, distance: Math.min(endM, Math.max(-APRON.before, at.distance)) };
    },
    zoneAt: (distance) => (distance < zones[1]!.startM ? zones[0]! : zones[1]!),
    isOutOfBounds: (p) => slope.locate(p).height < -LOST_BELOW_M,
    // Straight below the point, not square to the slope.
    groundHeight: (p) => (p.z * sin) / cos + bankAt(plan, p.x) / cos,
  };
}

function buildSolids(plan: CrashPlan, slope: Slope, tilt: Quat, reach: number): Pick<TrackLayout, 'colliders' | 'props'> {
  const { lengthM, bankHeight } = plan;
  const colliders: ColliderSpec[] = [];
  const props: DynamicPropSpec[] = [];
  const add = (shape: ColliderShape, position: Vec3, rotation: Quat, surface: SurfaceKind): void => {
    colliders.push({ shape, position, rotation, surface });
  };

  const vertices: number[] = [], indices: number[] = [];
  const rows = Math.ceil((lengthM + APRON.before + APRON.after) / ROW_M);
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= COLUMNS; c++) {
      const x = reach * ((2 * c) / COLUMNS - 1);
      const p = slope.at(r * ROW_M - APRON.before, x, bankAt(plan, x));
      vertices.push(p.x, p.y, p.z);
      if (r === 0 || c === COLUMNS) continue;
      const a = (r - 1) * (COLUMNS + 1) + c, b = a + COLUMNS + 1;
      indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  add({ type: 'trimesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 'asphalt');
  // Nothing leaves over the top of the banks, however high it flies, and the end is soft.
  const middle = (lengthM + APRON.after - APRON.before) / 2, halfLong = (lengthM + APRON.before + APRON.after) / 2;
  for (const side of [-1, 1]) add(box(0.3, 8, halfLong), slope.at(middle, side * (reach + 0.3), bankHeight + 6), tilt, 'metal');
  add(box(reach, 4, 0.6), slope.at(lengthM + END_WALL_AFTER_M, 0, 3), tilt, 'prop');
  add(box(reach, 2, 0.4), slope.at(-24, 0, 1.5), tilt, 'concrete');

  for (const thing of plan.things) {
    const rotation = turned(tilt, thing.yaw ?? 0);
    const at = (h: number): Vec3 => slope.at(thing.d, thing.x, h);
    switch (thing.kind) {
      case 'bollard': {
        const { radius = BOLLARD.radius, height = BOLLARD.height } = thing;
        add({ type: 'cylinder', halfHeight: height / 2, radius }, at(height / 2 - 0.1), rotation, 'concrete');
        break;
      }
      case 'slant':
        add(box(SLANT_WALL.halfThick, SLANT_WALL.height / 2 + 0.1, SLANT_WALL.halfLong), at(SLANT_WALL.height / 2 - 0.1), rotation, 'concrete');
        break;
      case 'kerb':
        add(box(thing.half!, KERB.height / 2 + 0.05, KERB.halfDeep), at(KERB.height / 2 - 0.05), rotation, 'concrete');
        break;
      case 'half_ramp':
        for (const points of rampHulls()) add({ type: 'hull', points }, at(0), rotation, 'ramp');
        break;
      case 'ball':
        props.push({ id: props.length, kind: 'ball', shape: { type: 'hull', points: ballHull(BALL.radius) }, massKg: BALL.massKg, position: at(BALL.radius), rotation });
        break;
      case 'car': {
        const { shape, massKg, standHeight } = STAGE_PROPS.car;
        props.push({ id: props.length, kind: 'car', shape, massKg, position: at(standHeight + 0.004), rotation });
        break;
      }
    }
  }
  return { colliders, props };
}

/** One wedge per step of the profile, each reaching back under the one before it. */
function rampHulls(): Float32Array[] {
  const profile = halfRampProfile();
  return profile.slice(1).map((q, i) => {
    const p = profile[i]!, heel = i > 0 ? profile[i - 1]!.back : p.back + 1;
    return new Float32Array([-1, 1].flatMap((side) => {
      const x = side * HALF_RAMP.halfWidth;
      return [x, p.h, p.back, x, q.h, q.back, x, -0.3, heel, x, -0.3, q.back];
    }));
  });
}

function obstacleList({ things }: CrashPlan): ObstacleInfo[] {
  const halfWidth = ({ kind, half, radius = BOLLARD.radius }: ThingPlan): number =>
    kind === 'kerb' ? half! : kind === 'bollard' ? radius : kind === 'ball' ? BALL.radius : kind === 'half_ramp' ? HALF_RAMP.halfWidth : kind === 'car' ? 2.1 : 1.2;
  return things.map((thing) => {
    const isSolid = !isLoose(thing);
    return { kind: isSolid ? 'pillar' as const : 'prop' as const, distance: thing.d - 1, length: 2, lateral: thing.x, halfWidth: halfWidth(thing), isSolid };
  });
}
