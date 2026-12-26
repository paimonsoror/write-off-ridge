import type { VehicleModelId } from '../shared/contract.ts';

interface Arch {
  z: number;
  y: number;
  r: number;
  /** Outermost bodywork beside the wheel, and the skin right above the axle. */
  x: number;
  top: number;
  /** The car comes with a flare here that a bigger one has to cover. */
  isFlared?: boolean;
}

/** A nose that ends in open tubework: the sheet metal stops higher than `nose.y`. */
interface NoseFrame {
  /** Lower edge of the sheet metal at the wing's front leg and across the front. */
  hem: number;
  /** Has a bull bar and lamps already. */
  hasBar: boolean;
}

/**
 * Where things bolt on, chassis space, right-hand side. Measured off the finished meshes, which
 * physics can't load; visual.test.ts fails if a car is remodelled and these go stale.
 */
export interface BodyFit {
  front: Arch;
  rear: Arch;
  /** Lower edge of the nose: how far forward, how low, how wide. `bar` is the foremost bumper, `top` the bonnet's leading edge. */
  nose: { z: number; y: number; half: number; bar: number; top: number; frame?: NoseFrame };
  tail: { z: number; y: number; half: number };
  /** Lowest edge between the wheels. */
  sill: { x: number; y: number };
  /** Trailing edge of the boot lid, tailgate or roof: where a ducktail sits. */
  lip: { z: number; y: number; half: number };
  /** Wing uprights: feet at (x, y, z). `height` is the track wing's plane, `table` the tall one's. */
  wing: { x: number; y: number; z: number; height: number; table: number };
  /** Factory tailpipes. */
  pipes: readonly (readonly [number, number, number])[];
  stack: { x: number; y: number; z: number; top: number };
  /** Bottle cradle. `along` is the bottle's axis. */
  bottle: { x: number; y: number; z: number; along: 'x' | 'z' };
  roof: { y: number; z: number };
  /** Purge nozzle at the base of the windscreen. */
  purge: readonly [number, number, number];
}

