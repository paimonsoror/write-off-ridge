// Is there more than one way to a good score? Drives every place carefully, showing off and disastrously, and compares.
//   node scripts/score-balance.ts run --places coast,forty_cars --cars 86_coupe,semi --ways careful,tricks,disaster --seeds 10 --out file.jsonl [--from 1] [--budget 55]
//   node scripts/score-balance.ts show file.jsonl [more.jsonl] [--each] [--kinds] [--best 3] [--against 86_coupe [--split]]
// `run` keeps what happened, not what it was worth, so `show` can be repeated after changing the points.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createAutopilot } from '../src/core/autopilot.ts';
import { RunJudge } from '../src/core/run-judge.ts';
import { ACCIDENTS, type AccidentSpec } from '../src/core/score-accidents.ts';
import { accidentLines, ownTrickLines, type Accident, type ScoreEntry } from '../src/core/score-chain.ts';
import { courseLines, jumpLines } from '../src/core/score-drive.ts';
import { ROLLER_ACCIDENTS, rollerWatchers } from '../src/core/score-rollers.ts';
import { RunScore, trickEntries, type RunResult, type ScorePlace } from '../src/core/score.ts';
import { StuntTracker, type Trick } from '../src/core/stunt-tracker.ts';
import { Subject } from '../src/core/subject.ts';
import { createPhysics } from '../src/physics/index.ts';
import { createRollerAutopilot } from '../src/physics/rollers/autopilot.ts';
import type { RollerState } from '../src/physics/rollers/index.ts';
import type { RollerModelId } from '../src/shared/roller-catalog.ts';
import type { DriverInput, RunOutcome, TrackLayout, VehicleConfig, VehicleModelId, VehicleState } from '../src/shared/contract.ts';
import { clampConfig, isRide, isRoller, specOf, stockConfig } from '../src/shared/vehicle-catalog.ts';
import { flatOut } from '../src/stages/flat-out.ts';
import { createStageLayout, type StageCourse } from '../src/stages/layout.ts';
import { STAGES } from '../src/stages/plans.ts';
import { StageJudge } from '../src/stages/stage-judge.ts';
import { courseById, COURSES } from '../src/track/courses/index.ts';
import { createTrackLayout } from '../src/track/layout.ts';

const WAYS = ['careful', 'tricks', 'disaster'] as const;
type Way = (typeof WAYS)[number];
const SPECS: Readonly<Record<string, AccidentSpec>> = { ...ACCIDENTS, ...ROLLER_ACCIDENTS };

/** What is kept of a run. */
interface Run {
  place: string;
  car: VehicleModelId;
  way: Way;
  seed: number;
  outcome: RunOutcome;
  seconds: number;
  /** Seconds from the first accident until it was over. */
  aftermath: number;
  totaled: number;
  result: RunResult;
  tricks: Trick[];
  accidents: { id: string; amount: number; chain: number }[];
  /** Those only this machine can do. */
  ownTricks?: { id: string; amount: number }[];
}

const STEP = 1 / 60;
const TIME_LIMIT_S = 300;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turns over in the air when there is room for it, and stops in time to land. */
class ShowOff {
  /** Radians per second it has seen this machine manage. */
  private rate: number;
  private turned = 0;
  private goal = 0;
  private axis = 0;
  private count = 0;
  private readonly track: TrackLayout;
  private readonly nerve: number;
  private readonly car: VehicleModelId;

  /** `nerve`: seconds kept in hand for the landing. `first`: what it likes doing best. */
  constructor(track: TrackLayout, car: VehicleModelId, nerve: number, first = 0) {
    this.track = track;
    this.car = car;
    this.nerve = nerve;
    this.count = first;
    this.rate = car === 'giant_tire' ? 3.8 : 5.8;
  }

