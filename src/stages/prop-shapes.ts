import type { ColliderShape, DynamicPropSpec } from '../shared/contract.ts';
import { PROP_SHAPES } from '../track/hazard-shapes.ts';

/** Sheep only live on the downhill courses, and beach balls in the crash tests. */
export type PropKind = Exclude<DynamicPropSpec['kind'], 'sheep' | 'ball'>;

export interface PropShape {
  shape: Exclude<ColliderShape, { type: 'trimesh' }>;
  massKg: number;
  /** Height of the body's origin above whatever it stands on. */
  standHeight: number;
}

/** Outside sizes in the prop's own axes: z along its length. The view builds its models to fit. */
export const CAR = { halfWidth: 0.88, height: 1.42, halfLength: 2.1, belt: 0.86 } as const;
export const CONTAINER = { halfLength: 6.1, halfHeight: 1.3, halfDepth: 1.22 } as const;
export const BUS = { halfWidth: 1.25, halfHeight: 2.15, halfLength: 5.4 } as const;
export const CARAVAN = { halfWidth: 1.1, halfHeight: 1.15, halfLength: 2.7 } as const;
export const BOAT = { halfWidth: 1.35, halfLength: 4.1, height: 2.3 } as const;
export const CABINET = { halfWidth: 0.8, halfHeight: 1.45, halfDepth: 0.85 } as const;

function carHull(): Float32Array {
  const { halfWidth: w, height, halfLength: l, belt } = CAR;
  const middle = height / 2;
  const points: number[] = [];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      // Down to the bottom of the tyres, then up to the bumper.
      points.push(x * w * 0.94, -middle, z * l * 0.7, x * w * 0.96, 0.3 - middle, z * l * 0.98, x * w, belt - middle, z * l);
    }
    // Cabin, a little behind the middle.
    points.push(x * w * 0.74, height - middle, -0.3, x * w * 0.74, height - middle, 1.15);
  }
  return new Float32Array(points);
}

function caravanHull(): Float32Array {
  const { halfWidth: w, halfHeight: h, halfLength: l } = CARAVAN;
  const points: number[] = [];
  for (const x of [-w, w]) for (const [y, z] of [[-h, l * 0.86], [-h, -l * 0.86], [-h * 0.1, l], [-h * 0.1, -l], [h * 0.8, l * 0.84], [h * 0.8, -l * 0.84], [h, l * 0.6], [h, -l * 0.6]] as const) points.push(x, y, z);
  return new Float32Array(points);
}

/** Hull and cabin as one lump; bow toward -z. */
function boatHull(): Float32Array {
  const { halfWidth: w, halfLength: l, height } = BOAT;
  const m = height / 2;
  const points: number[] = [0, 0.62 * height - m, -l, 0, 0.3 * height - m, -l * 0.8];
  for (const x of [-1, 1]) {
    points.push(x * w * 0.45, -m, -l * 0.35, x * w * 0.5, -m, l * 0.86);
    points.push(x * w, 0.5 * height - m, -l * 0.15, x * w * 0.88, 0.5 * height - m, l);
    points.push(x * w * 0.6, m, -l * 0.1, x * w * 0.6, m, l * 0.45);
  }
  return new Float32Array(points);
}

export const STAGE_PROPS: Readonly<Record<PropKind, PropShape>> = {
  barrel: PROP_SHAPES.barrel,
  cone: PROP_SHAPES.cone,
  crate: PROP_SHAPES.crate,
  car: { shape: { type: 'hull', points: carHull() }, massKg: 950, standHeight: CAR.height / 2 },
  container: {
    shape: { type: 'box', halfExtents: { x: CONTAINER.halfDepth, y: CONTAINER.halfHeight, z: CONTAINER.halfLength } },
    massKg: 3600,
    standHeight: CONTAINER.halfHeight,
  },
  bus: {
    shape: { type: 'box', halfExtents: { x: BUS.halfWidth, y: BUS.halfHeight, z: BUS.halfLength } },
    massKg: 6500,
    standHeight: BUS.halfHeight,
  },
  caravan: { shape: { type: 'hull', points: caravanHull() }, massKg: 520, standHeight: CARAVAN.halfHeight },
  boat: { shape: { type: 'hull', points: boatHull() }, massKg: 1500, standHeight: BOAT.height / 2 },
  cabinet: {
    shape: { type: 'box', halfExtents: { x: CABINET.halfWidth, y: CABINET.halfHeight, z: CABINET.halfDepth } },
    // Full.
    massKg: 240,
    standHeight: CABINET.halfHeight,
  },
};
