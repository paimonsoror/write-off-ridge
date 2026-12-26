import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ENGINE_SOUNDS } from '../mods/engine-sounds.ts';
import { VEHICLE_CATALOG, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { SAMPLES_PER_CYCLE, renderFiring } from './firing-loop.ts';

function seeded(): () => number {
  let n = 7;
  return () => (n = (n * 48271) % 2147483647) / 2147483647;
}

/** Share of the sound, over many cycles, sitting in exact multiples of the firing rate: 1 is an organ pipe. */
function evenness(d: Float32Array, cylinders: number): number {
  const spacing = SAMPLES_PER_CYCLE / cylinders;
  let same = 0, all = 0;
  for (let i = 0; i < 60 * SAMPLES_PER_CYCLE; i++) {
    same += d[i]! * d[i + Math.round(spacing)]!;
    all += d[i]! ** 2;
  }
  return same / all;
}

describe('engine strokes', () => {
  for (const id of VEHICLE_ORDER) {
    const { firing, rasp, rough } = ENGINE_SOUNDS[id];
    it(`${VEHICLE_CATALOG[id].name} is level, centred and never a clean tone`, () => {
      const d = renderFiring(firing, rasp, rough, seeded());
      const mean = d.reduce((a, b) => a + b, 0) / d.length;
      const rms = Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length);
      assert.ok(Math.abs(mean) < 1e-3);
      assert.ok(Math.abs(rms - 0.27) < 1e-3);
      assert.ok(evenness(d, firing.length) < 0.75, `strokes repeat too exactly: ${evenness(d, firing.length).toFixed(2)}`);
    });
  }

  it('would catch a smooth, even engine', () => {
    assert.ok(evenness(renderFiring([1, 1, 1, 1, 1, 1, 1, 1], 0.4, 0, seeded()), 8) > 0.95);
  });

  it('gives no two cars the same rhythm', () => {
    assert.equal(new Set(VEHICLE_ORDER.map((id) => ENGINE_SOUNDS[id].firing.join())).size, VEHICLE_ORDER.length);
  });
});
