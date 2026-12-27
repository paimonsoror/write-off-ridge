import type { Vec3 } from '../shared/contract.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import type { BodyFit } from './body-fit.ts';
import type { AeroStyle, BodyStyle, ExhaustStyle, FittedPart, NitrousStyle, Outlet } from './types.ts';

/** Bolt-ons never sit closer to level ground than this. */
const GROUND_GAP = 0.045;
/** Where a splitter would like to be. */
const CHIN_HEIGHT = 0.17;

export interface PartChoice {
  aero: AeroStyle | null;
  body: BodyStyle | null;
  exhaust: ExhaustStyle | null;
  nitrous: { style: NitrousStyle; ruptureSpeed: number } | null;
}

type Traits = Omit<FittedPart, 'id' | 'slot' | 'position' | 'halfExtents' | 'probes'>;
type Triple = readonly [number, number, number];

const vec = ([x, y, z]: Triple): Vec3 => ({ x, y, z });

function part(id: string, slot: FittedPart['slot'], lo: Triple, hi: Triple, probes: readonly Triple[], traits: Traits): FittedPart {
  return {
    id,
    slot,
    position: { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2 },
    halfExtents: { x: (hi[0] - lo[0]) / 2, y: (hi[1] - lo[1]) / 2, z: (hi[2] - lo[2]) / 2 },
    probes: probes.map(vec),
    ...traits,
  };
}

/** The same piece on both sides, right then left; armour given for the right swaps over. */
function pair(id: string, slot: FittedPart['slot'], lo: Triple, hi: Triple, probes: readonly Triple[], traits: Traits): FittedPart[] {
  const flip = ([x, y, z]: Triple): Triple => [-x, y, z];
  const { right } = traits.armor ?? {};
  return [
    part(`${id}_r`, slot, lo, hi, probes, traits),
    part(`${id}_l`, slot, [-hi[0], lo[1], lo[2]], [-lo[0], hi[1], hi[2]], probes.map(flip), {
      ...traits,
      ...(right === undefined ? {} : { armor: { left: right } }),
    }),
  ];
}

/** Every bolt-on for this loadout, sized to the car. The meshes in visual/ are built to fill these boxes. */
export function fitParts(choice: PartChoice, spec: VehicleSpec, rideHeight: number, fit: BodyFit): FittedPart[] {
  const floor = -spec.halfExtents.y - rideHeight + GROUND_GAP;
  return [
    ...aeroParts(choice.aero, spec, fit),
    ...bodyParts(choice.body, spec, fit, floor),
    ...exhaustParts(choice, fit, floor),
    ...nitrousParts(choice.nitrous, fit),
  ];
}

// ---------------------------------------------------------------- aero

function aeroParts(style: AeroStyle | null, spec: VehicleSpec, fit: BodyFit): FittedPart[] {
  const { lip, wing } = fit;
  const hx = spec.halfExtents.x;
  if (style === 'ducktail') {
    const top = lip.y + 0.085;
    return [
      part('ducktail', 'aero', [-lip.half, lip.y - 0.03, lip.z - 0.17], [lip.half, top, lip.z + 0.05],
        [[-lip.half, top, lip.z + 0.05], [lip.half, top, lip.z + 0.05]],
        { breakSpeed: 7, downforce: 42, drag: 0.02, massKg: 4 }),
    ];
  }
  if (style === 'wing') {
    const half = hx * 0.98;
    const y = wing.height;
    const z = wing.z + 0.12;
    return [
      part('track_wing', 'aero', [-half, wing.y - 0.01, z - 0.24], [half, y + 0.09, z + 0.2],
        [[-half, y + 0.09, z + 0.18], [half, y + 0.09, z + 0.18], [0, y + 0.04, z + 0.15]],
        { breakSpeed: 5, downforce: 165, drag: 0.17, massKg: 14 }),
    ];
  }
  if (style === 'table') {
    const half = hx * 1.22;
    const y = wing.table;
    const z = wing.z + 0.08;
    return [
      part('picnic_table', 'aero', [-half, wing.y - 0.01, z - 0.4], [half, y + 0.18, z + 0.4],
        [[-half, y + 0.18, z + 0.36], [half, y + 0.18, z + 0.36], [-half, y + 0.18, z - 0.3], [half, y + 0.18, z - 0.3]],
        { breakSpeed: 3.8, downforce: 340, drag: 0.4, massKg: 34 }),
    ];
  }
  return [];
}

