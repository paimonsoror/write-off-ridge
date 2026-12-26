import type { ColliderShape, Vec3 } from '../shared/contract.ts';
import type { Centerline } from './centerline.ts';
import { BARRIER_HALF_THICKNESS, BARRIER_HEIGHT, DIFFICULTY } from './course-plan.ts';
import type { BarrierPlan, BumpPlan, PropPlan, RampPlan, WashboardPlan } from './course-plan.ts';

/** A point on a hazard's side profile: height above the road at a distance. */
export interface Station {
  s: number;
  h: number;
}

/** How far solids are sunk below the road, so there is never a visible or physical crack. */
export const SINK = 0.3;
/** Ramps poke this far past their lip so their back face never coincides with a pit wall. */
const LIP_OVERHANG = 0.12;

/** Curved entry (parabola, tangent to the road) followed by a straight deck. */
export function rampStations(plan: RampPlan): Station[] {
  const slope = Math.tan((plan.angle * Math.PI) / 180);
  const curveLength = DIFFICULTY.rampEntryRadius * slope;
  const start = plan.lip - plan.straight - curveLength;
  const segments = Math.max(3, Math.round(plan.angle / 2.2));
  const stations: Station[] = [];
  for (let i = 0; i <= segments; i++) {
    const x = (curveLength * i) / segments;
    stations.push({ s: start + x, h: (slope * x * x) / (2 * curveLength) });
  }
  const deck = plan.straight + LIP_OVERHANG;
  stations.push({ s: plan.lip + LIP_OVERHANG, h: stations[segments].h + slope * deck });
  return stations;
}

/** Height of the take-off edge above the road. */
export function rampHeight(plan: RampPlan): number {
  const slope = Math.tan((plan.angle * Math.PI) / 180);
  return (DIFFICULTY.rampEntryRadius * slope * slope) / 2 + plan.straight * slope;
}

export function rampStart(plan: RampPlan): number {
  return plan.lip - plan.straight - DIFFICULTY.rampEntryRadius * Math.tan((plan.angle * Math.PI) / 180);
}

/** Rounded speed bump: a shallow arc whose ends dip just under the road. */
export function bumpStations(plan: BumpPlan): Station[] {
  const segments = 8;
  const stations: Station[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const w = 2 * u - 1;
    stations.push({ s: plan.s + plan.length * u, h: (plan.height + 0.012) * (1 - w * w) - 0.012 });
  }
  return stations;
}

/** Rolling ridges; the troughs sit just under the asphalt so only the crests show. */
export function washboardStations(plan: WashboardPlan): Station[] {
  const perRidge = 6;
  const count = plan.ridges * perRidge;
  const stations: Station[] = [];
  for (let i = 0; i <= count; i++) {
    const wave = Math.sin((Math.PI * i) / perRidge) ** 2;
    stations.push({ s: plan.s + (plan.pitch * i) / perRidge, h: (plan.height + 0.02) * wave - 0.02 });
  }
  return stations;
}

export function washboardLength(plan: WashboardPlan): number {
  return plan.ridges * plan.pitch;
}

function flatten(points: readonly Vec3[], origin: Vec3): Float32Array {
  const out = new Float32Array(points.length * 3);
  points.forEach((p, i) => {
    out[i * 3] = p.x - origin.x;
    out[i * 3 + 1] = p.y - origin.y;
    out[i * 3 + 2] = p.z - origin.z;
  });
  return out;
}

export interface PlacedShape {
  shape: ColliderShape;
  position: Vec3;
}

export function hull(points: readonly Vec3[]): PlacedShape {
  return { shape: { type: 'hull', points: flatten(points, points[0]) }, position: points[0] };
}

/**
 * One convex slab per profile segment: solid from the sides, exact on top. Each slab's leading
 * face slants back under the one before it, so a chassis scraping up the deck can only ever be
 * pushed up, never stopped dead by a joint.
 */
export function rampHulls(line: Centerline, plan: RampPlan): PlacedShape[] {
  const stations = rampStations(plan);
  const left = plan.lateral - plan.halfWidth;
  const right = plan.lateral + plan.halfWidth;
  const slabs: PlacedShape[] = [];
  for (let i = 1; i < stations.length; i++) {
    const p = stations[i - 1];
    const q = stations[i];
    const heel = i > 1 ? stations[i - 2].s : p.s - 1;
    const points: Vec3[] = [];
    for (const lateral of [left, right]) {
      points.push(
        line.point(p.s, lateral, p.h), line.point(q.s, lateral, q.h),
        line.point(heel, lateral, -SINK), line.point(q.s, lateral, -SINK),
      );
    }
    slabs.push(hull(points));
  }
  return slabs;
}

