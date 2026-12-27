import type { RunSummary, VehicleConfig } from '../shared/contract.ts';
import { isRide } from '../shared/vehicle-catalog.ts';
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
  roof: 'It spent too long on its roof.',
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

/** One line of advice from what actually did the damage. Avoids "%", which the pen font lacks. */
export function pickTip(summary: RunSummary, breakdown: Breakdown): string {
  const { outcome, config } = summary;
  if (outcome === 'finished' && breakdown.total < 5) {
    if (isRide(config.modelId)) return config.modelId === 'tricycle' ? 'Nothing to fix. I have told everyone in the office.' : 'Nothing to fix. Now do it on the tricycle.';
    return config.modelId === 'micro_van'
      ? 'Nothing to fix. Now do it in the Stiletto V12.'
      : 'Nothing to fix. Now do it in the Breadbox 660.';
  }
  if (outcome === 'overboard') {
    return config.downforce < 60
      ? 'It cleared the guard rail. More downforce brings it back to the road sooner.'
      : 'It cleared the guard rail. Leave each ramp with the wheels straight.';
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
  const worst = breakdown.rows.reduce((a, b) => (b.points > a.points ? b : a));
  const lever = LEVERS[worst.id].find((candidate) => candidate.applies(config))!;
  const blame = worst.id === 'roof' && isRide(config.modelId) ? 'It spent too long upside down.' : BLAME[worst.id];
  return `${blame} ${lever.advice}`;
}
