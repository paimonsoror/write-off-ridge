import type { RunSummary, VehicleConfig } from '../shared/contract.ts';
import { isRide, isRoller, specOf } from '../shared/vehicle-catalog.ts';
import type { Breakdown, SectionId } from './breakdown.ts';
import { partyOf } from './grade.ts';
import { sliderShare } from './tuning.ts';

interface Lever {
  /** Whether this change still has room to help with the current setup. */
  applies(config: VehicleConfig): boolean;
  advice: string;
}

const always = () => true;

const BLAME: Readonly<Record<SectionId, string>> = {
  front: 'The nose took most of it.',
  rear: 'The tail took most of it.',
  roof: 'The roof took most of it.',
  sides: 'Most of it came from going in sideways.',
  wheels: 'The wheels and underside took most of it.',
};

/** Per section, the first change that still has room to move. Weights and heights go by slider, as a bike's are a fraction of a car's. */
const LEVERS: Readonly<Record<SectionId, readonly Lever[]>> = {
  wheels: [
    { applies: (c) => sliderShare(c, 'rideHeight') < 0.39, advice: 'Raise the ride height so it clears the bumps.' },
    { applies: (c) => sliderShare(c, 'suspensionStiffness') < 0.5, advice: 'It is already tall, so stiffen the springs to stop it bottoming out.' },
    { applies: always, advice: 'It is already tall and stiff, so slow down before the bumps.' },
  ],
  front: [
    { applies: (c) => c.tireGrip < 2.1, advice: 'More tire grip helps you brake and steer around things.' },
    { applies: (c) => sliderShare(c, 'massKg') > 0.32, advice: 'Take some weight out so it stops sooner and hits softer.' },
    { applies: always, advice: 'It has the grip to stop, so brake earlier.' },
  ],
  rear: [
    { applies: (c) => sliderShare(c, 'suspensionDamping') < 0.52, advice: 'Add damping so it settles before the next hit.' },
    { applies: always, advice: 'Straighten up before the ramps so it lands on its wheels.' },
  ],
  sides: [
    { applies: (c) => c.tireGrip < 1.8, advice: 'More tire grip stops it sliding into things.' },
    { applies: (c) => sliderShare(c, 'downforce') < 0.44, advice: 'Add downforce to keep it settled at speed.' },
    { applies: always, advice: 'Pick your gap early and hold a straight line through it.' },
  ],
  roof: [
    { applies: (c) => c.crashBounce > 0.7, advice: 'Turn crash bounce down so one bad landing ends sooner.' },
    { applies: (c) => sliderShare(c, 'rideHeight') > 0.2, advice: 'Lower the ride height so it is harder to tip over.' },
    { applies: (c) => c.tireGrip > 1.5, advice: 'Less tire grip lets it slide instead of tripping over.' },
    { applies: always, advice: 'Hit the ramps square, with the wheels straight.' },
  ],
};

/** A wheel with somebody in it has no nose to brake with and no belly to scrape. */
const ROLLER_BLAME: Readonly<Record<SectionId, string>> = {
  front: 'Most of it is from rolling straight into things.',
  rear: 'Most of it came from behind.',
  roof: 'Most of it came down on top.',
  sides: 'The sides took most of it.',
  wheels: 'The landings took most of it.',
};

const ROLLER_LEVERS: Readonly<Record<SectionId, readonly Lever[]>> = {
  wheels: [
    { applies: (c) => c.crashBounce < 0.8, advice: 'Turn crash bounce up. What bounces breaks less.' },
    { applies: (c) => c.chassisDurability < 1.7, advice: 'Make it stronger. It lands a lot.' },
    { applies: always, advice: 'Come down where the road goes down too. It hurts less.' },
  ],
  front: [
    { applies: (c) => c.tireGrip < 2.2, advice: 'More grip gets it around things, and not into them.' },
    { applies: (c) => sliderShare(c, 'massKg') < 0.75, advice: 'Make it heavier, and let the other thing get out of the way.' },
    { applies: always, advice: 'Look further ahead. It needs a long think before every bend.' },
  ],
  rear: [
    { applies: (c) => c.chassisDurability < 1.7, advice: 'Make it stronger, and mind who is behind you.' },
    { applies: always, advice: 'Keep it rolling. What stands still gets hit.' },
  ],
  sides: [
    { applies: (c) => c.modelId !== 'hamster_ball' && c.tireGrip > 1.2, advice: 'Less grip lets it land sideways without tripping.' },
    { applies: (c) => c.modelId !== 'hamster_ball', advice: 'It only stands up for as long as it rolls, so do not let it get slow.' },
    { applies: always, advice: 'Turn early. It takes its time.' },
  ],
  roof: [{ applies: always, advice: 'Keep it rolling. There is always more where that came from.' }],
};

