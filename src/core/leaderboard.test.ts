import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { VehicleModelId } from '../shared/contract.ts';
import { BOARD_SIZE, cleanName, Leaderboard, NAME_LONGEST, SILLY_NAMES, type BoardRun, type BoardStorage } from './leaderboard.ts';

const KEY = 'write-off-ridge:leaderboard:v1';
const NOON = Date.UTC(2026, 11, 27, 12);

class Box implements BoardStorage {
  readonly items = new Map<string, string>();
  constructor(text?: string) {
    if (text !== undefined) this.items.set(KEY, text);
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

const run = (points: number, over: Partial<BoardRun> = {}): BoardRun => ({ points, modelId: 'semi', remembered: 'Tumble dryer', totaledPercent: 61.26, isTest: false, ...over });

describe('leaderboard', () => {
  it('keeps the ten best of a place, best first, and nothing about the others', () => {
    const box = new Box();
    const board = new Leaderboard(box);
    for (let i = 1; i <= 14; i++) board.enter('coast', run(i * 100), `Player ${i}`, NOON + i);
    assert.deepEqual(board.board('coast').map((e) => e.points), [1400, 1300, 1200, 1100, 1000, 900, 800, 700, 600, 500]);
    assert.deepEqual(board.board('forty_cars'), []);
    assert.deepEqual(new Leaderboard(box).board('coast'), board.board('coast'), 'and has them again the next day');
    assert.deepEqual(board.board('coast')[0], { name: 'Player 14', modelId: 'semi', points: 1400, remembered: 'Tumble dryer', totaledPercent: 61.3, at: NOON + 14 });
  });

  it('asks for a name only when the run got in', () => {
    const board = new Leaderboard(new Box());
    assert.equal(board.rankFor('coast', run(10)), 1);
    assert.equal(board.rankFor('coast', run(0)), null);
    assert.equal(board.rankFor('nowhere', run(500)), null);
    for (let i = 0; i < BOARD_SIZE; i++) board.enter('coast', run(1000 + i * 10), 'A', NOON + i);
    assert.equal(board.rankFor('coast', run(1000)), null, 'a draw goes to whoever was first');
    assert.equal(board.rankFor('coast', run(1010)), 10);
    assert.equal(board.rankFor('coast', run(5000)), 1);
  });

  it('never lets a test run in', () => {
    const box = new Box();
    const board = new Leaderboard(box);
    const test = run(9000, { isTest: true });
    assert.equal(board.rankFor('coast', test), null);
    assert.equal(board.enter('coast', test, 'Robot', NOON), null);
    assert.equal(box.items.size, 0);
  });

  it('offers the names used last, newest first and each once', () => {
    const board = new Leaderboard(new Box());
    for (const name of ['Ada', 'Bo', 'ada', 'Cy']) board.enter('coast', run(100), name, NOON);
    assert.deepEqual(board.names, ['Cy', 'ada', 'Bo']);
    for (let i = 0; i < 20; i++) board.enter('coast', run(5000 + i), `N${i}`, NOON + i);
    assert.equal(board.names.length, 8);
  });

  it('takes a name back', () => {
    const box = new Box();
    const board = new Leaderboard(box);
    board.enter('coast', run(300), 'Ada', NOON);
    const second = run(400);
    board.enter('coast', second, 'Boo', NOON + 1);
    assert.equal(board.canUndo, true);
    assert.equal(board.undo(), 'Boo');
    assert.equal(board.undo(), null, 'only once');
    assert.deepEqual(board.board('coast').map((e) => e.name), ['Ada']);
    assert.deepEqual(new Leaderboard(box).names, ['Ada'], 'nobody is offered the mistake again');
    assert.equal(board.enter('coast', second, 'Bo', NOON + 2), 1);
  });

  it('gives a place back to whoever a mistake pushed off the board', () => {
    const box = new Box();
    const board = new Leaderboard(box);
    for (let i = 0; i < BOARD_SIZE; i++) board.enter('coast', run(100 + i * 10), `P${i}`, NOON + i);
    const before = [...board.board('coast')];
    board.enter('coast', run(900), 'Oops', NOON + 99);
    assert.equal(board.board('coast').at(-1)!.name, 'P1');
    board.undo();
    assert.deepEqual(new Leaderboard(box).board('coast'), before);
  });

  it('counts a run once, whatever it is called', () => {
    const board = new Leaderboard(new Box());
    const mine = run(400);
    board.enter('coast', mine, 'Bo', NOON);
    board.enter('coast', mine, 'Bob', NOON + 1);
    assert.deepEqual(board.board('coast').map((e) => e.name), ['Bob']);
  });

  it('hands the claim all it needs for one run', () => {
    const board = new Leaderboard(new Box());
    const offer = board.offer('coast', run(700));
    assert.equal(offer.rank, 1);
    assert.equal(offer.enter('   '), null);
    assert.equal(offer.enter('Ada'), 1);
    assert.deepEqual([offer.entries.length, offer.names[0]], [1, 'Ada']);
    assert.equal(board.offer('coast', run(10)).undo(), null, 'only its own name');
    assert.equal(offer.undo(), 'Ada');
    assert.equal(offer.entries.length, 0);
    assert.equal(board.offer('coast', run(900, { isTest: true })).rank, null);
  });

  it('adds to what another tab has written in the meantime', () => {
    const box = new Box();
    const [one, other] = [new Leaderboard(box), new Leaderboard(box)];
    one.enter('coast', run(100), 'Ada', NOON);
    other.enter('coast', run(200), 'Bo', NOON);
    assert.deepEqual(new Leaderboard(box).board('coast').map((e) => e.name), ['Bo', 'Ada']);
  });
});

describe('names on the leaderboard', () => {
  it('are short, tidy and in any language', () => {
    assert.equal(cleanName('  Ada   Lovelace the First '), 'Ada Lovelace');
    assert.equal(cleanName('J\u00fcrgen'), 'J\u00fcrgen');
    assert.equal(cleanName('\u5f20\u4f1f'), '\u5f20\u4f1f');
    assert.equal(cleanName('I <3 cars & vans'), 'I <3 cars &');
  });

  it('count an emoji as one letter and never cut it in half', () => {
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    assert.equal(cleanName(family.repeat(14)), family.repeat(NAME_LONGEST));
  });

  it('have nothing hidden in them', () => {
    assert.equal(cleanName('a\u202eb\u0000c\u200bd\n'), 'ab cd');
    assert.equal(cleanName(`z${'\u0301'.repeat(60)}`)!.length <= 3, true);
    for (const nothing of ['', '   ', '\u200b', '\u200d', '\u0301', '\ud800', null, undefined, 7, {}]) assert.equal(cleanName(nothing), null, JSON.stringify(nothing));
  });

  it('stay plain text: what looks like a page is just an odd name', () => {
    const board = new Leaderboard(new Box());
    board.enter('coast', run(10), '<b>Bo</b>', NOON);
    assert.equal(board.board('coast')[0]!.name, '<b>Bo</b>');
  });

  it('can be made up for those who would rather not type', () => {
    for (const name of SILLY_NAMES) assert.equal(cleanName(name), name, `${name} is too long`);
    assert.equal(new Set(SILLY_NAMES).size, SILLY_NAMES.length);
    const board = new Leaderboard(new Box());
    const first = board.suggestName(() => 0);
    board.enter('coast', run(10), first, NOON);
    assert.notEqual(board.suggestName(() => 0), first, 'taken already');
    assert.ok(SILLY_NAMES.includes(board.suggestName(() => 1)));
  });
});

describe('leaderboard storage', () => {
  it('works from memory when the browser keeps nothing', () => {
    const blocked: BoardStorage = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    for (const storage of [blocked, null]) {
      const board = new Leaderboard(storage);
      board.enter('coast', run(100), 'Ada', NOON);
      board.enter('coast', run(200), 'Bo', NOON);
      assert.equal(board.isKept, false);
      assert.deepEqual(board.board('coast').map((e) => e.name), ['Bo', 'Ada']);
      board.undo();
      assert.deepEqual(board.board('coast').map((e) => e.name), ['Ada']);
    }
  });

  it('starts empty when what it finds is rubbish', () => {
    for (const text of ['', '{', 'null', '7', '[]', '"x"', '{"boards":[]}', '{"boards":{"coast":7},"names":"x"}', `"${'x'.repeat(300_000)}"`]) {
      const board = new Leaderboard(new Box(text));
      assert.deepEqual(board.board('coast'), [], text.slice(0, 40));
      assert.equal(board.enter('coast', run(10), 'Ada', NOON), 1);
    }
  });

  it('believes nothing it reads back', () => {
    const good = { name: 'Ada', modelId: 'semi', points: 500, remembered: 'Pinball', totaledPercent: 40, at: NOON };
    const entries = [
      good,
      { ...good, points: 1e99 }, { ...good, points: '900' }, { ...good, points: Number.NaN }, { ...good, points: -5 },
      { ...good, modelId: 'spaceship' }, { ...good, modelId: '__proto__' }, { ...good, name: '   ' }, { ...good, name: 'x'.repeat(500), points: 400 },
      { ...good, points: 300, totaledPercent: 900, at: 'yesterday', remembered: { toString: 'x' } }, null, 7, [],
    ];
    const board = new Leaderboard(new Box(JSON.stringify({ boards: { coast: entries, __proto__: entries, secret: entries }, names: ['Ada', 5, 'x'.repeat(99), 'ADA'] })));
    assert.deepEqual(board.board('coast'), [
      { ...good, points: 999_990 }, good, { ...good, name: 'x'.repeat(NAME_LONGEST), points: 400 }, { ...good, points: 300, totaledPercent: 100, at: 0, remembered: '' },
    ]);
    assert.deepEqual(board.board('secret'), []);
    assert.deepEqual(board.names, ['Ada', 'x'.repeat(NAME_LONGEST)]);
  });

  it('leaves the old bests alone', () => {
    const box = new Box();
    box.setItem('write-off-ridge:v1', 'old bests');
    new Leaderboard(box).enter('coast', run(10, { modelId: '86_coupe' satisfies VehicleModelId }), 'Ada', NOON);
    assert.equal(box.getItem('write-off-ridge:v1'), 'old bests');
  });
});