export function bumpHull(line: Centerline, plan: BumpPlan): PlacedShape {
  const points: Vec3[] = [];
  for (const lateral of [plan.lateral - plan.halfWidth, plan.lateral + plan.halfWidth]) {
    for (const station of bumpStations(plan)) points.push(line.point(station.s, lateral, station.h));
    // The base reaches out under the road for the same reason as a ramp's heel.
    points.push(line.point(plan.s - BUMP_HEEL, lateral, -0.15), line.point(plan.s + plan.length + BUMP_HEEL, lateral, -0.15));
  }
  return hull(points);
}

const BUMP_HEEL = 0.25;

export function washboardMesh(line: Centerline, plan: WashboardPlan): PlacedShape {
  const ridges = washboardStations(plan);
  const stations = [{ s: plan.s - 0.4, h: -0.16 }, ...ridges, { s: ridges[ridges.length - 1].s + 0.4, h: -0.16 }];
  const columns = Math.max(1, Math.round(plan.halfWidth / 2));
  const origin = line.point(plan.s, plan.lateral);
  const points: Vec3[] = [];
  for (const station of stations) {
    for (let c = 0; c <= columns; c++) {
      points.push(line.point(station.s, plan.lateral + plan.halfWidth * ((2 * c) / columns - 1), station.h));
    }
  }
  const stride = columns + 1;
  const indices: number[] = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let c = 0; c < columns; c++) {
      const a = i * stride + c;
      indices.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
    }
  }
  return {
    shape: { type: 'trimesh', vertices: flatten(points, origin), indices: new Uint32Array(indices) },
    position: origin,
  };
}

/** Top width as a fraction of the base. */
const BARRIER_TAPER = 0.55;

/**
 * Corners of a straight barrier run. Order: start then end; within each, base-left, base-right,
 * top-right, top-left as seen looking from start to end.
 */
export function barrierCorners(line: Centerline, plan: BarrierPlan): Vec3[] {
  const start = line.point(plan.s0, plan.lateral0);
  const end = line.point(plan.s1, plan.lateral1);
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  // Horizontal right of the run's own direction.
  const rx = -dz / length;
  const rz = dx / length;
  const corners: Vec3[] = [];
  for (const p of [start, end]) {
    for (const [side, y] of [[-1, -SINK], [1, -SINK], [BARRIER_TAPER, BARRIER_HEIGHT], [-BARRIER_TAPER, BARRIER_HEIGHT]]) {
      const offset = side * BARRIER_HALF_THICKNESS;
      corners.push({ x: p.x + rx * offset, y: p.y + y, z: p.z + rz * offset });
    }
  }
  return corners;
}

export function barrierHull(line: Centerline, plan: BarrierPlan): PlacedShape {
  return hull(barrierCorners(line, plan));
}

export interface PropShape {
  shape: Exclude<ColliderShape, { type: 'trimesh' }>;
  massKg: number;
  /** Height of the body origin above the road when standing. */
  standHeight: number;
}

export const BARREL_RADIUS = 0.3;
export const BARREL_HALF_HEIGHT = 0.45;
export const CONE_HALF_HEIGHT = 0.4;
export const CONE_HALF_BASE = 0.25;
export const CRATE_HALF = 0.45;

const conePoints = new Float32Array([
  -CONE_HALF_BASE, -CONE_HALF_HEIGHT, -CONE_HALF_BASE,
  CONE_HALF_BASE, -CONE_HALF_HEIGHT, -CONE_HALF_BASE,
  CONE_HALF_BASE, -CONE_HALF_HEIGHT, CONE_HALF_BASE,
  -CONE_HALF_BASE, -CONE_HALF_HEIGHT, CONE_HALF_BASE,
  -0.05, CONE_HALF_HEIGHT, -0.05,
  0.05, CONE_HALF_HEIGHT, -0.05,
  0.05, CONE_HALF_HEIGHT, 0.05,
  -0.05, CONE_HALF_HEIGHT, 0.05,
]);

export const PROP_SHAPES: Readonly<Record<PropPlan['kind'], PropShape>> = {
  barrel: {
    shape: { type: 'cylinder', halfHeight: BARREL_HALF_HEIGHT, radius: BARREL_RADIUS },
    massKg: 24,
    standHeight: BARREL_HALF_HEIGHT,
  },
  cone: { shape: { type: 'hull', points: conePoints }, massKg: 4, standHeight: CONE_HALF_HEIGHT },
  crate: {
    shape: { type: 'box', halfExtents: { x: CRATE_HALF, y: CRATE_HALF, z: CRATE_HALF } },
    massKg: 38,
    standHeight: CRATE_HALF,
  },
};
