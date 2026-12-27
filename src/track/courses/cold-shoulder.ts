import type { TrackZone } from '../../shared/contract.ts';
import type { Key } from '../centerline.ts';
import { PlanBuilder, RUN_OUT_M } from '../course-plan.ts';
import type { CoursePlan } from '../course-plan.ts';
import type { CourseSpec } from '../course-spec.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../sign-colors.ts';

const LENGTH_M = 2900;
/** Take-off edge of the ski jump. */
const SKI_JUMP = 2690;

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Cold Start', startM: 0, endM: 200 },
  { id: 'bumps', name: 'Black Ice', startM: 200, endM: 760 },
  { id: 'meat_grinder', name: 'Avalanche Country', startM: 760, endM: 1340 },
  { id: 'launch_ramps', name: 'The Crevasses', startM: 1340, endM: 1970 },
  { id: 'pillar_gauntlet', name: 'The Ice Palace', startM: 1970, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** Long sweeps: on ice a tight bend is only a coin toss. Straight under every flight. */
const HEADING: readonly Key[] = [
  [-80, 0], [90, 0], [330, -16], [610, 12], [760, 4], [980, 4], [1180, -14], [1370, -5], [1540, -5], [1610, -3],
  [1700, -3], [1770, -2], [1880, -2], [2060, 15], [2260, -6], [2440, 9], [2600, 2], [3000, 2], [3160, -8], [3300, -8],
];

const GRADE: readonly Key[] = [
  [-80, 0.04], [0, 0.05], [130, 0.1], [300, 0.085], [470, 0.11], [640, 0.075], [800, 0.1], [1000, 0.085], [1180, 0.115],
  [1360, 0.075], [1500, 0.07], [1580, 0.085], [1660, 0.07], [1740, 0.085], [1820, 0.07], [1990, 0.1], [2120, 0.085], [2300, 0.105],
  [2470, 0.08], [2560, 0.1], [2630, 0.12], [2670, 0.075], [2700, 0.07], [2860, 0.06], [2960, 0.045], [3090, 0.025], [3200, 0.025],
];

function planColdShoulder(seed: number): CoursePlan {
  const plan = new PlanBuilder(seed);
  const { rng } = plan;

  // Dark means the plough has been here. It wanders, and it ends in the back of the plough.
  plan.cleared = {
    center: [
      [-80, 0], [170, 0], [260, -3.6], [345, -3.6], [430, 3.4], [520, 3.4], [610, -2.6], [690, -2.6], [775, 3.2], [845, 3.2],
      [915, -3.4], [985, -3.4], [1090, 1.5], [1150, 1.5], [1215, -3.2], [1300, -3.2],
    ],
    halfWidth: 2.7,
    endS: 1272,
  };

  // -------------------------------------------------------------- Black Ice
  // Ice beside the cleared lane, then across it, then where a bend pushes you.
  plan.ice(266, 3.2, 9, 3.2);
  plan.ice(318, 4.8, 8, 2.6);
  for (const lateral of [-6.6, -5.5]) plan.prop('snowman', 372, lateral);
  plan.ice(388, -0.2, 9, 5.4);
  // Cars nobody came back for. Choose your side before the ice, because on it you cannot.
  plan.park(420, 1.6);
  plan.ice(458, -4.4, 12, 2.8);
  plan.ice(498, 5.6, 8, 2.1);
  plan.prop('snowman', 484, -3.4);
  plan.prop('snowman', 486, -2.2);
  plan.park(512, 0.2);
  plan.bump(544, 0.1, 1.7);
  plan.ice(580, 3.4, 12, 3.9);
  plan.park(616, 5.9);
  plan.bump(612, 0.12, 1.6, 4.2, 3.8);

  // Ten pins at the end of an alley of ice.
  plan.ice(664, 2.6, 15, 2.7);
  plan.park(678, -5.6);
  for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) plan.prop('snowman', 702 + row * 1.5, 2.8 + (i - row / 2) * 1.35);

  // -------------------------------------------------------------- Avalanche Country
  // Drifts from alternate sides, with the plough's lane threading them.
  plan.drift(812, -4, 13, 3.6, 0.55);
  plan.drift(846, 7, 9, 1.6, 0.4);
  plan.drift(884, 5, 12, 3.1, 0.6);
  plan.snowball(858, 902, 2.75, 7.4, 13);
  plan.drift(946, 3.6, 14, 4.2, 0.65);
  plan.snowball(972, 1000, 2.35, 6.6, 10);
  plan.snowball(990, 1014, 2.6, 8.2, 8, 17);
  plan.ice(1030, 0, 9, 4.4);
  plan.slides.push({ s: 1108, halfLength: 27, leadSeconds: 2.55, depth: 0.42 });
  plan.drift(1176, 5.4, 10, 2.6, 0.5);
  plan.snowball(1160, 1192, 2.5, 5.4, 11);
  // The driver had a better idea. The way past is on the snow.
  plan.park(1268, -3.2, 'plough');
  plan.ice(1236, 4.2, 9, 2.6);
  plan.drift(1286, -7, 9, 1.5, 0.5);
  plan.prop('cone', 1254, -5.2);
  plan.prop('cone', 1253, -1.3);
  plan.prop('barrel', 1256, -0.6);

  // -------------------------------------------------------------- The Crevasses
  plan.ramp(1404, 0, 3, 8);
  plan.prop('gate_pole', 1396, -3.7);
  plan.prop('gate_pole', 1396, 3.7);

  plan.ramp(1492, -4.6, 3.3, 9);
  plan.ramp(1492, 4.4, 3.5, 6);
  plan.gap(1492, 11, 3.4, 1.2);
  // Where the steep one puts you down.
  plan.ice(1560, -4.6, 13, 2.8);

  plan.ramp(1640, -5.35, 2.5, 6);
  plan.ramp(1640, 0, 2.6, 8.5);
  plan.ramp(1640, 5.35, 2.5, 11.5);
  plan.gap(1640, 14, 3.8, 1.4);
  plan.drift(1722, 5.6, 11, 2.3, 0.5);

  plan.ramp(1786, -4.4, 3.4, 11.5);
  plan.ramp(1786, 4.4, 3.4, 8);
  plan.gap(1786, 16, 4.2, 1.6, { landingGrade: 0.11, holdM: 34, easeM: 80 });
  plan.ice(1880, 0, 16, 3.4);
  plan.prop('snowman', 1918, -5.4);
  plan.prop('snowman', 1919, -4.2);
  plan.prop('snowman', 1918.4, 6);

  // -------------------------------------------------------------- The Ice Palace
  // Columns of ice in the tunnel, with a polished floor between them.
  const m = rng.sign();
  for (const lateral of [-6.7, 1.9, 5.4]) plan.pillar(2010, lateral * m, true);
  plan.ice(2028, -2.8 * m, 13, 2.2);
  for (const lateral of [-5.6, -1.9, 6.8]) plan.pillar(2068, lateral * m, true);
  plan.ice(2086, 2.8 * m, 11, 2);

  plan.drop(2134, 1.8);
  for (const lateral of [-6.7, 3, 7.1]) plan.pillar(2214, lateral, true);
  plan.drift(2222, 5, 7, 1.6, 0.4);

  plan.gate(2276, 3, 6.2);
  plan.drift(2302, -5, 11, 2.8, 0.55);
  plan.gate(2348, -3, 6);
  plan.ice(2374, 5.4, 10, 2.2);
  plan.gate(2426, 2.6, 6.4);

  plan.bump(2470, 0.12, 1.8);
  for (const s of [2492, 2508, 2524, 2540]) for (const lateral of [-4.3, 4.3]) plan.prop('gate_pole', s, lateral);

  // The ski jump. Everything after it is landing. The big one is not for whoever has to stay on a saddle.
  plan.ramp(SKI_JUMP, -5.35, 2.5, 13, 5);
  plan.ramp(SKI_JUMP, 0, 2.6, 8, 3);
  plan.ramp(SKI_JUMP, 5.35, 2.5, 6.5, 3);
  plan.gap(SKI_JUMP, 18, 5, 2, { landingGrade: 0.14, holdM: 50, easeM: 75 });

  return plan.finish({
    lengthM: LENGTH_M,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    railBreaks: [[440, 458], [596, 612], [940, 962], [1212, 1230], [1560, 1580], [1884, 1904], [2230, 2246], [2380, 2396]],
  });
}

