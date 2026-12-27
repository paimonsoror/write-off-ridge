import type { TrackZone } from '../../shared/contract.ts';
import type { GustPlan } from '../../weather/gust-clock.ts';
import type { BridgeSpec } from '../bridge.ts';
import type { Key } from '../centerline.ts';
import { PlanBuilder, RUN_OUT_M } from '../course-plan.ts';
import type { CoursePlan } from '../course-plan.ts';
import type { CourseSpec } from '../course-spec.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../sign-colors.ts';

const LENGTH_M = 2950;
/** The deck leaves the headland here and reaches the island there. */
const OPEN: readonly [number, number] = [330, 2470];
/** Take-off edges of the jumps over missing deck. */
const FIRST = 930;
const SECOND = 1090;
/** The one where the wrong ramp is the right one. */
const VAN_JUMP = 1370;
const ZIG = 1530;
const ZAG = 1632;
const LAST = 2390;

const ZONES: readonly TrackZone[] = [
  { id: 'run_in', name: 'Small Craft Warning', startM: 0, endM: 230 },
  { id: 'bumps', name: 'The Toll Plaza', startM: 230, endM: 810 },
  { id: 'launch_ramps', name: 'Missing Sections', startM: 810, endM: 1705 },
  { id: 'pillar_gauntlet', name: 'Men at Work', startM: 1705, endM: 2275 },
  { id: 'meat_grinder', name: 'The Budget Ran Out', startM: 2275, endM: LENGTH_M },
  { id: 'run_out', name: 'Finish', startM: LENGTH_M, endM: LENGTH_M + RUN_OUT_M },
];

/** An S over the approach, a dead straight kilometre between the towers, and swings through the roadworks. */
const HEADING: readonly Key[] = [
  [-80, 0], [70, 0], [210, 13], [310, 13], [440, -5], [560, -12], [700, 0], [1790, 0], [1890, 11], [1985, 11], [2110, -9],
  [2200, -13], [2310, -3], [2520, -3], [2650, 11], [2800, 2], [2950, 2], [3160, 8],
];

const GRADE: readonly Key[] = [
  [-80, 0.045], [0, 0.05], [130, 0.09], [300, 0.075], [460, 0.095], [640, 0.085], [900, 0.08], [1240, 0.085], [1350, 0.075],
  [1700, 0.08], [1830, 0.1], [2000, 0.075], [2150, 0.1], [2290, 0.08], [2380, 0.07], [2560, 0.075], [2700, 0.1], [2820, 0.07],
  [2930, 0.04], [3050, 0.025], [3170, 0.025],
];

/**
 * Every gust, in order. In a jump of 1.3 s, 4.5 carries a car one lane and a bus nearly two.
 * The first is only there to be looked at.
 */
export const GUSTS: readonly GustPlan[] = [
  { s: 214, leadSeconds: 3.5, holdSeconds: 3.5, push: 3 },
  { s: 520, leadSeconds: 4, holdSeconds: 4, push: -3.5 },
  { s: FIRST, leadSeconds: 4.2, holdSeconds: 5, push: 3.4 },
  { s: SECOND, leadSeconds: 4.2, holdSeconds: 5, push: -4.2 },
  { s: VAN_JUMP, leadSeconds: 4.6, holdSeconds: 5.4, push: 4.6 },
  { s: ZIG, leadSeconds: 4, holdSeconds: 4.6, push: 4 },
  { s: ZAG, leadSeconds: 3.4, holdSeconds: 4.8, push: -4.4 },
  { s: 1980, leadSeconds: 4, holdSeconds: 4, push: -3 },
  { s: 2206, leadSeconds: 4, holdSeconds: 4, push: 3.6 },
  { s: LAST, leadSeconds: 4.8, holdSeconds: 6, push: 5 },
];

