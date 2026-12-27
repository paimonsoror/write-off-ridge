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

describe('leaving things out first', () => {
  const setupSparing = () => {
    let ratio = 1.5;
    const seen: string[] = [];
    let spared = 0;
    const note = () => void seen.push(`${spared} at ${ratio}`);
    const screen = { getPixelRatio: () => ratio, setPixelRatio: (r: number) => void (ratio = r) };
    const quality = new AdaptiveQuality(screen, note, { steps: 2, use: (step) => void ((spared = step), note()) });
    const run = (frameMs: number) => {
      quality.startRun();
      for (let i = 0; i < 100; i++) quality.sample(frameMs);
    };
    return { quality, run, seen };
  };

  it('gives up effects before sharpness', () => {
    const { run, seen } = setupSparing();
    for (let i = 0; i < 3; i++) run(20);
    assert.deepEqual(seen, ['1 at 1.5', '0 at 1.5', '1 at 1.5', '0 at 1.5', '1 at 1.5'], 'tries again twice');
    run(20);
    run(20);
    assert.deepEqual(seen.slice(5), ['2 at 1.5', '2 at 1.25']);
  });

  it('starts where it had to stop last time', () => {
    const { quality, seen } = setupSparing();
    quality.level = 4;
    assert.equal(seen.at(-1), '2 at 1');
    assert.equal(quality.level, 4);
    quality.level = 99;
    assert.equal(seen.at(-1), '2 at 0.7');
    quality.level = NaN;
    assert.equal(seen.at(-1), '0 at 1.5');
  });
});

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
