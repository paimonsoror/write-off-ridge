import type { RunSummary, StageReport, TunableKey, VehicleConfig } from '../shared/contract.ts';
import { isRide, isRoller } from '../shared/vehicle-catalog.ts';
import { stageGap } from './stage-sketch.ts';
import { sliderShare, tunablesFor } from './tuning.ts';

/** How an attempt went, as far as the adjuster is concerned. */
export type JumpEnding =
  /** Never left the ramp. */
  | 'never'
  /** Off the map or in the water. */
  | 'gone'
  /** Hit the very first one. */
  | 'none'
  | 'short'
  /** Only a few left. */
  | 'close'
  /** Over all of them, and that was the end of the car. */
  | 'lost'
  | 'swept';

export function jumpEnding(report: StageReport, outcome: RunSummary['outcome']): JumpEnding {
  const { stage, cleared, jumpMeters, isCleanSweep, hasSurvived } = report;
  if (jumpMeters <= 0) return 'never';
  if (isCleanSweep && hasSurvived) return 'swept';
  if (outcome === 'overboard') return 'gone';
  if (isCleanSweep) return 'lost';
  if (cleared === 0) return 'none';
  return stage.count - cleared <= Math.max(1, Math.round(stage.count * 0.15)) ? 'close' : 'short';
}

/** `{left}` is how many were still to come, always two or more where it is used. No "%": the pen font has none. */
const NOTES: Readonly<Record<string, Readonly<Record<Exclude<JumpEnding, 'never'>, string>>>> = {
  forty_cars: {
    none: 'First car in the row. The owner had just paid for the whole week.',
    short: '{left} owners to phone, and not one of them is going to believe me.',
    close: 'So nearly all of them. The attendant has started moving his own car.',
    swept: 'Forty cars, forty owners, no phone calls. Best day I have had in this job.',
    lost: 'All forty without a scratch. I could not say the same for yours.',
    gone: 'It left the parking lot, then the map. The parking charge still applies.',
  },
  twenty_containers: {
    none: 'Straight into the stack. Customs would like to know what was in there. So would we.',
    short: 'It is cargo now. Allow six weeks for delivery.',
    close: 'Nearly over the top one. The crane operator held up a card. It said six.',
    swept: 'Over the stack and stopped on the quay. The harbor master had to sit down.',
    lost: 'Cleared the containers. Nobody had planned the part after that.',
    gone: 'The quay ran out. Boats are a separate policy, and so is this.',
  },
  low_tide: {
    none: 'First boat. It was out of the water for repairs, and will be for a while.',
    short: '{left} boats short of the sandbank. The gulls have filed a complaint.',
    close: 'So near. The last skipper was waving. I am told it was not a greeting.',
    swept: 'Over the whole fleet and onto the sand. The tide may come back in now.',
    lost: 'Missed every boat. The beach saw to the rest.',
    gone: 'The tide is returning it to us in installments.',
  },
  fourteen_buses: {
    none: 'First bus. It was not in service, and that is now permanent.',
    short: 'You got off {left} stops early.',
    close: 'So close to the last stop. There is never a bus when you need one.',
    swept: 'Fourteen buses and not one complaint from a passenger. That is a record.',
    lost: 'Cleared all fourteen. Nobody had mentioned the ground.',
    gone: 'Last seen passing the depot. It did not stop to sign in.',
  },
  caravan_park: {
    none: 'Front row, sea view. The awning was new.',
    short: 'The residents have called a meeting. Bring a chair, theirs are gone.',
    close: 'Nearly the whole park. The bottom row had just sat down to lunch.',
    swept: 'Over every one of them. Two residents looked up. One waved.',
    lost: 'Cleared the whole park, then took the stairs.',
    gone: 'It rolled past reception and out of my district.',
  },
  broken_bridge: {
    none: 'First pier. The sign did say the bridge was closed.',
    short: '{left} piers short of the far side. The gorge has been informed.',
    close: 'The far side was right there. Engineers confirm that it still is.',
    swept: 'Landed on the far half. The road crew has stopped work to argue about it.',
    lost: 'Made it across. The far half is now closed as well.',
    gone: 'I sent a man down to look. He is still climbing back up.',
  },
  claims_backlog: {
    none: 'Shelf one. That was the urgent pile.',
    short: '{left} shelves untouched. That is {left} more years of work, so thank you.',
    close: 'So close to the top. That is where we keep the ones nobody asks about.',
    swept: 'Over the entire backlog. The office asks if you could do that every week.',
    lost: 'Cleared the backlog, then opened a new file. This one.',
    gone: 'It left over the top of the quarry. I have filed it under weather.',
  },
  freight_train: {
    none: 'First wagon. The train has not moved. You have.',
    short: '{left} wagons to go. You may continue your journey by rail.',
    close: 'Nearly the whole train. The driver says he felt a slight breeze.',
    swept: 'A whole train, end to end, and you never touched it. It is still not moving.',
    lost: 'Overtook a stationary train, at considerable expense.',
    gone: 'It has left the property of the railroad, and mine.',
  },
};

