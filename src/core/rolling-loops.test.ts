import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RollerModelId } from '../shared/roller-catalog.ts';
import { LOOP_RATE, LOOP_SPEEDS, renderRolling } from './rolling-loops.ts';

/** Contacts in one turn that come at even distances. The ball meets the road by chance. */
const TEETH: Readonly<Partial<Record<RollerModelId, number>>> = { hamster_wheel: 36, giant_tire: 20 };
const IDS: readonly RollerModelId[] = ['hamster_wheel', 'hamster_ball', 'giant_tire'];

function seeded(): () => number {
  let n = 7;
  return () => (n = (n * 48271) % 2147483647) / 2147483647;
}

const energy = (d: Float32Array): number => d.reduce((sum, x) => sum + x * x, 0);

/** Share of the sound in the contact rate and its first overtones: near 1 is a whistle, not a rattle. */
function whistle(d: Float32Array, hz: number): number {
  let tones = 0;
  for (let n = 1; n <= 6; n++) {
    let re = 0, im = 0;
    d.forEach((x, i) => {
      re += x * Math.cos((2 * Math.PI * n * hz * i) / LOOP_RATE);
      im += x * Math.sin((2 * Math.PI * n * hz * i) / LOOP_RATE);
    });
    tones += (2 * (re * re + im * im)) / d.length;
  }
  return tones / energy(d);
}

describe('rolling contacts', () => {
  for (const id of IDS) for (const speed of LOOP_SPEEDS) {
    it(`${id} at ${speed} turns a second is centred, finite and runs on at the seam`, () => {
      for (const d of renderRolling(id, speed, seeded())) {
        assert.ok(d.length >= 4 * LOOP_RATE - 1, 'a short loop is heard as a loop');
        assert.ok(d.every(Number.isFinite));
        assert.ok(Math.abs(d.reduce((a, b) => a + b, 0) / d.length) < 1e-4);
        let largest = 0;
        for (let i = 1; i < d.length; i++) largest = Math.max(largest, Math.abs(d[i]! - d[i - 1]!));
        assert.ok(Math.abs(d[0]! - d.at(-1)!) <= largest);
      }
    });
  }

  for (const [id, teeth] of Object.entries(TEETH) as [RollerModelId, number][]) {
    it(`${id} never adds up to a clean tone at speed`, () => {
      const speed = LOOP_SPEEDS[2];
      for (const d of renderRolling(id, speed, seeded())) assert.ok(whistle(d, teeth * speed) < 0.35, `${whistle(d, teeth * speed).toFixed(2)} of it is one tone`);
    });
  }

  it('would catch contacts that come too evenly', () => {
    const d = new Float32Array(4 * LOOP_RATE).map((_, i) => (i % 160 < 40 ? 1 : 0));
    const mean = d.reduce((a, b) => a + b, 0) / d.length;
    assert.ok(whistle(d.map((x) => x - mean), LOOP_RATE / 160) > 0.8);
  });

  it('ticks for wire, knocks for plastic and pushes for rubber', () => {
    // How fast it moves against how far: the brighter, the higher.
    const [wheel, ball, tire] = IDS.map((id) => {
      const [body] = renderRolling(id, LOOP_SPEEDS[1], seeded());
      return energy(body.map((x, i) => x - (body[i - 1] ?? x))) / energy(body);
    });
    assert.ok(wheel! > ball! * 1.5 && ball! > tire! * 1.5, [wheel, ball, tire].map((x) => x!.toFixed(3)).join());
  });
});
