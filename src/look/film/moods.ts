import * as THREE from 'three';

/**
 * Light and colour for one place in one style. Everything here is a uniform or feeds the painted sky.
 * Colours are sRGB hex; a power beside a colour multiplies it once it is linear.
 */
export type Tint = readonly [hex: number, power: number];

export interface Mood {
  /** Toward the light. Need not be unit length. */
  sun: readonly [number, number, number];
  sunlight: Tint;
  /** Light that fills the shade: from overhead, from the horizon on the sun's side and on the other, off the ground, off the cliff. */
  fill: { above: Tint; sunward: Tint; away: Tint; ground: Tint; cliff: Tint };
  /** Air between near and far: colour toward the sun and away from it, share per metre, and metres over which it thins with height. */
  haze: { toSun: Tint; away: Tint; density: number; thins: number };
  sky: { zenith: Tint; middle: Tint; low: Tint; glow: Tint; cloudLit: Tint; cloudShade: Tint; land: Tint; landLit: Tint };
  /** How much cloud, 0..1.5, and how much of it is torn high cirrus. */
  clouds: number;
  cirrus: number;
  /** How plainly the far headlands show, 0..1. */
  hills: number;
  /** Storm clouds instead of fair ones: low, dark underneath, and moving. */
  isStormy?: boolean;
  sea: { deep: number; shallow: number; glitter: number };
  /** How light the cliff's own stone is. */
  stone?: number;
  /** How bright the sun itself is in the sky: 1 unless something hides it. */
  disc?: number;
  /** What a mirror sees below the horizon. */
  floor: Tint;
  exposure: number;
  /** Added to the dark end and multiplied into the bright end. */
  lift: readonly [number, number, number];
  gain: readonly [number, number, number];
  saturation: number;
  glow: number;
  vignette: number;
}

const COAST_FILM: Mood = {
  // Low over the bay: the cliff takes the light full on, and everything on the road gets a bright side.
  sun: [0.72, 0.5, 0.42],
  sunlight: [0xffd6a4, 6.7],
  fill: { above: [0xbccfe9, 2.8], sunward: [0xffe2c4, 1.9], away: [0xb0c2e2, 1.7], ground: [0xb08a68, 0.95], cliff: [0xe08a52, 0.7] },
  haze: { toSun: [0xffdcb6, 1.1], away: [0x8fbdea, 0.95], density: 1 / 2800, thins: 130 },
  sky: {
    zenith: [0x1d57ae, 0.95], middle: [0x5b9be0, 1.05], low: [0xcfe0ea, 1.1], glow: [0xffc27a, 1.5],
    cloudLit: [0xfff0d8, 1.75], cloudShade: [0x8fa3cf, 0.95], land: [0x4f6f8f, 0.7], landLit: [0x9aa584, 0.8],
  },
  clouds: 1,
  cirrus: 0.5,
  hills: 1,
  sea: { deep: 0x0b6a96, shallow: 0x2cc4bc, glitter: 1 },
  floor: [0x8d7c70, 0.85],
  exposure: 0.72,
  lift: [0.0, 0.003, 0.012],
  gain: [1.01, 1.0, 0.98],
  saturation: 1.14,
  glow: 0.07,
  vignette: 0.14,
};

const COLD_FILM: Mood = {
  ...COAST_FILM,
  // A low sun, white by the time it lands on snow, and shade as blue as the sky it comes from.
  sun: [0.8, 0.5, 0.24],
  sunlight: [0xffe6ca, 7.2],
  fill: { above: [0x8cb6ff, 1.9], sunward: [0xffe6d6, 1.4], away: [0x94b4fa, 1.3], ground: [0xc4d6f6, 1.1], cliff: [0xb4bce2, 0.4] },
  haze: { toSun: [0xffbc8c, 1.3], away: [0xffd0b4, 1.05], density: 1 / 2900, thins: 110 },
  sky: {
    zenith: [0x2a5fd0, 0.95], middle: [0x86a8f2, 1.05], low: [0xffbe98, 1.25], glow: [0xffa062, 1.8],
    cloudLit: [0xffe4cc, 1.75], cloudShade: [0x8a98e0, 0.9], land: [0x7f92d6, 0.85], landLit: [0xfff0e4, 1.1],
  },
  // The valley is full of cloud.
  sea: { deep: 0xa4b8f0, shallow: 0xfff2ea, glitter: 0.12 },
  // Dark rock makes the snow on it white.
  stone: 0.6,
  floor: [0xc9d8f4, 0.9],
  exposure: 0.77,
  gain: [1.04, 1.035, 1.035],
  saturation: 1.12,
};