// ---------------------------------------------------------------- body

/** Depth a side piece reaches out from the sill, so side pipes can sit clear of it. */
const SKIRT_DEPTH = 0.055;

function bodyParts(style: BodyStyle | null, spec: VehicleSpec, fit: BodyFit, floor: number): FittedPart[] {
  const { front, rear, nose, tail, sill } = fit;
  const side0 = front.z + front.r + 0.04;
  const side1 = rear.z - rear.r - 0.04;
  if (style === 'street') {
    // Reaches down to splitter height on a car that sits near the ground, within reason on one that doesn't.
    // In whole centimetres, so a drag of the ride height slider only needs a few different ones.
    const drop = Math.round(Math.min(0.16, Math.max(0.09, nose.y - (floor - GROUND_GAP + CHIN_HEIGHT))) * 100) / 100;
    const chin = Math.max(nose.y - drop, floor);
    const lip = nose.z - 0.15;
    const half = nose.half + 0.08;
    const hem = Math.max(sill.y - 0.08, floor);
    const out = sill.x + SKIRT_DEPTH;
    const keel = Math.max(tail.y - 0.13, floor);
    const inner = Math.min(tail.half - 0.08, spec.trackWidth / 2 - spec.wheelWidth / 2 - 0.05);
    const end = tail.z + 0.07;
    return [
      part('front_splitter', 'body', [-half, chin, lip], [half, (nose.frame?.hem ?? nose.y + 0.05) + 0.01, front.z - front.r - 0.01],
        [[0, chin, lip], [-half * 0.85, chin, lip + 0.12], [half * 0.85, chin, lip + 0.12]],
        { breakSpeed: 2.4, downforce: 42, drag: 0.02, massKg: 5, isFlexible: true }),
      ...pair('side_skirt', 'body', [sill.x - 0.08, hem, side0], [out, sill.y + 0.08, side1],
        [[out, hem, side0 + 0.05], [out, hem, (side0 + side1) / 2], [out, hem, side1 - 0.05]],
        { breakSpeed: 2.8, downforce: 10, drag: 0.004, massKg: 4, isFlexible: true }),
      part('rear_diffuser', 'body', [-inner, keel, rear.z + 0.1], [inner, tail.y + 0.02, end],
        [[-inner * 0.9, keel + 0.02, end - 0.12], [inner * 0.9, keel + 0.02, end - 0.12]],
        { breakSpeed: 3.2, downforce: 34, drag: 0.012, massKg: 6, isFlexible: true }),
    ];
  }
  if (style === 'wide') {
    const traits: Traits = { breakSpeed: 5.5, downforce: 5, drag: 0.026, massKg: 6 };
    return [['fender_front', front] as const, ['fender_rear', rear] as const].flatMap(([id, a]) => {
      const reach = a.r + 0.13;
      const out = a.x + FLARE_DEPTH;
      if (a.bogie) {
        const long = a.bogie + reach;
        return pair(id, 'body', [a.x - 0.42, a.y - 0.02, a.z - long], [out, a.y + reach, a.z + long],
          [[out, a.y + a.r, a.z - a.bogie], [out, a.y + a.r, a.z + a.bogie]], traits);
      }
      const low = Math.max(a.y - 0.02, sill.y - 0.02);
      return pair(id, 'body', [a.x - (a.isFlared ? 0.2 : 0.09), low, a.z - reach], [out, a.y + reach, a.z + reach],
        [[out, a.y + a.r * 0.75, a.z - a.r * 0.6], [out, a.y + a.r * 0.75, a.z + a.r * 0.6]], traits);
    });
  }
  if (style === 'armor') {
    const face = nose.bar - 0.11;
    const low = nose.y + 0.02;
    const high = nose.top + 0.07;
    // A lorry's bumper hangs lower than its sills.
    const belly = Math.min(Math.max(sill.y - 0.06, floor), nose.y - 0.03);
    const tubeY = Math.max(sill.y - 0.01, floor + 0.04);
    const out = sill.x + 0.13;
    return [
      part('bull_bar', 'body', [-nose.half, low, face], [nose.half, high, nose.bar + 0.3],
        [[-nose.half * 0.6, high, face], [nose.half * 0.6, high, face], [0, low, face]],
        { breakSpeed: 13, downforce: 0, drag: 0.035, massKg: 42, armor: { front: 0.6 } }),
      part('skid_plate', 'body', [-0.44, belly, nose.z + 0.02], [0.44, nose.y + 0.02, front.z + front.r + 0.1],
        [[-0.38, belly, front.z - 0.2], [0.38, belly, front.z - 0.2]],
        { breakSpeed: 9, downforce: 0, drag: 0.008, massKg: 28, armor: { wheels: 0.5 } }),
      ...pair('rock_slider', 'body', [sill.x - 0.2, tubeY - 0.045, side0], [out, tubeY + 0.05, side1],
        [[out, tubeY - 0.03, side0 + 0.12], [out, tubeY - 0.03, side1 - 0.12]],
        { breakSpeed: 9, downforce: 0, drag: 0.006, massKg: 17, armor: { right: 0.7 } }),
    ];
  }
  return [];
}

