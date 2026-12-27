import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunOutcome, StageProgress, StageRecord, StageReport, StageSpec, VehicleConfig } from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { createStageLayout } from '../stages/index.ts';
import { STAGES } from '../stages/plans.ts';
import { jumpLength } from './format.ts';
import { partyOf } from './grade.ts';
import { comparePoints, gradeJump, jumpHeadline } from './stage-grade.ts';
import { jumpEnding, jumpNote } from './stage-notes.ts';
import type { JumpEnding } from './stage-notes.ts';
import { describeProgress } from './stage-progress.ts';
import { sketchStage, speedNeeded, stageGap, targetRow } from './stage-sketch.ts';
import type { Point } from './stage-sketch.ts';

const FORTY = STAGES.find((stage) => stage.id === 'forty_cars')!;

function report(over: Partial<StageReport> = {}): StageReport {
  const stage = over.stage ?? FORTY;
  const cleared = over.cleared ?? stage.count;
  return {
    stage,
    cleared,
    jumpMeters: 120,
    hasSurvived: true,
    points: 3000,
    lines: [],
    isCleanSweep: cleared >= stage.count,
    lipKmh: 130,
    hasLandedOnWheels: true,
    turns: 0,
    bounced: 0,
    propsHit: 0,
    ...over,
  };
}

const progress = (over: Partial<StageProgress>): StageProgress => ({ phase: 'in_run', toLipMeters: 80, cleared: 0, jumpMeters: 0, ...over });
const record = (points: number): StageRecord => ({ points, cleared: 12, jumpMeters: 70, modelId: '86_coupe' });

test('the sign shows speed on the ramp, then the count', () => {
  const ramp = describeProgress(progress({}), FORTY, 118, 118);
  assert.deepEqual([ramp.state, ramp.figure, ramp.metres], ['ramp', 118, '80 m to the lip']);
  const flight = describeProgress(progress({ phase: 'flight', toLipMeters: -40, cleared: 23, jumpMeters: 86.7 }), FORTY, 90, 128);
  assert.deepEqual([flight.state, flight.figure, flight.unit, flight.metres], ['flight', 23, 'of 40 cars', '87 m']);
  assert.match(flight.remark, /128 km\/h/);
});

test('a full count is a clean sweep only once it is down', () => {
  assert.equal(describeProgress(progress({ phase: 'flight', cleared: 40, jumpMeters: 130 }), FORTY, 90, 128).state, 'flight');
  assert.equal(describeProgress(progress({ phase: 'aftermath', cleared: 40, jumpMeters: 130 }), FORTY, 90, 128).state, 'swept');
  assert.equal(describeProgress(progress({ phase: 'aftermath', cleared: 39, jumpMeters: 128 }), FORTY, 90, 128).state, 'final');
});

test('giving up on the ramp never turns into a count', () => {
  assert.equal(describeProgress(progress({ phase: 'over' }), FORTY, 0, 0).state, 'ramp');
});

test('jump lengths round like the score line does', () => assert.equal(jumpLength(118.89), '119 m'));

test('every way an attempt can end has its own ending', () => {
  const cases: [Partial<StageReport>, RunOutcome, JumpEnding][] = [
    [{ cleared: 0, jumpMeters: 0, hasSurvived: false }, 'retired', 'never'],
    [{}, 'finished', 'swept'],
    [{ hasSurvived: false }, 'wrecked', 'lost'],
    [{ hasSurvived: false }, 'overboard', 'gone'],
    [{ cleared: 5, hasSurvived: false }, 'overboard', 'gone'],
    [{ cleared: 0, hasSurvived: false }, 'wrecked', 'none'],
    [{ cleared: 20 }, 'finished', 'short'],
    [{ cleared: 34 }, 'finished', 'close'],
    [{ cleared: 33 }, 'finished', 'short'],
  ];
  for (const [over, outcome, expected] of cases) assert.equal(jumpEnding(report(over), outcome), expected, JSON.stringify(over));
});

test('only a survived sweep earns the seal', () => {
  const toneOf = (over: Partial<StageReport>, outcome: RunOutcome, isWrecked = false) => {
    const result = report(over);
    return gradeJump(result, jumpEnding(result, outcome), 40, isWrecked).tone;
  };
  assert.equal(toneOf({}, 'finished'), 'honour');
  assert.notEqual(toneOf({ hasSurvived: false }, 'wrecked', true), 'honour');
  assert.notEqual(toneOf({ cleared: 39 }, 'finished'), 'honour');
});

test('headlines and verdicts count in the right number', () => {
  assert.equal(jumpHeadline(report(), 'swept'), 'All 40 cars cleared');
  assert.equal(jumpHeadline(report({ cleared: 0 }), 'none'), 'None of 40 cars cleared');
  assert.match(gradeJump(report({ cleared: 39 }), 'close', 10, false).verdict, /^One car short/);
  assert.match(gradeJump(report({ cleared: 38 }), 'close', 10, false).verdict, /^2 cars short/);
});

test('a jump that lost its rider says so', () => {
  const quad = { ...partyOf('quad'), isThrown: true };
  const swept = report({ hasSurvived: false });
  assert.match(gradeJump(swept, jumpEnding(swept, 'thrown'), 20, false, quad).verdict, /Old Marrow went on without the quad/);
  const short = report({ cleared: 20, hasSurvived: false });
  assert.equal(gradeJump(short, jumpEnding(short, 'thrown'), 20, false, quad).stamp, 'Personal injury');
  assert.equal(gradeJump(short, jumpEnding(short, 'wrecked'), 100, true, quad).stamp, 'Write-off');
  for (const ending of ['short', 'close', 'lost'] as const) assert.doesNotMatch(jumpNote(endedAs(FORTY, ending), ending, stockConfig('quad')), /bottle/);
});

