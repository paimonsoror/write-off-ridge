import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CrashRun } from '../core/crash-run.ts';
import { Leaderboard } from '../core/leaderboard.ts';
import { RunScore } from '../core/score.ts';
import type { ScoreReport } from '../core/score.ts';
import { StuntTracker } from '../core/stunt-tracker.ts';
import { createPhysics } from '../physics/index.ts';
import type { DamageState, DriverInput, VehicleModelId, VehicleState } from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { crashHeadline, crashNote, gradeCrash } from '../ui/crash-grade.ts';
import { crashRemark } from '../ui/crash-words.ts';
import { TESTS, findPlace } from '../ui/places.ts';
import { CATAPULT_KMH, CRASH_CONFIG, CRASH_TESTS, CrashJudge, THING_POINTS, createCrashLayout, scoreRound, scoreSession } from './index.ts';
import { BALL, BOLLARD, FORM_HALF, HALF_RAMP, SLANT_WALL, bankAt, reachOfBanks } from './plan.ts';
import type { ThingPlan } from './plan.ts';

const FRAME = 1 / 60;
const NO_DAMAGE = { totaledPercent: 0, isWrecked: false } as DamageState;
const NOTHING = { points: 0, lines: [], ways: { drive: 0, tricks: 0, disaster: 0 }, remembered: { id: 'x', name: 'X' } } as unknown as ScoreReport;
const course = createCrashLayout('fair_wear');
const { plan, slope } = course;

/** A machine on its wheels, this far down the yard. */
const at = (d: number, x: number, more: Partial<VehicleState> = {}): VehicleState =>
  ({ position: slope.at(d, x, 0.6), speedKmh: 85, angularVelocity: { x: 0, y: 0, z: 0 }, wheels: [], isAirborne: false, isUpsideDown: false, ...more }) as unknown as VehicleState;

/** Drives along a line in half metres, without any physics. */
function glide(judge: CrashJudge, from: number, to: number, xAt: (d: number) => number): void {
  for (let d = from; d <= to; d += 0.5) judge.update(FRAME, at(d, xAt(d)), NO_DAMAGE, []);
}
const throughForms = (d: number): number => {
  const next = plan.forms.find((form) => form.d >= d) ?? plan.forms.at(-1)!;
  return next.x;
};

describe('crash test layout', () => {
  for (const { id } of CRASH_TESTS) {
    const { plan: p, ...layout } = createCrashLayout(id);
    it(`${id}: everything stands on the floor, in order, and the finale is behind the last form`, () => {
      const reach = reachOfBanks(p);
      for (const { x, d } of p.things) assert.ok(Math.abs(x) < reach - 1 && d > 25 && d < p.lengthM, `${d} m, ${x} m`);
      const at = p.forms.map(({ d }) => d);
      assert.deepEqual(at, at.toSorted((a, b) => a - b));
      assert.ok(at[0]! > 25 && at.at(-1)! < p.finaleM - 20);
      assert.ok(p.things.some(({ d }) => d === p.finaleM));
    });
    it(`${id}: the widest machine fits through every form without touching anything`, () => {
      const half = ({ kind, half: h, radius = BOLLARD.radius }: ThingPlan): number => (kind === 'kerb' ? h! : kind === 'half_ramp' ? HALF_RAMP.halfWidth : kind === 'slant' ? SLANT_WALL.halfLong * 0.45 : kind === 'ball' ? BALL.radius : radius);
      for (const form of p.forms) for (const thing of p.things.filter(({ d }) => Math.abs(d - form.d) < 6)) {
        assert.ok(Math.abs(thing.x - form.x) - half(thing) > 1.3, `${thing.kind} at ${thing.d} m`);
      }
    });
    it(`${id}: the ground the scenery stands on is the ground the wheels stand on`, () => {
      for (const [d, x] of [[0, 0], [90, -6], [180, 11], [250, -12.5]] as const) {
        const p3 = createCrashLayout(id).slope.at(d, x, bankAt(p, x));
        assert.ok(Math.abs(layout.groundHeight(p3) - p3.y) < 0.02, `${d}, ${x}`);
        assert.ok(Math.abs(layout.locate(p3).distance - d) < 1e-6);
      }
    });
  }
});

