import type { ModSlot, SurfaceKind } from '../shared/contract.ts';
import type { ModSpec, SurfaceScale } from './types.ts';

/** Grip by kind of ground: sealed road, wooden and painted hazards, loose ground, everything else. */
function ground(road: number, hazards: number, grass: number, rock: number): SurfaceScale {
  const hard: Record<Exclude<SurfaceKind, 'grass' | 'rock'>, number> = {
    asphalt: road, ramp: hazards, bump: hazards, concrete: hazards, metal: hazards, prop: hazards,
  };
  return { ...hard, grass, rock };
}

/** Every bolt-on. Ids are saved in players' browsers, so never reuse one for something else. */
export const MODS: readonly ModSpec[] = [
  {
    id: 'tall', slot: 'tires', name: 'Tall Boys',
    gist: 'Rolls over bumps, slower off the line.',
    blurb: 'Rolls over bumps and sits higher, but heavier and slower off the line.',
    tire: {
      style: 'tall', radiusScale: 1.18, radiusAdd: 0.02, widthScale: 1.15, grip: ground(0.97, 1, 1.15, 1.1),
      slipAngle: 1.2, rolling: 1.2, softDrag: 0.75, density: 1, stiffness: 1, damping: 1,
    },
  },
  {
    id: 'mud', slot: 'tires', name: 'Bog Claws',
    gist: 'Grips dirt like road, slides on road.',
    blurb: 'Digs into grass and dirt like tarmac, but squirms and slides on the road.',
    tire: {
      style: 'mud', radiusScale: 1.12, radiusAdd: 0.01, widthScale: 1.2, grip: ground(0.76, 0.8, 1.75, 1.15),
      slipAngle: 1.55, rolling: 1.7, softDrag: 0.3, density: 1.1, stiffness: 1, damping: 0.95,
    },
  },
  {
    id: 'slicks', slot: 'tires', name: 'Gumball Slicks',
    gist: 'Huge grip on road, none on grass.',
    blurb: 'Huge grip on the road, but one wheel on the grass and you are a passenger.',
    tire: {
      style: 'slick', radiusScale: 1, radiusAdd: 0, widthScale: 1.3, grip: ground(1.24, 1.18, 0.42, 0.7),
      slipAngle: 0.85, rolling: 1.25, softDrag: 1.5, density: 0.85, stiffness: 1, damping: 1,
    },
  },
  {
    id: 'spares', slot: 'tires', name: 'Four Spares',
    gist: 'Drifts anywhere. Stops nowhere.',
    blurb: 'Light and slippery enough to drift anywhere, mostly because it cannot stop.',
    tire: {
      style: 'spare', radiusScale: 0.94, radiusAdd: 0, widthScale: 0.58, grip: ground(0.62, 0.62, 0.7, 0.7),
      slipAngle: 0.9, rolling: 0.55, softDrag: 1.6, density: 0.9, stiffness: 1, damping: 1,
    },
  },
  {
    id: 'balloons', slot: 'tires', name: 'Parade Balloons',
    gist: 'Drives over most things, then bounces.',
    blurb: 'Drives over nearly everything, then bounces off it. Turns when it feels like it.',
    tire: {
      style: 'balloon', radiusScale: 1.3, radiusAdd: 0.18, widthScale: 1.75, grip: ground(0.84, 0.9, 1.45, 1.2),
      slipAngle: 1.9, rolling: 2.1, softDrag: 0.25, density: 0.5, stiffness: 0.75, damping: 0.42,
    },
  },
  {
    id: 'lift', slot: 'suspension', name: 'Trail Lift',
    gist: 'Clears every bump, but tips sooner.',
    blurb: 'Clears every bump with travel to spare, but leans hard and tips sooner.',
    suspension: { lift: 0.18, rideScale: 1, stiffness: 0.85, damping: 1.15, track: 0.04, tireScale: 1, camber: 0, rollSupport: 0.7, massKg: 35 },
  },
  {
    id: 'stilts', slot: 'suspension', name: 'Stilts',
    gist: 'Clears nearly everything. Falls over, too.',
    blurb: 'You could park under it. Every corner is a decision about which side to land on.',
    suspension: { lift: 0.46, rideScale: 1, stiffness: 0.7, damping: 0.85, track: 0.06, tireScale: 1, camber: 0, rollSupport: 0, massKg: 80 },
  },
  {
    id: 'slammed', slot: 'suspension', name: 'Slammed',
    gist: 'Corners dead flat, until the first bump.',
    blurb: 'Corners dead flat and looks perfect, right up to the first speed bump.',
    suspension: { lift: 0, rideScale: 0.45, stiffness: 1.5, damping: 1.35, track: 0, tireScale: 0.93, camber: 0.1, rollSupport: 1.2, massKg: -8 },
  },
  {
    id: 'ducktail', slot: 'aero', name: 'Ducktail',
    gist: 'Calmer at speed for almost no drag.',
    blurb: 'A little calmer at speed for almost no drag. Hard to knock off, too.',
    aero: 'ducktail',
  },
  {
    id: 'big_wing', slot: 'aero', name: 'Track Wing',
    gist: 'Sticks in fast corners, shortens jumps.',
    blurb: 'Glues the back end down in fast corners, but shortens jumps and costs top speed.',
    aero: 'wing',
  },
  {
    id: 'picnic_table', slot: 'aero', name: 'Picnic Table',
    gist: 'Enormous downforce. Slow. Seats six.',
    blurb: 'Presses the car into the hill and seats six. Slow, and it lifts the nose off ramps.',
    aero: 'table',
  },
  {
    id: 'street_kit', slot: 'body', name: 'Street Kit',
    gist: 'Free grip until something scrapes it off.',
    blurb: 'Splitter, skirts and diffuser add free grip until something scrapes them off.',
    body: 'street',
  },
  {
    id: 'widebody', slot: 'body', name: 'Widebody',
    gist: 'Harder to roll, harder to thread.',
    blurb: 'A wider stance that is harder to roll, but more drag and harder to thread.',
    body: 'wide',
  },
  {
    id: 'trail_armor', slot: 'body', name: 'Trail Armor',
    gist: 'Soaks up hits, weighs like a passenger.',
    blurb: 'Bull bar, skid plate and sliders soak up hits, for the weight of a passenger.',
    body: 'armor',
  },
  {
    id: 'touring', slot: 'exhaust', name: 'Library Pass',
    gist: 'Whisper quiet, slightly less power.',
    blurb: 'Whisper quiet, so you can hear yourself scream. Costs a little power.',
    exhaust: { style: 'touring', power: 0.97, sound: {
      loudness: 0.95, crackle: -1, whine: 0.06,
      voice: { openHz: 330, tones: [{ hz: 90, q: 0.9, db: 4 }], grit: 0, breath: 0.12, breathHz: 3200, sub: 0, lope: 0, pan: 0, overrun: 'none' },
    } },
  },
  {
    id: 'sport', slot: 'exhaust', name: 'Cat-Back Sport',
    gist: 'A bit more power, pops when you lift.',
    blurb: 'A bit more power and a proper note, with a pop when you lift.',
    exhaust: { style: 'sport', power: 1.03, sound: {
      loudness: 0.68, crackle: 0.45, whine: 0,
      // Nasal and tight: the pipe rings in the middle and the bottom is tuned out.
      voice: { openHz: 3000, tones: [{ hz: 900, q: 1.5, db: 14 }, { hz: 170, q: 0.6, db: -13 }, { hz: 2100, q: 1.8, db: 9 }], grit: 0.6, breath: 0.3, breathHz: 1200, sub: 0, lope: 0, pan: 0, overrun: 'pops' },
    } },
  },
  {
    id: 'straight', slot: 'exhaust', name: 'Straight Pipe',
    gist: 'More power, no manners.',
    blurb: 'Lighter, stronger and rude about it. The neighbours have written letters.',
    exhaust: { style: 'straight', power: 1.06, sound: {
      loudness: 0.58, crackle: 0.8, whine: 0,
      // Torn sheet metal: all edge, no body.
      voice: { openHz: 10000, tones: [{ hz: 2500, q: 1.3, db: 15 }, { hz: 4600, q: 1.6, db: 9 }, { hz: 220, q: 0.7, db: -9 }], grit: 1, breath: 0.85, breathHz: 3600, sub: 0, lope: 0, pan: 0, overrun: 'gunfire' },
    } },
  },
  {
    id: 'side_pipes', slot: 'exhaust', name: 'Side Pipes',
    gist: 'Good pull and a deep bark. Hangs low.',
    blurb: 'Strong pull and a deep bark by your ear, but they hang where the bumps are.',
    exhaust: { style: 'side', power: 1.05, sound: {
      loudness: 1.05, crackle: 0.6, whine: 0,
      // A bark from one side: chesty, uneven, nothing on top.
      voice: { openHz: 1300, tones: [{ hz: 170, q: 0.7, db: 10 }, { hz: 640, q: 0.8, db: 12 }, { hz: 1100, q: 0.9, db: -10 }], grit: 0.6, breath: 0.3, breathHz: 420, sub: 0, lope: 0.55, pan: -0.6, overrun: 'bangs' },
    } },
  },
  {
    id: 'stacks', slot: 'exhaust', name: 'Big Rig Stacks',
    gist: 'Truck-stop rumble. Gone in a rollover.',
    blurb: 'Two chimneys and a truck-stop rumble. Top-heavy, and gone at the first rollover.',
    exhaust: { style: 'stacks', power: 1.02, sound: {
      loudness: 1.3, crackle: 0.7, whine: 0.55,
      // A truck: half the pitch, chuffing, with a turbo on top and air brakes when you lift.
      voice: { openHz: 700, tones: [{ hz: 72, q: 1.4, db: 12 }, { hz: 480, q: 0.9, db: -10 }, { hz: 1500, q: 2.5, db: 6 }], grit: 0.5, breath: 0.55, breathHz: 1700, sub: 1, lope: 0.4, pan: 0, overrun: 'hiss' },
    } },
  },
  {
    id: 'pocket_shot', slot: 'nitrous', name: 'Pocket Shot',
    gist: 'One short shove. Hard to set off.',
    blurb: 'One short shove to stretch a jump. Takes a real crash to set it off.',
    nitrous: { style: 'bottle', seconds: 2.4, thrust: 5200, ruptureSpeed: 10, blastSpeed: 5 },
  },
  {
    id: 'double_shot', slot: 'nitrous', name: 'Double Shot',
    gist: 'Two bottles. Burn it before you crash.',
    blurb: 'Two bottles of trouble that lift light noses. Burn it before you hit something.',
    nitrous: { style: 'twin', seconds: 4.2, thrust: 8800, ruptureSpeed: 7.5, blastSpeed: 9 },
  },
  {
    id: 'bad_idea', slot: 'nitrous', name: 'Bad Idea',
    gist: 'A tank on the roof. Speed, then height.',
    blurb: 'A surplus tank strapped to the roof. Astonishing speed, then astonishing height.',
    nitrous: { style: 'tank', seconds: 4.6, thrust: 17500, ruptureSpeed: 5.5, blastSpeed: 16 },
  },
];

