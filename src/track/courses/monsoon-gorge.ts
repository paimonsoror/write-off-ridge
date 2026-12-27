import type { TrackZone } from '../../shared/contract.ts';
import type { Key } from '../centerline.ts';
import { PlanBuilder, RUN_OUT_M } from '../course-plan.ts';
import type { CoursePlan } from '../course-plan.ts';
import type { CourseSpec } from '../course-spec.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../sign-colors.ts';

const LENGTH_M = 2900;
/** The great face the flood comes out of, the bridge that is not there any more, and where the water leaves the road. */
const FACE = 2110;
const BRIDGE = 2238;
const SPILL = 2440;
/** Where the road goes under a waterfall. */
const CURTAIN = 1010;

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Getting Damp', startM: 0, endM: 190 },
  { id: 'bumps', name: 'Standing Water', startM: 190, endM: 760 },
  { id: 'pillar_gauntlet', name: 'Temple of Excess', startM: 760, endM: 1330 },
  { id: 'launch_ramps', name: 'The Washouts', startM: 1330, endM: 1980 },
  { id: 'meat_grinder', name: 'Flash Flood', startM: 1980, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** The gorge winds, then holds its breath: dead straight from the great face to where the water leaves. */
const HEADING: readonly Key[] = [
  [-80, 0], [50, 0], [210, 17], [390, -9], [560, 15], [740, -8], [900, 4], [1060, 4], [1200, -14], [1350, 2],
  [1780, 2], [1930, -11], [2060, -2], [2460, -2], [2610, 14], [2760, -4], [2880, 0], [3000, 0], [3200, 8],
];

const GRADE: readonly Key[] = [
  [-80, 0.05], [0, 0.06], [120, 0.1], [290, 0.08], [450, 0.115], [640, 0.08], [800, 0.1], [960, 0.075], [1120, 0.11],
  [1330, 0.08], [1780, 0.08], [1920, 0.115], [2060, 0.085], [2130, 0.075], [2440, 0.075], [2560, 0.105], [2700, 0.08], [2840, 0.065],
  [2960, 0.04], [3090, 0.025], [3200, 0.025],
];

function planMonsoonGorge(seed: number): CoursePlan {
  const plan = new PlanBuilder(seed);
  const m = plan.rng.sign();

  // -------------------------------------------------------------- Standing Water
  // Ruts: two long troughs where every lorry has been. Straddle them, or steer like a tram.
  plan.water(250, -4.6, 26, 1.1, 0.07);
  plan.water(250, -1.4, 26, 1.1, 0.07);
  plan.water(300, 4.6, 13, 3.6, 0.1);
  plan.bump(338, 0.1, 1.6, -4, 4);
  plan.water(368, 3.4 * m, 15, 4.4, 0.11);
  plan.duck(369, 4.4 * m);
  plan.prop('barrel', 392, -5.2 * m);
  plan.prop('crate', 393, -3.9 * m);
  // Water off the cliff, right across.
  plan.water(430, 0, 12, 9.4, 0.08);
  plan.bump(470, 0.12, 1.6);
  plan.bump(477, 0.12, 1.6);
  plan.water(516, -4.2 * m, 14, 3.8, 0.11);
  plan.washboard(536, 9, 0.07, 3.8 * m, 4.2);
  plan.water(588, 3.8, 16, 4, 0.12);
  plan.prop('crate', 612, -4.4);
  plan.prop('crate', 612.8, -3.2);
  plan.prop('barrel', 613.5, -5.6);
  plan.water(650, 0, 13, 9.4, 0.08);
  plan.bump(694, 0.14, 1.8);
  plan.water(728, -3.2, 12, 4.6, 0.11);

  // -------------------------------------------------------------- Temple of Excess
  // Rows of columns, with a pool laid before each gap you would rather use.
  const rows: readonly (readonly [number, readonly number[]])[] = [
    [812, [-6.9, 1.2, 5]],
    [858, [-4.6, -1, 7.2]],
    [904, [-7.2, 2.6, 6.2]],
    [950, [-5.8, -2.2, 6.9]],
    [1080, [-7.2, 1.6, 5.2]],
    [1124, [-4.2, -0.4, 7.2]],
    [1168, [-7, -3.6, 4.4]],
  ];
  for (const [s, laterals] of rows) for (const lateral of laterals) plan.pillar(s, lateral * m, true);
  plan.water(884, 6 * m, 9, 1.8, 0.08);
  plan.water(930, -6.2 * m, 8, 1.6, 0.08);
  // Through the waterfall. Nobody can see what is on the other side; it is another waterfall.
  plan.water(CURTAIN, 0, 11, 9.4, 0.06);
  plan.water(1102, 5.8 * m, 9, 1.9, 0.1);
  plan.water(1146, -6 * m, 8, 1.8, 0.1);
  plan.gate(1226, 2.2, 6.8);
  plan.water(1250, -4.8, 11, 3, 0.1);
  plan.gate(1288, -2, 6.6);
  plan.bump(1312, 0.12, 1.8);

  // -------------------------------------------------------------- The Washouts
  // What is left of the road, with a river in each hole.
  plan.ramp(1408, -5.35, 2.5, 6.5);
  plan.ramp(1408, 0, 2.6, 8);
  plan.ramp(1408, 5.35, 2.5, 9.5);
  plan.gap(1408, 11, 2.8, 1);
  plan.water(1470, 4.8, 12, 3, 0.1);
  plan.duck(1471, 5.2);

  plan.ramp(1536, -5.35, 2.5, 11);
  plan.ramp(1536, 0, 2.6, 6);
  plan.ramp(1536, 5.35, 2.5, 8);
  plan.gap(1536, 14, 3, 1.2);
  plan.water(1602, -4.6, 13, 3.2, 0.11);

  plan.ramp(1660, 5.35, 2.5, 7);
  plan.ramp(1660, 0, 2.6, 8.5);
  plan.ramp(1660, -5.35, 2.5, 10.5);
  plan.gap(1660, 16, 3.2, 1.6);
  plan.prop('barrel', 1712, 0);
  plan.prop('barrel', 1713, 1.2);
  plan.water(1742, 3.6, 12, 4.2, 0.1);

  plan.ramp(1816, 0, 2.6, 11);
  plan.water(1852, 0, 12, 3.2, 0.11);
  plan.duck(1852, -0.6);
  plan.bump(1896, 0.13, 1.8);
  plan.gate(1944, 2.6, 6.2);

  // -------------------------------------------------------------- Flash Flood
  plan.water(1996, -3.8, 13, 4, 0.1);
  plan.prop('cone', 2040, -5);
  plan.prop('cone', 2042, -2.5);
  plan.prop('cone', 2044, 0);
  plan.prop('cone', 2042, 2.5);
  plan.prop('cone', 2040, 5);
  // Nothing solid from here to the spill: whoever is in this is not steering.
  plan.floods.push({ s: FACE, endS: SPILL, leadSeconds: 2.3, depth: 1.3 });
  plan.gaps.push({ s0: BRIDGE, s1: BRIDGE + 38, depth: 4, drop: 1.4, landingGrade: 0.03, holdM: 20, easeM: 70 });
  plan.duck(2150, 3.6);
  plan.duck(2166, -4.4);
  plan.duck(2190, 1.2);
  plan.prop('barrel', 2204, -2.6);
  plan.prop('crate', 2210, 5.2);
  plan.duck(2330, -3);

  // Back on your own wheels, wetter.
  plan.water(2492, 4.2, 12, 3.6, 0.1);
  plan.bump(2524, 0.12, 1.7, -4, 4);
  plan.corridor(2556, 2574, 2602, -1.8, 6);
  plan.water(2588, -1.8, 9, 2.5, 0.06);
  plan.drop(2634, 1.8);
  // Far enough behind it for whoever came down crooked.
  for (const lateral of [-7.5, -4.3, 4.3, 7.5]) plan.pillar(2718, lateral, true);
  plan.water(2742, 0, 12, 9.4, 0.08);
  plan.ramp(2796, -5.6, 2.2, 10);
  plan.ramp(2796, 0, 3.2, 6.5);
  plan.ramp(2796, 5.6, 2.2, 8);
  plan.gap(2796, 13, 3, 1.3, { landingGrade: 0.1, holdM: 26, easeM: 70 });
  plan.water(2858, -3.6, 9, 3.6, 0.1);
  plan.duck(2857, -4);

  for (const lateral of [0, -4.6, 4.6]) plan.mark('slow', 2016, 7, lateral, 1.7);

  return plan.finish({
    lengthM: LENGTH_M,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    railBreaks: [[412, 428], [670, 688], [960, 976], [1296, 1314], [1488, 1506], [1764, 1782], [1908, 1926], [2464, 2482], [2614, 2630]],
  });
}

/** Night in the afternoon: a jungle gorge full of thunder, and stone faces with the river coming out of them. */
export const MONSOON_GORGE: CourseSpec = {
  id: 'monsoon_gorge',
  name: 'Monsoon Gorge',
  place: 'Jungle gorge',
  forecast: 'Rain, then rain with a road in it',
  sign: 'downpour',
  lengthM: LENGTH_M,
  season: 'summer',
  brief: 'The bridge is out. The river has offered to help.',
  plan: planMonsoonGorge,
  land: {
    seaBelowFinish: 26,
    cliffHeight: 1.3,
    ridge: 210,
    peaks: 90,
    bank: 0.12,
    arches: [CURTAIN, CURTAIN + 9.4, 1330],
    archHalfDepth: 4.8,
    curtains: [0],
    falls: [96, 200, 330, 422, 432, 442, 540, 640, 652, 664, 742, 880, 1066, 1180, 1290, 1390, 1500, 1620, 1700, 1880, 1960, 2300, 2360, 2520, 2690, 2734, 2748, 2880],
    idols: [{ s: 262, size: 0.95 }, { s: 716, size: 1.05 }, { s: 832, size: 0.9 }, { s: 926, size: 0.9 }, { s: 1146, size: 0.95 }, { s: 1570, size: 1 }, { s: FACE, size: 1.7 }, { s: 2626, size: 1 }],
    life: 'none',
    stacks: 9,
  },
  paint: {
    cover: [0x2a9a5a, 0x58c24c, 0x1a7a58],
    verge: 0x6a6a4a,
    ledgeCover: 0.85,
    slopeCover: 0.9,
    pitWall: 0x4a5a50,
    pitFloor: 0x5a4a34,
    dropFace: 0x8a9a94,
    slope: [0x44706c, 0x30585e, 0x5e8a7c],
    strata: [0x55807c, 0x3a6068, 0x779c88, 0x48727a, 0x34545e, 0x6a8f80, 0x3f6670, 0x86a690, 0x55787e],
    arch: [0x55807c, 0x3a6068, 0x779c88, 0x48727a, 0x34545e],
    archCrown: [0x2a9a5a, 0x58c24c, 0x1a7a58],
    wallCrown: [0x2a9a5a, 0x58c24c],
    meadow: [0x22885a, 0x3da552, 0x1a6e56, 0x68b850],
    forest: 0x125848,
    scree: [0x48707a, 0x345a66, 0x6a9290],
    bareFrom: 0.42,
    shore: 0x8a8a5c,
    road: [0.46, 0.53, 0.66],
    water: 0x1d6a78,
    ice: 0x2fc4f0,
    snow: [0xffffff, 0xdbe7ff],
    column: 0xa9c4a8,
    idol: 0xc4cfa6,
  },
  plants: {
    tree: 'jungle',
    crown: [0x0c4a40, 0x44a04e],
    woods: 'round',
    woodColors: [0x2a8a50, 0x48a848, 0x1c6e50, 0x78bc48],
    bushes: [0x1f8a52, 0x44aa46, 0x16705a, 0x74bc40],
    flowers: [0xff4f9a, 0xff8a2c, 0xffe14a],
    rocks: [0x567a78, 0x3c5c62, 0x7a9a8a, 0x2f4a52],
    tufts: [0x176b4c, 0x9cf07a],
  },
  sky: {
    zenith: 0x172a54,
    middle: 0x2c6484,
    haze: 0x74b4a4,
    ground: 0x2f5f5c,
    sun: [0.4, 0.8, 0.3],
    sea: { deep: 0x1a5a68, shallow: 0x4a9a88 },
    headlands: { lit: 0x4c8e90, shade: 0x26546e, rise: 2 },
    clouds: { lit: 0x5488a0, shade: 0x203662, low: 1, speed: 5 },
  },
  light: { sun: 0xcfeaff, sunPower: 2.3, above: 0x9cd0e8, below: 0x4a8a7c, fillPower: 1.9, fogNear: 60, fogFar: 1050 },
  signs: {
    small: '2900 METRES DOWN   /   TWO OF THEM UNDER WATER',
    zones: [
      { title: 'STANDING WATER', icon: 'warn-bump' },
      { title: 'TEMPLE OF EXCESS', icon: 'warn-pillar' },
      { title: 'THE WASHOUTS', icon: 'warn-gap' },
      { title: 'FLASH FLOOD', icon: 'warn-drop', isWorst: true },
    ],
    billboards: [
      { s: 84, back: YELLOW, lines: [['CANOE HIRE', 0.36, 106, INK], ['YOU WILL WANT ONE', 0.76, 52, RED]] },
      { s: 318, back: '#1b7f79', lines: [['WIPERS', 0.36, 120, PAPER], ['NOW IN PAIRS', 0.76, 58, YELLOW]] },
      { s: 560, back: PAPER, lines: [['RISING DAMP?', 0.36, 100, NAVY], ['IT IS UP TO THE DOORS', 0.76, 48, RED]] },
      { s: 780, back: INK, lines: [['PRAY HERE', 0.36, 112, YELLOW], ['CLAIMS HANDLED IN ORDER', 0.76, 44, PAPER]] },
      { s: 1190, back: '#d6336c', lines: [['THE FACES', 0.36, 108, PAPER], ['ARE NOT ANGRY. THIS IS IT', 0.76, 42, '#ffd6e4']] },
      { s: 1360, back: NAVY, lines: [['ROAD CLOSED', 0.36, 100, YELLOW], ['BY A RIVER, ON FOOT', 0.76, 50, PAPER]] },
      { s: 1630, back: '#2f9e44', lines: [['GOOD FOR', 0.36, 104, PAPER], ['THE GARDEN', 0.74, 84, YELLOW]] },
      { s: 1870, back: PAPER, lines: [['WATER DAMAGE', 0.36, 94, RED], ['SEE: EVERYTHING', 0.76, 56, NAVY]] },
      { s: 2066, back: RED, lines: [['BRIDGE OUT', 0.36, 110, PAPER], ['BACK MONDAY', 0.76, 60, YELLOW]] },
      { s: 2496, back: '#1c7ed6', lines: [['YOU FLOATED', 0.36, 98, PAPER], ['THAT IS A BOAT. NOT COVERED', 0.76, 40, YELLOW]] },
      { s: 2760, back: YELLOW, lines: [['DRY DOCK', 0.36, 116, INK], ['200 M, BRING THE PIECES', 0.76, 46, RED]] },
    ],
    door: 'GONE UPSTREAM',
    warnings: [['warn-bump', 212], ['warn-bump', 446], ['warn-pillar', 786], ['warn-pillar', 1050], ['warn-ramp', 1350], ['warn-gap', 1990], ['warn-gap', 2080], ['warn-pillar', 2666], ['warn-ramp', 2750]],
  },
  weather: {
    falling: { kind: 'rain', count: 2400 },
    grip: { asphalt: 0.68, ramp: 0.68, bump: 0.68, concrete: 0.68 },
    drag: {},
    clearedGrip: 1,
    wind: 3,
    gust: 6,
    lightningEvery: 6,
  },
  sound: { rain: 1, wind: 0.45, hush: 0.4 },
};
