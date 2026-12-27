import type { Mood } from '../src/look/film/moods.ts';
import type { ShotPlan } from './key-art-stage.ts';

export type ShotName = 'jump' | 'card';

/** An hour before sunset, with more air than the game can afford. */
const EVENING: Partial<Mood> = {
  sunlight: [0xffb26e, 8.2],
  fill: { above: [0xaabcf2, 2.8], sunward: [0xffd2a0, 2.3], away: [0xa8b8ee, 2.7], ground: [0xd69a74, 2.4], cliff: [0xe08a52, 0.8] },
  haze: { toSun: [0xffb887, 1.3], away: [0xa8b8e6, 1], density: 1 / 800, thins: 120 },
  sky: {
    zenith: [0x274d9c, 0.95],
    middle: [0x7f9fe0, 1.05],
    low: [0xffd3a6, 1.2],
    glow: [0xff9a52, 2.2],
    cloudLit: [0xffd6ac, 1.9],
    cloudShade: [0x8f90cc, 1],
    land: [0x6f78a8, 0.8],
    landLit: [0xc8a08c, 0.9],
  },
  sea: { deep: 0x2a5f96, shallow: 0x5fb6c4, glitter: 1.5 },
  floor: [0x94786a, 0.85],
  exposure: 0.76,
  glow: 0.09,
  saturation: 1.12,
};


/** Positions are metres right, up and forward of the anchor point on the road. */
export const SHOTS: Record<ShotName, ShotPlan> = {
  /** Loading, in two layers: the coffee is still hot. So is the bus. The claim form and the name cover the bottom half. */
  jump: {
    anchor: 1424,
    cars: [
      { model: 'moped', at: [0.72, 3.22, 14.1], turn: [10, -8, -10], velocity: [0, 1, 22], steer: -18, lead: 1, stares: true },
      { model: 'school_bus', at: [-0.7, 4.85, 5.2], turn: [11, -14, 10], velocity: [0, 1, 22], droop: 0.12, lead: 0.6 },
    ],
    sun: [0.82, 0.15, -0.57],
    keyLight: [0.8, 0.26, 0.62],
    mood: EVENING,
    // Its phones-held-upright crop is 37 to 73 % of the width, which has to show the waiter and the front of the bus.
    camera: { from: [-2.8, 2.3, 19.6], to: [1.4, 4.2, 7.2], fov: 44 },
    shift: [0.115, 0.185],
    lens: 0.02,
    sharpAt: 15,
    shutter: 1 / 120,
  },
  /**
   * Link previews and the top of the README: the adjuster has just written "no further losses".
   * The lettering covers the lower right.
   */
  card: {
    anchor: 2482,
    cars: [
      {
        model: 'ice_cream_truck',
        without: ['cone', 'sign'],
        at: [-0.71, 4.05, 12.43],
        turn: [-8, -48, 156],
        velocity: [1, 1, 16],
        droop: [0.1, 0.04, 0.08, 0.12],
        steer: 14,
        spin: [10, 20, 380],
        lead: 0.6,
        hits: [
          { ago: 0.5, zone: 'front', points: 9, at: [0.6, 0, -1] },
          { ago: 0.25, zone: 'left', points: 8, at: [-1, 0.1, 0.4] },
        ],
        lost: [[0, 0.22]],
      },
      { model: 'ice_cream_truck', only: ['cone'], at: [1.54, 4.4, 19.56], turn: [4, 20, 171], lead: 0.02 },
      { model: 'tricycle', at: [1.07, 0, 19.9], turn: [0, 14, 0], velocity: [0, 0, 5], grounded: true, lead: 0.8, stares: true },
    ],
    sun: [0.75, 0.14, -0.65],
    keyLight: [0.45, 0.3, 0.85],
    mood: EVENING,
    camera: { from: [-2.4, 1, 24], to: [1, 1.9, 14], fov: 42, roll: -3 },
    shift: [0, 0.02],
    lens: 0.012,
    sharpAt: 6.5,
    shutter: 1 / 400,
    pan: 0.3,
  },
};
