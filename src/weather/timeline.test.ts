import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { COLD_SHOULDER } from '../track/courses/cold-shoulder.ts';
import { createTrackLayout } from '../track/layout.ts';
import { Avalanche } from './avalanche.ts';
import { eventClocks } from './conditions.ts';
import { Lightning } from './lightning.ts';
import type { SlideClock } from './slide-clock.ts';
import { Timeline } from './timeline.ts';

const FRAME = 1 / 60;
const STEP = 1 / 120;
const START = 940;
const layout = createTrackLayout(1, COLD_SHOULDER);
const { course, conditions } = layout;
const clocks = eventClocks(course.plan) as SlideClock[];
const slide = new Avalanche(course, clocks[0]!, new THREE.MeshBasicMaterial());
const timeline = new Timeline(clocks, conditions!);

/** Where every lump is and how far the heap has got. */
function picture(): { isVisible: boolean; heap: number; lumps: number[] } {
  const [puffs, heap] = slide.root.children as [THREE.InstancedMesh, THREE.Mesh];
  if (!slide.root.visible) return { isVisible: false, heap: 0, lumps: [] };
  return { isVisible: true, heap: heap.visible ? heap.geometry.drawRange.count : 0, lumps: puffs.visible ? [...puffs.instanceMatrix.array] : [] };
}

function apart(a: ReturnType<typeof picture>, b: ReturnType<typeof picture>): number {
  assert.equal(a.isVisible, b.isVisible);
  assert.equal(a.lumps.length, b.lumps.length);
  assert.ok(Math.abs(a.heap - b.heap) <= (slide.root.children[1] as THREE.Mesh).geometry.index!.count / 14);
  return a.lumps.reduce((most, v, i) => Math.max(most, Math.abs(v - b.lumps[i]!)), 0);
}

/** A run at a steady speed, physics and pictures together, with a picture taken now and then. */
function drive(seconds: number, every: number): { shots: Map<number, ReturnType<typeof picture>>; carS: Map<number, number> } {
  const shots = new Map<number, ReturnType<typeof picture>>();
  const carS = new Map<number, number>();
  conditions!.reset!();
  timeline.reset();
  slide.show(START);
  let s = START;
  for (let frame = 1; frame <= seconds / FRAME; frame++) {
    for (let i = 0; i < 2; i++) {
      s += 26 * STEP;
      conditions!.advance!(STEP, course.line.point(s, 0), () => {});
    }
    timeline.update(FRAME, s);
    slide.show(s);
    if (frame % every === 0) {
      shots.set(frame, picture());
      carS.set(frame, s);
    }
  }
  return { shots, carS };
}

describe('weather in replays', () => {
  const warnings: string[] = [];
  timeline.onStart = (clock) => warnings.push(`${clock.kind} ${clock.apart(START + 26 * timeline.elapsed).toFixed(0)}`);
  const { shots, carS } = drive(12, 37);
  const history = timeline.history();
  const heard = [...warnings];

  it('writes down when the slope let go, as the physics had it', () => {
    assert.equal(history.length, 1);
    assert.ok(history[0]! > 1 && history[0]! < 6, `${history[0]}`);
    assert.ok([...shots.values()].some((shot) => !shot.isVisible) && [...shots.values()].some((shot) => shot.lumps.length > 0));
  });

  it('shows the same slide at the same second, in any order', () => {
    timeline.reset();
    const frames = [...shots.keys()];
    for (const frame of [...frames].reverse().concat(frames.filter((_, i) => i % 3 === 0))) {
      timeline.seek(frame * FRAME, history);
      assert.ok(Math.abs(timeline.distanceAt(frame * FRAME) - carS.get(frame)!) < 26 / 4 + 0.1);
      slide.show(carS.get(frame)!);
      assert.ok(apart(shots.get(frame)!, picture()) < 1e-3, `at ${(frame * FRAME).toFixed(2)} s`);
    }
  });

  it('leaves the heap on the road at the end, and clears it for the next run', () => {
    timeline.reset();
    timeline.seek(500, history);
    slide.show(1200);
    const end = picture();
    assert.ok(end.isVisible && end.heap === (slide.root.children[1] as THREE.Mesh).geometry.index!.count && end.lumps.length === 0);
    timeline.reset();
    slide.show(0);
    assert.ok(!picture().isVisible);
    assert.deepEqual(timeline.history(), [Infinity]);
  });

  it('holds still until time passes, then carries on, and never starts a slide the run did not have', () => {
    timeline.reset();
    timeline.seek(history[0]! - 0.5, history);
    timeline.update(0, 1100);
    assert.equal(clocks[0]!.time, -1);
    for (let i = 0; i < 60; i++) timeline.update(FRAME, 1100);
    assert.ok(Math.abs(clocks[0]!.time - 0.5) < 1e-6);
    timeline.reset();
    timeline.seek(2, [Infinity]);
    for (let i = 0; i < 240; i++) timeline.update(FRAME, 1000 + i * 0.4);
    assert.equal(clocks[0]!.time, -1);
  });

  it('gives warning once, a few seconds ahead, before anything has come down', () => {
    assert.deepEqual(heard, ['snow 100']);
    timeline.reset();
    timeline.seek(history[0]! + 1, history);
    assert.equal(clocks[0]!.front, -Infinity);
    slide.show(START);
    assert.ok(picture().isVisible && picture().heap === 0 && picture().lumps.length === 0);
    timeline.seek(history[0]! - 1, history);
    for (let i = 0; i < 120; i++) timeline.update(FRAME, START);
    assert.ok(clocks[0]!.time > 0);
    assert.deepEqual(warnings, heard);
  });

  it('lightning strikes at the same moments in every run, and thunders only when it is live', () => {
    const lightning = new Lightning(1, 5);
    const heard: number[] = [];
    lightning.onStrike = (distance) => heard.push(distance);
    const live: number[] = [];
    for (let t = 0; t < 40; t += FRAME) {
      lightning.show(t, true);
      live.push(lightning.flash);
    }
    assert.ok(heard.length > 4);
    const count = heard.length;
    for (let i = live.length - 1; i >= 0; i -= 7) {
      lightning.show(i * FRAME, false);
      assert.ok(Math.abs(lightning.flash - live[i]!) < 1e-6);
    }
    assert.equal(heard.length, count);
  });
});
