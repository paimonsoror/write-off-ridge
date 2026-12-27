import type { TrackZone } from '../../shared/contract.ts';
import type { Key } from '../centerline.ts';
import { PlanBuilder, RUN_OUT_M } from '../course-plan.ts';
import type { CoursePlan } from '../course-plan.ts';
import type { CourseSpec } from '../course-spec.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../sign-colors.ts';

const LENGTH_M = 2800;
/** Take-off edge of the jump into the rainbow, and where the rainbow comes down. */
const LEAP = 2300;
const FOOT: readonly [number, number] = [LEAP + 38, -3.9];

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Light Drizzle', startM: 0, endM: 190 },
  { id: 'bumps', name: 'Puddle Lane', startM: 190, endM: 740 },
  { id: 'launch_ramps', name: 'Stepping Stones', startM: 740, endM: 1310 },
  { id: 'pillar_gauntlet', name: 'Duck Crossing', startM: 1310, endM: 1860 },
  { id: 'meat_grinder', name: 'The Pot of Gold', startM: 1860, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** Big swinging bends round one headland after another, and a long straight look at the rainbow. */
const HEADING: readonly Key[] = [
  [-80, 0], [60, 0], [240, -15], [440, 16], [640, -12], [770, -5], [1190, -5], [1330, 12], [1500, -10], [1690, 14],
  [1870, -4], [2030, 10], [2200, 0], [2460, 0], [2620, -14], [2790, 2], [2900, 6], [3100, 6],
];

const GRADE: readonly Key[] = [
  [-80, 0.05], [0, 0.055], [130, 0.095], [300, 0.075], [480, 0.105], [660, 0.07], [780, 0.08], [1190, 0.08], [1340, 0.105],
  [1520, 0.075], [1700, 0.11], [1880, 0.075], [2040, 0.1], [2210, 0.085], [2290, 0.07], [2480, 0.075], [2620, 0.1], [2740, 0.07],
  [2860, 0.04], [2980, 0.025], [3100, 0.025],
];

function planRainbowsEnd(seed: number): CoursePlan {
  const plan = new PlanBuilder(seed);
  const m = plan.rng.sign();

  // -------------------------------------------------------------- Puddle Lane
  // Deep enough to float on. Each lies where the bend before it wants to put you.
  plan.duck(150, 6.6, -0.5);
  plan.water(236, 4.4, 13, 3.4, 0.06);
  plan.duck(236, 4.6);
  plan.water(292, -4.6, 12, 3.2, 0.06);
  plan.bump(322, 0.09, 1.6, 4, 4);
  plan.water(352, 3.2, 14, 4.3, 0.07);
  plan.duck(350, 2);
  plan.duck(353, 5.2);
  plan.water(404, -5.2, 10, 2.7, 0.06);
  plan.bump(410, 0.11, 1.5, 4.4, 3.6);

  // The first ford: the waterfall has the whole road. Be straight before you are in it.
  plan.water(468, 0, 11, 9.4, 0.06);
  plan.bump(506, 0.12, 1.7);
  for (const [s, lateral] of [[534, -1.1], [534.6, 0.2], [535, 1.4]] as const) plan.prop('barrel', s, lateral);
  plan.water(566, -3.8 * m, 13, 3.7, 0.07);
  plan.duck(565, -4.4 * m);
  plan.washboard(598, 9, 0.065, 3.4 * m, 4.6);
  plan.prop('crate', 622, -5.4 * m);
  plan.water(648, 4 * m, 11, 3.4, 0.07);
  plan.bump(684, 0.13, 1.8);
  plan.water(712, 0, 8, 3.2, 0.05);

  // -------------------------------------------------------------- Stepping Stones
  // Stream after stream. Hold one lane and it is a rhythm; change lanes and it is a swim.
  plan.ramp(822, -4.6, 3.3, 6);
  plan.ramp(822, 4.6, 3.3, 9);
  plan.gap(822, 9, 2.4, 0.6);
  plan.ramp(906, -4.6, 3.3, 8);
  plan.ramp(906, 4.6, 3.3, 5.5);
  plan.gap(906, 9, 2.4, 0.6);
  plan.ramp(990, -4.6, 3.3, 5.5);
  plan.ramp(990, 4.6, 3.3, 10);
  plan.gap(990, 11, 2.6, 0.8);
  plan.duck(1022, 0);
  // A ramp for nobody in particular, with a pool where it puts you down.
  plan.ramp(1078, 0, 2.6, 11);
  plan.water(1112, 0, 11, 3, 0.07);
  plan.duck(1112, 0.4);
  plan.prop('cone', 1066, -3.6);
  plan.prop('cone', 1066, 3.6);

  plan.ramp(1180, -5.35, 2.5, 5.5);
  plan.ramp(1180, 0, 2.6, 8);
  plan.ramp(1180, 5.35, 2.5, 11.5);
  plan.gap(1180, 15, 3, 1.4);
  plan.water(1254, 5.4, 12, 2.4, 0.07);

  // -------------------------------------------------------------- Duck Crossing
  // Mother went first. The rest are still making up their minds.
  for (let i = 0; i < 6; i++) plan.duck(1352 + i * 1.7, 5.4 - i * 1.75, 1.25);
  const rows: readonly (readonly [number, readonly number[]])[] = [
    [1406, [-7.2, 0.4, 4.2]],
    [1448, [-3.8, -0.4, 7.4]],
    [1492, [-7.4, 2, 5.6]],
    [1534, [-5.4, -1.6, 7.2]],
  ];
  for (const [s, laterals] of rows) for (const lateral of laterals) plan.pillar(s, lateral * m, true);
  // Water in the gaps you did not choose.
  plan.water(1406, 6.9 * m, 6, 1.7, 0.06);
  plan.water(1448, -6.4 * m, 6, 1.6, 0.06);
  plan.water(1492, -2.6 * m, 5, 0.9, 0.05);
  plan.duck(1470, 5.8 * m);
  plan.duck(1513, -5.6 * m);

  // The second ford, and a pair of columns that know what happens in it.
  plan.water(1592, 0, 12, 9.4, 0.06);
  for (const lateral of [-6.8, 6.8]) plan.pillar(1634, lateral, true);
  plan.gate(1684, 2.9, 6.2);
  plan.water(1712, -4.8, 11, 3, 0.07);
  plan.duck(1711, -5);
  plan.gate(1738, -2.6, 6);
  plan.bump(1776, 0.13, 1.8);
  for (const lateral of [-7.2, -3.6, 4.4, 7.4]) plan.pillar(1822, lateral * m, true);

  // -------------------------------------------------------------- The Pot of Gold
  plan.corridor(1902, 1922, 1956, 1.8, 6);
  plan.water(1939, 1.8, 13, 2.6, 0.05);
  plan.duck(1948, 1.7);
  plan.drop(2004, 1.6);
  plan.water(2062, 4.4, 11, 3.3, 0.07);
  for (const lateral of [-7, 1.2, 7.2]) plan.pillar(2100, lateral, true);
  plan.gate(2150, -2.4, 6);
  plan.bump(2190, 0.12, 1.8);

  // The rainbow has been ahead of you since the start. This is where it ends.
  plan.ramp(LEAP, -4.9, 2.9, 10.5, 3);
  plan.ramp(LEAP, 4.7, 3.1, 7, 3);
  plan.gap(LEAP, 18, 3.4, 2, { landingGrade: 0.14, holdM: 50, easeM: 75 });
  const [end, left] = FOOT;
  plan.props.push({ kind: 'pot', s: end + 22, lateral: left, yaw: 0.4 });
  for (const [ahead, across, count] of [[16, -1.9, 5], [17.4, 1.7, 7], [20.5, -2.9, 8], [22.8, 2.9, 9], [25.6, -1.4, 6], [26, 1.3, 8]] as const) plan.coins(end + ahead, left + across, count);

  plan.water(2464, 4.8, 12, 3, 0.07);
  plan.duck(2463, 5.4);
  plan.bump(2492, 0.12, 1.6, -4, 4);
  plan.water(2530, -3.4, 13, 4, 0.07);
  plan.duck(2528, -4.8);
  plan.duck(2533, -2);
  plan.gate(2582, 2.8, 5.8);
  // Tellers' windows. All closed.
  plan.drop(2634, 2.2);
  for (const lateral of [-7.3, -3.9, 3.1, 6.7]) plan.pillar(2694, lateral, true);
  plan.water(2734, 0, 9, 9.4, 0.05);
  for (let i = 0; i < 5; i++) plan.duck(2730 + (i % 2) * 5, -5.6 + i * 2.8);
  plan.bump(2766, 0.15, 1.8);

  for (const lateral of [-4.6, 4.6]) plan.mark('jump', 764, 10, lateral, 2.6);

  return plan.finish({
    lengthM: LENGTH_M,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    railBreaks: [[262, 280], [430, 446], [742, 760], [1284, 1304], [1554, 1572], [1846, 1862], [2042, 2058], [2404, 2424], [2560, 2576]],
  });
}

/** Low sun under the rain: candy-striped cliffs, cherry trees, and a rainbow that waits for you. */
export const RAINBOWS_END: CourseSpec = {
  id: 'rainbows_end',
  name: "Rainbow's End",
  place: 'Blossom coast',
  forecast: 'Sunshine and showers',
  sign: 'drizzle',
  lengthM: LENGTH_M,
  season: 'summer',
  brief: 'There is a pot of gold at the end. There are also ducks.',
  plan: planRainbowsEnd,
  land: {
    seaBelowFinish: 30,
    cliffHeight: 0.86,
    ridge: 96,
    peaks: 26,
    bank: 0.12,
    arches: [1310],
    archHalfDepth: 6,
    // Each ford has its own, and there are some to spare.
    falls: [120, 458, 470, 482, 700, 1040, 1580, 1592, 1604, 1880, 2066, 2540, 2728, 2740],
    life: 'bay',
    stacks: 13,
    rainbow: FOOT,
  },
  paint: {
    cover: [0x4fbf4a, 0x92da3e, 0x2fa558],
    verge: 0xe7b48e,
    ledgeCover: 0.6,
    slopeCover: 0.6,
    pitWall: 0xb0648a,
    pitFloor: 0x4c3468,
    dropFace: 0xe8cfd0,
    slope: [0xc4789a, 0x9a5f94, 0xe6a8a4],
    strata: [0xf0a4b4, 0xc886b4, 0xffdfc2, 0xe096b8, 0xa884c0, 0xf9bfae, 0xd48cb4, 0xffead0, 0xe89cb8],
    arch: [0xf0a4b4, 0xc886b4, 0xffdfc2, 0xe096b8, 0xa884c0],
    archCrown: [0x92da3e, 0xb2e65a, 0x5cc654],
    wallCrown: [0xb2e65a, 0x92da3e],
    meadow: [0x46b354, 0x7ed04a, 0x2f9a60, 0xb8e05a],
    forest: 0xd685b4,
    scree: [0xcf86a4, 0xa868a0, 0xecb4aa],
    bareFrom: 0.24,
    shore: 0xffe7c4,
    road: [0.62, 0.62, 0.78],
    water: 0x2f62b8,
    ice: 0x2fc4f0,
    snow: [0xffffff, 0xdbe7ff],
    column: 0xffd0dc,
  },
  plants: {
    tree: 'blossom',
    crown: [0xc85a98, 0xffd0e2],
    woods: 'round',
    woodColors: [0xffb4d4, 0xf48fbe, 0x6cc25a, 0xffd6e6],
    bushes: [0x4cae4c, 0x7ccc48, 0x2f9660, 0xf6a4cc],
    flowers: [0xffffff, 0xff78b4, 0xffe15a],
    rocks: [0xc87f9c, 0x9a6496, 0xeab8ac, 0x7c5488],
    tufts: [0x3f9a4a, 0xe2f77a],
  },
  sky: {
    zenith: 0x4a5fd8,
    middle: 0x93a8f8,
    haze: 0xffe6b4,
    ground: 0xc0a4b0,
    // Low and behind you, as it has to be.
    sun: [0.5, 0.42, 0.72],
    sea: { deep: 0x2b7fcb, shallow: 0x86e6d6 },
    headlands: { lit: 0xd4b8ea, shade: 0x8580d0, rise: 1.3 },
    clouds: { lit: 0xfff2d2, shade: 0x9c90e0 },
  },
  light: { sun: 0xffe0a0, sunPower: 3.8, above: 0xc8d0ff, below: 0xe0b0a4, fillPower: 1.75, fogNear: 130, fogFar: 2000 },
  signs: {
    small: '2800 METRES DOWN   /   BRING A TOWEL',
    zones: [
      { title: 'PUDDLE LANE', icon: 'warn-bump' },
      { title: 'STEPPING STONES', icon: 'warn-gap' },
      { title: 'DUCK CROSSING', icon: 'warn-pillar' },
      { title: 'THE POT OF GOLD', icon: 'warn-ramp', isWorst: true },
    ],
    billboards: [
      { s: 88, back: '#5b7cff', lines: [['LOVELY WEATHER', 0.36, 88, PAPER], ['FOR DUCKS', 0.74, 68, YELLOW]] },
      { s: 312, back: PAPER, lines: [['HOW DEEP IS IT?', 0.36, 88, NAVY], ['ASK THE LAST CAR', 0.76, 54, RED]] },
      { s: 522, back: '#d6336c', lines: [['CAR WASH', 0.36, 116, PAPER], ['YOU ARE IN IT', 0.76, 58, YELLOW]] },
      { s: 800, back: YELLOW, lines: [['CAN IT SWIM?', 0.36, 100, INK], ['LET US FIND OUT', 0.76, 56, RED]] },
      { s: 1050, back: NAVY, lines: [['BOAT INSURANCE', 0.36, 84, PAPER], ['ALSO WRONG', 0.76, 60, YELLOW]] },
      { s: 1332, back: '#ff7a1a', lines: [['GIVE WAY', 0.36, 112, PAPER], ['TO ANYTHING YELLOW', 0.76, 50, INK]] },
      { s: 1560, back: '#2f9e44', lines: [['DUCK!', 0.36, 128, YELLOW], ['NO, THE OTHER KIND', 0.76, 52, PAPER]] },
      { s: 1890, back: INK, lines: [['FREE GOLD', 0.36, 112, YELLOW], ['SEE CONDITIONS, 900 PAGES', 0.76, 42, PAPER]] },
      { s: 2216, back: PAPER, lines: [['NOT COVERED', 0.36, 98, RED], ['RAINBOWS (ANY PART OF)', 0.76, 46, NAVY]] },
      { s: 2444, back: '#5a3fb0', lines: [['LOST: ONE POT', 0.36, 90, YELLOW], ['OWNER IS SMALL AND FURIOUS', 0.76, 40, PAPER]] },
      { s: 2660, back: '#0b7285', lines: [['YOUR EXCESS', 0.36, 98, PAPER], ['IS NOW DUE IN COINS', 0.76, 50, YELLOW]] },
    ],
    door: 'GONE TO PUDDLE',
    warnings: [['warn-bump', 214], ['warn-bump', 580], ['warn-ramp', 1026], ['warn-pillar', 1370], ['warn-pillar', 1610], ['warn-ramp', 2170], ['warn-ramp', 2240], ['warn-pillar', 2650]],
  },
  weather: {
    falling: { kind: 'rain', count: 700 },
    grip: { asphalt: 0.82, ramp: 0.8, bump: 0.8, concrete: 0.8 },
    drag: {},
    clearedGrip: 1,
    wind: 1,
    gust: 3,
  },
  sound: { rain: 0.35, wind: 0.1, hush: 0.2 },
};