/** What to know about a stretch of road that no slider helps with, by course and by the name of the stretch. */
export const LOCAL_ADVICE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  cold_shoulder: {
    'Black Ice': 'On ice it goes wherever it was already going, so pick a side before you get there.',
    'Avalanche Country': 'The avalanche starts when you arrive. Do not slow down to look at it.',
    'The Crevasses': 'Cross the crevasses fast and straight. They are all deep.',
    'The Ice Palace': 'Ice columns are as hard as stone ones, and the floor is ice too. Slow down before you go in.',
  },
  rainbows_end: {
    'Puddle Lane': 'Tires float on deep water. Be straight before the puddle, and brake after it.',
    'Stepping Stones': 'The ramps line up. Pick a lane and stay in it, streams and all.',
    'Duck Crossing': 'The ducks have right of way, and the gaps without water are the good ones.',
    'The Pot of Gold': 'The last ramp on the left goes to the gold. The one on the right just goes.',
  },
  monsoon_gorge: {
    'Standing Water': 'Where the water is right across, be straight before you are in it.',
    'Temple of Excess': 'The easy gaps have a pool in front of them. Take the others.',
    'The Washouts': 'There is a river in every hole. The steepest ramp clears it with the most to spare.',
    'Flash Flood': 'Nobody steers in the flood. Let go, float, and drive when the wheels touch.',
  },
  pea_soup_pass: {
    'Standing Stones': 'The stones come out of the fog one row at a time. Slow down until you can see two.',
    'The Bog': 'You see the ramp before you see why it is there. Take it at speed.',
    'Counting Sheep': 'Eight sheep clear the road. The ninth lands on it, so leave him some room.',
  },
  gale_force: {
    'Missing Sections': 'In the air the wind moves you a lane over. Take the ramp on the side it blows from.',
    'The Budget Ran Out': 'The last gap is the widest. Take the ramp on the windy side, and all the speed you have.',
  },
  lightning_alley: {
    'Last Gas': 'There is nothing here to hit, so well done. Use it to get up to speed.',
    'Static': 'Each bump covers half the road. Go right, then left, then stay right of the crates.',
    'The Neon Mile': 'The sign is the ramp. Drive straight at it, and it will be down before you get there.',
    'Hoodoo Slalom': 'Every row has one wide gap. Slow down and look for the next one early.',
    'The Drive-In': 'Stay in the middle and at speed for the countdown. Brake once you land. The exit is narrow.',
  },
};

/** Hotter than this, they no longer hold a heavy on a steep stretch. One hard stop stays well below it. */
const BRAKES_GONE = 0.95;
/** Longer than this on the roof was not just a roll. */
const LONG_ON_ROOF_S = 1.5;

function blameFor(id: SectionId, { config, upsideDownSeconds = 0 }: RunSummary): string {
  if (id !== 'roof') return BLAME[id];
  const isLong = upsideDownSeconds >= LONG_ON_ROOF_S;
  if (isRide(config.modelId)) return isLong ? 'It spent too long upside down.' : 'The bars and the seat took most of it.';
  return isLong ? 'It spent too long on its roof.' : BLAME.roof;
}

const worstOf = ({ rows }: Breakdown): Breakdown['rows'][number] => rows.reduce((a, b) => (b.points > a.points ? b : a));

function rollerTip({ outcome, config }: RunSummary, breakdown: Breakdown, local: string | undefined): string {
  if (outcome === 'finished' && breakdown.total < 5) return `Nothing to fix. ${partyOf(config.modelId).rider} would like to get out now.`;
  if (outcome === 'overboard') return `It cleared the guard rail. ${local ?? 'Lift off before the edge. It rolls on by itself.'}`;
  if (outcome === 'thrown') return 'No seat belts were fitted, and nobody had asked for any. A stronger shell keeps people in it.';
  if (breakdown.total < 3) return `Hardly a mark on it. ${outcome === 'stranded' ? 'It just stopped, so keep it rolling.' : 'Stay in next time and see what the later zones do.'}`;
  const { id } = worstOf(breakdown);
  const { applies, advice } = ROLLER_LEVERS[id].find((lever) => lever.applies(config))!;
  return `${ROLLER_BLAME[id]} ${applies === always && local ? local : advice}`;
}

/** One line of advice from what actually did the damage. Avoids "%", which the pen font lacks. */
export function pickTip(summary: RunSummary, breakdown: Breakdown): string {
  const { outcome, config, courseId = '', peakBrakeHeat01 = 0, telemetry } = summary;
  const local = LOCAL_ADVICE[courseId]?.[telemetry.currentZone];
  if (isRoller(config.modelId)) return rollerTip(summary, breakdown, local);
  if (outcome === 'finished' && breakdown.total < 5) {
    if (isRide(config.modelId)) return config.modelId === 'tricycle' ? 'Nothing to fix. I have told everyone in the office.' : 'Nothing to fix. Now do it on the tricycle.';
    return config.modelId === 'micro_van'
      ? 'Nothing to fix. Now do it in the Stiletto V12.'
      : 'Nothing to fix. Now do it in the Breadbox 660.';
  }
  // With no brakes left, no other change would have helped much.
  if (outcome !== 'finished' && specOf(config.modelId).group === 'heavies' && peakBrakeHeat01 >= BRAKES_GONE) {
    return 'The brakes went before you did. Brake hard and briefly, and let them cool in between.';
  }
  if (outcome === 'overboard') {
    return config.downforce < 60
      ? 'It cleared the guard rail. More downforce brings it back to the road sooner.'
      : `It cleared the guard rail. ${local ?? 'Leave each ramp with the wheels straight.'}`;
  }
  if (outcome === 'thrown') {
    return sliderShare(config, 'suspensionDamping') < 0.35
      ? `The springs threw ${partyOf(config.modelId).rider} off. More damping makes for a gentler landing.`
      : 'Land straight and level. There is no slider for holding on.';
  }
  if (breakdown.total < 3) {
    return outcome === 'stranded'
      ? 'Hardly a mark on it, so this was balance or grip. Lower the ride height to keep it upright.'
      : 'Hardly a mark on it. Stay in next time and see what the later zones do.';
  }
  const worst = worstOf(breakdown);
  const blame = blameFor(worst.id, summary);
  // Never turned over, so whatever hit the roof came from above.
  if (worst.id === 'roof' && summary.upsideDownSeconds === 0) return `${blame} ${local ?? 'Something came down on it, so keep moving.'}`;
  const { applies, advice } = LEVERS[worst.id].find((lever) => lever.applies(config))!;
  return `${blame} ${applies === always && local ? local : advice}`;
}
