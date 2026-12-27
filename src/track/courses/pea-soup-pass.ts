import type { TrackZone } from '../../shared/contract.ts';
import type { Key } from '../centerline.ts';
import { PlanBuilder, RUN_OUT_M } from '../course-plan.ts';
import type { CoursePlan } from '../course-plan.ts';
import type { CourseSpec } from '../course-spec.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../sign-colors.ts';

const LENGTH_M = 2700;
/** The stretch of road the sheep jump, one after another. */
const LULLABY = 2120;
/** The one pair of lights that is what it looks like. */
const TRACTOR_AT = 2566;

/** Standing stones are wide and not very tall, and hurt just as much. */
function stone(plan: PlanBuilder, s: number, lateral: number): void {
  plan.pillars.push({ s, lateral, size: plan.rng.range(0.72, 0.95), round: true, height: plan.rng.range(2.9, 4.3) });
}

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Visibility: Some', startM: 0, endM: 180 },
  { id: 'bumps', name: 'Cattle Grids', startM: 180, endM: 690 },
  { id: 'pillar_gauntlet', name: 'Standing Stones', startM: 690, endM: 1270 },
  { id: 'launch_ramps', name: 'The Bog', startM: 1270, endM: 1860 },
  { id: 'meat_grinder', name: 'Counting Sheep', startM: 1860, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** An old drovers' road: it goes round things nobody can see any more, then straight past the wall the sheep use. */
const HEADING: readonly Key[] = [
  [-80, 0], [50, 0], [190, -13], [330, 9], [470, -7], [620, 12], [760, 0], [940, 0], [1110, -14], [1260, 3],
  [1720, 3], [1850, 14], [1990, -4], [2380, -4], [2500, 9], [2640, 0], [2720, 0], [2950, -8],
];

const GRADE: readonly Key[] = [
  [-80, 0.045], [0, 0.05], [130, 0.085], [290, 0.065], [450, 0.095], [620, 0.07], [800, 0.085], [980, 0.065], [1130, 0.095],
  [1280, 0.075], [1720, 0.075], [1880, 0.1], [2020, 0.065], [2380, 0.065], [2500, 0.09], [2620, 0.06],
  [2740, 0.035], [2840, 0.025], [2950, 0.025],
];

function planPeaSoupPass(seed: number): CoursePlan {
  const plan = new PlanBuilder(seed);
  const m = plan.rng.sign();

  // -------------------------------------------------------------- Visibility: Some
  // The first car of the day, coming the other way. It looks up.
  plan.car(168, -4.4);

  // -------------------------------------------------------------- Cattle Grids
  // For keeping the sheep on the other side of. All of them are on this side.
  plan.washboard(236, 7, 0.055, 0, 8);
  // A motorbike.
  plan.sheep(276, 3.8, 'winker', 0);
  plan.bump(312, 0.1, 1.6);
  plan.water(346, -4.4, 10, 3, 0.05);
  // Somebody is overtaking.
  plan.car(392, -5.6);
  plan.car(394, -1.9);
  plan.sheep(395, 7.4, 'shorn', -0.9);
  plan.washboard(436, 7, 0.065, 0, 8);
  plan.gate(482, 2.6, 6.6);
  plan.bump(522, 0.12, 1.7);
  plan.sheep(566, 4.6 * m, 'ewe');
  plan.sheep(569, 5.8 * m, 'lamb');
  plan.sheep(571, 3.4 * m, 'lamb');
  plan.washboard(612, 9, 0.07, 0, 8);
  plan.water(652, 3.6, 11, 3.6, 0.06);

  // -------------------------------------------------------------- Standing Stones
  // An avenue first, then a ring somebody built a road through. Out of the fog one row at a time.
  const rows: readonly (readonly [number, readonly number[]])[] = [
    [752, [-6.6, 1.4, 6.4]],
    [800, [-4.4, -0.6, 7]],
    [848, [-7, 2.4, 5.8]],
  ];
  for (const [s, laterals] of rows) for (const lateral of laterals) stone(plan, s, lateral * m);
  // The ring, with a gap where the sun would come up if there were one.
  for (const [ahead, lateral] of [[-13, -4.6], [-13, 4.6], [-7, -7.4], [-7, 7.4], [7, -7.4], [7, 7.4], [13, -4.4], [13, 3.8]] as const) stone(plan, 940 + ahead, lateral);
  plan.sheep(940, -2.6, 'boss', 0);
  plan.gate(1010, -2.6, 6.4);
  plan.lorry(1036, 5.2, 'ewe');
  plan.washboard(1062, 7, 0.06, 0, 8);
  plan.drop(1088, 1.7);
  for (const lateral of [-7, -2.4, 6.2]) stone(plan, 1124, lateral * m);
  for (const lateral of [-6.4, 2.4, 7.2]) stone(plan, 1172, lateral * m);
  // Two motorbikes, racing.
  plan.sheep(1212, -5.4, 'winker', 0);
  plan.sheep(1214, -2.6, 'winker', 0);
  plan.bump(1240, 0.12, 1.7);

  // -------------------------------------------------------------- The Bog
  // The road floats on it, mostly. You see the ramp before you see what it is for.
  plan.ramp(1352, -2.9, 5.3, 6.5);
  plan.ramp(1352, 5.5, 2.9, 9.5);
  plan.gap(1352, 10, 2.6, 0.8);
  plan.water(1420, 0, 10, 9.4, 0.05);
  plan.sheep(1444, 5.6, 'shorn', -0.5);

  plan.ramp(1490, -5.35, 2.5, 10.5);
  plan.ramp(1490, 0, 2.6, 6);
  plan.ramp(1490, 5.35, 2.5, 8);
  plan.gap(1490, 13, 2.8, 1.2);
  plan.water(1562, 4.6, 11, 3.2, 0.06);

  plan.ramp(1636, -5.7, 2.1, 10);
  plan.ramp(1636, 0, 3.4, 7);
  plan.ramp(1636, 5.7, 2.1, 10);
  plan.gap(1636, 15, 3, 1.4);
  plan.gate(1744, 2.4, 6.4);
  plan.bump(1786, 0.13, 1.8);
  plan.water(1822, -4.2, 11, 3.6, 0.06);

  // -------------------------------------------------------------- Counting Sheep
  // Rush hour: headlights in both lanes, and a way through.
  plan.car(1916, -5.8 * m);
  plan.car(1920, -2.4 * m);
  plan.lorry(1948, 4.8 * m, 'boss');
  plan.sheep(1952, 2.6 * m, 'lamb', 0.3);
  plan.sheep(1974, -5.8 * m, 'winker', 0);
  plan.car(1978, -3 * m);
  // And one lot that really is made of stone.
  for (const lateral of [-6.8, -0.8, 5.4]) stone(plan, 2012, lateral * m);
  plan.washboard(2042, 7, 0.07, 0, 8);

  // One. Two. Three. Over the road and over the car, as if it were a wall like any other.
  for (let i = 0; i < 8; i++) plan.leap(LULLABY + i * 26, i % 4 === 3 ? 'lamb' : i % 4 === 1 ? 'shorn' : 'ewe', 1.3, 15.5, 10.5);
  // Number nine is the boss, who is not built for this and lands where you were going to be.
  plan.leap(LULLABY + 222, 'boss', 2.6, 12.8, 7);

  plan.corridor(2404, 2424, 2452, -2.2, 6);
  plan.bump(2474, 0.13, 1.8);
  // Three more that are not a car, and then one that is.
  plan.car(2494, 5);
  plan.car(2514, -5);
  plan.car(2534, 4.4);
  plan.park(TRACTOR_AT, -3.9, 'tractor');
  plan.sheep(TRACTOR_AT + 0.35, -3.9, 'ewe', 0, 2);
  plan.sheep(2592, 6.8, 'lamb');
  plan.sheep(2593, 5.4, 'lamb');
  // The bog wants one more go.
  plan.ramp(2622, -5.35, 2.5, 7);
  plan.ramp(2622, 0, 2.6, 9);
  plan.ramp(2622, 5.35, 2.5, 11);
  plan.gap(2622, 15, 3, 1.4);
  plan.sheep(2684, -6.2, 'boss', 0.5);

  for (const lateral of [-4.6, 0, 4.6]) plan.mark('slow', 2070, 7, lateral, 1.7);

  return plan.finish({
    lengthM: LENGTH_M,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    railBreaks: [[330, 346], [586, 602], [880, 896], [1080, 1096], [1436, 1454], [1586, 1604], [1800, 1818], [2470, 2486]],
  });
}

/** A moor in a cloud. There is nothing to see, and it is looking at you. */
export const PEA_SOUP_PASS: CourseSpec = {
  id: 'pea_soup_pass',
  name: 'Pea Soup Pass',
  place: 'High moor',
  forecast: 'Fog, then the inside of the fog',
  sign: 'fog',
  lengthM: LENGTH_M,
  season: 'summer',
  brief: 'If you see headlights, count the legs.',
  plan: planPeaSoupPass,
  land: {
    seaBelowFinish: 70,
    cliffHeight: 0.3,
    ridge: 60,
    peaks: 18,
    bank: 0.12,
    arches: [],
    archHalfDepth: 4.5,
    falls: [],
    life: 'none',
    masonry: { wall: [0xd2c8b2, 0xbcb09a, 0xa89f8c, 0xdcd2ba, 0xb4b2a2], stone: 0xb6b4a2 },
    turf: { cut: 0x6b4a32, back: 2.6 },
  },
  paint: {
    cover: [0x74893c, 0x9aa34a, 0x8f6088],
    verge: 0x857a5c,
    ledgeCover: 0.9,
    slopeCover: 0.9,
    pitWall: 0x4a4038,
    pitFloor: 0x3a3028,
    dropFace: 0x8d8a84,
    slope: [0x7d8a4c, 0x6f6a48, 0x8a6a80],
    strata: [0x82827a, 0x6c6e6a, 0x9a978e, 0x74766f, 0x5f625e, 0x8e8b82, 0x787a74, 0xa19e94, 0x696b67],
    arch: [0x82827a, 0x6c6e6a, 0x9a978e],
    archCrown: [0x99a05a, 0x7d8a4c, 0x8a6a86],
    wallCrown: [0x99a05a, 0x7d8a4c],
    meadow: [0x74893c, 0x9aa34a, 0x8f6088, 0xa8954a],
    forest: 0x5f6a40,
    scree: [0x82827a, 0x6c6e6a, 0x9a978e],
    bareFrom: 0.62,
    shore: 0x9a927a,
    road: [0.86, 0.9, 0.88],
    water: 0x3c3a30,
    ice: 0x2fc4f0,
    snow: [0xffffff, 0xdbe7ff],
    column: 0xaab0a2,
  },
  plants: {
    tree: 'blossom',
    trees: 0.2,
    crown: [0x3f4a30, 0x7f8a50],
    woods: 'round',
    woodColors: [0x6a7444, 0x8a6a86, 0x7f7a48, 0x5a6440],
    bushes: [0x8c5f8e, 0xa777a4, 0x6f7a44, 0xb8a03c],
    flowers: [0xc98ac8, 0xe8c93c, 0xb070b4],
    rocks: [0x8d8d86, 0x6e706c, 0xa5a299, 0x5c5f5c],
    tufts: [0x6f6a3c, 0xd6c98a],
  },
  // Everything beyond the fog is fog.
  sky: {
    isBlind: true,
    zenith: 0xa9b4b0,
    middle: 0x98a4a1,
    haze: 0x8b9794,
    ground: 0x87928f,
    sun: [0.3, 0.86, 0.34],
    sea: { deep: 0x8b9794, shallow: 0x8d9996 },
    headlands: { lit: 0x8b9794, shade: 0x8b9794, rise: 0.4 },
    clouds: { lit: 0x9ca7a4, shade: 0x95a09d },
  },
  light: { sun: 0xf4f2e4, sunPower: 1.6, above: 0xe3ebee, below: 0x6f6a55, fillPower: 1.7, fogNear: 10, fogFar: 130 },
  signs: {
    small: '2700 METRES DOWN   /   VIEW NOT INCLUDED',
    zones: [
      { title: 'CATTLE GRIDS', icon: 'warn-bump' },
      { title: 'STANDING STONES', icon: 'warn-pillar' },
      { title: 'THE BOG', icon: 'warn-ramp' },
      { title: 'COUNTING SHEEP', icon: 'warn-narrow', isWorst: true },
    ],
    billboards: [
      { s: 90, back: '#5c7c4c', lines: [['SCENIC VIEW', 0.36, 104, PAPER], ['PLEASE IMAGINE IT', 0.76, 52, YELLOW]] },
      { s: 340, back: PAPER, lines: [['LOST SHEEP', 0.36, 106, INK], ['THEY ARE NOT. YOU ARE', 0.76, 48, RED]] },
      { s: 540, back: YELLOW, lines: [['FOG LAMPS', 0.36, 110, INK], ['MORE FOG, BUT BRIGHTER', 0.76, 46, RED]] },
      { s: 720, back: '#6b4a78', lines: [['5000 YEARS', 0.36, 104, PAPER], ['WITHOUT A SCRATCH. SO FAR', 0.76, 42, YELLOW]] },
      { s: 1160, back: NAVY, lines: [['THE STONES', 0.36, 106, PAPER], ['HAVE RIGHT OF WAY', 0.76, 52, YELLOW]] },
      { s: 1300, back: '#5b4636', lines: [['BOG ROAD', 0.36, 116, PAPER], ['AS NEW, FROM ABOVE', 0.76, 50, '#e8c98a']] },
      { s: 1700, back: PAPER, lines: [['WOOL', 0.36, 128, '#6b4a78'], ['SHRINKS. SO DO CLAIMS', 0.76, 48, INK]] },
      { s: 2040, back: '#33415c', lines: [['FEELING SLEEPY?', 0.36, 84, PAPER], ['COUNT WITH US', 0.76, 60, YELLOW]] },
      { s: 2400, back: '#33415c', lines: [['ALL COUNTED?', 0.36, 98, PAPER], ['THERE WERE NINE', 0.76, 56, YELLOW]] },
      { s: 2480, back: RED, lines: [['ONLY SHEEP', 0.36, 108, PAPER], ['FROM HERE ON. HONEST', 0.76, 50, YELLOW]] },
    ],
    door: 'BAA',
    warnings: [['warn-bump', 200], ['warn-pillar', 712], ['warn-pillar', 1086], ['warn-ramp', 1292], ['warn-ramp', 1430], ['warn-ramp', 1576], ['warn-narrow', 1880], ['warn-narrow', 2384], ['warn-ramp', 2546]],
  },
  weather: {
    falling: null,
    grip: { asphalt: 0.86, bump: 0.86 },
    drag: {},
    clearedGrip: 1,
    wind: 0,
    gust: 1.5,
  },
  sound: { rain: 0, wind: 0.22, hush: 0.5 },
};
