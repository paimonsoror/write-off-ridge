import type {
  DamageZone,
  EngineSound,
  ModPartSpec,
  ModSlot,
  NitrousSpec,
  SurfaceKind,
  Vec3,
  VehicleConfig,
} from '../shared/contract.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';

/** Per-surface multipliers on what the stock tyre does there. */
export type SurfaceScale = Readonly<Record<SurfaceKind, number>>;

export type TireStyle = 'tall' | 'mud' | 'slick' | 'spare' | 'balloon';

export interface TireEffect {
  style: TireStyle;
  /** New radius = stock * scale + add (metres). */
  radiusScale: number;
  radiusAdd: number;
  widthScale: number;
  /** Peak grip compared with the stock tyre. */
  grip: SurfaceScale;
  /** Slip angle of peak grip. Above 1 the car wanders before it bites. */
  slipAngle: number;
  /** Rolling resistance on hard ground, and the extra that soft ground adds. */
  rolling: number;
  softDrag: number;
  /** Weight compared with a normal wheel of the same size. */
  density: number;
  /** Springy sidewalls: scales the car's own springs and dampers. */
  stiffness: number;
  damping: number;
}

export interface SuspensionEffect {
  /** Metres added to the ride height, after `rideScale`. */
  lift: number;
  rideScale: number;
  stiffness: number;
  damping: number;
  /** Metres added between the left and right wheels. */
  track: number;
  tireScale: number;
  /** Radians the wheels lean in at the top. */
  camber: number;
  /** Share of the stock resistance to body roll that is left: long soft legs lean and tip. */
  rollSupport: number;
  massKg: number;
}

export type AeroStyle = 'ducktail' | 'wing' | 'table';
export type BodyStyle = 'street' | 'wide' | 'armor';
export type ExhaustStyle = 'touring' | 'sport' | 'straight' | 'side' | 'stacks';
export type NitrousStyle = 'bottle' | 'twin' | 'tank';

export interface ExhaustEffect {
  style: ExhaustStyle;
  /** Engine power multiplier. */
  power: number;
  /** `loudness` multiplies the car's own, `crackle` and `whine` add to it, and the voice replaces it. */
  sound: Readonly<Pick<EngineSound, 'loudness' | 'crackle' | 'whine' | 'voice'>>;
}

interface ModBase<S extends ModSlot> {
  id: string;
  slot: S;
  name: string;
  /** The effect in a few words. */
  gist: string;
  /** What it gains, then what it costs. */
  blurb: string;
}

export type ModSpec =
  | (ModBase<'tires'> & { tire: TireEffect })
  | (ModBase<'suspension'> & { suspension: SuspensionEffect })
  | (ModBase<'aero'> & { aero: AeroStyle })
  | (ModBase<'body'> & { body: BodyStyle })
  | (ModBase<'exhaust'> & { exhaust: ExhaustEffect })
  | (ModBase<'nitrous'> & { nitrous: NitrousSpec & { style: NitrousStyle } });

/** A contract part plus what this module needs to break it off and what it does while fitted. */
export interface FittedPart extends ModPartSpec {
  /** Points that touch things first, chassis space. */
  probes: readonly Vec3[];
  /** Plastic that bends out of the way of a brief touch and only tears in a real scrape. */
  isFlexible?: boolean;
  /** Share of a zone's damage that still gets through while this is attached. */
  armor?: Readonly<Partial<Record<DamageZone, number>>>;
}

/** A place flames come out, and which way. */
export interface Outlet {
  position: Vec3;
  direction: Vec3;
}

export interface ResolvedVehicle {
  /** What the player set, with unknown mods removed. */
  base: VehicleConfig;
  /** The complete car with every part still on. Values may exceed the slider limits. */
  config: VehicleConfig;
  spec: VehicleSpec;
  /** The car without its bolt-on parts. Tyres and suspension can't fall off, so they count here. */
  bare: { massKg: number; centerOfMass: Vec3 };
  tires: {
    grip: SurfaceScale;
    slipAngle: number;
    rolling: number;
    softDrag: number;
    /** Wheel circumference over stock: every gear gets this much taller. */
    gearing: number;
    /** Extra weight per wheel, and the extra mass the engine and brakes feel from spinning all four. */
    extraWheelKg: number;
    spinMassKg: number;
  };
  /** Radians the wheels lean in at the top. */
  camber: number;
  /** Multiplies the anti-roll bars and how far the roll centre rises with the body. */
  rollSupport: number;
  parts: readonly FittedPart[];
  sound: EngineSound;
  /** The same engine once a fitted exhaust has been torn off. */
  soundOpen: EngineSound;
  /** Backfire and boost flames, with the exhaust on and off. */
  outlets: readonly Outlet[];
  outletsOpen: readonly Outlet[];
  nitrous: NitrousSpec | null;
  /** Where the purge puff comes from, chassis space. */
  purge: Outlet | null;
}

/** What the bolt-on parts that are still attached add up to, on top of the bare car. */
export interface RunningLoads {
  massKg: number;
  centerOfMass: Vec3;
  /** Slider units, and how far behind the centre of mass they push down. */
  downforce: number;
  downforceArm: number;
  /** Newtons per (m/s)^2. */
  drag: number;
  /** Multiplier on damage per zone. */
  armor: Record<DamageZone, number>;
  hasExhaust: boolean;
}
