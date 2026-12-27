import type { EngineSound } from '../shared/contract.ts';

/** The big ones, and two cars that think they are. */
export const TRUCK_SOUNDS = {
  // A school run with a smooth six: muffled, and faintly bored.
  family_suv: {
    firing: [1, 0.2, 0.75, 0.3, 0.9, 0.12], rough: 0.95, idleRpm: 680, redlineRpm: 5800, flywheel: 0.1, loudness: 0.85, rasp: 0.45, burble: 0.15, crackle: 0, whine: 0,
    rattle: { amount: 0.25, hz: 2400 },
    voice: { openHz: 1500, tones: [{ hz: 140, q: 0.7, db: 9 }, { hz: 620, q: 0.8, db: 8 }, { hz: 290, q: 1, db: -9 }], grit: 0.4, breath: 0.6, breathHz: 760, sub: 0, lope: 0.08, pan: 0, overrun: 'none' },
  },
  // A work truck's diesel V8: marbles in a tin at idle, a shove and a soft whistle under load.
  crew_cab: {
    firing: [1, 0.4, 0.75, 0.95, 0.35, 0.85, 0.6, 0.5], rough: 0.8, idleRpm: 640, redlineRpm: 3400, flywheel: 0.22, loudness: 1.25, rasp: 0.95, burble: 0.3, crackle: 0.35, whine: 0.45,
    rattle: { amount: 0.4, hz: 900 },
    voice: { openHz: 5200, tones: [{ hz: 130, q: 0.8, db: 10 }, { hz: 1750, q: 1.6, db: 11 }, { hz: 420, q: 0.9, db: -3 }], grit: 0.55, breath: 0.45, breathHz: 1500, sub: 0, lope: 0.15, pan: 0.15, overrun: 'hiss' },
  },
  // Thirteen litres turning over slowly enough to count. Lift off and the engine brake opens up.
  semi: {
    firing: [1, 0.78, 0.92, 0.55, 0.98, 0.7], rough: 0.7, idleRpm: 550, redlineRpm: 2100, flywheel: 0.4, loudness: 1.9, rasp: 0.75, burble: 0.45, crackle: 0.8, whine: 0.7,
    voice: { openHz: 1900, tones: [{ hz: 95, q: 0.8, db: 14 }, { hz: 210, q: 0.8, db: 11 }, { hz: 900, q: 0.8, db: -6 }], grit: 0.8, breath: 0.6, breathHz: 420, sub: 0.25, lope: 0.2, pan: 0, overrun: 'brake' },
  },
  // Thirty years of detention: one cylinder is on the way out and every panel buzzes along.
  school_bus: {
    firing: [1, 0.35, 0.8, 0.9, 0.12, 0.7], rough: 1, idleRpm: 600, redlineRpm: 2600, flywheel: 0.32, loudness: 1.9, rasp: 0.7, burble: 0.65, crackle: 0.2, whine: 0.15,
    rattle: { amount: 1, hz: 620 },
    voice: { openHz: 3800, tones: [{ hz: 470, q: 2.6, db: 15 }, { hz: 1400, q: 3, db: 11 }, { hz: 130, q: 0.7, db: -7 }], grit: 0.55, breath: 0.4, breathHz: 480, sub: 0, lope: 0.3, pan: -0.1, overrun: 'bangs' },
  },
  // Four small cylinders hauling a house, and the crockery to go with it.
  motorhome: {
    firing: [1, 0.3, 0.85, 0.2], rough: 0.8, idleRpm: 820, redlineRpm: 4700, flywheel: 0.24, loudness: 2, rasp: 0.9, burble: 0.15, crackle: 0, whine: 0.35,
    rattle: { amount: 1, hz: 4300 },
    voice: { openHz: 6500, tones: [{ hz: 1150, q: 1.5, db: 13 }, { hz: 2700, q: 1.3, db: 8 }, { hz: 230, q: 0.7, db: -8 }], grit: 0.7, breath: 0.35, breathHz: 1700, sub: 0, lope: 0.05, pan: 0, overrun: 'none' },
  },
  // A V8 told never to wake the passengers.
  stretch_limo: {
    firing: [1, 0.12, 0.3, 0.85, 0.15, 0.95, 0.7, 0.1], rough: 0.95, idleRpm: 560, redlineRpm: 4600, flywheel: 0.26, loudness: 0.8, rasp: 0.25, burble: 0.35, crackle: 0, whine: 0,
    rattle: { amount: 0.5, hz: 5200 },
    voice: { openHz: 650, tones: [{ hz: 85, q: 0.7, db: 12 }, { hz: 300, q: 1, db: -9 }, { hz: 900, q: 0.8, db: -4 }], grit: 0.3, breath: 1, breathHz: 380, sub: 0, lope: 0.12, pan: 0, overrun: 'none' },
  },
  // A two-stroke fires on every turn, so eight cylinders sound like sixteen. The blower screams over the top.
  fire_engine: {
    firing: [1, 0.5, 0.85, 0.4, 0.95, 0.6, 0.75, 0.35, 0.9, 0.55, 0.8, 0.45, 1, 0.5, 0.7, 0.4], rough: 0.75, idleRpm: 620, redlineRpm: 2700, flywheel: 0.16, loudness: 1.3, rasp: 0.8, burble: 0.1, crackle: 0.4, whine: 1,
    rattle: { amount: 0.6, hz: 1300 },
    voice: { openHz: 3600, tones: [{ hz: 430, q: 1, db: 11 }, { hz: 1350, q: 1.1, db: 8 }, { hz: 130, q: 0.7, db: -5 }], grit: 0.9, breath: 0.35, breathHz: 2100, sub: 0, lope: 0.05, pan: 0.1, overrun: 'pops' },
  },
  // Putt-putt, with one cylinder on holiday.
  ice_cream_truck: {
    firing: [1, 0.75, 0.15, 0.85], rough: 0.7, idleRpm: 700, redlineRpm: 4400, flywheel: 0.18, loudness: 0.85, rasp: 0.5, burble: 0.75, crackle: 0.25, whine: 0,
    rattle: { amount: 0.5, hz: 3100 }, hasChime: true,
    voice: { openHz: 1500, tones: [{ hz: 410, q: 1.8, db: 11 }, { hz: 180, q: 1, db: 5 }, { hz: 1050, q: 2, db: 3 }], grit: 0.4, breath: 0.35, breathHz: 560, sub: 0, lope: 0.4, pan: -0.15, overrun: 'pops' },
  },
} satisfies Record<string, EngineSound>;
