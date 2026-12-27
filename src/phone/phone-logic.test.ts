import assert from 'node:assert/strict';
import { it } from 'node:test';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { pickThree } from './picks.ts';
import { Prefs } from './prefs.ts';
import { isAnotherShape, isBoxy, isUpright } from './shape.ts';

const disk = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) },
});

const size = (width: number, height: number) => ({ width, height });
const FOLDED = size(892, 379);
const OPENED = size(692, 717);

it('asks to be turned only when a phone is held upright', () => {
  assert.equal(isUpright(size(412, 780)), true);
  assert.equal(isUpright(FOLDED), false);
  assert.equal(isUpright(OPENED), false, 'laid open it is wide enough');
  assert.equal(isUpright(size(768, 1024)), false, 'so is a tablet');
  assert.deepEqual([FOLDED, OPENED].map(isBoxy), [false, true]);
});

it('tells opening and turning from an address bar that went away', () => {
  assert.equal(isAnotherShape(FOLDED, OPENED), true);
  assert.equal(isAnotherShape(FOLDED, size(379, 892)), true);
  assert.equal(isAnotherShape(OPENED, FOLDED), true);
  assert.equal(isAnotherShape(size(892, 299), size(892, 411)), false);
  assert.equal(isAnotherShape(size(844, 299), size(892, 411)), false, 'nor from the bar at the side');
});

it('offers three machines, with the last one first and just as it was', () => {
  assert.deepEqual(pickThree(null).map(({ modelId }) => modelId), ['86_coupe', 'micro_van', 'hamster_ball']);
  const mine = { ...stockConfig('tricycle'), tireGrip: 2 };
  const picks = pickThree(mine);
  assert.equal(picks.length, 3);
  assert.equal(picks[0], mine);
  assert.deepEqual(pickThree(stockConfig('micro_van')).map(({ modelId }) => modelId), ['micro_van', '86_coupe', 'hamster_ball']);
});

it('remembers how somebody steers, and survives nonsense', () => {
  disk.clear();
  const prefs = new Prefs();
  assert.equal(prefs.get('scheme'), 'slide');
  prefs.set('scheme', 'sides');
  prefs.set('quality', 3);
  prefs.set('rollerRuns', 2);
  assert.deepEqual([new Prefs().get('scheme'), new Prefs().get('quality'), new Prefs().get('rollerRuns'), new Prefs().get('runs')], ['sides', 3, 2, 0]);
  disk.set('write-off-ridge:phone', '{"scheme":"tilt","quality":"best"}');
  assert.deepEqual([new Prefs().get('scheme'), new Prefs().get('quality')], ['slide', 0]);
  disk.set('write-off-ridge:phone', 'not json');
  assert.equal(new Prefs().get('scheme'), 'slide');
});
