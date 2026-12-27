import type { BridgeSpec } from './bridge.ts';
import type { WeatherSound } from '../shared/contract.ts';
import type { WeatherSpec } from '../weather/patches.ts';
import type { CoursePlan } from './course-plan.ts';

/**
 * Everything that makes one course differ from another. The rest of `src/track/` builds whatever it
 * is given, so a new course is a new file in `courses/`. Plain data: this must load without a browser.
 * Colours are sRGB hex.
 */
export interface CourseSpec {
  readonly id: string;
  readonly name: string;
  /** Where it is and what the sky is doing, for menus. */
  readonly place: string;
  readonly forecast: string;
  /** For the menu's pictogram. */
  readonly sign: 'sun' | 'snow' | 'drizzle' | 'downpour' | 'fog' | 'wind' | 'storm';
  readonly lengthM: number;
  /** Winter packs the road with snow, caps everything with it and hangs ice from the arches. */
  readonly season: 'summer' | 'winter';
  /** One dry line for the picker. */
  readonly brief: string;
  readonly plan: (seed: number) => CoursePlan;
  readonly land: LandSpec;
  readonly paint: PaintSpec;
  readonly plants: PlantSpec;
  readonly sky: SkySpec;
  readonly light: LightSpec;
  readonly signs: SignSpec;
  readonly weather: WeatherSpec | null;
  readonly sound: WeatherSound | null;
}

export interface IdolSpec {
  s: number;
  /** Metres to a unit; a face is about 7 by 10 units. */
  size: number;
}

export interface LandSpec {
  /** Height of the finish above the water. */
  seaBelowFinish: number;
  /** Scales the wall beside the road. */
  cliffHeight: number;
  /** How far the mountain climbs above the wall, and how much of that is sharp peaks. */
  ridge: number;
  peaks: number;
  /** Height of the ground at the foot of the cliff: a flat verge, or a bank to ride up. */
  bank: number;
  /** Stretches with nothing on either side: a deck over the water, with a rail along both edges. A gap in one has no floor. */
  open?: readonly (readonly [number, number])[];
  /** What carries the deck of an open stretch. */
  bridge?: BridgeSpec;
  /** Where the road runs under rock, and how deep each arch is along the road. */
  arches: readonly number[];
  archHalfDepth: number;
  /** Water down the cliff. */
  falls: readonly number[];
  /** What is out over the valley. */
  life: 'bay' | 'balloons' | 'sails' | 'none';
  /** Arches with a waterfall across the road, by their place in `arches`. */
  curtains?: readonly number[];
  /** Stone faces in the cliff with water coming out of their mouths. */
  idols?: readonly IdolSpec[];
  /** Towers of rock standing in the valley. */
  stacks?: number;
  /** Heather on earth instead of a cliff: the colour of the cut bank along the road, and how far each step above it lies back, m. */
  turf?: { cut: number; back: number };
  /** Dry stone walls where the steel rails would be, and standing stones where the concrete would. */
  masonry?: { wall: readonly number[]; stone: number };
  /** Where a rainbow comes down, distance and lateral: a real one, that you can reach. */
  rainbow?: readonly [number, number];
}

export interface PaintSpec {
  /** Verges, ledges and cliff tops. */
  cover: readonly [number, number, number];
  /** Along the asphalt and at the cliff foot, where the cover wears thin. */
  verge: number;
  /** Share of the cliff's ledges and of the outer slope that carry cover. */
  ledgeCover: number;
  slopeCover: number;
  pitWall: number;
  pitFloor: number;
  dropFace: number;
  slope: readonly [number, number, number];
  /** Beds of the cliff, in order; they dip through the road's descent. */
  strata: readonly number[];
  /** Beds and crown of the arches and of the wall behind the start. */
  arch: readonly number[];
  archCrown: readonly [number, number, number];
  wallCrown: readonly [number, number];
  /** The mountain above and below the road. */
  meadow: readonly [number, number, number, number];
  forest: number;
  scree: readonly [number, number, number];
  /** Steepness, 0 flat to 1 sheer, from which the mountain is bare rock. */
  bareFrom: number;
  shore: number;
  /** Multiplies the asphalt. */
  road: readonly [number, number, number];
  /** Where the weather brings them: standing water, ice, and fallen snow, lit and in its own shade. */
  water: number;
  ice: number;
  snow: readonly [number, number];
  /** The concrete columns are multiplied by this. */
  column: number;
  idol?: number;
}

export interface PlantSpec {
  tree: 'palm' | 'pine' | 'blossom' | 'jungle' | 'cactus';
  /** Share of the usual number of them. */
  trees?: number;
  /** A leafy tree's crown, underneath and on top; a cactus in its grooves and on its ribs. */
  crown?: readonly [number, number];
  /** Woods on the mountainside. */
  woods: 'round' | 'pine';
  woodColors: readonly [number, number, number, number];
  bushes: readonly number[];
  flowers: readonly number[];
  rocks: readonly number[];
  /** Root and tip of the grass along the road. */
  tufts: readonly [number, number];
}

export interface SkySpec {
  /** Nothing to be seen beyond the haze: no water, no hills, no clouds. */
  isBlind?: boolean;
  /** Flat land of this colour where the water would be. */
  plain?: number;
  zenith: number;
  middle: number;
  /** The horizon, and what everything fades to. */
  haze: number;
  ground: number;
  /** Toward the light. Need not be unit length. */
  sun: readonly [number, number, number];
  /** `caps`: how much of it is breaking white, 0..1. */
  sea: { deep: number; shallow: number; caps?: number };
  /** Hills on the horizon; `rise` multiplies their height. */
  headlands: { lit: number; shade: number; rise: number };
  /** `low` above 0 makes them storm clouds, few and big; `speed` is how fast they cross the road toward the right, m/s. */
  clouds: { lit: number; shade: number; low?: number; speed?: number };
  rainbow?: boolean;
  /** The moon's azimuth, elevation and radius, radians, and how many stars. Point `sun` at the moon. */
  night?: { moon: readonly [number, number, number]; stars: number };
}

export interface LightSpec {
  sun: number;
  sunPower: number;
  above: number;
  below: number;
  fillPower: number;
  fogNear: number;
  fogFar: number;
}

/** Colours of the sign writer's pots. */
export type SignColor = string;
export type WarningKey = 'warn-bump' | 'warn-ramp' | 'warn-gap' | 'warn-drop' | 'warn-pillar' | 'warn-narrow';

export interface BillboardArt {
  /** Distance along the course. */
  s: number;
  back: SignColor;
  /** Text, height on the board 0..1, letter size, colour. */
  lines: readonly (readonly [string, number, number, SignColor])[];
}

export interface SignSpec {
  /** Under the course's name on the start gantry. */
  small: string;
  /** For the zones between start and finish, in order: title, pictogram, and whether it is the last and worst. */
  zones: readonly { title: string; icon: WarningKey; isWorst?: boolean }[];
  /** At most 11. */
  billboards: readonly BillboardArt[];
  /** On the shutter behind the start line. */
  door: string;
  /** Warning boards placed by hand; gaps, drops and narrows get theirs anyway. */
  warnings: readonly (readonly [WarningKey, number])[];
}
