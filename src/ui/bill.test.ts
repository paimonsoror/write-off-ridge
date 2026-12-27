import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ScoreEntry } from '../core/score.ts';
import { billRows } from './bill.ts';

const line = (kind: ScoreEntry['kind'], id: string, points: number): ScoreEntry => ({ kind, id, what: id, points, why: `${id}, for reasons.` });
const total = (rows: readonly { points: number }[]): number => rows.reduce((sum, { points }) => sum + points, 0);

const CRASH: readonly ScoreEntry[] = [
  line('drive', 'distance', 1240),
  line('trick', 'Backflip', 500),
  line('trick', 'Barrel Roll', 1100),
  line('trick', 'Big Air', 150),
  ...['pinball', 'roly_poly', 'lawn_dart', 'turtle', 'strike', 'penguin', 'yard_sale', 'write_off'].map((id, i) => line('accident', id, 100 + ((i * 70) % 330))),
  line('chain', 'Disaster ×1.6', 900),
  line('accident', 'cartwheel', 400),
  line('chain', 'Disaster ×1.2', 80),
];

test('a bill comes to the same total however little room there is for it', () => {
  for (let most = 4; most <= 20; most++) {
    for (const lines of [CRASH, CRASH.slice(0, 1), CRASH.slice(0, 4), CRASH.slice(4), []]) {
      const rows = billRows(lines, most);
      assert.equal(total(rows), total(lines));
      assert.ok(rows.length <= most, `${rows.length} rows, not ${most}`);
      assert.ok(rows.every(({ points, what }) => points > 0 && what));
    }
  }
});

test('the biggest accidents stay on it, in the order they happened, and the disaster comes last', () => {
  const rows = billRows(CRASH, 8);
  const accidents = rows.filter(({ kind }) => kind === 'accident');
  assert.match(accidents.at(-1)!.what, /^\d smaller mishaps$/);
  const shown = accidents.slice(0, -1);
  assert.deepEqual(shown.map(({ what }) => what), CRASH.filter(({ id }) => shown.some(({ what }) => what === id)).map(({ id }) => id));
  const left = CRASH.filter(({ kind, id }) => kind === 'accident' && !shown.some(({ what }) => what === id));
  assert.ok(Math.min(...shown.map(({ points }) => points)) >= Math.max(...left.map(({ points }) => points)));
  const { kind, what, points } = rows.at(-1)!;
  assert.deepEqual([kind, what, points], ['chain', 'Disaster ×1.6, and 1 more', 980]);
});

test('nothing is folded that has a row to itself', () => {
  assert.deepEqual(billRows(CRASH.slice(0, 6), 12), CRASH.slice(0, 6));
  const fine = [1, 2, 3, 4, 5].map((n) => line('drive', `leg ${n}`, n * 100));
  assert.deepEqual(billRows(fine, 4).map(({ what }) => what), ['leg 3', 'leg 4', 'leg 5', '2 more things']);
});