  drive(v: VehicleState, input: DriverInput, cursor: number): void {
    if (!v.isAirborne || v.rider?.isThrown) {
      this.goal = this.turned = 0;
      return;
    }
    const spin = Math.hypot(v.angularVelocity.x, v.angularVelocity.z);
    this.turned += spin * STEP;
    this.rate = Math.max(this.rate, Math.min(6.4, spin));
    if (this.goal === 0 && v.airTimeSeconds > 0.12) {
      const turns = Math.floor(((this.secondsUp(v, cursor) - this.nerve) * this.rate) / (Math.PI * 2));
      this.goal = turns >= 1 ? turns * Math.PI * 2 - 0.7 : -1;
      // Rollers only turn over sideways. A ball doesn't at all; what it can do is spin.
      if (isRoller(this.car)) this.goal = this.car === 'hamster_ball' || this.count++ % 2 === 1 ? -1 : this.goal;
      else if (turns >= 1) this.axis = this.count++ % 3;
      this.turned = 0;
    }
    if (isRoller(this.car) && this.goal < 0) {
      input.throttle = this.count % 3 === 1 ? 0 : 1;
      input.brake = 1 - input.throttle;
    }
    if (this.goal <= 0 || this.turned > this.goal) return;
    input.handbrake = true;
    input.steer = this.axis === 0 ? 1 : 0;
    input.throttle = this.axis === 1 ? 1 : 0;
    input.brake = this.axis === 2 ? 1 : 0;
  }

  private secondsUp({ position: p, linearVelocity: v }: VehicleState, cursor: number): number {
    const at = { ...p };
    for (let t = 0.1; t < 6; t += 0.1) {
      at.x = p.x + v.x * t;
      at.y = p.y + v.y * t - 4.9 * t * t;
      at.z = p.z + v.z * t;
      if (at.y - 0.6 < this.track.groundHeight(at, cursor + Math.hypot(v.x, v.z) * t)) return t;
    }
    return 6;
  }
}

/** Set-ups that are known to work at the jumps, from scripts/stage-playtest.ts. */
const BOOSTED: Partial<VehicleConfig> = { massKg: 900, downforce: 20, tireGrip: 3, rideHeight: 0.6, suspensionStiffness: 40, suspensionDamping: 10 };
const SOUND_TUNES: readonly Partial<VehicleConfig>[] = [
  {},
  { rideHeight: 0.8, suspensionStiffness: 34, suspensionDamping: 12, downforce: 60 },
  { ...BOOSTED, mods: { nitrous: 'pocket_shot' } },
  { ...BOOSTED, mods: { nitrous: 'double_shot' } },
  { ...BOOSTED, mods: { nitrous: 'bad_idea' } },
];

/** Sensible to outrageous: what somebody after a good crash would try in the garage. */
function setUp(car: VehicleModelId, way: Way, random: () => number, isJump: boolean): VehicleConfig {
  const stock = stockConfig(car);
  if (isRoller(car) && way !== 'disaster') {
    const nitrous = [undefined, 'pocket_shot', 'double_shot', 'bad_idea'][Math.floor(random() * 4)] as NonNullable<VehicleConfig['mods']>['nitrous'];
    return clampConfig(isJump ? { ...stock, chassisDurability: 1.1 + 0.9 * random(), ...(nitrous && { mods: { nitrous } }) } : stock);
  }
  if (way === 'disaster') {
    return clampConfig({ ...stock, crashBounce: 0.3 + 0.7 * random(), ...(random() < 0.4 && { chassisDurability: 1 + random() }), ...(random() < 0.4 && { mods: { nitrous: 'double_shot' } }) });
  }
  if (isJump) {
    // Whoever wants to come down in one piece finds out sooner or later what helps.
    const tune = SOUND_TUNES[Math.floor(random() * SOUND_TUNES.length)]!;
    return clampConfig({ ...stock, ...tune, chassisDurability: 1.1 + 0.9 * random() });
  }
  return clampConfig(stock);
}

type Runner = (car: VehicleModelId, way: Way, seed: number) => Run;

const placeFor = (track: TrackLayout, car: VehicleModelId): ScorePlace =>
  ({ track, hasRoof: !isRide(car) && !isRoller(car), hasRightWayUp: !isRoller(car) });