const COAST_HAZE = 0xc3e0f0;
const COLD_HAZE = 0xffd8c4;
export type FilmKind = 'film' | 'tabletop';

/** The model shop: a big soft lamp over a table, and paint from small tins. */
const COAST_TABLE: Mood = {
  sun: [0.5, 0.92, 0.52],
  sunlight: [0xffefd8, 6.4],
  fill: { above: [0xeef4ff, 2.5], sunward: [0xfff0e2, 2.2], away: [0xd6e6f6, 1.8], ground: [0xf0d4c0, 1.5], cliff: [0xf2ae92, 0.5] },
  haze: { toSun: [0xfff0da, 1.45], away: [0xc4f0ea, 1.35], density: 1 / 5200, thins: 240 },
  sky: {
    zenith: [0x4fc0d2, 1.15], middle: [0x92e2da, 1.3], low: [0xfff0d6, 1.55], glow: [0xffffff, 0],
    cloudLit: [0xfffdf8, 2.0], cloudShade: [0xb4c6e6, 1.15], land: [0x74cbb0, 1.15], landLit: [0xffb08c, 1.25],
  },
  clouds: 1,
  cirrus: 0,
  hills: 1,
  sea: { deep: 0x1f9cc4, shallow: 0x62dcd6, glitter: 0 },
  floor: [0xc9bdb4, 1.0],
  exposure: 0.74,
  lift: [0.012, 0.01, 0.018],
  gain: [0.985, 0.985, 0.98],
  saturation: 1.24,
  glow: 0.05,
  vignette: 0.1,
};

/** The same table with a dusting of icing sugar. */
const COLD_TABLE: Mood = {
  ...COAST_TABLE,
  sunlight: [0xfff4ec, 4.4],
  haze: { toSun: [0xffece6, 1.3], away: [0xe2e4f6, 1.3], density: 1 / 4200, thins: 240 },
  sky: { ...COAST_TABLE.sky, zenith: [0x7ba0ea, 1.05], middle: [0xb4ccf6, 1.2], low: [0xffdfd8, 1.35], land: [0xc6cdec, 1.15], landLit: [0xf4d9dc, 0.98] },
  sea: { deep: 0xb9c4ea, shallow: 0xf6f2f6, glitter: 0 },
};

export interface CloudSpec {
  lit: number;
  shade: number;
  low?: number;
}

/** What a course says about its own light. */
export interface CourseLight {
  toSun: THREE.Vector3;
  sunColor: THREE.Color;
  sunPower: number;
  /** Light from the whole sky and off the ground. */
  above: THREE.Color;
  below: THREE.Color;
  fillPower: number;
  zenith: THREE.Color;
  middle: THREE.Color;
  haze: THREE.Color;
  /** What the course says about its clouds, if it says anything. */
  clouds: CloudSpec | undefined;
  /** Metres to where the course's own fog closes. */
  sight: number;
  /** The course draws a moon, and its light comes from there. */
  hasMoon: boolean;
}

const COAST_POWER = 3.9;
const COAST_FILL = 1.7;
const COAST_SIGHT = 2300;

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const lightness = ({ r, g, b }: THREE.Color): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Grey clouds that lean to red look brown over a yellow horizon. A storm's are slate: colder on top, and underneath with enough blue to outdo the glow around them. */
function stormClouds({ lit, shade }: CloudSpec): { cloudLit: Tint; cloudShade: Tint } {
  const top = new THREE.Color(lit);
  if (top.r <= top.b) return { cloudLit: [lit, 1.25], cloudShade: [shade, 0.9] };
  return { cloudLit: [top.multiply(new THREE.Color(0.78, 0.94, 1.2)).getHex(), 1.25], cloudShade: [shade, 1.9] };
}

/**
 * A mood for a course nobody has painted one for: the coast's, moved to that course's own sun, sky,
 * haze, dark and fog. Nothing here may count on a bright sun. Some courses have none.
 */
