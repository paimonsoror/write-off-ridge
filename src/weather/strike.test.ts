import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { LIGHTNING_ALLEY } from '../track/courses/lightning-alley.ts';
import { rampStart, rampStations } from '../track/hazard-shapes.ts';
import { createTrackLayout } from '../track/index.ts';
import { FALL_S, HANG_S, StrikeClock } from './strike-clock.ts';
import { StrikeView } from './strike-view.ts';

const STEP = 1 / 60;
const { course, colliders } = createTrackLayout(1, LIGHTNING_ALLEY);
const { plan, line } = course;
const rampOf = (clock: StrikeClock) => plan.ramps.find((r) => r.isDrawn === false && r.lip === clock.plan.lip)!;
const DOWN_S = HANG_S + FALL_S;

describe('signs that lightning brings down', () => {
  it('lie still before the car is there, whether it creeps, flies or is still speeding up', () => {
    for (const strike of plan.strikes) {
      const clock = new StrikeClock(strike);
      const foot = rampStart(rampOf(clock));
      for (const [from, gain] of [[6, 0], [12, 0], [22, 0], [35, 0], [60, 0], [90, 0], [12, 5], [20, 5], [30, 6]] as const) {
        clock.reset();
        let speed: number = from;
        for (let s = foot - 700; s < foot; s += speed * STEP) {
          clock.advance(STEP, s, speed);
          // It only starts to matter once the sign has started to come down.
          if (clock.time > 0) speed = Math.min(90, speed + gain * STEP);
        }
        assert.ok(clock.struck > DOWN_S + 0.2, `${strike.lip} at ${from} m/s: there ${(clock.struck - DOWN_S).toFixed(2)} s after it landed`);
      }
    }
  });

  it('are hit right in front of you, not somewhere down the road', () => {
    for (const strike of plan.strikes) {
      for (const speed of [12, 22, 30]) {
        const clock = new StrikeClock(strike);
        let s = strike.lip - 600;
        for (; clock.struck < 0; s += speed * STEP) clock.advance(STEP, s, speed);
        assert.ok(strike.lip - s < Math.max(135, speed * 5.5), `${strike.lip} at ${speed} m/s is hit ${(strike.lip - s).toFixed(0)} m away`);
      }
    }
  });

  it('are the whole ramp: the same edge and shape as what the wheels meet', () => {
    const clocks = plan.strikes.map((strike) => new StrikeClock(strike));
    const texture = new THREE.CanvasTexture({ width: 1, height: 1 } as HTMLCanvasElement);
    const view = new StrikeView(course, clocks, { texture, cells: clocks.map(() => [[0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]]) });
    const disposed = new Set<unknown>();
    const kept = new Set<THREE.BufferGeometry | THREE.Material>();
    view.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const item of [o.geometry, o.material] as (THREE.BufferGeometry | THREE.Material)[]) {
        kept.add(item);
        item.addEventListener('dispose', () => disposed.add(item));
      }
    });
    const p = new THREE.Vector3();
    for (const clock of clocks) {
      const ramp = rampOf(clock);
      clock.time = clock.restAt + 1;
      view.show(ramp.lip - 30, 10);
      view.root.updateMatrixWorld(true);
      const face = view.root.children.flatMap((o) => o.children).find((o): o is THREE.Mesh => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial) || !o.parent!.visible) return false;
        return o.getWorldPosition(p).distanceTo(line.point(rampStart(ramp), ramp.lateral) as THREE.Vector3) < 1;
      });
      assert.ok(face, `no sign on the road at ${ramp.lip}`);
      const at = face.geometry.getAttribute('position');
      rampStations(ramp).forEach(({ s, h }, k) => {
        [-1, 1].forEach((side, n) => {
          const want = line.point(s, ramp.lateral + side * ramp.halfWidth, h + 0.02);
          const off = p.fromBufferAttribute(at, k * 2 + n).applyMatrix4(face.matrixWorld).distanceTo(want as THREE.Vector3);
          assert.ok(off < 0.01, `${ramp.lip}: ${off.toFixed(3)} m off at ${s.toFixed(1)}`);
        });
      });
    }
    view.dispose();
    assert.equal([...kept].filter((item) => !disposed.has(item)).length, 0, 'something was not disposed of');
  });

  it('have been beside the road as well, but nobody there stands in a tree or a sign', () => {
    const taken = [...course.palms, ...course.billboards, ...course.gantries].map(({ s }) => s);
    for (const { s, what } of LIGHTNING_ALLEY.weather!.struck!) {
      const room = Math.min(...taken.map((at) => Math.abs(at - s)));
      assert.ok(room > (what === 'cow' ? 8 : 5), `${what} at ${s}: only ${room.toFixed(1)} m`);
      assert.ok(course.terrain.ledgeEdge(s) > 13, `${what} at ${s} stands on the edge`);
    }
  });

  it('have no more signs beside the road than there is room for on the sheet', () => {
    // The twelfth place is the shutter behind the start.
    assert.ok(course.billboards.length <= 11, `${course.billboards.length}`);
  });

  it('leave no hole without a way over it', () => {
    assert.ok(colliders.some((c) => c.surface === 'ramp'));
    for (const gap of plan.gaps) assert.ok(plan.ramps.some((r) => Math.abs(r.lip - gap.s0) < 0.01), `nothing at ${gap.s0}`);
    assert.equal(plan.strikes.length, plan.ramps.filter((r) => r.isDrawn === false).length);
  });
});