/** Rollers have a test driver of their own. Half of those who show off don't leave it at the big jumps. */
function rollerPilot(track: TrackLayout, car: RollerModelId, way: Way, pace: number, random: () => number, seed: number): { drive(v: VehicleState): DriverInput } {
  const [cruiseKmh, rampKmh] = way === 'careful' ? [66 + 24 * pace, 86 + 18 * pace] : way === 'tricks' ? [80 + 30 * pace, 100 + 40 * pace] : [90 + 60 * pace, 120 + 60 * pace];
  const pilot = createRollerAutopilot(track, car, { cruiseKmh, rampKmh, seed, wander: 0.3 * random(), inAir: way === 'tricks' ? 'gas' : 'nothing' });
  return { drive: (v) => pilot.drive(v as RollerState) };
}

async function createCourseRunner(place: string): Promise<Runner> {
  const track = createTrackLayout(1, courseById(place));
  const physics = await createPhysics(track);
  const judge = new RunJudge(track);
  const stunts = new StuntTracker();
  const subject = new Subject();
  const score = new RunScore(stunts);
  const input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  return (car, way, seed) => {
    const random = mulberry32(seed * 7919 + way.length * 31 + car.length);
    const scorePlace: ScorePlace = placeFor(track, car);
    physics.reset(setUp(car, way, random, false));
    physics.drainImpacts();
    physics.drainLostParts();
    judge.reset();
    subject.reset();
    stunts.reset();
    score.reset(scorePlace, rollerWatchers(car));
    const halfWidth = Math.max(1, specOf(car).halfExtents.x);
    const pace = random();
    const pilot = isRoller(car) ? rollerPilot(track, car, way, pace, random, seed) : createAutopilot(track, {
      halfWidth,
      seed,
      clearance: 0.6,
      ...(way === 'careful' ? { cruiseKmh: 66 + 24 * pace, rampKmh: 86 + 18 * pace, wander: 0.3 * random() }
        : way === 'tricks' ? { cruiseKmh: 85 + 30 * pace, rampKmh: 105 + 40 * pace, wander: 0.3 * random() }
          : { cruiseKmh: 90 + 60 * pace, rampKmh: 120 + 60 * pace, wander: 0.3 }),
    });
    const showOff = new ShowOff(track, car, 0.25 + 0.35 * random());
    // A disaster is planned: fast to a good spot, and then all the wrong things.
    const spotM = track.lengthMeters * (0.12 + 0.86 * random());
    const method = Math.floor(random() * 4);
    const side = random() < 0.5 ? -1 : 1;
    let clock = 0;
    let firstS: number | null = null;
    let outcome = null as RunOutcome | null;
    const frame = (dt: number, drive: DriverInput): void => {
      physics.step(dt, drive);
      clock += dt;
      const seen = subject.follow(dt, physics.vehicle);
      for (const hit of physics.drainImpacts()) {
        stunts.onImpact(hit, clock, judge.distance);
        score.onImpact(hit);
      }
      for (const part of physics.drainLostParts()) score.onLostPart(part);
      stunts.update(dt, physics.vehicle, physics.damage, clock, judge.distance);
      score.update(dt, clock, { vehicle: physics.vehicle, damage: physics.damage, movedProps: physics.movedProps, seen, distanceMeters: judge.distance });
      if (firstS === null && score.accidentsSoFar.length > 0) firstS = clock;
      if (!outcome) outcome = judge.update(dt, physics.vehicle, physics.damage, seen) ?? (score.isGoingNowhere ? 'stranded' : null);
    };
    while (!outcome && clock < TIME_LIMIT_S) {
      const v = physics.vehicle;
      Object.assign(input, pilot.drive(v));
      input.handbrake = false;
      input.nitrous = false;
      if (way === 'tricks') showOff.drive(v, input, judge.cursor);
      if (way === 'disaster' && judge.cursor > spotM - 120) {
        input.throttle = 1;
        input.brake = 0;
        input.nitrous = true;
        if (judge.cursor > spotM) {
          if (method === 0) input.steer = side; // full lock at speed
          else if (method === 1) { input.steer = side; input.handbrake = true; }
          else if (method === 2) input.steer = side * 0.35; // over the edge, or up the bank
          else if (v.isAirborne) { input.handbrake = true; input.steer = side; } // never stops turning over
        }
      }
      frame(STEP, input);
    }
    const end: RunOutcome = outcome ?? 'retired';
    const totaledPercent = physics.damage.totaledPercent;
    const isFinished = end === 'finished';
    const result: RunResult = {
      course: { isFinished, distanceMeters: judge.distance, lengthMeters: track.lengthMeters, elapsedSeconds: judge.elapsed, totaledPercent },
      isBackwards: physics.vehicle.forwardSpeed < -1,
    };
    score.end(result);
    const idle: DriverInput = { throttle: 0, brake: isFinished ? 1 : 0, steer: 0, handbrake: false };
    const endingS = { finished: 2.6, wrecked: 10, stranded: 1.6, overboard: 11, thrown: 1.6, retired: 0 }[end];
    let restFor = 0;
    for (let t = 0; t < endingS; t += STEP) {
      frame(STEP, idle);
      const { linearVelocity: a, angularVelocity: w } = physics.vehicle;
      restFor = Math.hypot(a.x, a.y, a.z) < 1.2 && Math.hypot(w.x, w.y, w.z) < 0.4 ? restFor + STEP : 0;
      if ((end === 'wrecked' || end === 'overboard') && t > 2.2 && restFor > 0.7) break;
    }
    stunts.flush(clock, physics.damage);
    return keep(place, car, way, seed, end, clock, firstS, totaledPercent, result, stunts, score);
  };
}

