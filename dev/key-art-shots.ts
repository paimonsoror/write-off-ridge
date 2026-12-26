import type { ShotPlan } from './key-art-stage.ts';

export type ShotName = 'jump' | 'roll' | 'wreck' | 'lineup' | 'card';

/**
 * Every picture keeps its action in the top half: the title, or the claim form, covers the rest.
 * The cars are lit from the front, unlike in the game, where the sun is behind the driver.
 */

/** Positions are metres right, up and forward of the anchor point on the road. */
export const SHOTS: Record<ShotName, ShotPlan> = {
  /** Loading: a delivery van on parade balloons, bottle open, over the long gap. */
  jump: {
    anchor: 1424,
    cars: [
      {
        model: 'micro_van',
        mods: { tires: 'balloons', suspension: 'lift', aero: 'picnic_table', exhaust: 'stacks', nitrous: 'bad_idea' },
        at: [1.6, 3.9, 8],
        turn: [23, -21, 11],
        velocity: [0, 2, 24],
        droop: [0.14, 0.12, 0.1, 0.14],
        steer: -12,
        boost: true,
        lead: 1.3,
        floor: -3,
        streaks: { count: 12, length: 7, spread: [1.5, 1.5], gap: 2.4 },
      },
    ],
    sun: [-0.5, 0.7, 0.3],
    camera: { from: [-4.6, 1.6, 13.4], to: [1.8, 4, 7.6], fov: 45.5 },
    shift: [0.06, 0.255],
  },
  /** Title: stilts were a mistake. */
  roll: {
    anchor: 2492,
    cars: [
      {
        model: 'baja_hauler',
        mods: { suspension: 'stilts', tires: 'mud', body: 'trail_armor' },
        at: [1.6, 2.5, 18],
        turn: [-14, 30, 196],
        velocity: [1, 1, 22],
        droop: [0.1, 0.02, 0.06, 0.12],
        steer: 16,
        spin: [10, 20, 420],
        lead: 0.6,
        hits: [
          { ago: 0.55, zone: 'front', points: 10, at: [0.6, 0, -1] },
          { ago: 0.3, zone: 'roof', points: 12, at: [0.4, 1, 0] },
          { ago: 0.12, zone: 'left', points: 8, at: [-1, 0.1, 0.4] },
        ],
        torn: [['bull_bar', 0.25, [-1, 3, 3]]],
        lost: [[0, 0.3]],
      },
    ],
    sun: [-0.45, 0.6, 0.5],
    camera: { from: [-5.6, 1.1, 18], to: [1.6, 2.9, 17.4], fov: 54, roll: -4 },
    shift: [-0.12, 0.16],
  },
  /** Title: one is on fire, the other sails over it. */
  wreck: {
    anchor: 2482,
    cars: [
      {
        model: '86_coupe',
        mods: { suspension: 'stilts', aero: 'picnic_table' },
        at: [0.6, 2, 14],
        turn: [-30, 22, 14],
        velocity: [0, 0, 11],
        spin: [-60, 0, 0],
        burning: true,
        lead: 1.3,
        droop: 0.1,
        hits: [
          { ago: 1.2, zone: 'front', points: 34, at: [-0.4, 0, -1] },
          { ago: 1.1, zone: 'left', points: 16, at: [-1, 0, -0.5] },
          { ago: 1.0, zone: 'roof', points: 14, at: [-0.2, 1, 0] },
          { ago: 0.3, zone: 'rear', points: 12, at: [-0.4, 0, 1] },
        ],
        torn: [['picnic_table', 0.35, [1, 5, -3]]],
        lost: [[1, 0.4]],
      },
      {
        model: 'v12_wedge',
        mods: { aero: 'big_wing', body: 'widebody', nitrous: 'double_shot' },
        at: [2.6, 4.7, 8.2],
        turn: [10, 12, 24],
        velocity: [0, 1, 19],
        droop: 0.1,
        boost: true,
        lead: 0.4,
        streaks: { count: 9, length: 6, spread: [1.1, 0.6], gap: 2.6 },
      },
    ],
    sun: [-0.35, 0.75, 0.15],
    camera: { from: [-6.3, 1.7, 15.8], to: [1, 3.3, 14.2], fov: 54, roll: 2 },
    shift: [-0.21, 0.255],
  },
  /** Title: the whole garage after an evening with the parts catalogue. */
  lineup: {
    anchor: 760,
    cars: [
      { model: '86_coupe', mods: { tires: 'balloons' }, at: [4.6, 0, 3.6], turn: [0, -6, 0], steer: -14, grounded: true, lead: 0.1 },
      { model: 'v12_wedge', mods: { aero: 'picnic_table', suspension: 'slammed' }, at: [1.4, 0, 4.6], turn: [0, 5, 0], grounded: true, lead: 0.1 },
      { model: 'muscle_gt', mods: { exhaust: 'stacks', nitrous: 'bad_idea' }, at: [-1.6, 0, 3.8], turn: [0, 9, 0], grounded: true, boost: true, lead: 1.4 },
      { model: 'hyper_halo', mods: { tires: 'spares', aero: 'big_wing' }, at: [-5, 0, 3.8], turn: [0, 14, 0], grounded: true, lead: 0.1 },
      { model: 'micro_van', mods: { suspension: 'stilts' }, at: [3.6, 0, 0], turn: [0, -4, 0], grounded: true, lead: 0.1 },
      { model: 'baja_hauler', mods: { suspension: 'stilts', body: 'trail_armor', tires: 'mud' }, at: [-3.9, 0, -0.6], turn: [0, 8, 0], grounded: true, lead: 0.1 },
    ],
    sun: [0.45, 0.6, 0.6],
    camera: { from: [0, 0.5, 20], to: [-0.2, 1.3, 0], fov: 28 },
    shift: [0, 0.19],
  },
  /** Link previews and the top of the README: the whole game in one picture. */
  card: {
    anchor: 2482,
    cars: [
      {
        model: 'muscle_gt',
        mods: { aero: 'picnic_table', suspension: 'lift' },
        at: [1.4, 4.15, 12.4],
        turn: [-26, 26, 24],
        velocity: [0, 0, 11],
        spin: [-60, 0, 0],
        burning: true,
        lead: 1.3,
        droop: 0.1,
        hits: [
          { ago: 1.1, zone: 'front', points: 26, at: [-0.4, 0, -1] },
          { ago: 0.9, zone: 'roof', points: 12, at: [-0.2, 1, 0] },
          { ago: 0.3, zone: 'rear', points: 10, at: [-0.4, 0, 1] },
        ],
        torn: [['picnic_table', 0.35, [1, 5, -3]]],
        lost: [[1, 0.4]],
      },
      { model: 'tricycle', at: [-2.4, 0, 16.6], turn: [0, 12, 0], velocity: [0, 0, 12], grounded: true, lead: 0.5 },
    ],
    sun: [-0.35, 0.75, 0.15],
    camera: { from: [-6, 0.9, 16.4], to: [1, 2.4, 14.6], fov: 56, roll: 2 },
    shift: [-0.08, 0.08],
  },
};