/** Sunrise over a mountain pass the plough only half cleared. */
export const COLD_SHOULDER: CourseSpec = {
  id: 'cold_shoulder',
  name: 'Cold Shoulder Pass',
  place: 'Mountain pass',
  forecast: 'Snow, clearing up after you',
  sign: 'snow',
  lengthM: LENGTH_M,
  season: 'winter',
  brief: 'The dark lane is where the plough has been. Do not follow it to the end.',
  plan: planColdShoulder,
  land: {
    // The valley is full of cloud.
    seaBelowFinish: 60,
    cliffHeight: 1.12,
    ridge: 150,
    peaks: 150,
    bank: 0.85,
    // Ice, one arch after another: a tunnel.
    arches: [1996, 2005, 2014, 2023, 2032, 2041, 2050, 2059, 2068, 2077, 2086],
    archHalfDepth: 4.6,
    falls: [],
    life: 'balloons',
  },
  paint: {
    cover: [0xeaf1ff, 0xffffff, 0xd8e6ff],
    verge: 0xc9d6f0,
    ledgeCover: 0.97,
    slopeCover: 0.85,
    pitWall: 0x5fd0ee,
    pitFloor: 0x0c4a9c,
    dropFace: 0x8fdcf2,
    slope: [0x8492c2, 0x6f7db0, 0xa0acd6],
    strata: [0x8593c4, 0x6b79b0, 0xa3aed6, 0x7584ba, 0x8f7fb4, 0xaebae0, 0x707eb4, 0x8c9ace, 0x7c6fa8],
    arch: [0x7fd6f0, 0x4fb4e0, 0xb4ecf8, 0x63c4ea, 0x3c98d2],
    archCrown: [0xffffff, 0xe6f0ff, 0xf4f8ff],
    wallCrown: [0xffffff, 0xe6f0ff],
    meadow: [0xf2f7ff, 0xe2ecff, 0xffffff, 0xd2e0fb],
    forest: 0xa9c6e4,
    scree: [0x8593c4, 0x707eb2, 0xa3b0da],
    bareFrom: 0.5,
    shore: 0xdff1fb,
    road: [0.86, 0.91, 1],
    water: 0x2f6fd0,
    ice: 0x2fc4f0,
    snow: [0xffffff, 0xb9caf2],
    column: 0x9fdcff,
  },
  plants: {
    tree: 'pine',
    woods: 'pine',
    woodColors: [0xffffff, 0xe8f2ff, 0xd6f0e6, 0xf4f8ff],
    bushes: [0xffffff, 0xeef4ff, 0xdde8ff],
    flowers: [0xffffff, 0xe6efff],
    rocks: [0x8a96c4, 0x6b78a8, 0xa9b4dc, 0x59658f],
    tufts: [0x8a6a3a, 0xf0cf7c],
  },
  sky: {
    zenith: 0x2f55c8,
    middle: 0x86b4f4,
    haze: 0xffd8c4,
    ground: 0xc9d8f2,
    sun: [0.62, 0.5, 0.42],
    sea: { deep: 0xc3cdf4, shallow: 0xffffff },
    headlands: { lit: 0xfff1ea, shade: 0x8d9ad8, rise: 2.2 },
    clouds: { lit: 0xfff6ee, shade: 0xc8b6e6 },
  },
  light: { sun: 0xffe6c8, sunPower: 3.7, above: 0xb8ccff, below: 0xe4ecff, fillPower: 1.5, fogNear: 140, fogFar: 1900 },
  signs: {
    small: '2900 METRES DOWN   /   HEATER OPTIONAL',
    zones: [
      { title: 'BLACK ICE', icon: 'warn-bump' },
      { title: 'AVALANCHE COUNTRY', icon: 'warn-drop' },
      { title: 'THE CREVASSES', icon: 'warn-gap' },
      { title: 'THE ICE PALACE', icon: 'warn-pillar', isWorst: true },
    ],
    billboards: [
      { s: 92, back: '#1c7ed6', lines: [['SKI HIRE', 0.36, 116, PAPER], ['CARS ALSO ACCEPTED', 0.76, 50, YELLOW]] },
      { s: 296, back: PAPER, lines: [['BLACK ICE?', 0.36, 110, INK], ['WHAT BLACK ICE', 0.76, 60, RED]] },
      { s: 540, back: RED, lines: [['MIND THE SNOWMEN', 0.38, 80, PAPER], ['THEY HAVE FAMILIES', 0.76, 52, YELLOW]] },
      { s: 640, back: INK, lines: [['BOWLING', 0.36, 116, YELLOW], ['SHOES NOT PROVIDED', 0.76, 50, PAPER]] },
      { s: 800, back: YELLOW, lines: [['QUIET PLEASE', 0.36, 100, INK], ['THE MOUNTAIN IS SLEEPING', 0.76, 44, RED]] },
      { s: 1030, back: PAPER, lines: [['ACT OF GOD', 0.36, 110, NAVY], ['NOT COVERED. WE ASKED HIM', 0.76, 42, RED]] },
      { s: 1330, back: '#ff7a1a', lines: [['PLOUGH DRIVER', 0.36, 88, INK], ['WANTED. APPLY AT PLOUGH', 0.76, 46, PAPER]] },
      { s: 1590, back: '#5a3fb0', lines: [['MIND THE GAP', 0.36, 104, PAPER], ['IT IS NOT FROM ROUND HERE', 0.76, 42, YELLOW]] },
      { s: 1945, back: '#0b7285', lines: [['HOT SOUP', 0.36, 116, PAPER], ['14 KM BACK UP', 0.76, 56, YELLOW]] },
      { s: 2440, back: NAVY, lines: [['WINTER TYRES', 0.36, 96, PAPER], ['WOULD HAVE BEEN NICE', 0.76, 50, YELLOW]] },
      { s: 2600, back: YELLOW, lines: [['LAST SKIER', 0.36, 108, INK], ['STILL UP THERE', 0.76, 60, RED]] },
    ],
    door: 'CLOSED FOR WINTER',
    warnings: [['warn-bump', 506], ['warn-pillar', 1960], ['warn-pillar', 2170], ['warn-ramp', 1342], ['warn-narrow', 2236], ['warn-ramp', 2560]],
  },
  weather: {
    falling: { kind: 'snow', count: 1500 },
    grip: { asphalt: 0.6, ramp: 0.75, bump: 0.75, concrete: 0.8, grass: 0.95 },
    drag: { asphalt: 0.012, grass: 0.1 },
    clearedGrip: 0.9,
    wind: 3,
    gust: 9,
  },
  sound: { rain: 0, wind: 0.35, hush: 0.9 },
};