async function createJumpRunner(place: string): Promise<Runner> {
  const layout: StageCourse = createStageLayout(place);
  const physics = await createPhysics(layout);
  const judge = new StageJudge(layout);
  const stunts = new StuntTracker();
  const subject = new Subject();
  const score = new RunScore(stunts);
  const input: DriverInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  return (car, way, seed) => {
    const random = mulberry32(seed * 7919 + way.length * 31 + car.length);
    physics.reset(setUp(car, way, random, true));
    physics.drainImpacts();
    physics.drainLostParts();
    judge.reset();
    subject.reset();
    stunts.reset();
    stunts.plungeMeters = Infinity;
    score.reset(placeFor(layout, car), rollerWatchers(car));
    const showOff = new ShowOff(layout, car, 0.7 + 1.5 * random(), random() < 0.6 ? 0 : 1 + Math.floor(2 * random()));
    const options = { lane: (random() - 0.5) * (way === 'disaster' ? 6 : 2), nitrousFrom: layout.lipMeters - 30 - 60 * random() };
    const method = Math.floor(random() * 5);
    const side = random() < 0.5 ? -1 : 1;
    let clock = 0;
    let firstS: number | null = null;
    let isOver = false;
    const frame = (drive: DriverInput): void => {
      physics.step(STEP, drive);
      clock += STEP;
      const seen = subject.follow(STEP, physics.vehicle);
      for (const hit of physics.drainImpacts()) {
        stunts.onImpact(hit, clock, judge.cursor);
        if (!isOver) judge.onImpact(hit);
        score.onImpact(hit);
      }
      for (const part of physics.drainLostParts()) score.onLostPart(part);
      stunts.update(STEP, physics.vehicle, physics.damage, clock, judge.cursor);
      score.update(STEP, clock, { vehicle: physics.vehicle, damage: physics.damage, movedProps: physics.movedProps, seen, distanceMeters: judge.cursor });
      if (firstS === null && score.accidentsSoFar.length > 0) firstS = clock;
      if (!isOver) isOver = judge.update(STEP, physics.vehicle, physics.damage, physics.movedProps);
    };
    while (!isOver && clock < 60) {
      const v = physics.vehicle;
      flatOut(v, judge, input, options);
      input.handbrake = false;
      if (way === 'tricks' && judge.phase === 'flight') showOff.drive(v, input, judge.cursor);
      if (way === 'disaster') {
        if (judge.phase === 'flight' && method > 0) {
          input.handbrake = true;
          input.steer = method === 1 || method === 4 ? side : 0;
          input.throttle = method === 2 || method === 4 ? 1 : 0;
          input.brake = method === 3 ? 1 : 0;
        } else if (judge.phase === 'aftermath') {
          input.throttle = 1;
          input.brake = 0;
          input.steer = side;
          input.handbrake = method % 2 === 0;
        }
      }
      frame(input);
    }
    const report = judge.result();
    const totaledPercent = physics.damage.totaledPercent;
    const result: RunResult = { jump: report, isDown: true, spanMeters: layout.landingMeters - layout.lipMeters, totaledPercent };
    score.end(result);
    for (let t = 0; t < 1.3; t += STEP) frame({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    stunts.flush(clock, physics.damage);
    const outcome: RunOutcome = report.hasSurvived ? 'finished' : physics.damage.isWrecked ? 'wrecked' : physics.vehicle.rider?.isThrown ? 'thrown' : 'stranded';
    return keep(place, car, way, seed, outcome, clock, firstS, totaledPercent, result, stunts, score);
  };
}

function keep(
  place: string, car: VehicleModelId, way: Way, seed: number, outcome: RunOutcome, clock: number, firstS: number | null,
  totaled: number, result: RunResult, stunts: StuntTracker, score: RunScore,
): Run {
  return {
    place, car, way, seed, outcome, seconds: clock, aftermath: firstS === null ? 0 : clock - firstS, totaled, result,
    tricks: [...stunts.tricks],
    accidents: score.accidentsSoFar.map(({ spec, amount, chain }) => ({ id: spec.id, amount, chain })),
    ownTricks: score.ownTricks.map(({ spec, amount }) => ({ id: spec.id, amount })),
  };
}

function linesOf({ result, tricks, accidents, ownTricks = [] }: Run): ScoreEntry[] {
  const drive = 'course' in result ? courseLines(result.course) : jumpLines(result.jump, result.spanMeters, result.totaledPercent);
  const again = ({ id, amount, chain = -1 }: { id: string; amount: number; chain?: number }): Accident => ({ spec: SPECS[id]!, amount, chain, startS: 0, endS: 0, distanceMeters: 0 });
  return [...drive, ...trickEntries('jump' in result ? tricks.filter((t) => t.turns > 0) : tricks), ...ownTrickLines(ownTricks.map(again)), ...accidentLines(accidents.map(again))];
}

const args = process.argv.slice(3);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const PLACES = [...COURSES.map((c) => c.id), ...STAGES.map((s) => s.id)];
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

if (process.argv[2] === 'run') {
  const out = opt('out')!;
  const places = opt('places')?.split(',') ?? PLACES;
  const cars = (opt('cars')?.split(',') ?? ['86_coupe', 'school_bus', 'semi', 'dirt_bike']) as VehicleModelId[];
  const ways = (opt('ways')?.split(',') ?? WAYS) as Way[];
  const seeds = Number(opt('seeds') ?? 10);
  const from = Number(opt('from') ?? 1);
  const budgetMs = Number(opt('budget') ?? 55) * 1000;
  // Carries on where the last part stopped.
  const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).map((line) => keyOf(JSON.parse(line) as Run)) : []);
  const started = performance.now();
  let left = 0;
  for (const place of places) {
    let runner: Runner | null = null;
    for (let seed = from; seed < from + seeds; seed++) {
      for (const car of cars) {
        for (const way of ways) {
          if (done.has(keyOf({ place, car, way, seed }))) continue;
          if (performance.now() - started > budgetMs) {
            left++;
            continue;
          }
          runner ??= await (STAGES.some((s) => s.id === place) ? createJumpRunner(place) : createCourseRunner(place));
          const at = performance.now();
          const run = runner(car, way, seed);
          if (args.includes('--times')) console.log(`${keyOf(run)}: ${run.seconds.toFixed(0)} s in ${((performance.now() - at) / 1000).toFixed(1)} s`);
          appendFileSync(out, `${JSON.stringify(run)}\n`);
        }
      }
    }
  }
  console.log(`${left} runs left`);
} else {
  const files = args.filter((a) => a.endsWith('.jsonl'));
  const runs = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Run));
  show(runs);
}

