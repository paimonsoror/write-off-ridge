import type { EngineSound, ExhaustVoice, RideModelId, CarModelId } from '../shared/contract.ts';
import type { RollerModelId } from '../shared/roller-catalog.ts';
import { TRUCK_SOUNDS } from './truck-sounds.ts';
import type { ExhaustEffect } from './types.ts';

/** Nothing left behind the manifold. */
const OPEN_PIPE: ExhaustVoice = {
  openHz: 11000, tones: [{ hz: 780, q: 1.2, db: 9 }, { hz: 3400, q: 1.1, db: 9 }], grit: 1, breath: 1, breathHz: 1900, sub: 0, lope: 0.25, pan: 0, overrun: 'gunfire',
};

/** How each car sounds from the factory. No two share a rhythm, a pitch range or a set of pipes. */
export const ENGINE_SOUNDS: Readonly<Record<CarModelId, EngineSound>> = {
  ...TRUCK_SOUNDS,
  // An old twin-cam four: thin, buzzy and working hard.
  '86_coupe': {
    firing: [1, 0.55, 0.85, 0.4], rough: 0.45, idleRpm: 900, redlineRpm: 6800, flywheel: 0.06, loudness: 1, rasp: 0.75, burble: 0.15, crackle: 0.25, whine: 0,
    voice: { openHz: 4000, tones: [{ hz: 480, q: 1.4, db: 9 }, { hz: 2500, q: 1.2, db: 12 }, { hz: 160, q: 0.6, db: -9 }], grit: 0.5, breath: 0.3, breathHz: 2300, sub: 0, lope: 0.1, pan: 0, overrun: 'pops' },
  },
  // Two sixes sharing a tailpipe: a howl with a growl under it.
  v12_wedge: {
    firing: [1, 0.15, 0.7, 0.1, 0.95, 0.2, 0.6, 0.08, 1, 0.15, 0.75, 0.12], rough: 0.8, idleRpm: 900, redlineRpm: 6800, flywheel: 0.05, loudness: 1.05, rasp: 0.8, burble: 0.1, crackle: 0.35, whine: 0,
    voice: { openHz: 2600, tones: [{ hz: 150, q: 0.8, db: 14 }, { hz: 321, q: 1.2, db: -4 }, { hz: 850, q: 0.8, db: 6 }], grit: 0.65, breath: 0.4, breathHz: 1700, sub: 0, lope: 0.12, pan: 0, overrun: 'pops' },
  },
  // A big lazy V8. The two banks fire out of turn, which is the whole charm.
  muscle_gt: {
    firing: [1, 0.06, 0.12, 0.9, 0.08, 1, 0.8, 0.1], rough: 0.7, idleRpm: 620, redlineRpm: 4600, flywheel: 0.2, loudness: 1.2, rasp: 0.5, burble: 0.85, crackle: 0.3, whine: 0,
    voice: { openHz: 950, tones: [{ hz: 90, q: 0.7, db: 12 }, { hz: 190, q: 0.6, db: 14 }, { hz: 1700, q: 0.8, db: -6 }], grit: 0.7, breath: 0.4, breathHz: 420, sub: 0, lope: 0.35, pan: 0, overrun: 'bangs' },
  },
  // A small V8 behind two big turbos: more air than engine, and it sneezes when you lift.
  hyper_halo: {
    firing: [1, 0.35, 0.9, 0.3, 1, 0.35, 0.9, 0.3], rough: 0.4, idleRpm: 900, redlineRpm: 6400, flywheel: 0.025, loudness: 1, rasp: 0.35, burble: 0.04, crackle: 0.6, whine: 0.8,
    voice: { openHz: 1500, tones: [{ hz: 170, q: 0.9, db: 8 }, { hz: 760, q: 1.4, db: 2 }, { hz: 3000, q: 1, db: 2 }], grit: 0.3, breath: 0.75, breathHz: 4200, sub: 0, lope: 0, pan: 0, overrun: 'hiss' },
  },
  // A desert race truck with barely a silencer on it: loud, loose and rattling.
  baja_hauler: {
    firing: [1, 0.5, 0.2, 0.9, 0.45, 1, 0.25, 0.7], rough: 0.95, idleRpm: 720, redlineRpm: 5400, flywheel: 0.12, loudness: 1.2, rasp: 0.85, burble: 0.5, crackle: 0.4, whine: 0,
    voice: { openHz: 5200, tones: [{ hz: 150, q: 0.9, db: 13 }, { hz: 1250, q: 1, db: 10 }, { hz: 480, q: 1, db: -5 }], grit: 0.85, breath: 0.6, breathHz: 1300, sub: 0, lope: 0.3, pan: 0, overrun: 'bangs' },
  },
  // Three cylinders and a tin can: a lawnmower with doors.
  micro_van: {
    firing: [1, 0.3, 0.6], rough: 0.75, idleRpm: 950, redlineRpm: 5600, flywheel: 0.14, loudness: 0.95, rasp: 0.6, burble: 0.3, crackle: 0, whine: 0,
    voice: { openHz: 1700, tones: [{ hz: 620, q: 3, db: 13 }, { hz: 110, q: 0.8, db: -8 }, { hz: 1250, q: 3, db: 7 }], grit: 0.35, breath: 0.35, breathHz: 850, sub: 0, lope: 0.15, pan: 0, overrun: 'none' },
  },
};

