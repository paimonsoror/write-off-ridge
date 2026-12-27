import type { TrackZone } from '../../shared/contract.ts';
import type { Key } from '../centerline.ts';
import { DIFFICULTY, PlanBuilder, ROAD_HALF, RUN_OUT_M } from '../course-plan.ts';
import type { CoursePlan } from '../course-plan.ts';
import type { CourseSpec } from '../course-spec.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../sign-colors.ts';

export const LENGTH_M = 3200;

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Run-In', startM: 0, endM: 220 },
  { id: 'bumps', name: 'Bumps', startM: 220, endM: 800 },
  { id: 'launch_ramps', name: 'Launch Ramps', startM: 800, endM: 1560 },
  { id: 'pillar_gauntlet', name: 'Pillar Gauntlet', startM: 1560, endM: 2180 },
  { id: 'meat_grinder', name: 'The Meat Grinder', startM: 2180, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** S-curves, with near-straight stretches wherever cars are meant to be in the air. */
const HEADING: readonly Key[] = [
  [-80, 0], [70, 0], [285, 14], [560, -12], [800, -3], [1010, -3], [1160, 8], [1290, 8], [1390, 1],
  [1510, 1], [1690, 14], [1970, -10], [2160, 1], [2340, 1], [2500, 11], [2720, -6], [2960, -6],
  [3090, 2], [3130, 2], [3330, 13], [3500, 13],
];

const GRADE: readonly Key[] = [
  [-80, 0.05], [0, 0.055], [140, 0.095], [320, 0.115], [480, 0.075], [640, 0.105], [800, 0.075], [930, 0.07],
  [1090, 0.085], [1170, 0.068], [1330, 0.09], [1390, 0.065], [1560, 0.085], [1700, 0.12], [1860, 0.075],
  [2020, 0.12], [2160, 0.085], [2300, 0.07], [2480, 0.1], [2700, 0.07], [2850, 0.065], [2990, 0.095],
  [3060, 0.07], [3170, 0.08], [3290, 0.05], [3390, 0.025], [3500, 0.025],
];

function planCoast(seed: number): CoursePlan {
  const plan = new PlanBuilder(seed);

  // -------------------------------------------------------------- Bumps
  // `m` mirrors whole groups, so the weaving pattern changes with the seed but never its difficulty.
  let m = plan.rng.sign();
  plan.bump(286, 0.08, 1.7);
  plan.bump(326, 0.09, 1.5, -4.1 * m, 3.9);
  plan.bump(354, 0.1, 1.5, 4.1 * m, 3.9);
  plan.bump(384, 0.11, 1.4, -5.5, 2.5);
  plan.bump(384, 0.11, 1.4, 5.5, 2.5);
  plan.prop('cone', 380, -2.7);
  plan.prop('cone', 380, 2.7);

  m = plan.rng.sign();
  plan.washboard(418, 10, 0.06, 2.1 * m, 5.9);
  plan.prop('barrel', 414, -4.3 * m);
  plan.prop('cone', 446, -4.4 * m);

  plan.prop('barrel', 466, 3.6 * m);
  plan.prop('barrel', 467.4, 4.8 * m);
  plan.prop('barrel', 468.2, 3.9 * m);
  plan.prop('crate', 474, -5.2 * m);

  plan.bump(498, 0.1, 1.5);
  plan.bump(504.5, 0.12, 1.5);

  plan.bump(540, 0.13, 1.3, 0, 4.4);
  plan.prop('cone', 537, -4.9);
  plan.prop('cone', 537, 4.9);

  m = plan.rng.sign();
  plan.bump(572, 0.12, 1.2, -3.6 * m, 4.4);
  plan.bump(596, 0.13, 1.2, 3.6 * m, 4.4);
  plan.bump(620, 0.14, 1.2, -3.6 * m, 4.4);
  plan.prop('barrel', 608, 0);

  plan.washboard(650, 14, 0.075, 0, ROAD_HALF);

  plan.prop('crate', 700, -1.2);
  plan.prop('crate', 700.6, 0.1);
  plan.prop('barrel', 701, 1.4);
  plan.prop('barrel', 704, -3.1);

  plan.bump(728, 0.14, 1.8);
  // Left then right rocks a light car. Any taller and it rolls at 100 km/h on luck alone.
  plan.bump(744, 0.11, 1.2, -4 * m, 4);
  plan.bump(752, 0.11, 1.2, 4 * m, 4);
  plan.bump(772, 0.16, 2);

  // -------------------------------------------------------------- Launch Ramps
  // First taste: no gap, and the centre is free.
  plan.ramp(878, -4.8, 2.6, 7);
  plan.ramp(878, 4.8, 2.6, 5.5);

  // Gap A: ramps wall to wall. Steep on the cliff side, mild on the valley side.
  plan.ramp(985, -5.35, 2.5, 10);
  plan.ramp(985, 0, 2.55, 7);
  plan.ramp(985, 5.35, 2.5, 4.5);
  plan.gap(985, 10, 2.2, 0.8);

  plan.ramp(1092, -4.9, 2.5, 9);
  plan.ramp(1106, 3.6, 2.8, 6.5);
  plan.prop('cone', 1088, -1.9);
  plan.prop('cone', 1096, 0.3);

  // Gap B: steep, mild, and a bare lane that only speed will carry.
  plan.ramp(1210, 5.3, 2.5, 11.5);
  plan.ramp(1210, -4.1, 3.4, 6.5);
  plan.gap(1210, 13, 2.5, 1);

  plan.ramp(1322, 0, 2.4, 13);
  plan.prop('barrel', 1306, -3.6);
  plan.prop('barrel', 1306, 3.6);

  // Gap C: the long one.
  plan.ramp(1424, -5.35, 2.5, 12);
  plan.ramp(1424, 0, 2.55, 8.5);
  plan.ramp(1424, 5.35, 2.5, 6);
  plan.gap(1424, 17, 2.8, 1.6);

  // -------------------------------------------------------------- Pillar Gauntlet
  plan.gauntlet(1626, 2142);
  plan.prop('barrel', 1650, -6.3);
  plan.prop('crate', 1742, 6.4);
  plan.prop('barrel', 1836, -6.6);

  // -------------------------------------------------------------- The Meat Grinder
  // Narrows, with a washboard laid between the walls.
  plan.corridor(2226, 2246, 2274, -2.4, DIFFICULTY.narrows[0]);
  plan.washboard(2252, 8, 0.065, -2.4, DIFFICULTY.narrows[0] / 2 - 0.35);
  plan.prop('barrel', 2281, 3.6);
  plan.prop('barrel', 2282.2, 4.6);

  plan.drop(2326, 1.5);
  // Pillars after the landing: aim before you leave the edge.
  for (const lateral of [-6.8, -2.5, 6.4]) plan.pillar(2388, lateral);
  for (const lateral of [-7.2, 1.7, 5.6]) plan.pillar(2424, lateral);

  // Two ramps, one free lane, and columns waiting where the steep one lands you.
  plan.ramp(2482, -5, 2.6, 8);
  plan.ramp(2482, 4.9, 2.6, 11.5);
  plan.prop('crate', 2476, -0.7);
  plan.prop('crate', 2476.5, 0.7);
  for (const lateral of [-7, 1.2, 7.2]) plan.pillar(2560, lateral);

  // Chicane: three walls, alternating sides.
  plan.gate(2612, 3.6, DIFFICULTY.chicaneOpening);
  plan.gate(2662, -3, DIFFICULTY.chicaneOpening);
  plan.gate(2712, 3.2, DIFFICULTY.chicaneOpening);
  plan.prop('barrel', 2686, 5.6);
  plan.prop('barrel', 2687.2, 6.4);

  plan.drop(2774, 2.2);
  for (const lateral of [-7.2, -3.6, 3.2, 6.6]) plan.pillar(2834, lateral);

  // Gap D: a barrier nose splits the approach, so the choice is made early.
  plan.barriers.push({ s0: 2884, lateral0: -0.35, s1: 2906, lateral1: -0.35 });
  plan.ramp(2912, -4.5, 3, 11);
  plan.ramp(2912, 4.1, 3.4, 7);
  plan.gap(2912, 15, 2.7, 1.4);

  plan.prop('barrel', 3004, -4.6);
  plan.prop('barrel', 3005, -3.4);
  plan.prop('crate', 3006.5, -5.6);
  plan.corridor(3012, 3028, 3048, 2.2, DIFFICULTY.narrows[1]);

  plan.drop(3084, 3);
  for (const lateral of [-6.8, -3.9, 1.6, 4.4, 7.2]) plan.pillar(3140, lateral);
  plan.bump(3162, 0.16, 1.8);

  for (const lateral of [0, -4.6, 4.6]) plan.mark('slow', 258, 7, lateral, 1.7);
  plan.mark('jump', 822, 10, 0, 2.6);

  return plan.finish({
    lengthM: LENGTH_M,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    railBreaks: [
      [404, 424], [676, 694], [1046, 1064], [1352, 1372], [1764, 1780], [1998, 2016], [2510, 2530], [2736, 2750], [2966, 2984],
    ],
  });
}

/** A hot, clear morning above a blue bay. */
export const COAST: CourseSpec = {
  id: 'coast',
  name: 'Write-Off Ridge',
  place: 'Coast highway',
  forecast: 'Clear',
  sign: 'sun',
  lengthM: LENGTH_M,
  season: 'summer',
  brief: 'Sun, sea, and nothing between you and either.',
  plan: planCoast,
  land: {
    seaBelowFinish: 34,
    cliffHeight: 1,
    ridge: 128,
    peaks: 0,
    bank: 0.12,
    // Over the long washboard, and as the way in to the last zone.
    arches: [664, 2204],
    archHalfDepth: 4.5,
    falls: [372, 1284, 1672, 2470],
    life: 'bay',
  },
  paint: {
    cover: [0x5cb531, 0x7ccb3b, 0x46a033],
    verge: 0xcfa468,
    ledgeCover: 0.5,
    slopeCover: 0.55,
    pitWall: 0xa8683c,
    pitFloor: 0x5e3823,
    dropFace: 0xbfbab0,
    slope: [0xc78a52, 0xa85f3c, 0xdcab70],
    strata: [0xd99a55, 0xb9583a, 0xefcf9a, 0xc9743f, 0x9a4630, 0xe6b978, 0xb8633c, 0xf0d7a8, 0xcf8347],
    arch: [0xd99a55, 0xb9583a, 0xefcf9a, 0xc9743f, 0xa9502f],
    archCrown: [0x9fd06a, 0xb4df6c, 0x86c25e],
    wallCrown: [0xb4df6c, 0x9fd06a],
    meadow: [0x4ea23a, 0x6bbb3f, 0x3b8c3c, 0x9cc650],
    forest: 0x2c7440,
    scree: [0xcf9558, 0xb06a42, 0xe0b67e],
    bareFrom: 0.2,
    shore: 0xf4e2b0,
    road: [1, 0.995, 0.985],
    water: 0x1a5fa8,
    ice: 0x2fc4f0,
    snow: [0xffffff, 0xdbe7ff],
    column: 0xffffff,
  },
  plants: {
    tree: 'palm',
    woods: 'round',
    woodColors: [0x4a9a3e, 0x5fb044, 0x3b8a44, 0x7cbf4a],
    bushes: [0x3f9a34, 0x57b03a, 0x2f8240, 0x74bf3f],
    flowers: [0xe2388f, 0xf06a2c, 0xf2c230],
    rocks: [0xc98f5a, 0xa8623f, 0xdcb482, 0x8f5a42],
    tufts: [0x4b8a2a, 0xd8f07a],
  },
  sky: {
    zenith: 0x1560c4,
    middle: 0x4fa9ee,
    haze: 0xc3e0f0,
    ground: 0xa58a5e,
    // Behind the driver and from the valley side, so hazards face the light.
    sun: [0.52, 0.72, 0.46],
    sea: { deep: 0x0a6fae, shallow: 0x22b8c4 },
    headlands: { lit: 0x7fae8c, shade: 0x4d7f9c, rise: 1 },
    clouds: { lit: 0xffffff, shade: 0x9fc3e2 },
  },
  light: { sun: 0xfff3df, sunPower: 3.9, above: 0xdcebfb, below: 0xc7a578, fillPower: 1.7, fogNear: 160, fogFar: 2300 },
  signs: {
    small: '3200 METRES DOWN   /   NO REFUNDS',
    zones: [
      { title: 'BUMPS', icon: 'warn-bump' },
      { title: 'LAUNCH RAMPS', icon: 'warn-ramp' },
      { title: 'PILLAR GAUNTLET', icon: 'warn-pillar' },
      { title: 'THE MEAT GRINDER', icon: 'warn-drop', isWorst: true },
    ],
    billboards: [
      { s: 96, back: YELLOW, lines: [['LAST CHANCE', 0.36, 96, INK], ['TO TURN BACK', 0.7, 80, RED]] },
      { s: 452, back: '#1b7f79', lines: [['DENT & DAUGHTERS', 0.36, 84, PAPER], ['PANEL BEATERS SINCE THIS MORNING', 0.72, 38, YELLOW]] },
      { s: 712, back: PAPER, lines: [['BOING!', 0.36, 128, RED], ['SPRINGS, 2 FOR 1', 0.76, 54, NAVY]] },
      { s: 1140, back: NAVY, lines: [['GRAVITY', 0.36, 116, YELLOW], ['OPEN 24 HOURS', 0.76, 56, PAPER]] },
      { s: 1366, back: '#ff7a1a', lines: [['WINDSCREAM', 0.38, 104, PAPER], ['REPAIR AND REPLACE', 0.76, 50, INK]] },
      { s: 1592, back: '#2f9e44', lines: [['YOU ARE HERE', 0.38, 96, PAPER], ['SORRY ABOUT THAT', 0.76, 52, '#d9f99d']] },
      { s: 1905, back: '#d6336c', lines: [['HUG A PILLAR', 0.38, 98, PAPER], ['(DO NOT)', 0.76, 58, '#ffd6e4']] },
      { s: 2296, back: INK, lines: [['SCRAP BOUGHT', 0.38, 96, YELLOW], ['CASH AT THE BOTTOM', 0.76, 50, PAPER]] },
      { s: 2580, back: '#1c7ed6', lines: [['HONK IF PARTS', 0.36, 92, PAPER], ['ARE FALLING OFF', 0.72, 72, YELLOW]] },
      { s: 2990, back: PAPER, lines: [['INSURED?', 0.36, 116, NAVY], ['THAT IS ADORABLE', 0.76, 54, RED]] },
      { s: 3176, back: '#0b7285', lines: [['SEA VIEW', 0.36, 118, PAPER], ['BRAKES OPTIONAL', 0.76, 54, YELLOW]] },
    ],
    door: 'NO WAY BACK',
    warnings: [
      ['warn-bump', 238], ['warn-bump', 470], ['warn-bump', 700],
      ['warn-ramp', 816], ['warn-ramp', 1030], ['warn-ramp', 1260], ['warn-ramp', 2420],
      ['warn-pillar', 1586], ['warn-pillar', 1880],
    ],
  },
  weather: null,
  sound: null,
};
