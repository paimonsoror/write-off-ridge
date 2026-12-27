/** Per-face finish. Every opaque face on the car shares one material and reads these from attributes. */
export interface Surf {
  /** sRGB hex. */
  readonly color: number;
  readonly rough: number;
  readonly metal: number;
  /** Lacquer strength; 1 also marks "paint", which scratches through to primer and metal. */
  readonly coat: number;
  /** Lamp channel (see LIGHT), or pane id on glass (see PANE). */
  readonly light: number;
}

export const LIGHT = {
  none: 0,
  headR: 1,
  headL: 2,
  tailR: 3,
  tailL: 4,
  reverse: 5,
  disc: 6,
  amberR: 7,
  amberL: 8,
  auxR: 9,
  auxL: 10,
  /** Emergency beacons, flashing by turns. */
  beaconR: 11,
  beaconL: 12,
  neon: 13,
} as const;
export const LIGHT_COUNT = 14;

/** Side glass behind the front doors breaks in three lots per side: `quarter`, then `side`, then `back`. */
export const PANE = { windshield: 0, rear: 1, doorR: 2, doorL: 3, quarterR: 4, quarterL: 5, sideR: 6, sideL: 7, backR: 8, backL: 9 } as const;
export const PANE_COUNT = 10;

export const mirrorLight = (l: number): number =>
  l === LIGHT.none || l === LIGHT.reverse || l === LIGHT.disc || l === LIGHT.neon ? l : l < 5 ? ((l - 1) ^ 1) + 1 : ((l - 7) ^ 1) + 7;
export const mirrorPane = (p: number): number => (p < 2 ? p : p ^ 1);

export const surf = (color: number, rough: number, metal = 0, coat = 0, light = 0): Surf => ({
  color,
  rough,
  metal,
  coat,
  light,
});

export const paint = (color: number): Surf => surf(color, 0.42, 0.05, 1);

export const S = {
  black: surf(0x17181a, 0.62),
  satin: surf(0x1d1f22, 0.4, 0.1),
  rubber: surf(0x141414, 0.85),
  tyre: surf(0x1c1c1d, 0.9),
  tyreWall: surf(0x222223, 0.72),
  well: surf(0x0b0b0c, 0.95),
  gap: surf(0x060606, 0.95),
  under: surf(0x18191b, 0.85, 0.2),
  chrome: surf(0xe6e9ec, 0.12, 1),
  steel: surf(0xa8adb2, 0.34, 0.9),
  darkSteel: surf(0x4a4d51, 0.45, 0.85),
  carbon: surf(0x15171a, 0.35, 0.2, 0.6),
  seat: surf(0x2b2d33, 0.8),
  cabin: surf(0x1a1b1f, 0.9),
  engine: surf(0x5b5f64, 0.5, 0.7),
  headR: surf(0xf3f6fa, 0.12, 0.2, 0.8, LIGHT.headR),
  lampBowl: surf(0xc9d0d6, 0.18, 0.9),
  tailR: surf(0xc4120f, 0.2, 0, 0.8, LIGHT.tailR),
  reverse: surf(0xe8e8e2, 0.2, 0, 0.8, LIGHT.reverse),
  amberR: surf(0xff8a10, 0.22, 0, 0.8, LIGHT.amberR),
  auxR: surf(0xf6f2dc, 0.12, 0.2, 0.8, LIGHT.auxR),
  beaconR: surf(0xf0201c, 0.15, 0, 0.8, LIGHT.beaconR),
  beaconL: surf(0x2470f0, 0.15, 0, 0.8, LIGHT.beaconL),
  neon: surf(0xff3fb4, 0.3, 0, 0, LIGHT.neon),
  disc: surf(0x8d9196, 0.35, 0.95, 0, LIGHT.disc),
  plate: surf(0xf2f3ee, 0.5),
  plateInk: surf(0x20304a, 0.6),
} as const;
