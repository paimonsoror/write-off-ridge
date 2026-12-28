import type { Vec3, VehicleConfig } from '../shared/contract.ts';

/** One place to crash on purpose, a few rounds at a time. */
export interface CrashSpec {
  /** Stable, for saves: "fair_wear". */
  id: string;
  name: string;
  brief: string;
  rounds: number;
}

/** A claim form to drive through. Every one before the first crash makes the crash worth more. */
export interface FormPlan {
  d: number;
  x: number;
}

export type ThingKind = 'bollard' | 'half_ramp' | 'slant' | 'kerb' | 'ball' | 'car';

/** Something to hit. `d` metres down the yard, `x` metres right of its middle. */
export interface ThingPlan {
  kind: ThingKind;
  d: number;
  x: number;
  /** Radians, + is to the left. */
  yaw?: number;
  /** Half width of what lies across. */
  half?: number;
  /** Of a bollard. */
  radius?: number;
  height?: number;
}

/** Can be knocked about. The rest is there to stay. */
export const isLoose = ({ kind }: ThingPlan): boolean => kind === 'ball' || kind === 'car';

export interface CrashPlan {
  spec: CrashSpec;
  /** Metres down for every metre along the slope's own ground. */
  grade: number;
  lengthM: number;
  /** Half width of the flat floor. Beyond it the banks curve up and throw things back. */
  half: number;
  bankHeight: number;
  forms: readonly FormPlan[];
  /** Where the big one waits. */
  finaleM: number;
  things: readonly ThingPlan[];
}

/** The same for everybody: nothing levels a machine in the air, and wrecks bounce. */
export const CRASH_CONFIG: Pick<VehicleConfig, 'airControl' | 'crashBounce'> = { airControl: 'off', crashBounce: 0.8 };
/** Everybody comes out of the catapult this fast, and is kept at it until something goes wrong. */
export const CATAPULT_KMH = 85;
/** Driven through if the middle of the machine is this near the middle of the form. */
export const FORM_HALF = 1.5;

const DEG = Math.PI / 180;
const SLANT = 24 * DEG;

/** Hazards stand where the lazy line goes, so whoever wants all four forms has to steer. */
export const CRASH_PLANS: readonly CrashPlan[] = [
  {
    spec: { id: 'fair_wear', name: 'Fair Wear and Tear', brief: 'Collect the forms. Then have the accident.', rounds: 3 },
    grade: 0.16,
    lengthM: 262,
    half: 6.5,
    bankHeight: 5,
    forms: [{ d: 42, x: -2.6 }, { d: 76, x: 1.2 }, { d: 110, x: -1.4 }, { d: 144, x: 2.4 }],
    finaleM: 184,
    things: [
      { kind: 'bollard', d: 42, x: 0.4 }, { kind: 'slant', d: 42, x: 4.8, yaw: SLANT },
      { kind: 'half_ramp', d: 76, x: -2.6 }, { kind: 'bollard', d: 76, x: 4.2 },
      { kind: 'slant', d: 110, x: 2, yaw: SLANT }, { kind: 'bollard', d: 110, x: -4.6 },
      { kind: 'kerb', d: 144, x: -2.2, half: 2.2 }, { kind: 'bollard', d: 144, x: 5.4 },
      // The finale: a roll, a somersault or a cartwheel.
      { kind: 'half_ramp', d: 184, x: -4.3 }, { kind: 'bollard', d: 184, x: 0.2, radius: 0.6, height: 1.6 }, { kind: 'slant', d: 184, x: 4.6, yaw: SLANT },
      { kind: 'ball', d: 204, x: -4.2 }, { kind: 'ball', d: 206, x: 0 }, { kind: 'ball', d: 204, x: 4.2 },
      { kind: 'car', d: 224, x: 0.2, yaw: 80 * DEG },
      { kind: 'car', d: 242, x: -4.4, yaw: 90 * DEG }, { kind: 'ball', d: 244, x: 0.2 }, { kind: 'car', d: 242, x: 4.8, yaw: 90 * DEG },
    ],
  },
];

export const CRASH_TESTS: readonly CrashSpec[] = CRASH_PLANS.map(({ spec }) => spec);
export const isCrashTest = (id: string | null): boolean => CRASH_TESTS.some((spec) => spec.id === id);

export function crashPlan(id: string): CrashPlan {
  const plan = CRASH_PLANS.find(({ spec }) => spec.id === id);
  if (!plan) throw new Error(`No crash test called ${id}`);
  return plan;
}

export const BOLLARD = { radius: 0.45, height: 1.3 } as const;
export const SLANT_WALL = { halfThick: 0.22, height: 0.9, halfLong: 2.5 } as const;
export const KERB = { height: 0.6, halfDeep: 0.5 } as const;
export const BALL = { radius: 1.5, massKg: 60 } as const;

/** Side view of half a ramp: metres before its lip, and height. Curved at the foot, so that nothing stops dead. */
export const HALF_RAMP = { halfWidth: 0.75, angle: 24 * DEG, straight: 1.6, radius: 14 } as const;
export function halfRampProfile(): { back: number; h: number }[] {
  const { angle, straight, radius } = HALF_RAMP;
  const tan = Math.tan(angle), curve = radius * tan, steps = 8;
  const list = Array.from({ length: steps + 1 }, (_, i) => {
    const x = (curve * i) / steps;
    return { back: straight + curve - x, h: (tan * x * x) / (2 * curve) };
  });
  return [...list, { back: 0, h: list[steps]!.h + tan * straight }];
}

/** How high the ground curves up, this far from the middle. */
export const bankAt = ({ half, bankHeight }: CrashPlan, x: number): number => Math.min(bankHeight, Math.max(0, Math.abs(x) - half) ** 2 / 9);
/** Where the banks end and the fence stands. */
export const reachOfBanks = ({ half, bankHeight }: CrashPlan): number => half + Math.sqrt(bankHeight * 9);

/** The yard is one even slope: its own axes (down it, across, off the ground) to the world's. */
export class Slope {
  readonly sin: number;
  readonly cos: number;

  constructor(grade: number) {
    const angle = Math.atan(grade);
    this.sin = Math.sin(angle);
    this.cos = Math.cos(angle);
  }

  at(d: number, x: number, h: number): Vec3 {
    return { x, y: h * this.cos - d * this.sin, z: -d * this.cos - h * this.sin };
  }

  locate({ x, y, z }: Vec3): { distance: number; lateral: number; height: number } {
    return { distance: -y * this.sin - z * this.cos, lateral: x, height: y * this.cos - z * this.sin };
  }
}