interface Lever {
  /** The setting it is about. Not every vehicle has it. */
  key?: TunableKey;
  applies(config: VehicleConfig): boolean;
  advice: string;
}

/*
 * Checked with scripts/stage-playtest.ts: a bottle adds around 60 m, dropping downforce or weight around
 * 10 m each, and chassis strength about halves the damage of a landing. Damping makes no clear difference.
 */
const BOTTLE: Lever = { applies: (c) => !isRide(c.modelId) && !isRoller(c.modelId) && c.mods?.nitrous === undefined, advice: 'Fit a bottle and light it before the lip.' };
const LESS_WING: Lever = { key: 'downforce', applies: (c) => sliderShare(c, 'downforce') > 0.06, advice: 'Less downforce flies further.' };
const LESS_WEIGHT: Lever = { key: 'massKg', applies: (c) => sliderShare(c, 'massKg') > 0.09, advice: 'Less weight leaves the ramp faster.' };
const FLAT_OUT: Lever = { applies: () => true, advice: 'Keep it flat out all the way to the lip.' };
/** The flight is the same either way. Wound up, a wheel bounces on up to 46 m further; with backspin it stops up to 95 m sooner. */
const WIND_UP: Lever = { applies: (c) => isRoller(c.modelId), advice: 'Wind it up in the air. It bounces on further.' };
const BACKSPIN: Lever = { applies: (c) => isRoller(c.modelId), advice: 'Backspin in the air. It stops where it lands, more or less.' };
/** In order of preference: the first one that still has room to move is the advice. */
const MUCH_FURTHER = [BOTTLE, WIND_UP, LESS_WING, LESS_WEIGHT, FLAT_OUT];
const BIT_FURTHER = [WIND_UP, LESS_WING, LESS_WEIGHT, BOTTLE, FLAT_OUT];
const SHORTER: readonly Lever[] = [
  BACKSPIN,
  { key: 'downforce', applies: (c) => sliderShare(c, 'downforce') < 0.6, advice: 'More downforce brings it down sooner.' },
  { applies: () => true, advice: 'Lift off before the lip.' },
];
const SOFTER: readonly Lever[] = [
  { key: 'chassisDurability', applies: (c) => c.chassisDurability < 1.6, advice: 'A stronger chassis survives the landing.' },
  { key: 'rideHeight', applies: (c) => sliderShare(c, 'rideHeight') < 0.55, advice: 'More ride height takes the edge off the landing.' },
  { applies: (c) => !isRoller(c.modelId), advice: 'Come down level, wheels first.' },
  { applies: () => true, advice: 'It is wheel all round, and still it found the wrong side.' },
];

/** Jumps this many times longer than needed have missed the landing by flying over it. */
const TOO_FAR = 1.5;

const adviceFrom = (levers: readonly Lever[], config: VehicleConfig) =>
  levers.find((lever) => (!lever.key || tunablesFor(config.modelId).includes(lever.key)) && lever.applies(config))!.advice;

/** The adjuster on this particular jump, with one thing to try next. */
export function jumpNote(report: StageReport, ending: JumpEnding, config: VehicleConfig): string {
  if (ending === 'never') return 'It never left the ramp. My cheapest claim this year.';
  const { stage, cleared, jumpMeters } = report;
  const gap = stageGap(stage.id);
  if ((ending === 'lost' || ending === 'gone') && jumpMeters > gap * TOO_FAR) {
    return `It flew ${Math.round(jumpMeters - gap)} meters past the landing we had marked out. ${adviceFrom(SHORTER, config)}`;
  }
  const remark = (NOTES[stage.id]?.[ending] ?? '').replaceAll('{left}', String(stage.count - cleared));
  if (ending === 'swept' || ending === 'gone') return remark;
  const levers = ending === 'lost' ? SOFTER : ending === 'close' ? BIT_FURTHER : MUCH_FURTHER;
  return `${remark} ${adviceFrom(levers, config)}`.trim();
}
