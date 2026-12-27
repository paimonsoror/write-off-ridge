import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AdaptiveQuality } from './adaptive-quality.ts';

function setup() {
  let ratio = 1;
  const screen = { getPixelRatio: () => ratio, setPixelRatio: (r: number) => void (ratio = r) };
  const quality = new AdaptiveQuality(screen, () => {});
  /** `everyNth`: how often a frame is missed on top. */
  const run = (frameMs: number, frames = 100, everyNth = Infinity): number => {
    quality.startRun();
    for (let i = 1; i <= frames; i++) quality.sample(i % everyNth === 0 ? 33.3 : frameMs);
    return ratio;
  };
  return { run };
}

describe('adaptive resolution', () => {
  it('drops when frames run long and recovers once the machine is free again', () => {
    const { run } = setup();
    assert.equal(run(20), 0.85);
    assert.equal(run(16.7), 1);
    assert.equal(run(16.7), 1, 'never sharper than it started');
  });

  it('stops trying on a machine that is simply too slow', () => {
    const { run } = setup();
    const seen = Array.from({ length: 6 }, () => run(20));
    assert.deepEqual(seen, [0.85, 0.85, 0.85, 0.7, 0.7, 0.7]);
  });

  it('minds frames that are missed now and then, but not a single hiccup', () => {
    const { run } = setup();
    assert.equal(run(16.7, 100, 60), 1, 'one or two in a second and a half');
    assert.equal(run(16.7, 100, 12), 0.85, 'one in twelve, 55 frames a second');
  });

  it('goes down two steps at once when it is far too slow', () => {
    const { run } = setup();
    assert.equal(run(30), 0.7);
  });
});
