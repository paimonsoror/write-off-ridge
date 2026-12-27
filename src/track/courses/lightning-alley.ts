import type { TrackZone } from '../../shared/contract.ts';
import type { StrikeArt } from '../../weather/strike-clock.ts';
import type { Key } from '../centerline.ts';
import { PlanBuilder, RUN_OUT_M } from '../course-plan.ts';
import type { CoursePlan } from '../course-plan.ts';
import type { CourseSpec } from '../course-spec.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../sign-colors.ts';

const LENGTH_M = 3000;
/** Take-off edges. The first, the third and the last have no ramp until the weather brings one. */
const MOTEL = 880;
const BATTERIES = 1062;
const DINER = 1316;
const SCREEN = 2520;

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Last Gas', startM: 0, endM: 190 },
  { id: 'bumps', name: 'Static', startM: 190, endM: 720 },
  { id: 'launch_ramps', name: 'The Neon Mile', startM: 720, endM: 1520 },
  { id: 'pillar_gauntlet', name: 'Hoodoo Slalom', startM: 1520, endM: 2190 },
  { id: 'meat_grinder', name: 'The Drive-In', startM: 2190, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** A desert road: it goes straight at things for as long as it can. */
const HEADING: readonly Key[] = [
  [-80, 0], [140, 0], [300, 11], [470, -6], [640, 2], [1330, 2], [1480, 13], [1640, 20], [1800, 2], [1960, -14], [2120, -4], [2240, 0],
  [2660, 0], [2780, 9], [2900, 2], [3010, 0], [3200, 6],
];

const GRADE: readonly Key[] = [
  [-80, 0.05], [0, 0.06], [130, 0.1], [300, 0.085], [420, 0.11], [560, 0.075], [700, 0.09], [840, 0.075], [1380, 0.08], [1520, 0.115], [1660, 0.08],
  [1820, 0.11], [1980, 0.08], [2140, 0.105], [2300, 0.075], [2560, 0.075], [2700, 0.1], [2860, 0.08], [2960, 0.05], [3090, 0.025], [3200, 0.025],
];

const MOTEL_SIGN: StrikeArt = {
  back: '#1c1440',
  glow: '#ff5fa8',
  lines: [['MOTEL', 0.22, 0.27, '#ff6fb2'], ['NO VACANCY', 0.44, 0.13, '#6ff2ff'], ['NO ROOF', 0.6, 0.13, '#ffe16a']],
};
const DINER_SIGN: StrikeArt = {
  back: '#2a1026',
  glow: '#ffb43a',
  lines: [['EAT', 0.22, 0.3, '#ffcf4a'], ['QUICKLY', 0.5, 0.17, '#ff7a5a']],
};
const SCREEN_CARD: StrikeArt = {
  back: '#16203c',
  glow: '#8fd8ff',
  lines: [['PLEASE REMAIN', 0.26, 0.15, '#fff3c8'], ['IN YOUR VEHICLE', 0.45, 0.15, '#fff3c8'], ['YOU ARE THE FILM', 0.62, 0.09, '#8fd8ff']],
};

/** A hole in the road with a sign over it. The rest is up to the weather. */
function strike(plan: PlanBuilder, lip: number, lateral: number, halfWidth: number, angle: number, straight: number, kind: 'sign' | 'screen', art: StrikeArt, spareSeconds: number): void {
  plan.ramps.push({ lip, lateral, halfWidth, angle, straight, isDrawn: false });
  plan.strikes.push({ lip, kind, art, spareSeconds });
}

function planLightningAlley(seed: number): CoursePlan {
  const plan = new PlanBuilder(seed);
  const m = plan.rng.sign();

  // -------------------------------------------------------------- Static
  // Cattle grids. There are no cattle; there was a storm.
  plan.washboard(236, 5, 0.06, 0, 8);
  plan.bump(292, 0.11, 1.6);
  plan.prop('barrel', 330, 4.6 * m);
  plan.prop('barrel', 331, 5.8 * m);
  plan.prop('crate', 333, 5.1 * m);
  plan.washboard(372, 5, 0.07, 0, 8);
  plan.bump(430, 0.13, 1.7, -4, 4);
  plan.bump(446, 0.13, 1.7, 4, 4);
  plan.gate(504, 2.4 * m, 7);
  plan.prop('crate', 540, -1.2 * m);
  plan.prop('crate', 540.8, -2.3 * m);
  plan.washboard(584, 7, 0.07, -3.8 * m, 4.2);
  // One, not two: the second threw every moped off.
  plan.bump(640, 0.12, 1.8);

  // -------------------------------------------------------------- The Neon Mile
  strike(plan, MOTEL, 0, 7.9, 7, 6, 'sign', MOTEL_SIGN, 1.7);
  plan.gap(MOTEL, 12, 3, 1);
  plan.prop('crate', MOTEL + 60, -5.4);
  plan.prop('crate', MOTEL + 60.7, -4.2);

  // One that the council built.
  plan.ramp(BATTERIES, -5.35, 2.5, 7);
  plan.ramp(BATTERIES, 0, 2.6, 8);
  plan.ramp(BATTERIES, 5.35, 2.5, 10);
  plan.gap(BATTERIES, 12.5, 3, 1);
  for (const [s, lateral] of [[1112, 0.6], [1112.8, 1.8], [1113.6, 0.2]] as const) plan.prop('barrel', s, lateral);
  plan.bump(1172, 0.12, 1.7);

  // A steep one you can see, and a gentle one that hasn't happened yet.
  strike(plan, DINER, -4.05, 3.95, 7, 5, 'sign', DINER_SIGN, 2);
  plan.ramp(DINER, 4.05, 3.95, 11);
  plan.gap(DINER, 14, 3, 1.3);
  for (const back of [15, 19, 23]) plan.prop('cone', DINER - back, 0);
  plan.drop(1430, 1.8);
  plan.bump(1486, 0.12, 1.6);

  // -------------------------------------------------------------- Hoodoo Slalom
  // Columns left standing by the wind, in the places it liked least. Each row leaves eight metres clear somewhere: the signs are what is hard here.
  const rows: readonly (readonly [number, readonly number[]])[] = [
    [1590, [-7.2, 4.4, 7.4]],
    [1644, [-6.6, 2.6, 7.2]],
    [1700, [-7.4, -3.2, 6.4]],
    [1754, [-7, 2.8, 7.4]],
  ];
  for (const [s, laterals] of rows) for (const lateral of laterals) plan.pillar(s, lateral * m, true);
  plan.drop(1784, 2);
  plan.corridor(1836, 1856, 1892, 1.2 * m, 7.2);
  plan.bump(1924, 0.13, 1.7);
  for (const lateral of [-7.2, -2.6, 6.8]) plan.pillar(1986, lateral * m, true);
  plan.gate(2036, -0.8 * m, 8);
  for (const lateral of [-7.2, 2, 5.6]) plan.pillar(2088, lateral * m, true);
  plan.bump(2140, 0.12, 1.8);

  // -------------------------------------------------------------- The Drive-In
  // The ticket booth, and whoever is late.
  plan.gate(2236, 0, 8);
  plan.prop('cone', 2262, -5.6);
  plan.prop('cone', 2264, -4.6);
  plan.prop('cone', 2266, -3.6);
  plan.washboard(2290, 6, 0.06, 0, 8);
  // 3, 2, 1.
  strike(plan, SCREEN, 0, 7.9, 7.2, 6.5, 'screen', SCREEN_CARD, 1.4);
  plan.gap(SCREEN, 17, 3, 1.6, { landingGrade: 0.16, holdM: 40, easeM: 60 });

  // The exit, which everybody takes at once.
  plan.gate(2690, 1.8, 7.8);
  plan.prop('barrel', 2716, -4.6);
  plan.prop('barrel', 2717, -5.8);
  plan.drop(2752, 1.6);
  for (const lateral of [-7.2, 1.8, 5.6]) plan.pillar(2824, lateral * m, true);
  plan.bump(2870, 0.14, 1.8);
  plan.gate(2920, -1.6 * m, 7.6);
  plan.washboard(2952, 6, 0.07, 0, 8);

  for (const lateral of [-5.35, 0, 5.35]) plan.mark('slow', 1552, 8, lateral, 1.8);

  return plan.finish({
    lengthM: LENGTH_M,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    railBreaks: [[268, 284], [560, 576], [MOTEL + 40, MOTEL + 56], [BATTERIES + 34, BATTERIES + 50], [DINER + 40, DINER + 56], [1806, 1822], [2160, 2176], [SCREEN + 62, SCREEN + 78], [2776, 2792]],
  });
}

/** The desert at night, in a storm that has brought everything but the rain. */
export const LIGHTNING_ALLEY: CourseSpec = {
  id: 'lightning_alley',
  name: 'Lightning Alley',
  place: 'Desert mesa',
  forecast: 'Dry, bright, extremely loud',
  sign: 'storm',
  lengthM: LENGTH_M,
  season: 'summer',
  brief: 'Three ramps are missing. The weather is delivering them.',
  plan: planLightningAlley,
  land: {
    seaBelowFinish: 34,
    cliffHeight: 1.05,
    ridge: 60,
    peaks: 6,
    bank: 0.1,
    arches: [1552, 2168],
    archHalfDepth: 5.5,
    falls: [],
    life: 'none',
    stacks: 15,
  },
  paint: {
    cover: [0xb98764, 0xd2a476, 0x94674f],
    verge: 0xc99a70,
    ledgeCover: 0.4,
    slopeCover: 0.5,
    pitWall: 0x7a4a48,
    pitFloor: 0x3c2838,
    dropFace: 0xb07a62,
    slope: [0xa8604c, 0x844a48, 0xc47e58],
    strata: [0xc06a4c, 0x8e4c4a, 0xdb8c5c, 0xa85848, 0x74404a, 0xcc7a54, 0x964e48, 0xe6a06c, 0xb4624a],
    arch: [0xc06a4c, 0x8e4c4a, 0xdb8c5c, 0xa85848, 0x74404a],
    archCrown: [0xd2a476, 0xb98764, 0xe0b486],
    wallCrown: [0xd2a476, 0xb98764],
    meadow: [0xa8705a, 0xc08a64, 0x8a5a50, 0xd29c70],
    forest: 0x6c5a58,
    scree: [0xa8604c, 0x844a48, 0xc47e58],
    bareFrom: 0.22,
    shore: 0xc99a70,
    road: [0.86, 0.9, 1.08],
    water: 0x2a4a7c,
    ice: 0x2fc4f0,
    snow: [0xffffff, 0xdbe7ff],
    column: 0xe08a62,
  },
  plants: {
    tree: 'cactus',
    trees: 0.6,
    crown: [0x1d5a4c, 0x86c98c],
    woods: 'round',
    woodColors: [0x5c7a6c, 0x7a9078, 0x4a665e, 0x94a07c],
    bushes: [0x6a8a70, 0x8aa27c, 0x54705e, 0xa89a70],
    flowers: [0xff8fb8, 0xffd86a, 0xfff0e0],
    rocks: [0xa8604c, 0x7c484a, 0xc88058, 0x64404a],
    tufts: [0x8a7a58, 0xe6cf96],
  },
  sky: {
    zenith: 0x0f1440,
    middle: 0x33367e,
    haze: 0x8a5f96,
    ground: 0x4a3450,
    plain: 0x6a4458,
    // Where the moon is: a look may draw rings around it.
    sun: [0.381, 0.296, -0.876],
    night: { moon: [0.41, 0.3, 0.085], stars: 420 },
    sea: { deep: 0x2a2848, shallow: 0x4a4470 },
    headlands: { lit: 0x6e4c80, shade: 0x342a5c, rise: 1.5 },
    clouds: { lit: 0x7d78b4, shade: 0x23254e, low: 1, speed: 6 },
  },
  light: { sun: 0xccd8ff, sunPower: 4.4, above: 0x98a6f0, below: 0xb88088, fillPower: 2.3, fogNear: 110, fogFar: 1900 },
  signs: {
    small: '3000 METRES DOWN   /   PARTS OF IT ON THEIR WAY',
    zones: [
      { title: 'STATIC', icon: 'warn-bump' },
      { title: 'THE NEON MILE', icon: 'warn-gap' },
      { title: 'HOODOO SLALOM', icon: 'warn-pillar' },
      { title: 'THE DRIVE-IN', icon: 'warn-ramp', isWorst: true },
    ],
    billboards: [
      { s: 84, back: RED, lines: [['LAST GAS', 0.36, 116, PAPER], ['UNTIL THE NEXT LAST GAS', 0.76, 44, YELLOW]] },
      { s: 318, back: YELLOW, lines: [['METAL CARS', 0.36, 104, INK], ['HALF PRICE TODAY', 0.76, 58, RED]] },
      { s: 520, back: NAVY, lines: [['NEVER STRIKES TWICE', 0.36, 68, YELLOW], ['WE ASKED BOB. HE TWITCHED', 0.76, 42, PAPER]] },
      { s: 768, back: '#ff7a1a', lines: [['RAMP MISSING', 0.36, 94, INK], ['DELIVERY ANY SECOND', 0.76, 52, PAPER]] },
      { s: 1210, back: PAPER, lines: [['DINER AHEAD', 0.36, 100, RED], ['OR ON YOUR LEFT. OR ON YOU', 0.76, 40, NAVY]] },
      { s: 1500, back: '#7048e8', lines: [['GOLF TODAY?', 0.36, 104, PAPER], ['FREE STEEL UMBRELLA', 0.76, 52, YELLOW]] },
      { s: 1950, back: RED, lines: [['LAST GAS', 0.36, 116, PAPER], ['THIS TIME WE MEAN IT', 0.76, 50, YELLOW]] },
      { s: 2190, back: INK, lines: [['TONIGHT: THE JUMP', 0.36, 76, YELLOW], ['STARRING WHOEVER THIS IS', 0.76, 44, PAPER]] },
      { s: 2330, back: '#d6336c', lines: [['NO TALKING', 0.36, 106, PAPER], ['SCREAMING IS FINE', 0.76, 56, YELLOW]] },
      { s: 2640, back: PAPER, lines: [['THE END', 0.36, 124, INK], ['PLEASE COLLECT YOUR DOORS', 0.76, 42, RED]] },
      { s: 2886, back: RED, lines: [['NEXT GAS', 0.36, 116, PAPER], ['3 KM BACK. UPHILL', 0.76, 56, YELLOW]] },
    ],
    door: 'CLOSED: FULLY CHARGED',
    warnings: [['warn-bump', 212], ['warn-gap', 780], ['warn-ramp', 968], ['warn-gap', 1200], ['warn-pillar', 1540], ['warn-narrow', 1810], ['warn-gap', 2380], ['warn-pillar', 2776]],
  },
  weather: {
    falling: null,
    grip: {},
    drag: {},
    clearedGrip: 1,
    wind: 2,
    gust: 5,
    lightningEvery: 4,
    // The kite is Bob, from the sign. The cow stands outside the diner and knows it.
    struck: [
      { s: 156, what: 'cactus' }, { s: 350, what: 'cactus' }, { s: 540, what: 'kite' }, { s: 678, what: 'cactus' }, { s: 1042, what: 'cactus' }, { s: 1252, what: 'cow' }, { s: 1472, what: 'cactus' },
      { s: 1576, what: 'golfer' }, { s: 1786, what: 'cactus' }, { s: 2076, what: 'cactus' }, { s: 2438, what: 'cactus' }, { s: 2608, what: 'cow' }, { s: 2816, what: 'cactus' },
    ],
  },
  sound: { rain: 0, wind: 0.5, hush: 0.3 },
};
