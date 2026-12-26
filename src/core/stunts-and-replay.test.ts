import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ImpactEvent, LostPartEvent, PropState, VehicleState } from '../shared/contract.ts';
import { ReplayPlayer, ReplayRecorder, createReplayState } from './replay.ts';
import { StuntTracker } from './stunt-tracker.ts';

const DT = 1 / 60;
const { damage } = createReplayState();

function hit(over: Partial<ImpactEvent> = {}): ImpactEvent {
  const p = { x: 0, y: 0, z: 0 };
  return { kind: 'crash', zone: 'roof', wheelIndex: null, severity: 0.5, damagePoints: 4, worldPoint: p, worldNormal: p, localPoint: p, surface: 'asphalt', ...over };
}

/** Drives a tracker with a car spinning about one of its own axes. */
class Scene {
  readonly tracker = new StuntTracker();
  readonly car: VehicleState = createReplayState().vehicle;
  now = 0;
  private angle = 0;

  run(seconds: number, state: { axis?: 'x' | 'y' | 'z'; rate?: number; air: boolean; kmh?: number; endY?: number }): this {
    const { axis = 'z', rate = 0, air, kmh = 110, endY = this.car.position.y } = state;
    const startY = this.car.position.y;
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      this.now += DT;
      this.car.position.y = startY + ((endY - startY) * Math.min(seconds, t + DT)) / seconds;
      this.angle += rate * DT;
      this.car.rotation = { x: 0, y: 0, z: 0, w: Math.cos(this.angle / 2) };
      this.car.rotation[axis] = Math.sin(this.angle / 2);
      this.car.angularVelocity = { x: 0, y: 0, z: 0, [axis]: rate };
      this.car.isAirborne = air;
      this.car.airTimeSeconds = air ? this.car.airTimeSeconds + DT : 0;
      this.car.isUpsideDown = axis !== 'y' && Math.cos(this.angle) < 0;
      this.car.speedKmh = kmh;
      for (const w of this.car.wheels) w.isGrounded = !air;
      this.tracker.update(DT, this.car, damage, this.now, 500);
    }
    return this;
  }
}

describe('stunt tracker', () => {
  it('ignores ordinary driving and small hops', () => {
    const s = new Scene().run(1, { air: false }).run(0.5, { air: true, rate: 0.3 }).run(1, { air: false });
    assert.equal(s.tracker.stunts.length, 0);
  });

  it('names and scores landed rolls and flips, more for doubles', () => {
    const single = new Scene().run(0.5, { air: false }).run(1.2, { air: true, rate: (Math.PI * 2) / 1.2 }).run(1, { air: false });
    assert.deepEqual(single.tracker.stunts.map((x) => [x.label, x.isLanded]), [['Barrel roll', true]]);
    const double = new Scene().run(1.6, { air: true, rate: (Math.PI * 4) / 1.6 }).run(1, { air: false });
    assert.equal(double.tracker.last?.label, 'Double barrel roll');
    assert.ok(double.tracker.points > single.tracker.points * 2);
    const back = new Scene().run(1.2, { axis: 'x', air: true, rate: (Math.PI * 2) / 1.2 }).run(1, { air: false });
    assert.equal(back.tracker.last?.label, 'Backflip');
    const front = new Scene().run(1.2, { axis: 'x', air: true, rate: (-Math.PI * 2) / 1.2 }).run(1, { air: false });
    assert.equal(front.tracker.last?.label, 'Front flip');
  });

  it('turns a trick into a tumble once bodywork hits the ground', () => {
    const s = new Scene().run(0.6, { air: true, rate: 5 });
    s.tracker.onImpact(hit(), s.now, 500);
    s.run(3.2, { air: true, rate: 6 });
    assert.match(s.tracker.live ?? '', /^Tumbling ×\d/);
    s.run(1.5, { air: false, kmh: 0 });
    s.tracker.flush(s.now, damage);
    assert.equal(s.tracker.stunts.length, 1);
    assert.equal(s.tracker.last?.kind, 'crash');
    assert.match(s.tracker.last!.label, /^Tumbled \d times/);
    assert.equal(s.tracker.live, null);
  });

  it('still reports a heavy hit taken in the air when no tumble follows', () => {
    const s = new Scene().run(1, { air: false, kmh: 160 }).run(1, { air: true, kmh: 160 });
    s.tracker.onImpact(hit({ zone: 'front', damagePoints: 58 }), s.now, 500);
    s.run(1.5, { air: false, kmh: 5 });
    assert.deepEqual(s.tracker.stunts.map((x) => x.label), ['Head-on at 160 km/h']);
  });

  it('scores a fall down the mountain by its height', () => {
    const s = new Scene().run(1, { air: false, kmh: 140 });
    s.run(3, { air: true, kmh: 160, endY: -48 });
    s.run(1.5, { air: false, kmh: 0 });
    assert.deepEqual(s.tracker.stunts.map((x) => x.label), ['Fell 48 m']);
  });

  it('reports the speed before a head-on, not after', () => {
    const s = new Scene().run(2, { air: false, kmh: 120 });
    s.tracker.onImpact(hit({ zone: 'front', damagePoints: 60 }), s.now, 500);
    assert.equal(s.tracker.last?.label, 'Head-on at 120 km/h');
  });
});