const byKey = new Map(MODS.map((mod) => [`${mod.slot}/${mod.id}`, mod]));

export function findMod<S extends ModSlot>(slot: S, id: unknown): Extract<ModSpec, { slot: S }> | null {
  const mod = typeof id === 'string' ? byKey.get(`${slot}/${id}`) : undefined;
  return (mod as Extract<ModSpec, { slot: S }> | undefined) ?? null;
}

export function modsFor<S extends ModSlot>(slot: S): Extract<ModSpec, { slot: S }>[] {
  return MODS.filter((mod): mod is Extract<ModSpec, { slot: S }> => mod.slot === slot);
}

/** Row labels for the garage, and what the empty choice is called. */
export const SLOT_LABELS: Readonly<Record<ModSlot, { label: string; none: string; gist: string }>> = {
  tires: { label: 'Tires', none: 'Factory', gist: 'The ones it was delivered on.' },
  suspension: { label: 'Suspension', none: 'Factory', gist: 'Factory springs at factory height.' },
  aero: { label: 'Aero', none: 'Factory', gist: 'No extra downforce, no extra drag.' },
  body: { label: 'Body', none: 'Factory', gist: 'Nothing extra to knock off.' },
  exhaust: { label: 'Exhaust', none: 'Factory', gist: 'The sound it was sold with.' },
  nitrous: { label: 'Nitrous', none: 'None', gist: 'No bottle, no explosion.' },
};