function planGaleForce(seed: number): CoursePlan {
  const plan = new PlanBuilder(seed);

  // -------------------------------------------------------------- Small Craft Warning
  for (const lateral of [-5.6, -4.8, -4]) plan.prop('cone', 206, lateral);

  // -------------------------------------------------------------- The Toll Plaza
  // Three lanes: CARS, CASH and REGRET.
  for (const lateral of [-2.72, 2.72]) plan.barriers.push({ s0: 366, lateral0: lateral, s1: 392, lateral1: lateral });
  for (const lateral of [-5.4, 0, 5.4]) plan.narrows.push({ s: 366, length: 26, lateral, halfWidth: 2.3 });
  plan.bump(430, 0.09, 1.5);
  plan.bump(478, 0.11, 1.6);
  // Loose things on the lee side, waiting for the first real gust.
  for (const [s, lateral] of [[512, 4.4], [514, 5.6], [517, 4.9], [521, 6.2]] as const) plan.prop('cone', s, lateral);
  plan.bump(534, 0.12, 1.7);
  plan.washboard(586, 9, 0.06, 3.9, 4);
  plan.gate(640, -2.6, 6.4);
  plan.prop('barrel', 668, 1.2);
  plan.prop('barrel', 668.6, 2.2);
  plan.bump(724, 0.13, 1.7);

  // -------------------------------------------------------------- Missing Sections
  // The gentle ramp is always upwind. It just never looks like it.
  plan.ramp(FIRST, -4.6, 3.3, 6);
  plan.ramp(FIRST, 4.6, 3.3, 9);
  plan.gap(FIRST, 10, 3, 0.9);

  plan.ramp(SECOND, -5.35, 2.5, 10.5);
  plan.ramp(SECOND, 0, 2.6, 8);
  plan.ramp(SECOND, 5.35, 2.5, 6);
  plan.gap(SECOND, 14, 3, 1.2);

  plan.ramp(VAN_JUMP, -5.35, 2.5, 7.5);
  plan.ramp(VAN_JUMP, 0, 2.6, 9);
  plan.ramp(VAN_JUMP, 5.35, 2.5, 12);
  plan.gap(VAN_JUMP, 16, 3, 1.6);
  // Straight ahead of the ramp to take. By the time you are down you are beside it.
  plan.park(VAN_JUMP + 49, -5.5);
  for (const [ahead, lateral] of [[46, 5.2], [46.6, 6.3], [48, 5.7]] as const) plan.prop('crate', VAN_JUMP + ahead, lateral);

  plan.ramp(ZIG, -4.6, 3.3, 7);
  plan.ramp(ZIG, 4.6, 3.3, 10);
  plan.gap(ZIG, 11, 3, 1);
  plan.ramp(ZAG, -4.6, 3.3, 10.5);
  plan.ramp(ZAG, 4.6, 3.3, 7);
  plan.gap(ZAG, 13, 3, 1.2);

  // -------------------------------------------------------------- Men at Work
  // Where the two halves meet. The surveyors were not speaking.
  plan.drop(1808, 1.9);
  for (const lateral of [-7, 0.8, 4.4]) plan.pillar(1868, lateral, false);
  for (const lateral of [-4.2, -0.6, 7.2]) plan.pillar(1910, lateral, false);
  plan.gate(1958, 2.8, 6);
  for (const [s, lateral] of [[1970, -4], [1973, -5.4], [1977, -4.6]] as const) plan.prop('cone', s, lateral);
  plan.bump(1996, 0.13, 1.7);
  plan.gate(2044, -2.8, 6);
  for (const lateral of [-7.2, -3.4, 4.2, 7.4]) plan.pillar(2090, lateral, false);
  plan.corridor(2122, 2142, 2172, -1.4, 6);
  plan.drop(2212, 1.5);

  // -------------------------------------------------------------- The Budget Ran Out
  plan.bump(2300, 0.1, 1.6);
  plan.ramp(LAST, -4.9, 2.9, 8, 3);
  plan.ramp(LAST, 4.7, 3.1, 11, 3);
  plan.gap(LAST, 18, 3, 2, { landingGrade: 0.14, holdM: 46, easeM: 75 });

  // The island, where nothing blows. It has other ideas.
  plan.gate(2572, 2.8, 5.8);
  for (const lateral of [-7.2, -3.2, 3.6, 7.2]) plan.pillar(2640, lateral, true);
  plan.drop(2700, 1.8);
  plan.gate(2776, -2.6, 5.6);
  plan.washboard(2816, 11, 0.07, 0, 8);
  for (const lateral of [-7.1, 1, 5.2]) plan.pillar(2868, lateral, true);
  plan.bump(2912, 0.15, 1.8);

  for (const lateral of [-5.35, 0, 5.35]) plan.mark('jump', VAN_JUMP - 58, 10, lateral, 2);

  return plan.finish({
    lengthM: LENGTH_M,
    zones: ZONES,
    heading: HEADING,
    grade: GRADE,
    // On the lee side of every jump worth the name, so that being wrong goes somewhere.
    railBreaks: [[560, 576], [FIRST + 26, FIRST + 44], [VAN_JUMP + 24, VAN_JUMP + 46], [ZIG + 22, ZIG + 40], [2226, 2244], [LAST + 28, LAST + 56]],
    railBreaksLeft: [[SECOND + 24, SECOND + 46], [ZAG + 24, ZAG + 44], [2010, 2026]],
  });
}