function moodFrom(base: Mood, { toSun, sunColor, sunPower, above, below, fillPower, zenith, middle, haze, clouds, sight, hasMoon }: CourseLight): Mood {
  const isStormy = (clouds?.low ?? 0) > 0;
  const share = Math.min(1.2, sunPower / COAST_POWER);
  // Under cloud there is little sun and much sky. The picture is exposed for what there is.
  const dull = clamp(1 - share, 0, 1);
  // Night is where the horizon itself is dark, whatever stands in the sky.
  const day = clamp(lightness(haze) * 1.6, 0.03, 1);
  const fog = 1 - smoothstep(sight, 180, 1300);
  const fill = Math.min(1.4, fillPower / COAST_FILL);
  /** The coast's colour, as dark as it is here, on its way to one of the course's own. */
  const blend = (hex: number, own: THREE.Color, amount: number): number => new THREE.Color(hex).multiplyScalar(day).lerp(own, amount).getHex();
  const grey = haze.clone().lerp(zenith, 0.35 * (1 - fog));
  const own = (tint: Tint, color: THREE.Color, amount: number, power = 1): Tint => [blend(tint[0], color, amount), tint[1] * power];
  return {
    ...base,
    // A lower sun throws longer shadows. A moon can be seen, so its light has to come from where it is.
    sun: hasMoon ? [toSun.x, toSun.y, toSun.z] : [toSun.x, Math.max(0.22, toSun.y * 0.72), toSun.z],
    disc: hasMoon ? 0 : 1 - fog,
    // Moonlight is cold and thin. Against it, a lamp is a lamp.
    sunlight: hasMoon ? [sunColor.clone().multiply(new THREE.Color(0.62, 0.74, 1)).getHex(), base.sunlight[1] * share * 0.72] : [new THREE.Color(base.sunlight[0]).lerp(sunColor, 0.6).getHex(), base.sunlight[1] * share],
    fill: {
      above: own(base.fill.above, above, 0.7, fill),
      sunward: own(base.fill.sunward, haze, 0.7, fill),
      away: own(base.fill.away, haze, 0.7, fill),
      ground: own(base.fill.ground, below, 0.7, fill),
      cliff: own(base.fill.cliff, below, 0.5, fill * share),
    },
    haze: {
      toSun: [haze.clone().lerp(sunColor, 0.4 * share * day * (1 - 0.7 * fog)).getHex(), 1.05 - 0.1 * dull],
      away: [haze.getHex(), 0.95],
      // In fog, what the course hides has to stay hidden.
      density: lerp(base.haze.density * COAST_SIGHT, 2.9, fog) / Math.max(40, sight),
      thins: lerp(base.haze.thins, 400, fog),
    },
    sky: {
      zenith: [zenith.clone().lerp(haze, 0.85 * fog).getHex(), 0.95],
      middle: [middle.clone().lerp(haze, 0.95 * fog).getHex(), 1],
      low: [haze.getHex(), 1],
      glow: [base.sky.glow[0], base.sky.glow[1] * share * share * day * (1 - 0.8 * fog)],
      cloudLit: own(base.sky.cloudLit, haze, Math.min(1, 0.3 + 0.5 * dull + fog), 0.5 + 0.5 * share),
      cloudShade: own(base.sky.cloudShade, grey, Math.min(1, 0.4 + fog)),
      land: own(base.sky.land, haze, Math.min(1, 0.2 + fog)),
      landLit: own(base.sky.landLit, haze, Math.min(1, 0.2 + fog)),
      ...(isStormy ? stormClouds(clouds!) : {}),
    },
    clouds: (base.clouds + dull * 0.5) * (1 - fog),
    cirrus: (base.cirrus + dull) * (1 - fog),
    hills: 1 - fog,
    isStormy,
    sea: { deep: blend(base.sea.deep, grey, 0.2 + 0.4 * dull), shallow: blend(base.sea.shallow, grey, 0.2 + 0.4 * dull), glitter: base.sea.glitter * share * share },
    floor: own(base.floor, below, 0.3),
    // Eyes get used to the dark, but not so well that it stops being dark.
    // By moonlight least of all: there, lamps and lightning are to be the bright things.
    exposure: base.exposure * (1 + 0.45 * dull * day + 1.1 * (1 - day)) * (hasMoon ? 0.6 : 1),
    saturation: lerp(base.saturation, 1, 0.5 * fog) * (hasMoon ? 1.12 : 1),
    glow: base.glow * (1 + 0.8 * (1 - day)) * (hasMoon ? 1.7 : 1),
  };
}

/** The mood for a place, told apart by the colour of its haze until each course names its own. `light` is asked only for places without one. */
export function moodFor(kind: FilmKind, hazeHex: number, light: () => CourseLight): Mood {
  const [coast, cold] = kind === 'tabletop' ? [COAST_TABLE, COLD_TABLE] : [COAST_FILM, COLD_FILM];
  if (hazeHex === COLD_HAZE) return cold;
  return hazeHex === COAST_HAZE ? coast : moodFrom(coast, light());
}