describe('crash test judge', () => {
  it('counts a form that is driven through, once, and not one that is missed', () => {
    const judge = new CrashJudge(course);
    glide(judge, 0, 60, throughForms);
    assert.deepEqual([judge.times, judge.latest], [2, 0]);
    glide(judge, 60, 100, () => plan.forms[1]!.x + FORM_HALF + 0.3);
    assert.equal(judge.times, 2);
    glide(judge, 100, 160, throughForms);
    assert.equal(judge.times, 4);
    assert.deepEqual(judge.got, [true, false, true, true]);
  });
  it('stops counting forms at the first crash', () => {
    const judge = new CrashJudge(course);
    glide(judge, 0, 60, throughForms);
    judge.onImpact({ kind: 'crash', damagePoints: 12, surface: 'concrete', worldPoint: slope.at(60, 0, 0.5) } as never);
    glide(judge, 60, 160, throughForms);
    assert.deepEqual([judge.phase, judge.times], ['crash', 2]);
  });
  it('takes a scratch or a hop for what it is, and a long flight for an accident', () => {
    const judge = new CrashJudge(course);
    judge.onImpact({ kind: 'crash', damagePoints: 0.4, surface: 'metal', worldPoint: slope.at(20, 0, 0.5) } as never);
    for (let i = 0; i < 12; i++) judge.update(FRAME, at(20, 0, { isAirborne: true }), NO_DAMAGE, []);
    judge.update(FRAME, at(21, 0), NO_DAMAGE, []);
    assert.equal(judge.phase, 'drive');
    for (let i = 0; i < 40; i++) judge.update(FRAME, at(22, 0, { isAirborne: true }), NO_DAMAGE, []);
    assert.equal(judge.phase, 'crash');
  });
  it('has one airbag, for after the crash', () => {
    const judge = new CrashJudge(course);
    judge.update(FRAME, at(5, 0), NO_DAMAGE, []);
    assert.equal(judge.canBlow, false);
    judge.update(FRAME, at(6, 0, { isUpsideDown: true }), NO_DAMAGE, []);
    assert.equal(judge.canBlow, true);
    judge.blow();
    assert.equal(judge.canBlow, false);
    judge.reset();
    assert.deepEqual([judge.phase, judge.hasAirbag, judge.times, judge.hit.size], ['drive', true, 1, 0]);
  });
  it('waits for an airbag nobody has used yet, but not for ever', () => {
    const seconds = (isUsed: boolean, kmh: number): number => {
      const judge = new CrashJudge(course);
      judge.update(FRAME, at(200, 0, { isUpsideDown: true }), NO_DAMAGE, []);
      if (isUsed) judge.blow();
      let t = 0;
      while (!judge.update(FRAME, at(200, 0, { isUpsideDown: true, speedKmh: kmh }), NO_DAMAGE, [])) t += FRAME;
      return t;
    };
    const [used, unused, rolling] = [seconds(true, 0), seconds(false, 0), seconds(true, 20)];
    assert.ok(used < unused && unused < 4, `${used} ${unused}`);
    assert.ok(rolling > 15 && rolling < 20, `${rolling}`);
  });
  it('counts everything that is hit once, whether it moves or not', () => {
    const judge = new CrashJudge(course);
    const bollard = plan.things.find(({ kind }) => kind === 'bollard')!;
    const hit = { kind: 'crash', damagePoints: 5, surface: 'concrete', worldPoint: slope.at(bollard.d - 0.4, bollard.x, 0.6) } as never;
    judge.onImpact(hit);
    judge.onImpact(hit);
    const { id, position } = course.props[0]!;
    judge.update(FRAME, at(50, 0), NO_DAMAGE, [{ id, position: { ...position, x: position.x + 2 }, rotation: course.tilt }]);
    assert.equal(judge.hit.size, 2);
  });
  it('drives by itself and leaves the steering alone', () => {
    const judge = new CrashJudge(course);
    const input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: true, nitrous: true };
    assert.deepEqual({ ...judge.drive(at(10, 0, { speedKmh: 70 }), -0.4, input) }, { throttle: 1, brake: 0, steer: -0.4, handbrake: false, nitrous: false });
    assert.equal(judge.drive(at(10, 0, { speedKmh: CATAPULT_KMH + 15 }), 0, input).throttle, 0);
    assert.ok(judge.drive(at(10, 0, { speedKmh: CATAPULT_KMH + 15 }), 0, input).brake > 0);
  });
});

