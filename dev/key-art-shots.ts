import type { ShotPlan } from './key-art-stage.ts';

export type ShotName = 'jump' | 'roll' | 'wreck' | 'lineup';

/**
 * Every picture keeps its action in the top half: the title, or the claim form, covers the rest.
 * The cars are lit from the front, unlike in the game, where the sun is behind the driver.
 */

/** Positions are metres right, up and forward of the anchor point on the road. */
export const SHOTS: Record<ShotName, ShotPlan> = {
  /** Full stretch over the long gap. */
  jump: {
    anchor: 1424,
    cars: [
      {
        model: 'micro_van',
        at: [1, 3.9, 8],
        turn: [18, -12, -7],
        velocity: [0, 2, 24],
        droop: [0.2, 0.18, 0.16, 0.2],
        steer: 10,
        spin: [-20, 0, 14],
        lead: 0.5,
        floor: -3,
      },
    ],
    sun: [0.75, 0.6, 0.35],
    camera: { from: [7.6, 1, 16.4], to: [0.4, 3.7, 8], fov: 42, lens: 0.045 },
    shift: [0.1, 0.245],
    shutter: 1 / 50,
    pan: 0.85,
  },
  roll: {
    anchor: 2482,
    cars: [
      {
        model: 'muscle_gt',
        at: [1, 2.6, 18],
        turn: [-12, 24, 128],
        velocity: [1, 1, 22],
        droop: 0.12,
        spin: [10, 20, 420],
        lead: 1,
        hits: [
          { ago: 0.55, zone: 'front', points: 20, at: [0.6, 0, -1] },
          { ago: 0.42, zone: 'right', points: 16, at: [1, 0, -0.2] },
          { ago: 0.3, zone: 'roof', points: 16, at: [0.4, 1, 0] },
          { ago: 0.12, zone: 'left', points: 14, at: [-1, 0.1, 0.4] },
        ],
        lost: [[1, 0.35]],
      },
    ],
    sun: [0.75, 0.6, 0.35],
    camera: { from: [-4.6, 0.7, 13.8], to: [1, 2.6, 18.5], fov: 50, lens: 0.035, roll: -3 },
    shift: [-0.02, 0.14],
    shutter: 1 / 60,
    pan: 0.85,
  },
  wreck: {
    anchor: 2482,
    cars: [
      {
        model: '86_coupe',
        at: [0.6, 1.75, 14],
        turn: [-30, 22, 14],
        velocity: [0, 0, 11],
        spin: [-60, 0, 0],
        burning: true,
        lead: 1.6,
        droop: 0.1,
        hits: [
          { ago: 1.2, zone: 'front', points: 34, at: [-0.4, 0, -1] },
          { ago: 1.1, zone: 'left', points: 16, at: [-1, 0, -0.5] },
          { ago: 1.0, zone: 'roof', points: 14, at: [-0.2, 1, 0] },
          { ago: 0.3, zone: 'rear', points: 12, at: [-0.4, 0, 1] },
        ],
        lost: [[1, 0.4]],
      },
      { model: 'v12_wedge', at: [2.6, 4.9, 9.6], turn: [10, 12, 24], velocity: [0, 1, 19], droop: 0.1, lead: 0.4 },
    ],
    camera: { from: [-6.3, 1.7, 15.8], to: [1, 3.3, 14.2], fov: 54, lens: 0.03, roll: 2 },
    shift: [-0.21, 0.27],
    shutter: 1 / 60,
    pan: 0.6,
  },
  lineup: {
    anchor: 760,
    cars: [
      { model: 'muscle_gt', at: [0.4, 0.84, 0.6], turn: [0, 0, 0], grounded: true, lead: 0.1 },
      { model: 'v12_wedge', at: [4.3, 0.61, 2.2], turn: [0, 4, 0], grounded: true, lead: 0.1 },
      { model: 'hyper_halo', at: [6.6, 0.63, -3.6], turn: [0, 8, 0], grounded: true, lead: 0.1 },
      { model: '86_coupe', at: [0.9, 0.9, -7], turn: [0, 0, 0], grounded: true, lead: 0.1 },
      { model: 'baja_hauler', at: [-3.3, 1.3, -1.6], turn: [0, -5, 0], grounded: true, lead: 0.1 },
      { model: 'micro_van', at: [-6.4, 1.07, -4.6], turn: [0, -8, 0], grounded: true, lead: 0.1 },
    ],
    sun: [0.35, 0.6, 0.7],
    camera: { from: [-4.4, 0.8, 12.6], to: [0.35, 1.2, -1], fov: 35, lens: 0.03, focus: [0.4, 0.8, 1.6] },
    shift: [0, 0.22],
  },
};
