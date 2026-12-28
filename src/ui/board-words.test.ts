import assert from 'node:assert/strict';
import { it } from 'node:test';
import { Leaderboard } from '../core/leaderboard.ts';
import type { BoardRun } from '../core/leaderboard.ts';
import { ROLLER_CATALOG } from '../shared/roller-catalog.ts';
import type { RollerModelId } from '../shared/roller-catalog.ts';
import { bestLines, leaderText, neighbours, placeText, rememberedText, shortText } from './board-words.ts';
import { rollerParts } from './roller-parts.ts';

const run = (points: number): BoardRun => ({ points, modelId: 'giant_tire', remembered: 'Pinball', totaledPercent: 50, isTest: false });

/** A board with this many names on it: 1,000 points for the best, 100 less for each after. */
function boardOf(count: number): Leaderboard {
  const board = new Leaderboard(null);
  for (let i = 0; i < count; i++) board.enter('forty_cars', run(1000 - 100 * i), `Kid ${i + 1}`, Date.UTC(2026, 11, 1) + i);
  return board;
}

it('says where a run gets in', () => {
  assert.equal(placeText(1, 'Low Tide'), 'Best ever at Low Tide');
  assert.equal(placeText(10, 'Low Tide'), 'No. 10 at Low Tide');
  assert.equal(placeText(null, 'Low Tide'), 'The ten best at Low Tide');
  assert.equal(rememberedText('Pinball'), 'Remembered for: Pinball');
});

it('names exactly the points that were missing', () => {
  const board = boardOf(10);
  const entries = board.board('forty_cars');
  assert.equal(shortText(entries, 60), '50 short of the ten best');
  assert.equal(board.rankFor('forty_cars', run(60 + 40)), null, 'as many as the last one is not enough');
  assert.equal(board.rankFor('forty_cars', run(60 + 50)), 10);
  assert.equal(shortText(entries, 110), '', 'good enough');
  assert.equal(shortText(entries, 0), '', 'no use rubbing it in');
  assert.equal(shortText(boardOf(9).board('forty_cars'), 10), '', 'there is still room');
});

it('knows who has to be beaten', () => {
  assert.equal(leaderText([]), null);
  assert.equal(leaderText(boardOf(3).board('forty_cars')), 'Kid 1 leads, 1,000');
});

it('shows a name between the ones above and below, at either end too', () => {
  const entries = boardOf(5).board('forty_cars');
  const around = (rank: number, list = entries): number[] => neighbours(list, rank).map((each) => each.rank);
  assert.deepEqual(around(1), [1, 2, 3]);
  assert.deepEqual(around(3), [2, 3, 4]);
  assert.deepEqual(around(5), [3, 4, 5]);
  assert.deepEqual(around(1, entries.slice(0, 1)), [1]);
  assert.deepEqual(around(2, entries.slice(0, 2)), [1, 2]);
  assert.equal(neighbours(entries, 4)[1]!.entry.name, 'Kid 4');
});

it('picks the lines that brought in the most, and leaves the bill as it is', () => {
  const lines = [10, 300, 20, 500].map((points) => ({ kind: 'accident' as const, id: 'pinball', what: String(points), points, why: '' }));
  const score = { points: 830, lines, ways: { drive: 0, tricks: 0, disaster: 830 }, remembered: { id: 'pinball', name: 'Pinball' } };
  assert.deepEqual(bestLines(score, 3).map((l) => l.points), [500, 300, 20]);
  assert.deepEqual(bestLines(score, score.lines.length, true).map((l) => l.points), score.lines.map((l) => l.points));
  assert.deepEqual(bestLines(score, 2, true).map((l) => l.points), [500, 300]);
  assert.deepEqual(lines.map((l) => l.points), [10, 300, 20, 500]);
});

it('has something for every place where a car has parts, short enough for a label', () => {
  for (const id of Object.keys(ROLLER_CATALOG) as RollerModelId[]) {
    const parts = rollerParts(id);
    assert.equal(parts.length, 6);
    for (const { place, part } of parts) assert.ok(place && part && part.length <= 24, `${id}: ${place} ${part}`);
  }
});