/** The rides. One or two cylinders beat slowly enough to count, which is most of their charm. */
export const RIDE_SOUNDS: Readonly<Record<RideModelId, EngineSound>> = {
  // A litre-class four, revving twice as high as any car: a tearing wail with a rattle in it.
  sport_bike: {
    firing: [1, 0.3, 0.75, 0.5], rough: 0.7, idleRpm: 1300, redlineRpm: 11500, flywheel: 0.015, loudness: 1, rasp: 0.8, burble: 0.05, crackle: 0.5, whine: 0,
    voice: { openHz: 4800, tones: [{ hz: 210, q: 0.8, db: 9 }, { hz: 1500, q: 0.9, db: 10 }, { hz: 700, q: 1, db: -5 }], grit: 0.75, breath: 0.4, breathHz: 2600, sub: 0, lope: 0.1, pan: 0.15, overrun: 'gunfire' },
  },
  // One big cylinder: braap.
  dirt_bike: {
    firing: [1], rough: 0.6, idleRpm: 1300, redlineRpm: 8600, flywheel: 0.02, loudness: 1.9, rasp: 0.9, burble: 0.2, crackle: 0.5, whine: 0,
    voice: { openHz: 5200, tones: [{ hz: 170, q: 1, db: 13 }, { hz: 560, q: 1.2, db: 11 }, { hz: 2700, q: 0.8, db: -5 }], grit: 0.9, breath: 0.4, breathHz: 1900, sub: 0, lope: 0, pan: 0.15, overrun: 'pops' },
  },
  // A tractor that wants to be a motorbike.
  quad: {
    firing: [1, 0.55], rough: 0.65, idleRpm: 1000, redlineRpm: 6600, flywheel: 0.09, loudness: 2, rasp: 0.55, burble: 0.4, crackle: 0.3, whine: 0,
    voice: { openHz: 1500, tones: [{ hz: 120, q: 0.9, db: 10 }, { hz: 330, q: 1, db: 8 }, { hz: 1400, q: 1, db: -4 }], grit: 0.7, breath: 0.45, breathHz: 600, sub: 0, lope: 0.2, pan: 0.1, overrun: 'bangs' },
  },
  // A biscuit tin full of bees.
  moped: {
    firing: [1, 0.85], rough: 0.4, idleRpm: 1700, redlineRpm: 8600, flywheel: 0.05, loudness: 0.9, rasp: 1, burble: 0.35, crackle: 0.25, whine: 0,
    voice: { openHz: 6000, tones: [{ hz: 1250, q: 2.6, db: 15 }, { hz: 2900, q: 1.6, db: 10 }, { hz: 180, q: 0.6, db: -12 }], grit: 0.55, breath: 0.25, breathHz: 3000, sub: 0, lope: 0.1, pan: 0.1, overrun: 'pops' },
  },
  // No engine at all: little hard wheels rattling on the road, and a motor that hums along.
  kick_scooter: {
    firing: [1, 0.7, 0.9, 0.5, 0.8], rough: 1, idleRpm: 60, redlineRpm: 3200, flywheel: 0.12, loudness: 0.3, rasp: 0.9, burble: 0, crackle: 0, whine: 0.3,
    voice: { openHz: 7000, tones: [{ hz: 420, q: 0.8, db: -8 }, { hz: 1900, q: 1.5, db: 8 }, { hz: 3600, q: 1.5, db: 6 }], grit: 0.2, breath: 1, breathHz: 2100, sub: 0, lope: 0, pan: 0, overrun: 'none' },
  },
  // A lawnmower engine nobody approved: slow, clattering, always about to stop.
  tricycle: {
    firing: [1], rough: 1, idleRpm: 1100, redlineRpm: 4200, flywheel: 0.18, loudness: 1.05, rasp: 0.7, burble: 0.6, crackle: 0.2, whine: 0,
    voice: { openHz: 2600, tones: [{ hz: 240, q: 1.3, db: 8 }, { hz: 720, q: 2, db: 9 }, { hz: 1900, q: 1.4, db: 6 }], grit: 0.5, breath: 0.6, breathHz: 1100, sub: 0, lope: 0.2, pan: 0, overrun: 'bangs' },
  },
};

/** Nothing burns in any of these. What they sound like is in `src/core/rolling-voice.ts`. */
const rolling = (rolls: RollerModelId): EngineSound => ({
  rolls, firing: [1], rough: 0, idleRpm: 0, redlineRpm: 1000, flywheel: 0.1, loudness: 0, rasp: 0, burble: 0, crackle: 0, whine: 0,
  voice: { openHz: 1000, tones: [], grit: 0, breath: 0, breathHz: 1000, sub: 0, lope: 0, pan: 0, overrun: 'none' },
});
export const ROLLER_SOUNDS: Readonly<Record<RollerModelId, EngineSound>> = {
  hamster_wheel: rolling('hamster_wheel'),
  hamster_ball: rolling('hamster_ball'),
  giant_tire: rolling('giant_tire'),
};

export const MAX_LOUDNESS = 3;
const unit = (value: number): number => Math.min(1, Math.max(0, value));

export function reshapeSound(base: EngineSound, by: ExhaustEffect['sound']): EngineSound {
  return {
    ...base,
    loudness: Math.min(MAX_LOUDNESS, base.loudness * by.loudness),
    crackle: unit(base.crackle + by.crackle),
    whine: unit(base.whine + by.whine),
    voice: by.voice,
  };
}

/** What is left when the exhaust falls off: always louder and rougher than it was. */
export function openSound(fitted: EngineSound): EngineSound {
  return {
    ...fitted,
    loudness: Math.min(MAX_LOUDNESS, Math.max(1.1, fitted.loudness * 1.3)),
    crackle: unit(fitted.crackle + 0.5),
    voice: OPEN_PIPE,
  };
}
