import type { CoursePlan } from '../src/track/course-plan.ts';
import { COAST } from '../src/track/courses/coast.ts';
import type { CourseSpec } from '../src/track/index.ts';
import { createRng } from '../src/track/rng.ts';
import type { PatchPlan } from '../src/weather/patches.ts';

/** Water in the ruts and pools between the coast road's own hazards. */
function rainedOn(seed: number, pools: number, depth: number, size: number): CoursePlan {
  const plan = COAST.plan(seed);
  const rng = createRng(seed + 40);
  const isClear = (a: number, b: number): boolean =>
    ![...plan.gaps, ...plan.drops].some((o) => b > o.s0 - 6 && a < o.s1 + 3) &&
    ![...plan.ramps.map((r) => ({ s0: r.lip - 18, s1: r.lip + 1 })), ...plan.bumps.map((o) => ({ s0: o.s - 1, s1: o.s + 4 }))].some((o) => b > o.s0 && a < o.s1);
  const patches: PatchPlan[] = [];
  const add = (s: number, lateral: number, halfLength: number, halfWidth: number, d: number): void => {
    if (isClear(s - halfLength, s + halfLength)) patches.push({ kind: 'water', s, lateral, halfLength, halfWidth, depth: d });
  };
  for (let s = 40; s < 3150; s += rng.range(pools, pools * 2.4)) {
    const halfWidth = rng.range(1.2, 3.4) * size;
    add(s, rng.range(-1, 1) * (7.4 - Math.min(5, halfWidth)), rng.range(4, 11) * size, halfWidth, depth);
  }
  for (let s = 20; s < 3150; s += rng.range(9, 26)) add(s, rng.pick([-6.9, -5, -3, -1, 1, 3, 5, 6.9]) + rng.range(-0.2, 0.2), rng.range(3, 7), rng.range(0.35, 0.65), 0.012);
  return { ...plan, patches };
}

/** Weather tried on for size: the coast road under other skies. Not in the game. */
export const LOOKS: readonly CourseSpec[] = [
  {
    ...COAST,
    id: 'look_sunshower',
    name: 'Sunshower',
    sign: 'drizzle',
    plan: (seed) => rainedOn(seed, 13, 0.03, 1.05),
    paint: {
      ...COAST.paint,
      cover: [0x3fb544, 0x86d63a, 0x1f9a4c],
      road: [0.56, 0.6, 0.78],
      water: 0x2a5fc0,
      strata: [0xc97fa0, 0x9c5a8a, 0xeab0a8, 0xb06a96, 0x7c4a80, 0xe0a0a0, 0xa35f92, 0xf0c0b4, 0xbc7698],
      slope: [0xb0708e, 0x8c5480, 0xd898a0],
      meadow: [0x3aa650, 0x66c848, 0x2a8f58, 0xa8da50],
      scree: [0xc07c9a, 0x9a5c8a, 0xdca4a4],
    },
    sky: {
      zenith: 0x5a62d8, middle: 0x9aa6f6, haze: 0xffe9b0, ground: 0xb8a0b0, sun: [0.5, 0.42, 0.7],
      sea: { deep: 0x2f7fc4, shallow: 0x7fe0d0 }, headlands: { lit: 0xc8b4e8, shade: 0x7f7cc8, rise: 1.2 },
      clouds: { lit: 0xfff4d6, shade: 0x9a90dc }, rainbow: true,
    },
    light: { sun: 0xffe2a0, sunPower: 3.6, above: 0xc8ccff, below: 0xd0a8a0, fillPower: 1.7, fogNear: 120, fogFar: 1900 },
    weather: { falling: { kind: 'rain', count: 700 }, grip: { asphalt: 0.8, ramp: 0.8, bump: 0.8, concrete: 0.8 }, drag: {}, clearedGrip: 1, wind: 1, gust: 3 },
    sound: { rain: 0.35, wind: 0.1, hush: 0.2 },
  },
  {
    ...COAST,
    id: 'look_monsoon',
    name: 'Monsoon',
    sign: 'downpour',
    plan: (seed) => rainedOn(seed, 15, 0.09, 1.35),
    land: { ...COAST.land, falls: [140, 210, 330, 372, 520, 610, 790, 905, 1040, 1180, 1284, 1430, 1560, 1672, 1810, 1985, 2130, 2330, 2470, 2600, 2790, 2960, 3080], life: 'none' },
    paint: {
      ...COAST.paint,
      cover: [0x1f9a5c, 0x4cc24e, 0x127a5a],
      road: [0.42, 0.5, 0.66],
      water: 0x155a78,
      strata: [0x3f6a78, 0x2a4f66, 0x5f8c8c, 0x35606f, 0x274660, 0x568084, 0x2f5a6a, 0x6b9a92, 0x416e7a],
      arch: [0x3f6a78, 0x2a4f66, 0x5f8c8c, 0x35606f, 0x274660],
      slope: [0x3f6a70, 0x2c5262, 0x5a8884],
      archCrown: [0x1f9a5c, 0x4cc24e, 0x127a5a],
      wallCrown: [0x1f9a5c, 0x4cc24e],
      meadow: [0x1c8456, 0x36a350, 0x156a54, 0x5cb852],
      forest: 0x0e5548,
      scree: [0x426c78, 0x2e5266, 0x628e8c],
      verge: 0x5c6a4c,
    },
    plants: { ...COAST.plants, flowers: [0xff5fa8, 0xff8a2c, 0xffe14a], tufts: [0x176b4c, 0x9cf07a] },
    sky: {
      zenith: 0x14264e, middle: 0x265a7c, haze: 0x5fa89c, ground: 0x2c5a5a, sun: [0.4, 0.8, 0.3],
      sea: { deep: 0x114a66, shallow: 0x3f9a90 }, headlands: { lit: 0x3f8088, shade: 0x1f4a68, rise: 1.5 },
      clouds: { lit: 0x4a7c94, shade: 0x1c2f56 },
    },
    light: { sun: 0xbfe6ff, sunPower: 2.1, above: 0x8fc4e0, below: 0x3f7a70, fillPower: 1.75, fogNear: 60, fogFar: 1000 },
    weather: { falling: { kind: 'rain', count: 2400 }, grip: { asphalt: 0.65, ramp: 0.65, bump: 0.65, concrete: 0.65 }, drag: {}, clearedGrip: 1, wind: 4, gust: 9, lightningEvery: 6 },
    sound: { rain: 1, wind: 0.45, hush: 0.4 },
  },
];