describe('replay', () => {
  const recorder = new ReplayRecorder();
  const { vehicle } = createReplayState();
  for (let i = 0; i <= 600; i++) {
    const t = i / 60;
    vehicle.position = { x: t, y: 0, z: -30 * t };
    vehicle.rotation = { x: 0, y: 0, z: Math.sin(t / 2), w: Math.cos(t / 2) };
    vehicle.wheels[2].isDetached = t > 5;
    vehicle.nitrous01 = 1 - t / 10;
    vehicle.isBoosting = t > 5;
    recorder.record(t, vehicle, damage, i % 60 === 0 ? [{ id: 7, position: { x: t, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }] : []);
  }
  for (const time of [1, 4, 6, 9]) recorder.recordImpact(time, hit({ damagePoints: time, severity: time === 6 ? 0.9 : 0.2 }));

  for (const [time, partId] of [[2, 'splitter'], [5, 'wing'], [8, 'bottle']] as const) {
    recorder.recordLostPart(time, { partId, worldPoint: vehicle.position, velocity: vehicle.linearVelocity });
  }

  it('interpolates between recorded frames', () => {
    const out = createReplayState();
    recorder.sample(2.5083, out);
    assert.ok(Math.abs(out.vehicle.position.z + 30 * 2.5083) < 0.01);
    assert.ok(Math.abs(out.vehicle.rotation.z - Math.sin(2.5083 / 2)) < 1e-3);
    assert.equal(out.vehicle.wheels[2].isDetached, false);
    assert.equal(out.vehicle.isBoosting, false);
    recorder.sample(5.5, out);
    assert.equal(out.vehicle.wheels[2].isDetached, true);
    assert.equal(out.vehicle.isBoosting, true);
    assert.ok(Math.abs(out.vehicle.nitrous01! - 0.45) < 0.01);
  });

  it('delivers every impact once and in order across catch-up, playback and finish', () => {
    const player = new ReplayPlayer(recorder, 3, 7);
    const seen: number[] = [];
    let props = 0;
    const lost: string[] = [];
    const sink = {
      onImpact: (e: ImpactEvent) => void seen.push(e.damagePoints),
      onLostPart: (e: LostPartEvent) => void lost.push(e.partId),
      onProps: (p: PropState[]) => void (props += p.length),
    };
    player.catchUp(sink);
    assert.deepEqual(seen, [1]);
    assert.equal(props, 1);
    let frames = 0;
    while (!player.isOver && frames++ < 2000) player.advance(DT, sink);
    assert.deepEqual(seen, [1, 4, 6]);
    assert.ok(frames > 4 * 60 + 25, `slow motion should stretch the clip, took ${frames} frames`);
    assert.ok(frames < 600);
    assert.deepEqual(lost, ['splitter', 'wing']);
    player.finish(sink);
    assert.deepEqual(seen, [1, 4, 6, 9]);
    assert.deepEqual(lost, ['splitter', 'wing', 'bottle']);
  });
});
