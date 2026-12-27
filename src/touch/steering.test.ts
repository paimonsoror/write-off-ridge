import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HOME_MIN_PX, HOP_S, REACH_PX, SCHEMES, THROW_S, TOP_PX, TRICK_PX, createScheme } from './steering.ts';
import type { Moment, TouchScheme } from './steering.ts';

const GLASS = { width: 892, height: 379 };
const ROAD: Moment = { isAirborne: false, speedKmh: 60 };
const AIR: Moment = { isAirborne: true, speedKmh: 100 };
const FRAME = 1 / 60;

/** Reads for this long and gives back a copy of the last answer. */
function read(scheme: TouchScheme, moment: Moment, seconds = FRAME, frame = FRAME) {
  let input = scheme.read(frame, moment);
  for (let t = frame; t < seconds - 1e-9; t += frame) input = scheme.read(frame, moment);
  return { ...input };
}

describe('sliding', () => {
  const slide = () => createScheme('slide', GLASS);

  it('drives by itself with no thumb on the glass', () => {
    const input = read(slide(), ROAD);
    assert.deepEqual([input.throttle, input.brake, input.steer], [1, 0, 0]);
  });

  it('eases off the gas at its pace, and never over it', () => {
    const scheme = slide();
    scheme.paceKmh = 95;
    assert.equal(read(scheme, { ...ROAD, speedKmh: 60 }).throttle, 1);
    assert.equal(read(scheme, { ...ROAD, speedKmh: 95 }).throttle, 0.25);
    assert.equal(read(scheme, { ...ROAD, speedKmh: 99 }).throttle, 0);
  });

  it('steers by how far the left thumb has gone, calmly at first', () => {
    const scheme = slide();
    scheme.press(1, 200, 250);
    assert.equal(read(scheme, ROAD).steer, 0, 'a thumb that comes down does nothing');
    scheme.drag(1, 200 + REACH_PX / 2, 250);
    const half = read(scheme, ROAD).steer;
    assert.ok(half > 0.35 && half < 0.5, `${half}`);
    scheme.drag(1, 200 + REACH_PX, 250);
    assert.equal(read(scheme, ROAD).steer, 1);
    scheme.lift(1);
    assert.equal(read(scheme, ROAD).steer, 0);
  });

  it('turns back at once, however far the thumb went', () => {
    const scheme = slide();
    scheme.press(1, 200, 250);
    scheme.drag(1, 400, 250);
    assert.equal(read(scheme, ROAD).steer, 1);
    scheme.drag(1, 400 - REACH_PX, 250);
    assert.equal(read(scheme, ROAD).steer, 0);
  });

  it('can still go left from the edge of the screen, where a swipe would mean back', () => {
    const scheme = slide();
    scheme.press(1, 40, 250);
    assert.equal(scheme.stick!.homeX, HOME_MIN_PX);
    assert.ok(read(scheme, ROAD).steer < -0.8);
  });

  it('brakes with the right thumb while the left one steers', () => {
    const scheme = slide();
    scheme.press(1, 200, 250);
    scheme.drag(1, 200 - REACH_PX, 250);
    scheme.press(2, 700, 200);
    const input = read(scheme, ROAD);
    assert.deepEqual([input.brake, input.throttle, input.steer], [1, 0, -1]);
  });

  it('leaves the top of the screen to the pause button', () => {
    const scheme = slide();
    scheme.press(1, 860, TOP_PX - 1);
    assert.equal(read(scheme, ROAD).brake, 0);
  });

  it('does not throw the car for a thumb that was braking at the lip', () => {
    const scheme = slide();
    scheme.press(2, 700, 200);
    scheme.drag(2, 700, 200 + TRICK_PX * 2);
    read(scheme, ROAD);
    const input = read(scheme, AIR, HOP_S + 0.1);
    assert.deepEqual([input.handbrake, input.throttle, input.brake], [false, 0, 0]);
  });

  it('makes one whole flip of a short flick, at any frame rate', () => {
    for (const frame of [1 / 120, 1 / 60, 1 / 30]) {
      const scheme = slide();
      read(scheme, AIR, HOP_S + 0.1, frame);
      scheme.press(2, 700, 200);
      read(scheme, AIR, frame, frame);
      scheme.drag(2, 700, 200 + 80);
      const flick = read(scheme, AIR, frame, frame);
      assert.deepEqual([flick.handbrake, flick.throttle, flick.brake], [true, 1, 0], 'pulling back lifts the nose');
      scheme.lift(2);
      assert.equal(read(scheme, AIR, THROW_S - 0.1, frame).handbrake, true, 'goes on without the thumb');
      assert.equal(read(scheme, AIR, 0.2, frame).handbrake, false, 'and ends by itself');
    }
  });

  it('pushes the nose down and rolls to the side the thumb went', () => {
    const scheme = slide();
    read(scheme, AIR, HOP_S + 0.1);
    scheme.press(2, 700, 250);
    scheme.drag(2, 700 + 80, 250 - 80);
    const input = read(scheme, AIR);
    assert.deepEqual([input.steer, input.brake, input.throttle], [1, 1, 0]);
  });

  it('is done with a throw once the wheels are down', () => {
    const scheme = slide();
    read(scheme, AIR, HOP_S + 0.1);
    scheme.press(2, 700, 200);
    scheme.drag(2, 700, 280);
    read(scheme, AIR);
    scheme.lift(2);
    const input = read(scheme, ROAD);
    assert.deepEqual([input.handbrake, input.throttle], [false, 1]);
  });

  it('winds a roller up instead of throwing it: away is the way it rolls, towards you is backspin', () => {
    const scheme = slide();
    scheme.isRoller = true;
    read(scheme, AIR, HOP_S + 0.1);
    scheme.press(2, 700, 250);
    scheme.drag(2, 700 + 10, 250 - 80);
    const forward = { ...read(scheme, AIR) };
    assert.deepEqual([forward.handbrake, forward.steer, forward.throttle, forward.brake], [false, 0, 1, 0]);
    read(scheme, AIR, THROW_S);
    scheme.drag(2, 700, 250 + 80);
    const back = { ...read(scheme, AIR) };
    assert.deepEqual([back.handbrake, back.throttle, back.brake], [false, 0, 1]);
    read(scheme, AIR, THROW_S);
    scheme.drag(2, 700 + 80, 250);
    const aside = { ...read(scheme, AIR) };
    assert.deepEqual([aside.handbrake, aside.steer], [true, 1], 'sideways still turns it over');
  });

  it('sets off nitrous with its button only if there is any, and does not brake for it', () => {
    const scheme = slide();
    const boost = scheme.pads.find(({ id }) => id === 'boost')!;
    scheme.press(2, boost.x, boost.y);
    assert.deepEqual([read(scheme, ROAD).nitrous, read(scheme, ROAD).brake], [false, 1]);
    scheme.clear();
    scheme.hasBoost = true;
    scheme.press(2, boost.x, boost.y);
    assert.deepEqual([read(scheme, ROAD).nitrous, read(scheme, ROAD).brake], [true, 0]);
  });
});

describe('two sides', () => {
  it('goes to the side that is held, and brakes with both', () => {
    const scheme = createScheme('sides', GLASS);
    scheme.press(1, 100, 200);
    assert.equal(read(scheme, ROAD).steer, -1);
    scheme.press(2, 800, 200);
    const both = read(scheme, ROAD);
    assert.deepEqual([both.steer, both.brake, both.throttle], [0, 1, 0]);
    scheme.lift(1);
    assert.equal(read(scheme, ROAD).steer, 1);
  });
});

describe('either way', () => {
  for (const { id } of SCHEMES) {
    it(`${id}: a new screen forgets the fingers and moves the pads into reach`, () => {
      const scheme = createScheme(id, GLASS);
      scheme.press(1, 100, 200);
      scheme.press(2, 800, 200);
      scheme.resize({ width: 692, height: 717 });
      const input = read(scheme, ROAD);
      assert.deepEqual([input.brake, input.steer], [0, 0]);
      for (const { x, y, radius } of scheme.pads) assert.ok(x + radius < 692 && y + radius < 717 && x > radius);
    });
  }
});
