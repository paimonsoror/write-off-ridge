import type { ColliderSpec, DynamicPropSpec, Quat, RoadConditions, SurfaceKind, TrackLayout, Vec3 } from '../shared/contract.ts';

/** Small synthetic courses for the physics tests: a straight road down -Z at a constant grade. */

export interface TestTrackOptions {
  /** Drop per metre travelled horizontally. */
  grade?: number;
  length?: number;
  width?: number;
  /** Road height offset at a distance: bumps, ramps and washboard as part of the mesh. */
  profile?: (distance: number) => number;
  /** Mesh resolution along the road, metres. */
  segment?: number;
  /** Stretches without road, in metres of distance. */
  gaps?: readonly (readonly [number, number])[];
  objects?: readonly TrackObject[];
  conditions?: RoadConditions;
}

export interface TrackObject {
  distance: number;
  lateral?: number;
  /** Height of the object's centre above the road. */
  height: number;
  halfExtents: Vec3;
  /** Radians about the road normal, + = turned left. */
  yaw?: number;
  surface?: SurfaceKind;
  /** Makes it a loose prop. */
  massKg?: number;
}

const LEAD_IN = 30;

export function testTrack(options: TestTrackOptions = {}): TrackLayout {
  const { grade = 0, length = 1000, width = 60, profile, segment = 4, gaps = [], objects = [] } = options;
  const slope = Math.atan(grade);
  const cos = Math.cos(slope), sin = Math.sin(slope);
  const rotation = aboutX(-slope);
  const at = (distance: number, lateral: number, height: number): Vec3 => ({
    x: lateral,
    y: -distance * sin + height * cos,
    z: -distance * cos - height * sin,
  });

  const vertices: number[] = [];
  const indices: number[] = [];
  const rows = Math.ceil((length + LEAD_IN * 2) / segment);
  for (let i = 0; i <= rows; i++) {
    const d = -LEAD_IN + i * segment;
    for (const lateral of [-width / 2, width / 2]) {
      const p = at(d, lateral, profile?.(d) ?? 0);
      vertices.push(p.x, p.y, p.z);
    }
    if (i === 0 || gaps.some(([a, b]) => d > a && d - segment < b)) continue;
    const a = i * 2 - 2;
    indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const colliders: ColliderSpec[] = [
    {
      shape: { type: 'trimesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) },
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      surface: 'asphalt',
    },
  ];
  const props: DynamicPropSpec[] = [];
  for (const o of objects) {
    const base = {
      shape: { type: 'box' as const, halfExtents: o.halfExtents },
      position: at(o.distance, o.lateral ?? 0, o.height),
      rotation: multiply(rotation, { x: 0, y: Math.sin((o.yaw ?? 0) / 2), z: 0, w: Math.cos((o.yaw ?? 0) / 2) }),
    };
    if (o.massKg) props.push({ ...base, id: props.length, kind: 'barrel', massKg: o.massKg });
    else colliders.push({ ...base, surface: o.surface ?? 'concrete' });
  }

  const zone = { id: 'bumps' as const, name: 'Test', startM: 0, endM: length };
  const locate = (p: Vec3): { distance: number; lateral: number; height: number } => ({
    distance: -p.y * sin - p.z * cos,
    lateral: p.x,
    height: p.y * cos - p.z * sin,
  });
  return {
    conditions: options.conditions,
    lengthMeters: length,
    roadWidth: width,
    spawn: { position: { x: 0, y: 0, z: 0 }, rotation },
    zones: [zone],
    colliders,
    props,
    obstacles: [],
    frameAt: (distance) => ({
      position: at(distance, 0, 0),
      tangent: { x: 0, y: -sin, z: -cos },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: cos, z: -sin },
    }),
    locate,
    zoneAt: () => zone,
    isOutOfBounds: (p) => locate(p).height < -20,
    groundHeight: (p) => at(locate(p).distance, 0, 0).y,
  };
}

/** Concrete wall across the road. */
export function wall(distance: number): TrackObject {
  return { distance: distance + 0.5, height: 1.5, halfExtents: { x: 20, y: 2, z: 0.5 } };
}

/** Rounded speed bump profile. */
export function bumpAt(start: number, length: number, height: number): (d: number) => number {
  return (d) => (d > start && d < start + length ? (height * (1 - Math.cos((2 * Math.PI * (d - start)) / length))) / 2 : 0);
}

/** Curved entry of the given radius up to `angle` (degrees), then a straight run ending at `lip`. */
export function rampTo(lip: number, angle: number, radius = 55, straight = 2.6): (d: number) => number {
  const a = (angle * Math.PI) / 180;
  const curve = radius * Math.sin(a);
  const rise = radius * (1 - Math.cos(a));
  const start = lip - straight - curve;
  return (d) => {
    if (d < start || d > lip) return 0;
    const along = d - start;
    if (along < curve) return radius - Math.sqrt(radius * radius - along * along);
    return rise + (along - curve) * Math.tan(a);
  };
}

function aboutX(angle: number): Quat {
  return { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) };
}

function multiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