export const FLARE_DEPTH = 0.085;

// ---------------------------------------------------------------- exhaust

function exhaustParts(choice: PartChoice, fit: BodyFit, floor: number): FittedPart[] {
  const { front, rear, sill, tail, pipes, stack } = fit;
  const [px, py, pz] = pipes[0]!;
  switch (choice.exhaust) {
    case 'touring': {
      const y = Math.max(Math.min(tail.y, py) - 0.03, floor + 0.05);
      return [
        part('muffler', 'exhaust', [-0.3, y - 0.065, pz - 0.36], [0.3, y + 0.065, pz + 0.05],
          [[-0.25, y - 0.065, pz - 0.1], [0.25, y - 0.065, pz - 0.1]],
          { breakSpeed: 5, downforce: 0, drag: 0.002, massKg: 9 }),
      ];
    }
    case 'sport': {
      const xs = sportTips(pipes);
      const reach = Math.max(...xs.map(Math.abs)) + SPORT_RADIUS + 0.01;
      const least = pipes.length > 1 ? -reach : Math.min(...xs) - SPORT_RADIUS - 0.01;
      return [
        part('sport_tips', 'exhaust', [least, py - 0.07, pz - 0.2], [reach, py + 0.07, pz + 0.09],
          xs.map((x): Triple => [x, py - 0.06, pz + 0.08]),
          { breakSpeed: 5.5, downforce: 0, drag: 0.002, massKg: 2 }),
      ];
    }
    case 'straight':
      return [
        part('straight_pipe', 'exhaust', [px - 0.085, py - 0.085, pz - 0.5], [px + 0.085, py + 0.13, pz + 0.24],
          [[px, py - 0.06, pz], [px, py + 0.02, pz + 0.23]],
          { breakSpeed: 4.5, downforce: 0, drag: 0.003, massKg: 3 }),
      ];
    case 'side': {
      const { x, y } = sidePipeAt(choice.body, fit);
      const [z0, z1] = [front.z + front.r + 0.03, rear.z - rear.r - 0.05];
      const r = SIDE_PIPE_RADIUS;
      const low = Math.max(y - r - 0.015, floor);
      return pair('side_pipe', 'exhaust', [sill.x - 0.06, low, z0], [x + r + 0.05, y + r + 0.02, z1],
        [[x, low, z0 + 0.15], [x, low, (z0 + z1) / 2], [x + r, low, z1 - 0.1]],
        { breakSpeed: 3.4, downforce: 0, drag: 0.012, massKg: 8 });
    }
    case 'stacks': {
      const r = STACK_RADIUS;
      const top = stackTop(choice.aero, fit);
      return pair('stack', 'exhaust', [stack.x - r - 0.03, stack.y - 0.01, stack.z - r - 0.01], [stack.x + r + 0.01, top + 0.03, stack.z + 0.19],
        [[stack.x, top + 0.03, stack.z + 0.1], [stack.x + r, top - 0.25, stack.z]],
        { breakSpeed: 3.2, downforce: 0, drag: 0.028, massKg: 15 });
    }
    case null:
      return [];
  }
}

export const STACK_RADIUS = 0.07;