describe('crash test score', () => {
  const report = (points: number, name: string): ScoreReport => ({ ...NOTHING, points, remembered: { id: name, name } });
  it('multiplies a round by its forms and adds the rounds up', () => {
    const rounds = [
      scoreRound(report(1000, 'Tumble dryer'), { times: 3, hit: new Set([1, 2]), hasAirbag: false }),
      scoreRound(report(400, 'Cartwheel'), { times: 1, hit: new Set(), hasAirbag: true }),
    ];
    assert.equal(rounds[0]!.points, (1000 + 2 * THING_POINTS) * 3);
    const all = scoreSession(rounds);
    assert.equal(all.points, rounds[0]!.points + 400);
    assert.equal(all.points, all.lines.reduce((sum, { points }) => sum + points, 0));
    assert.equal(all.remembered.name, 'Tumble dryer');
    const landed = { ...report(300, 'Nothing to see here'), remembered: { id: 'nothing_to_see', name: 'Nothing to see here' } };
    assert.equal(scoreRound(landed, { times: 5, hit: new Set([1]), hasAirbag: false }).remembered.name, 'Back on its wheels');
  });
  it('survives a session in which nothing happened', () => {
    assert.equal(scoreSession([]).points, 0);
    assert.equal(scoreSession([scoreRound(NOTHING, { times: 5, hit: new Set(), hasAirbag: true })]).points, 0);
  });
  it('has a place of its own on the board and in the menus', () => {
    for (const { id, name } of CRASH_TESTS) {
      const run = { points: 12000, modelId: '86_coupe' as const, remembered: 'Tumble dryer', totaledPercent: 80, isTest: false };
      const board = new Leaderboard(null);
      assert.equal(board.enter(id, run, 'Somebody'), 1);
      assert.equal(board.board(id).length, 1);
      assert.equal(findPlace(id).name, name);
      assert.ok(TESTS.some((place) => place.id === id));
    }
  });
});

describe('crash test session', () => {
  it('goes through its rounds and closes the books', () => {
    const run = new CrashRun(course);
    run.restart();
    assert.deepEqual([run.progress.round, run.progress.rounds, run.isResting], [1, 3, false]);
    for (let n = 1; n <= 3; n++) {
      glide(run.judge, 0, 60, throughForms);
      run.judge.update(FRAME, at(61, 0, { isUpsideDown: true }), NO_DAMAGE, []);
      run.publish();
      assert.deepEqual([run.progress.phase, run.progress.times, run.progress.round], ['crash', 2, n]);
      run.settle({ ...NOTHING, points: 500 });
      assert.equal(run.progress.banked, n * 1000);
      assert.equal(run.progress.round, n);
      assert.equal(run.isDone, n === 3);
      let t = 0;
      while (!run.rest(FRAME)) t += FRAME;
      assert.ok(t > 1.5 && t < 4);
      if (n < 3) run.nextRound();
    }
    run.restart();
    assert.deepEqual([run.rounds.length, run.progress.banked, run.progress.round], [0, 0, 1]);
  });
  it('sees the airbag key go down once, however long it is held', () => {
    const run = new CrashRun(course);
    const press = (handbrake: boolean): boolean => run.isAskedForAirbag({ throttle: 0, brake: 0, steer: 0, handbrake });
    assert.deepEqual([press(false), press(true), press(true), press(false), press(true)], [false, true, false, false, true]);
  });
});

describe('crash test words', () => {
  const round = (points: number, times: number, things: number, hasAirbagLeft: boolean) => ({ accidents: points / times, things, times, points, hasAirbagLeft, remembered: { id: 'x', name: 'X' } });
  const reported = (...rounds: ReturnType<typeof round>[]) => ({ spec: plan.spec, formCount: plan.forms.length, rounds });
  it('grades from nothing to suspicious', () => {
    const stamps = [0, 3000, 9000, 15000, 30000, 60000].map((points) => gradeCrash(points).stamp);
    assert.equal(new Set(stamps).size, stamps.length);
    assert.equal(stamps.at(-1), 'Fraud suspected');
  });
  it('says what would have helped most', () => {
    assert.match(crashNote(reported(round(1000, 1, 3, false)), '86_coupe'), /pink forms/);
    assert.match(crashNote(reported(round(5000, 5, 3, true)), '86_coupe'), /airbag/);
    assert.match(crashNote(reported(round(5000, 5, 1, false)), '86_coupe'), /150/);
    assert.match(crashNote(reported(round(5000, 4, 4, false)), 'moped'), /Not every form/);
    assert.ok(crashNote(reported(), '86_coupe').length > 0);
    assert.deepEqual([crashHeadline(reported()), crashHeadline(reported(round(5, 1, 0, true), round(0, 1, 0, true)))], ['No accidents', 'One accident']);
  });
  it('tells whoever is driving what to do now', () => {
    const { progress } = new CrashRun(course);
    assert.match(crashRemark(progress), /pink forms/);
    assert.match(crashRemark({ ...progress, phase: 'crash' }), /Airbag/);
    assert.match(crashRemark({ ...progress, phase: 'crash', hasAirbag: false, times: 4 }), /4 times/);
  });
});

