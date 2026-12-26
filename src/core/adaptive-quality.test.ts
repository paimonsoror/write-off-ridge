import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AdaptiveQuality } from './adaptive-quality.ts';

function setup() {
  let ratio = 1;
  const screen = { getPixelRatio: () => ratio, setPixelRatio: (r: number) => void (ratio = r) };
  const quality = new AdaptiveQuality(screen, () => {});
  const run = (frameMs: number, frames = 100): number => {
    quality.startRun();
    for (let i = 0; i < frames; i++) quality.sample(frameMs);
    return ratio;
  };
  return { run };
}

describe('adaptive resolution', () => {
  it('drops when frames run long and recovers once the machine is free again', () => {
    const { run } = setup();
    assert.equal(run(25), 0.85);
    assert.equal(run(16.7), 1);
    assert.equal(run(16.7), 1, 'never sharper than it started');
  });

  it('stops trying on a machine that is simply too slow', () => {
    const { run } = setup();
    const seen = Array.from({ length: 6 }, () => run(25));
    assert.deepEqual(seen, [0.85, 0.85, 0.85, 0.7, 0.7, 0.7]);
  });
});
