import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { VehicleState } from '../shared/contract.ts';
import { DOWNHILL_KMH, Thumbs } from './thumbs.ts';

const GLASS = { width: 892, height: 379 };
const car = (state: Partial<VehicleState>): VehicleState => ({ isAirborne: false, speedKmh: 0, forwardSpeed: 0, ...state }) as VehicleState;
const FRAME = 1 / 60;

it('takes a jump flat out, and the way down at a pace that can be steered', () => {
  const thumbs = new Thumbs('slide', GLASS);
  const fast = car({ speedKmh: DOWNHILL_KMH + 10, forwardSpeed: 29 });
  assert.equal(thumbs.read(FRAME, fast, 'in_run').throttle, 1);
  assert.equal(thumbs.read(FRAME, fast, null).throttle, 0);
});

it('stops by itself after a landing, but does not back up', () => {
  const thumbs = new Thumbs('slide', GLASS);
  const rolling = thumbs.read(FRAME, car({ speedKmh: 50, forwardSpeed: 14 }), 'aftermath');
  assert.deepEqual([rolling.brake, rolling.throttle], [1, 0]);
  const standing = thumbs.read(FRAME, car({ speedKmh: 0.4, forwardSpeed: 0.1 }), 'aftermath');
  assert.equal(standing.brake, 0);
});

it('knows about the bottle and the kind of machine before the run starts, and keeps both when the steering changes', () => {
  const thumbs = new Thumbs('slide', GLASS);
  thumbs.begin(car({ nitrous01: 1, roller: {} as VehicleState['roller'] }));
  thumbs.use('sides');
  assert.equal(thumbs.scheme.id, 'sides');
  assert.equal(thumbs.scheme.hasBoost, true);
  assert.equal(thumbs.scheme.isRoller, true);
  thumbs.begin(car({}));
  assert.equal(thumbs.scheme.hasBoost, false);
  assert.equal(thumbs.scheme.isRoller, false);
});