describe('crash test physics', async () => {
  const physics = await createPhysics(course);
  const start = (modelId: VehicleModelId): void => {
    physics.reset({ ...stockConfig(modelId), ...CRASH_CONFIG }, { distanceMeters: 0, lateral: 0, speedKmh: CATAPULT_KMH });
    physics.drainImpacts();
  };
  const input: DriverInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  for (const modelId of ['86_coupe', 'semi', 'moped', 'giant_tire', 'hamster_ball'] as const) {
    it(`${modelId}: leaves the catapult on its wheels, and the airbag throws it up`, () => {
      start(modelId);
      let highest = 0;
      for (let i = 0; i < 60; i++) {
        physics.step(FRAME, input);
        highest = Math.max(highest, slope.locate(physics.vehicle.position).height);
      }
      const { distance, height } = slope.locate(physics.vehicle.position);
      assert.ok(distance > 20 && highest < 2.6, `${distance.toFixed(1)} m, ${highest.toFixed(2)} m high`);
      physics.airbag(1);
      let top = 0;
      for (let i = 0; i < 60; i++) {
        physics.step(FRAME, input);
        top = Math.max(top, slope.locate(physics.vehicle.position).height);
      }
      assert.ok(top > height + 1.5, `${height.toFixed(1)} to ${top.toFixed(1)} m`);
    });
  }
  for (const modelId of ['moped', 'quad'] as const) {
    it(`${modelId}: whoever has come off goes up with it`, () => {
      start(modelId);
      const rider = physics.vehicle.rider!;
      // Until nobody could have stayed on.
      for (let i = 0; i < 6000 && !rider.isSettled; i++) {
        physics.step(FRAME, { ...input, steer: Math.sin(i / 9) });
        if (i % 70 === 69 && !rider.isThrown) physics.airbag(i % 140 === 69 ? 1 : -1);
      }
      assert.ok(rider.isThrown, 'nobody fell off');
      const hips = (): number => slope.locate(rider.parts[0]!.position).height;
      const before = hips();
      physics.airbag(0);
      let top = 0;
      for (let i = 0; i < 60; i++) {
        physics.step(FRAME, input);
        top = Math.max(top, hips());
      }
      assert.ok(top > before + 1.2, `${before.toFixed(1)} to ${top.toFixed(1)} m`);
      assert.equal(rider.isSettled, false);
    });
  }
  it('ends every round, with points for whoever steers into the first thing', () => {
    for (const modelId of ['86_coupe', 'quad', 'school_bus'] as const) {
      const judge = new CrashJudge(course), stunts = new StuntTracker(), score = new RunScore(stunts);
      start(modelId);
      score.reset({ track: course, hasRoof: true, hasRightWayUp: true });
      const v = physics.vehicle;
      let t = 0;
      for (; t < 45; t += FRAME) {
        const { distance, lateral } = slope.locate(v.position);
        physics.step(FRAME, judge.drive(v, Math.max(-1, Math.min(1, (0.4 - lateral) * 0.3)), input));
        for (const hit of physics.drainImpacts()) { stunts.onImpact(hit, t, distance); score.onImpact(hit); judge.onImpact(hit); }
        stunts.update(FRAME, v, physics.damage, t, distance);
        score.update(FRAME, t, { vehicle: v, damage: physics.damage, movedProps: physics.movedProps, seen: v, distanceMeters: distance });
        if (judge.update(FRAME, v, physics.damage, physics.movedProps)) break;
      }
      assert.ok(t < 40, `${modelId} is still going`);
      stunts.flush(t, physics.damage);
      assert.ok(scoreRound(score.report(), judge).points > 200, `${modelId}: ${score.report().points}, ${judge.hit.size} hit`);
    }
  });
});