/** Stacks stop short of a table overhead. */
export const stackTop = (aero: AeroStyle | null, fit: BodyFit): number =>
  aero === 'table' ? Math.min(fit.stack.top, fit.wing.table - 0.2) : fit.stack.top;

export const SPORT_RADIUS = 0.056;
export const SIDE_PIPE_RADIUS = 0.046;

/** One big tip per factory pipe; cars with a single pipe get a pair. */
export function sportTips(pipes: BodyFit['pipes']): number[] {
  if (pipes.length > 1) return pipes.map((p) => Math.sign(p[0]) * Math.max(Math.abs(p[0]), SPORT_RADIUS + 0.006));
  const x = pipes[0]![0];
  return [x - SPORT_RADIUS - 0.004, x + SPORT_RADIUS + 0.004];
}

/** Centre of the side pipes, moved clear of whatever else is on the sills. */
export function sidePipeAt(body: BodyStyle | null, fit: BodyFit): { x: number; y: number } {
  const { x, y } = fit.sill;
  const r = SIDE_PIPE_RADIUS;
  if (body === 'street') return { x: x + SKIRT_DEPTH + r - 0.01, y: y + 0.035 };
  if (body === 'armor') return { x: x + r + 0.012, y: y + 0.095 };
  return { x: x + r + 0.012, y: y + 0.015 };
}

export function exhaustOutlets(choice: PartChoice, fit: BodyFit): Outlet[] {
  const { pipes, rear, stack } = fit;
  const [px, py, pz] = pipes[0]!;
  const sides = (x: number, y: number, z: number, dx: number, dy: number, dz: number): Outlet[] =>
    [1, -1].map((s) => ({ position: vec([x * s, y, z]), direction: vec([dx * s, dy, dz]) }));
  switch (choice.exhaust) {
    case 'sport':
      return sportTips(pipes).map((x) => ({ position: vec([x, py, pz + 0.09]), direction: vec([0, 0, 1]) }));
    case 'straight':
      return [{ position: vec([px, py + 0.055, pz + 0.24]), direction: vec([0, 0.26, 0.966]) }];
    case 'side': {
      const { x, y } = sidePipeAt(choice.body, fit);
      return sides(x + 0.05, y, rear.z - rear.r - 0.07, 0.72, 0, 0.694);
    }
    case 'stacks':
      return sides(stack.x, stackTop(choice.aero, fit), stack.z + 0.17, 0, 0.5, 0.866);
    default:
      return pipes.map(([x, y, z]) => ({ position: vec([x, y, z]), direction: vec([0, 0, 1]) }));
  }
}

// ---------------------------------------------------------------- nitrous

/** Bottle radius and full length per system. */
export const BOTTLES: Readonly<Record<NitrousStyle, { radius: number; length: number; massKg: number }>> = {
  bottle: { radius: 0.066, length: 0.46, massKg: 9 },
  twin: { radius: 0.074, length: 0.52, massKg: 24 },
  tank: { radius: 0.15, length: 0.98, massKg: 64 },
};
/** Gap between whatever the bottle is strapped to and the bottle itself. */
export const CRADLE = 0.02;

function nitrousParts(system: PartChoice['nitrous'], fit: BodyFit): FittedPart[] {
  if (!system) return [];
  const { radius: r, length, massKg } = BOTTLES[system.style];
  const isTank = system.style === 'tank';
  const at = isTank ? { x: 0, along: 'z' as const, ...fit.roof } : fit.bottle;
  // Twins lie side by side.
  const depth = system.style === 'twin' ? 2 * r + 0.03 : r + 0.02;
  const [hx, hz] = at.along === 'x' ? [length / 2, depth] : [depth, length / 2];
  const top = at.y + CRADLE + 2 * r;
  return [
    part('nitrous_bottle', 'nitrous', [at.x - hx, at.y - 0.03, at.z - hz], [at.x + hx, top + 0.015, at.z + hz],
      [[at.x - hx * 0.8, top, at.z - hz * 0.8], [at.x + hx * 0.8, top, at.z + hz * 0.8]],
      // A direct hit that could knock it off always sets off whatever gas is left first.
      { breakSpeed: system.ruptureSpeed, downforce: 0, drag: isTank ? 0.07 : 0.006, massKg }),
  ];
}