export const BODY_FIT: Readonly<Record<VehicleModelId, BodyFit>> = {
  '86_coupe': {
    front: { z: -1.2, y: -0.5, r: 0.35, x: 0.795, top: 0.052 },
    rear: { z: 1.2, y: -0.5, r: 0.35, x: 0.8, top: 0.107 },
    nose: { z: -1.96, y: -0.458, half: 0.74, bar: -2.08, top: -0.005 },
    tail: { z: 1.96, y: -0.42, half: 0.74 },
    sill: { x: 0.764, y: -0.51 },
    lip: { z: 1.955, y: 0.1, half: 0.68 },
    wing: { x: 0.5, y: 0.108, z: 1.78, height: 0.5, table: 1.02 },
    pipes: [[0.46, -0.44, 2.05]],
    stack: { x: 0.62, y: 0.11, z: 1.45, top: 0.98 },
    bottle: { x: 0, y: 0.122, z: 1.52, along: 'x' },
    roof: { y: 0.545, z: 0.32 },
    purge: [0.5, 0.09, -0.86],
  },
  v12_wedge: {
    front: { z: -1.25, y: -0.28, r: 0.372, x: 0.93, top: 0.124 },
    rear: { z: 1.25, y: -0.28, r: 0.385, x: 0.978, top: 0.244 },
    nose: { z: -2.03, y: -0.33, half: 0.86, bar: -2.1, top: -0.185 },
    tail: { z: 1.92, y: -0.26, half: 0.92 },
    sill: { x: 0.885, y: -0.42 },
    lip: { z: 2.005, y: 0.216, half: 0.86 },
    wing: { x: 0.56, y: 0.21, z: 1.8, height: 0.62, table: 1.06 },
    pipes: [[0.15, -0.225, 2.02], [-0.15, -0.225, 2.02]],
    stack: { x: 0.72, y: 0.236, z: 1.12, top: 0.98 },
    bottle: { x: 0, y: 0.238, z: 1.4, along: 'x' },
    roof: { y: 0.428, z: 0.26 },
    purge: [0.46, 0.13, -1.12],
  },
  muscle_gt: {
    front: { z: -1.39, y: -0.485, r: 0.405, x: 0.944, top: 0.128 },
    rear: { z: 1.39, y: -0.485, r: 0.415, x: 0.968, top: 0.225 },
    nose: { z: -2.236, y: -0.44, half: 0.84, bar: -2.42, top: 0.075 },
    tail: { z: 2.23, y: -0.37, half: 0.84 },
    sill: { x: 0.858, y: -0.52 },
    lip: { z: 2.29, y: 0.168, half: 0.79 },
    wing: { x: 0.56, y: 0.202, z: 2.06, height: 0.6, table: 1.1 },
    pipes: [[0.55, -0.42, 2.32], [-0.55, -0.42, 2.32]],
    stack: { x: 0.74, y: 0.223, z: 1.72, top: 1.02 },
    bottle: { x: 0, y: 0.213, z: 1.98, along: 'x' },
    roof: { y: 0.562, z: 0.42 },
    purge: [0.52, 0.15, -0.78],
  },
  hyper_halo: {
    front: { z: -1.35, y: -0.28, r: 0.385, x: 0.965, top: 0.157 },
    rear: { z: 1.35, y: -0.28, r: 0.39, x: 0.992, top: 0.245 },
    nose: { z: -2.25, y: -0.425, half: 0.84, bar: -2.26, top: -0.16 },
    tail: { z: 2.06, y: -0.24, half: 0.86 },
    sill: { x: 0.907, y: -0.445 },
    lip: { z: 2.19, y: 0.186, half: 0.72 },
    wing: { x: 0.5, y: 0.178, z: 1.86, height: 0.62, table: 1.08 },
    pipes: [[0.085, 0, 2.24], [-0.085, 0, 2.24]],
    stack: { x: 0.8, y: 0.246, z: 1.3, top: 0.98 },
    bottle: { x: 0.32, y: 0.2, z: 1.55, along: 'z' },
    roof: { y: 0.458, z: 0.14 },
    purge: [0.4, 0.08, -1.24],
  },
  baja_hauler: {
    front: { z: -1.525, y: -0.64, r: 0.575, x: 0.993, top: 0.1, isFlared: true },
    rear: { z: 1.525, y: -0.64, r: 0.575, x: 0.992, top: 0.094, isFlared: true },
    nose: { z: -2.36, y: -0.395, half: 0.78, bar: -2.53, top: 0.09, frame: { hem: -0.2, hasBar: true } },
    tail: { z: 2.42, y: -0.3, half: 0.82 },
    sill: { x: 0.962, y: -0.55 },
    lip: { z: 2.415, y: 0.14, half: 0.78 },
    wing: { x: 0.82, y: 0.139, z: 2.2, height: 0.82, table: 1.32 },
    pipes: [[0.6, -0.36, 2.14]],
    stack: { x: 0.44, y: 0.1, z: 0.725, top: 1.12 },
    bottle: { x: 0, y: 0.1, z: 0.8, along: 'x' },
    roof: { y: 0.628, z: 0.3 },
    purge: [0.55, 0.17, -0.98],
  },
  micro_van: {
    front: { z: -0.975, y: -0.8, r: 0.325, x: 0.693, top: -0.34 },
    rear: { z: 0.975, y: -0.8, r: 0.325, x: 0.697, top: -0.3 },
    nose: { z: -1.515, y: -0.725, half: 0.6, bar: -1.61, top: -0.12 },
    tail: { z: 1.53, y: -0.727, half: 0.64 },
    sill: { x: 0.659, y: -0.76 },
    lip: { z: 1.44, y: 0.735, half: 0.57 },
    wing: { x: 0.5, y: 0.748, z: 1.31, height: 1.06, table: 1.5 },
    pipes: [[0.42, -0.7, 1.57]],
    stack: { x: 0.77, y: -0.42, z: 0.95, top: 1.2 },
    bottle: { x: 0, y: 0.83, z: 1.2, along: 'x' },
    roof: { y: 0.83, z: 0.45 },
    purge: [0.44, 0.01, -1.48],
  },
};