function keyOf({ place, car, way, seed }: Pick<Run, 'place' | 'car' | 'way' | 'seed'>): string {
  return `${place} ${car} ${way} ${seed}`;
}

function show(runs: readonly Run[]): void {
  const scored = runs.map((run) => {
    const lines = linesOf(run);
    const part = (...kinds: ScoreEntry['kind'][]): number => lines.reduce((n, l) => n + (kinds.includes(l.kind) ? l.points : 0), 0);
    const points = part('drive', 'trick', 'accident', 'chain');
    const disaster = part('accident', 'chain');
    // However it was meant.
    const turnedOut: Way | null = disaster >= points * 0.4 ? 'disaster' : run.outcome !== 'finished' ? null : part('trick') >= 500 ? 'tricks' : 'careful';
    return { run, lines, points, turnedOut };
  });
  type Scored = (typeof scored)[number];
  const cars = [...new Set(runs.map((r) => r.car))];
  const places = PLACES.filter((p) => runs.some((r) => r.place === p));
  /** Average of the best tenth. */
  const top = (list: readonly Scored[]): number => mean(list.map((s) => s.points).toSorted((a, b) => b - a).slice(0, Math.max(1, Math.round(list.length / 10))));
  const middle = (list: readonly Scored[]): number => list.map((s) => s.points).toSorted((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
  const pad = (n: number, w = 6): string => String(Math.round(n)).padStart(w);

  for (const [title, wayOf] of [['as driven', (s: Scored) => s.run.way], ['as it turned out', (s: Scored) => s.turnedOut]] as const) {
    console.log(`\n${`best tenth (middle), ${title}`.padEnd(42)}${WAYS.map((w) => w.padStart(16)).join('')}   lowest/highest`);
    let close = 0;
    for (const place of places) {
      const lists = WAYS.map((way) => scored.filter((s) => s.run.place === place && wayOf(s) === way));
      const tops = lists.map(top);
      const ratio = Math.min(...tops) / Math.max(...tops);
      if (ratio >= 0.75) close++;
      console.log(`${place.padEnd(42)}${lists.map((list, i) => `${pad(tops[i]!)} (${pad(middle(list), 5)})`.padStart(16)).join('')}   ${ratio.toFixed(2)}`);
      if (!args.includes('--each')) continue;
      for (const car of cars) {
        console.log(`  ${car.padEnd(40)}${lists.map((all) => all.filter((s) => s.run.car === car)).map((list) => `${pad(top(list))} (${pad(middle(list), 5)})`.padStart(16)).join('')}`);
      }
    }
    console.log(`within 25% of each other at ${close} of ${places.length} places`);
  }

  console.log(`\n${'spread: lowest tenth, middle, best tenth, best'.padEnd(48)}${WAYS.map((w) => w.padStart(27)).join('')}`);
  for (const [title, isIn] of [['courses', (s: Scored) => 'course' in s.run.result], ['jumps', (s: Scored) => 'jump' in s.run.result]] as const) {
    for (const car of cars) {
      const lists = WAYS.map((way) => scored.filter((s) => isIn(s) && s.run.car === car && s.run.way === way).map((s) => s.points).toSorted((a, b) => a - b));
      if (lists.every((list) => list.length === 0)) continue;
      const at = (list: readonly number[], share: number): string => pad(list[Math.min(list.length - 1, Math.floor(list.length * share))] ?? 0);
      console.log(`${`${title}, ${car}`.padEnd(48)}${lists.map((list) => `   ${at(list, 0.1)}${at(list, 0.5)}${at(list, 0.9)}${at(list, 1)}`).join('')}`);
    }
  }

  const rival = opt('against');
  if (rival) {
    console.log(`\n${'best tenth of all runs, and its share of'.padEnd(42)}${rival}`);
    for (const place of places) {
      const bests = cars.map((car) => top(scored.filter((s) => s.run.place === place && s.run.car === car)));
      const par = bests[cars.indexOf(rival as VehicleModelId)]!;
      console.log(`${place.padEnd(20)}${cars.map((car, i) => `${car} ${Math.round(bests[i]!)} (${(bests[i]! / par).toFixed(2)})`).join('   ')}`);
      for (const car of args.includes('--split') ? cars : []) {
        // What the best third of them was paid for, on average.
        const list = scored.filter((s) => s.run.place === place && s.run.car === car).toSorted((x, y) => y.points - x.points);
        const good = list.slice(0, Math.max(1, Math.round(list.length / 3)));
        const paid = new Map<string, number>();
        for (const { kind, id, points } of good.flatMap((s) => s.lines)) {
          const what = kind === 'drive' ? 'driving' : (id ?? kind);
          paid.set(what, (paid.get(what) ?? 0) + points / good.length);
        }
        console.log(`  ${car.padEnd(18)}${[...paid].toSorted((x, y) => y[1] - x[1]).slice(0, 8).map(([what, n]) => `${what} ${Math.round(n)}`).join(', ')}`);
      }
    }
  }

  console.log('\nwho holds the ten best places on each board');
  for (const place of places) {
    const ten = scored.filter((s) => s.run.place === place).toSorted((a, b) => b.points - a.points).slice(0, 10);
    console.log(`${place.padEnd(20)}${cars.map((car) => `${car} ${ten.filter((s) => s.run.car === car).length}`).join('  ')}   | ${WAYS.map((way) => `${way} ${ten.filter((s) => s.run.way === way).length}`).join('  ')}   | ${pad(ten[0]!.points)} to ${pad(ten.at(-1)!.points)}`);
  }
  const after = scored.filter((s) => s.run.way === 'disaster' && s.run.accidents.length > 0).map((s) => s.run.aftermath).toSorted((a, b) => a - b);
  console.log(`\nfirst accident to the end, disasters: middle ${after[Math.floor(after.length / 2)]?.toFixed(1)} s, nine in ten under ${after[Math.floor(after.length * 0.9)]?.toFixed(1)} s, longest ${after.at(-1)?.toFixed(1)} s`);

  if (args.includes('--kinds')) {
    console.log('\naccidents: share of careful, trick and disaster runs with one, and the average of its size');
    const of = ({ accidents, ownTricks = [] }: Run, id: string): { amount: number }[] => [...accidents, ...ownTricks].filter((a) => a.id === id);
    for (const id of Object.keys(SPECS)) {
      const share = WAYS.map((way) => {
        const list = runs.filter((r) => r.way === way);
        return `${((100 * list.filter((r) => of(r, id).length > 0).length) / Math.max(1, list.length)).toFixed(0).padStart(4)}%`;
      });
      const all = runs.flatMap((r) => of(r, id));
      const points = scored.flatMap((s) => s.lines.filter((l) => l.id === id).map((l) => l.points));
      console.log(`${id.padEnd(20)}${share.join('')}   ${String(all.length).padStart(4)} times, size ${mean(all.map((a) => a.amount)).toFixed(0)}, ${Math.round(mean(points))} points`);
    }
  }
  const best = Number(opt('best') ?? 0);
  for (const way of best ? WAYS : []) {
    for (const s of scored.filter((x) => x.run.way === way).toSorted((a, b) => b.points - a.points).slice(0, best)) {
      console.log(`\n${s.points}  ${s.run.way} ${s.run.car} at ${s.run.place}, ${s.run.outcome}, ${s.run.totaled.toFixed(0)}% totaled, seed ${s.run.seed}, ${s.run.seconds.toFixed(0)} s`);
      for (const l of s.lines) console.log(`  ${String(l.points).padStart(5)}  ${l.what}: ${l.why}`);
    }
  }
}
