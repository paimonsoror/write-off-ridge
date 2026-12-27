import type { ModLoadout, ModSlot, VehicleModelId, Vec3 } from '../shared/contract.ts';
import type { FittedPart } from './types.ts';

type Triple = readonly [number, number, number];

interface Fixture {
  id: string;
  /** Corners of the box around it, chassis space. Its mesh, in src/vehicles/cars, fills this. */
  lo: Triple;
  hi: Triple;
  breakSpeed: number;
  massKg: number;
  drag?: number;
  /** Makes room for a mod in this slot. */
  yieldsTo?: ModSlot;
}

/** One on each side; the box is the right-hand one. */
const pair = (f: Fixture): Fixture[] => [
  { ...f, id: `${f.id}_r` },
  { ...f, id: `${f.id}_l`, lo: [-f.hi[0], f.lo[1], f.lo[2]], hi: [-f.lo[0], f.hi[1], f.hi[2]] },
];

/** What a vehicle leaves the factory with and does not expect to keep. */
export const FIXTURES: Readonly<Partial<Record<VehicleModelId, readonly Fixture[]>>> = {
  family_suv: [
    { id: 'roof_box', lo: [-0.68, 0.69, -0.62], hi: [0.68, 1.08, 1.5], breakSpeed: 4.5, massKg: 55, drag: 0.12 },
    { id: 'bikes', lo: [-0.68, -0.44, 2.46], hi: [0.68, 0.42, 2.97], breakSpeed: 3.6, massKg: 28, drag: 0.05 },
  ],
  crew_cab: [
    { id: 'ladder_rack', lo: [-0.92, 0.12, -1.52], hi: [0.92, 1.17, 3.02], breakSpeed: 5, massKg: 95, drag: 0.14 },
    { id: 'toolbox', lo: [-0.86, -0.04, 0.74], hi: [0.86, 0.32, 1.23], breakSpeed: 7, massKg: 70 },
    { id: 'mixer', lo: [-0.1, -0.26, 1.36], hi: [0.74, 0.72, 2.06], breakSpeed: 5.5, massKg: 60 },
    { id: 'barrow', lo: [-0.76, -0.26, 1.14], hi: [0.02, 0.5, 2.8], breakSpeed: 4.5, massKg: 18 },
    { id: 'cones', lo: [-0.84, -0.26, 2.28], hi: [0.68, 1.0, 2.78], breakSpeed: 4, massKg: 9 },
  ],
  semi: [
    ...pair({ id: 'stack', lo: [0.94, -1.0, 0.07], hi: [1.14, 1.7, 0.31], breakSpeed: 6, massKg: 45, drag: 0.03, yieldsTo: 'exhaust' }),
    ...pair({ id: 'tank', lo: [0.5, -1.51, -1.25], hi: [1.09, -0.92, -0.11], breakSpeed: 7, massKg: 180, yieldsTo: 'body' }),
    { id: 'visor', lo: [-0.94, 0.8, -1.64], hi: [0.94, 1.02, -1.06], breakSpeed: 4.5, massKg: 14, drag: 0.03 },
    { id: 'deflector', lo: [-0.91, 1.0, -1.06], hi: [0.91, 1.87, 0.07], breakSpeed: 5, massKg: 50, yieldsTo: 'aero' },
  ],
  school_bus: [
    { id: 'stop_arm', lo: [-1.21, -0.46, -1.74], hi: [-1.16, 0.06, -1.1], breakSpeed: 3, massKg: 8 },
    { id: 'hatch', lo: [-0.44, 1.1, -0.74], hi: [0.44, 1.23, 0.14], breakSpeed: 5, massKg: 14 },
    { id: 'lunch', lo: [-0.05, 1.08, 0.36], hi: [0.6, 1.32, 0.97], breakSpeed: 2, massKg: 2 },
  ],
  motorhome: [
    ...pair({ id: 'wall', lo: [0.95, -0.65, -0.93], hi: [1.14, 1.11, 3.33], breakSpeed: 5, massKg: 60 }),
    { id: 'awning', lo: [1.06, 0.49, -0.54], hi: [1.62, 1.1, 2.94], breakSpeed: 3, massKg: 22, drag: 0.1 },
    { id: 'ac', lo: [-0.37, 1.14, -0.26], hi: [0.37, 1.43, 0.64], breakSpeed: 5, massKg: 38, drag: 0.03 },
    { id: 'dish', lo: [0.05, 1.11, 1.49], hi: [0.74, 1.9, 2.06], breakSpeed: 3.5, massKg: 9, drag: 0.03, yieldsTo: 'aero' },
    { id: 'spare', lo: [-0.84, -0.51, 3.68], hi: [-0.05, 0.27, 3.91], breakSpeed: 5, massKg: 24 },
    { id: 'ladder', lo: [0.39, -0.51, 3.41], hi: [0.85, 1.29, 3.82], breakSpeed: 4, massKg: 11 },
  ],
  stretch_limo: [
    { id: 'tiara', lo: [-0.46, 0.52, -0.94], hi: [0.46, 0.97, -0.23], breakSpeed: 3, massKg: 7, drag: 0.03 },
    { id: 'sunroof', lo: [-0.4, 0.53, 0.13], hi: [0.4, 0.85, 1.07], breakSpeed: 4.5, massKg: 14, drag: 0.02 },
    { id: 'aerial', lo: [-0.43, 0.09, 3.35], hi: [0.43, 0.44, 3.65], breakSpeed: 3.5, massKg: 3, yieldsTo: 'aero' },
    { id: 'ribbon', lo: [-0.75, 0.1, -3.47], hi: [0.75, 0.29, -2.99], breakSpeed: 3, massKg: 2 },
    { id: 'cans', lo: [-0.56, -0.57, 4.2], hi: [0.58, -0.29, 4.91], breakSpeed: 2.5, massKg: 1 },
  ],
  fire_engine: [
    { id: 'ladder_a', lo: [-0.56, 1.05, -3.31], hi: [0.56, 1.31, 3.87], breakSpeed: 7, massKg: 210, drag: 0.04 },
    { id: 'ladder_b', lo: [-0.44, 1.29, -3.73], hi: [0.44, 1.47, 3.51], breakSpeed: 5.5, massKg: 150, drag: 0.03 },
    { id: 'ladder_c', lo: [-0.44, 1.43, -4.48], hi: [0.44, 1.89, 3.11], breakSpeed: 4, massKg: 120, drag: 0.04 },
    { id: 'lightbar', lo: [-0.86, 1.13, -3.44], hi: [0.86, 1.34, -3.16], breakSpeed: 4.5, massKg: 18, drag: 0.02 },
    ...pair({ id: 'locker', lo: [1.07, -0.61, -0.84], hi: [1.19, 0.94, 1.66], breakSpeed: 4.5, massKg: 35 }),
    { id: 'reel', lo: [-0.36, -0.72, 3.99], hi: [0.36, 0.32, 4.61], breakSpeed: 4.5, massKg: 60 },
    { id: 'bell', lo: [0.58, -0.67, -4.58], hi: [0.86, -0.22, -4.27], breakSpeed: 3.5, massKg: 12 },
  ],
  ice_cream_truck: [
    { id: 'cone', lo: [-0.39, 0.98, -0.81], hi: [0.39, 2.65, -0.02], breakSpeed: 3.5, massKg: 85, drag: 0.12 },
    { id: 'awning', lo: [0.89, 0.4, -0.43], hi: [1.38, 0.91, 1.23], breakSpeed: 3, massKg: 14, drag: 0.05 },
    { id: 'menu', lo: [0.92, -0.64, -0.21], hi: [0.99, -0.12, 1.01], breakSpeed: 3.5, massKg: 6 },
    { id: 'horn', lo: [-0.26, 0.97, -1.45], hi: [0.26, 1.28, -1.07], breakSpeed: 4, massKg: 8, drag: 0.02 },
    { id: 'sign', lo: [-0.66, 0.93, 1.86], hi: [0.66, 1.35, 1.94], breakSpeed: 4, massKg: 10, drag: 0.04, yieldsTo: 'aero' },
    ...pair({ id: 'lolly', lo: [0.92, -0.58, 1.67], hi: [1.0, 0.37, 2.05], breakSpeed: 3.5, massKg: 5 }),
  ],
};

const toPart = ({ id, lo, hi, breakSpeed, massKg, drag }: Fixture): FittedPart => {
  const position: Vec3 = { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2 };
  const halfExtents: Vec3 = { x: (hi[0] - lo[0]) / 2, y: (hi[1] - lo[1]) / 2, z: (hi[2] - lo[2]) / 2 };
  // All of these stand on top or hang off an end or a side, so the far corners meet things first.
  const probes = [lo[2], hi[2]].flatMap((z) => [lo[0], hi[0]].map((x): Vec3 => ({ x: x * 0.98, y: hi[1], z })));
  return { id, slot: 'fixture', position, halfExtents, probes, breakSpeed, downforce: 0, drag: drag ?? 0.01, massKg };
};

/** `fitted` is what is still on beside these mods; `all` is what the factory weight counts. */
export function fixturesFor(modelId: VehicleModelId, mods: ModLoadout): { fitted: readonly FittedPart[]; all: readonly FittedPart[] } {
  const list = FIXTURES[modelId] ?? [];
  return { fitted: list.filter((f) => !f.yieldsTo || !mods[f.yieldsTo]).map(toPart), all: list.map(toPart) };
}