/** The suspension bridge between the headland and the island. */
export const BRIDGE: BridgeSpec = {
  towers: [775, 1250, 1725],
  anchors: [610, 1895],
  tollAt: 379,
  paint: {
    tower: 0xf0592e,
    towerShade: 0xc23f22,
    cable: 0xf7c9a4,
    girder: 0x8a4a4a,
    truss: 0xd84e2a,
    concrete: 0xd9cfc4,
    pier: 0xb9b2b4,
    rust: 0x9a4a2c,
    lamp: 0xfff0c0,
  },
};

/** A storm going out to sea with the sun getting in under it. */
export const GALE_FORCE: CourseSpec = {
  id: 'gale_force',
  name: 'Gale Force Bridge',
  place: 'Open sea crossing',
  forecast: 'Force nine, gusting to funny',
  sign: 'sun',
  lengthM: LENGTH_M,
  season: 'summer',
  brief: 'Take the ramp the wind is coming from. Trust it. It has done this before.',
  plan: planGaleForce,
  land: {
    seaBelowFinish: 24,
    cliffHeight: 0.8,
    ridge: 70,
    peaks: 30,
    bank: 0.12,
    open: [OPEN],
    arches: [],
    archHalfDepth: 4.5,
    falls: [150],
    life: 'bay',
  },
  paint: {
    cover: [0x7fae4e, 0xa9c457, 0x5f9950],
    verge: 0xcbb68c,
    ledgeCover: 0.7,
    slopeCover: 0.6,
    pitWall: 0x9a8a84,
    pitFloor: 0x5a5560,
    dropFace: 0xcfc6bc,
    slope: [0xb8aca6, 0x968c94, 0xd2c6b8],
    strata: [0xd8ccba, 0xa79ea2, 0xece2ce, 0xb8aaa4, 0x8f8892, 0xe0d2bc, 0x9c929a, 0xefe6d4, 0xc2b6ae],
    arch: [0xd8ccba, 0xa79ea2, 0xece2ce, 0xb8aaa4, 0x8f8892],
    archCrown: [0xa9c457, 0x7fae4e, 0x93ba52],
    wallCrown: [0xa9c457, 0x7fae4e],
    meadow: [0x76a64c, 0x94b954, 0x5f9450, 0xb4c868],
    forest: 0x4f8650,
    scree: [0xb8aca6, 0x9a9098, 0xd6cabc],
    bareFrom: 0.3,
    shore: 0xf0e6cc,
    road: [0.9, 0.92, 0.98],
    water: 0x2a6f8c,
    ice: 0x2fc4f0,
    snow: [0xffffff, 0xdbe7ff],
    column: 0xffd9a0,
  },
  plants: {
    tree: 'pine',
    woods: 'round',
    woodColors: [0x5f9450, 0x7fae4e, 0x4f8650, 0x9cbd5a],
    bushes: [0x5f9450, 0x84ae4c, 0x4a7f4c, 0xc9b85a],
    flowers: [0xffffff, 0xf6d84c, 0xe88cc0],
    rocks: [0xb8aca6, 0x8f8892, 0xd8ccba, 0x746e7a],
    tufts: [0x8f9a4a, 0xf0e29a],
  },
  sky: {
    zenith: 0x33507f,
    middle: 0x7ea3b8,
    haze: 0xffe3ae,
    ground: 0x9a8f8a,
    // Low, from the left and behind: long shadows of cables across the road.
    sun: [-0.62, 0.42, 0.56],
    sea: { deep: 0x14607a, shallow: 0x5cc4b8 },
    headlands: { lit: 0xd8b99a, shade: 0x6f7f9c, rise: 0.8 },
    clouds: { lit: 0xffe9c8, shade: 0x66758f },
  },
  light: { sun: 0xffdfa8, sunPower: 4, above: 0xbcd2ea, below: 0xb8a48e, fillPower: 1.6, fogNear: 220, fogFar: 2600 },
  signs: {
    small: '2950 METRES DOWN   /   HOLD ON TO YOUR HAT',
    zones: [
      { title: 'THE TOLL PLAZA', icon: 'warn-narrow' },
      { title: 'MISSING SECTIONS', icon: 'warn-gap' },
      { title: 'MEN AT WORK', icon: 'warn-pillar' },
      { title: 'THE BUDGET RAN OUT', icon: 'warn-ramp', isWorst: true },
    ],
    billboards: [
      { s: 84, back: '#0b7285', lines: [['FREE HATS', 0.36, 112, PAPER], ['PLEASE CATCH YOUR OWN', 0.76, 46, YELLOW]] },
      { s: 300, back: YELLOW, lines: [['HIGH VEHICLES', 0.36, 88, INK], ['GOODBYE', 0.74, 78, RED]] },
      { s: 456, back: PAPER, lines: [['TOLL: ONE DOOR', 0.36, 84, NAVY], ['WE WILL COLLECT IT LATER', 0.76, 44, RED]] },
      { s: 690, back: NAVY, lines: [['BRIDGE 94% BUILT', 0.36, 78, PAPER], ['WHAT ARE THE ODDS', 0.76, 56, YELLOW]] },
      { s: 1010, back: '#ff7a1a', lines: [['AIM LEFT', 0.34, 116, INK], ['TO GO RIGHT', 0.74, 80, PAPER]] },
      { s: 1296, back: RED, lines: [['AIM FOR THE VAN', 0.36, 84, PAPER], ['TRUST THE WIND', 0.75, 68, YELLOW]] },
      { s: 1700, back: PAPER, lines: [['KITE SCHOOL', 0.36, 100, '#d6336c'], ['LESSON ONE HAS BEGUN', 0.76, 48, NAVY]] },
      { s: 1780, back: YELLOW, lines: [['EAST HALF MEETS WEST', 0.36, 64, INK], ['ROUGHLY', 0.74, 78, RED]] },
      { s: 2060, back: '#2f9e44', lines: [['MEN AT WORK', 0.36, 98, PAPER], ['SOMEWHERE DOWNWIND', 0.76, 48, YELLOW]] },
      { s: 2320, back: INK, lines: [['THE BRIDGE FUND', 0.36, 82, YELLOW], ['THANKS YOU BOTH', 0.76, 56, PAPER]] },
      { s: 2540, back: '#1c7ed6', lines: [['WINDSURFING', 0.36, 98, PAPER], ['BOARDS EXTRA. CARS FINE', 0.76, 44, YELLOW]] },
    ],
    door: 'CLOSED IN HIGH WINDS',
    warnings: [['warn-narrow', 330], ['warn-bump', 414], ['warn-ramp', 850], ['warn-ramp', 1290], ['warn-ramp', 1460], ['warn-pillar', 1836], ['warn-ramp', 2256], ['warn-pillar', 2606]],
  },
  weather: {
    falling: null,
    grip: { asphalt: 0.96 },
    drag: {},
    clearedGrip: 1,
    wind: 2,
    gust: 4,
  },
  sound: { rain: 0, wind: 0.7, hush: 0 },
};