test('a record has to beat the old one, and a first attempt has nothing to beat', () => {
  assert.equal(comparePoints(3000, null), null);
  assert.equal(comparePoints(3000, record(3000))!.isRecord, false);
  assert.deepEqual(comparePoints(3005, record(3000)), { text: 'was 3,000', isRecord: true });
});

const ENDINGS: readonly JumpEnding[] = ['never', 'none', 'short', 'close', 'lost', 'swept', 'gone'];

/** A plausible report for each ending. */
function endedAs(stage: StageSpec, ending: JumpEnding): StageReport {
  const cleared = { never: 0, none: 0, short: Math.floor(stage.count / 2), close: stage.count - 1, lost: stage.count, swept: stage.count, gone: 3 }[ending];
  return report({ stage, cleared, jumpMeters: ending === 'never' ? 0 : stageGap(stage.id) });
}

test('every stage has its own note for every ending, in letters the pen has', () => {
  const seen = new Set<string>();
  for (const stage of STAGES) {
    for (const ending of ENDINGS) {
      const note = jumpNote(endedAs(stage, ending), ending, stockConfig('86_coupe'));
      const where = `${stage.id} ${ending}: ${note}`;
      assert.ok(note.length > 20 && note.length < 135, `${note.length} ${where}`);
      assert.doesNotMatch(note, /[%{}]|undefined/, where);
      if (ending !== 'never') assert.ok(!seen.has(note), `repeated, ${where}`);
      seen.add(note);
    }
  }
});

test('advice never suggests what has already been done', () => {
  const done: VehicleConfig = { ...stockConfig('86_coupe'), massKg: 800, downforce: 0, rideHeight: 1, chassisDurability: 2, mods: { nitrous: 'any' } };
  const short = jumpNote(endedAs(FORTY, 'short'), 'short', done);
  assert.doesNotMatch(short, /bottle|downforce|weight/);
  const lost = jumpNote(endedAs(FORTY, 'lost'), 'lost', done);
  assert.doesNotMatch(lost, /chassis|ride height/);
});

test('flying far past the landing gets the opposite advice', () => {
  const far = report({ jumpMeters: stageGap('forty_cars') * 2, hasSurvived: false });
  assert.match(jumpNote(far, 'lost', stockConfig('86_coupe')), /133 meters past.*downforce/);
});

const SIZES = [[300, 62], [300, 54], [180, 62]] as const;

test('sketches stay inside the picture and tick off exactly what was cleared', () => {
  for (const { id } of STAGES) {
    const layout = createStageLayout(id);
    for (const [width, height] of SIZES) {
      for (let jumpMeters = 3; jumpMeters < 600; jumpMeters += jumpMeters < 200 ? 4 : 40) {
        const cleared = layout.targetMeters.filter((far) => far < layout.lipMeters + jumpMeters).length;
        const where = `${id} ${width}x${height} ${cleared} ${jumpMeters}`;
        const { flight, plan, targets, deck, lip } = sketchStage(id, width, height, { cleared, jumpMeters });
        assert.equal(flight!.ticks.length, cleared, where);
        assert.ok(flight!.touch[0] > lip[0] && flight!.touch[0] <= width, where);
        const points = [...deck, ...plan, ...flight!.path, ...targets.map(({ x, y, h }) => [x, y - h] as const)];
        for (const [x, y] of points) {
          assert.ok(Number.isFinite(x) && Number.isFinite(y), where);
          assert.ok(x >= -0.5 && x <= width + 0.5, `${where} x ${x}`);
          assert.ok(y >= -0.5 && y <= height + 0.5, `${where} y ${y}`);
        }
      }
    }
  }
});

test('drawn jumps go over everything that was cleared', () => {
  const heightAt = (path: readonly Point[], at: number) => {
    const next = path.findIndex(([x]) => x >= at);
    if (next < 1) return -Infinity;
    const [[x0, y0], [x1, y1]] = [path[next - 1]!, path[next]!];
    return y0 + ((y1 - y0) * (at - x0)) / (x1 - x0);
  };
  for (const { id, count } of STAGES) {
    for (const further of [8, 40, 150]) {
      const { plan, flight, targets } = sketchStage(id, 300, 54, { cleared: count, jumpMeters: stageGap(id) + further });
      for (const { x, y, h } of targets) {
        for (const path of [plan, flight!.path]) assert.ok(heightAt(path, x) < y - h, `${id} +${further} at ${x.toFixed(0)}`);
      }
    }
  }
});

test('the speed on each poster is one a vehicle can do, and the longest jump needs the most', () => {
  const needed = STAGES.map(({ id }) => ({ gap: stageGap(id), kmh: speedNeeded(id) }));
  for (const { kmh } of needed) assert.ok(kmh > 60 && kmh < 300, `${kmh}`);
  const [longest] = [...needed].sort((a, b) => b.gap - a.gap);
  assert.equal(longest!.kmh, Math.max(...needed.map(({ kmh }) => kmh)));
});

test('every poster shows all there is to clear, none of it overlapping or cut off', () => {
  for (const { id, count } of STAGES) {
    const { targets, height } = targetRow(id, count, 200, 13);
    assert.equal(targets.length, count);
    for (const { x, y, w, h } of targets) {
      assert.ok(x - w / 2 >= 0 && x + w / 2 <= 200 && y <= height && y - h >= 0, id);
      assert.ok(targets.every((other) => other.y !== y || other.x === x || Math.abs(other.x - x) > w * 0.99), id);
    }
  }
});
