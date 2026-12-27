import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { VehicleState } from '../shared/contract.ts';
import type { RollerModelId, RollerMotion } from '../shared/roller-catalog.ts';
import { createReplayState } from './replay.ts';
import { RollerWatch } from './roller-watch.ts';
import type { RollerNews } from './roller-watch.ts';

const DT = 1 / 60;

/** Plays `seconds` of motion and collects what was heard. */
function listen(id: RollerModelId, seconds: number, at: (t: number, state: VehicleState, motion: RollerMotion) => void, watch = new RollerWatch(id)) {
  const { vehicle, roller } = createReplayState();
  vehicle.roller = roller;
  const heard = { steps: 0, turns: 0, over: 0, bursts: 0, settled: 0, wobbles: [] as number[], last: null as RollerNews | null };
  for (let i = 0; i < seconds * 60; i++) {
    at(i * DT, vehicle, roller);
    const news = watch.look(vehicle, DT);
    heard.steps += news.steps.length;
    heard.turns += +news.hasTurned;
    heard.over += +news.wentOver;
    heard.bursts += +news.hasBurst;
    heard.settled += +news.hasSettled;
    if (news.wobble !== null) heard.wobbles.push(i * DT);
    heard.last = news;
  }
  return heard;
}

const roll = (spin: number) => (t: number, _: VehicleState, m: RollerMotion): void => {
  m.spin = spin;
  m.roll = spin * t;
};

/** Puts the axle's raised end `tilt` rad above level, pointing `azimuth` rad round. */
function lean({ rotation: q }: VehicleState, tilt: number, azimuth: number): void {
  const [s, c, sy, cy] = [Math.sin(tilt / 2), Math.cos(tilt / 2), Math.sin(-azimuth / 2), Math.cos(-azimuth / 2)];
  Object.assign(q, { x: sy * s, y: sy * c, z: cy * s, w: cy * c });
}

describe('listening to a roller', () => {
  it('hears nothing while it stands', () => {
    for (const id of ['hamster_wheel', 'hamster_ball', 'giant_tire'] as const) {
      const { last, ...heard } = listen(id, 3, roll(0));
      assert.deepEqual(heard, { steps: 0, turns: 0, over: 0, bursts: 0, settled: 0, wobbles: [] });
      assert.equal(last!.spin, 0);
    }
  });

  it('comes round once a turn, either way, however fast', () => {
    for (const spin of [2, -2, 14, 50]) assert.ok(Math.abs(listen('hamster_wheel', 5, roll(spin)).turns - (Math.abs(spin) * 5) / (Math.PI * 2)) <= 1, `${spin} rad/s`);
  });

  it('gives a man two feet and a hamster four, and a stuck mechanic none', () => {
    const [man, hamster, mechanic] = (['hamster_wheel', 'hamster_ball', 'giant_tire'] as const).map((id) => listen(id, 5, roll(12)).steps / 5);
    assert.ok(man! > 5 && man! < 11, `${man} steps a second`);
    assert.ok(hamster! > man! && hamster! < 21, `${hamster} steps a second`);
    assert.equal(mechanic, 0);
  });

  it('stops the feet when he falls, and notices when he goes over the top', () => {
    const tumble = listen('hamster_wheel', 4, (t, s, m) => {
      roll(8)(t, s, m);
      m.passenger = 'tumbling';
      m.passengerAngle = ((t * 6 + Math.PI) % (Math.PI * 2)) - Math.PI;
    });
    assert.equal(tumble.steps, 0);
    assert.ok(tumble.over >= 3 && tumble.over <= 4, `${tumble.over} times over`);
  });

  it('keeps turning in the air, but does not touch', () => {
    const { last } = listen('giant_tire', 1, (t, s, m) => {
      roll(20)(t, s, m);
      s.isAirborne = true;
    });
    assert.equal(last!.contact, 0);
    assert.equal(last!.spin, 20);
    assert.equal(last!.air, 1);
  });

  it('has no air to stir once it floats', () => {
    const { last } = listen('hamster_ball', 1, (t, s, m) => {
      roll(20)(t, s, m);
      s.isAfloat = true;
    });
    assert.deepEqual([last!.contact, last!.air], [0, 0]);
  });

  it('settles like a coin: faster and faster, then once flat and quiet', () => {
    let azimuth = 0;
    const { wobbles, settled, last } = listen('giant_tire', 5, (t, s, m) => {
      const share = Math.min(1, t / 3.5);
      if (share < 1) azimuth += (5 + 19 * share ** 2) * DT;
      lean(s, 0.5 + share * 1.05, azimuth);
      m.toppled01 = Math.max(0.1, share);
    });
    const gaps = wobbles.slice(1).map((t, i) => t - wobbles[i]!);
    assert.ok(gaps.length >= 6, `${gaps.length + 1} slaps`);
    assert.ok(gaps.at(-1)! < gaps[0]! * 0.6, gaps.map((g) => g.toFixed(2)).join());
    assert.equal(settled, 1);
    assert.equal(last!.contact, 0);
  });

  it('bursts a ball exactly once, and never one that was already gone', () => {
    const gone = (from: number) => (t: number, s: VehicleState, m: RollerMotion): void => {
      roll(9)(t, s, m);
      m.passenger = t >= from ? 'out' : 'running';
    };
    const { bursts, last } = listen('hamster_ball', 3, gone(1));
    assert.equal(bursts, 1);
    assert.equal(last!.isGone, true);
    assert.deepEqual([last!.contact, last!.air], [0, 0]);
    assert.equal(listen('hamster_ball', 3, gone(0)).bursts, 0);
  });

  it('forgets what happened during a pause or a cut', () => {
    const watch = new RollerWatch('hamster_ball');
    listen('hamster_ball', 1, roll(9), watch);
    watch.rewind();
    const { vehicle, roller } = createReplayState();
    vehicle.roller = Object.assign(roller, { roll: 400, spin: 9, passenger: 'out' as const });
    const news = watch.look(vehicle, 4);
    assert.deepEqual([news.hasBurst, news.hasTurned, news.steps.length], [false, false, 0]);
  });

  it('is turned by hand in the garage, where there is no motion yet', () => {
    const { vehicle } = createReplayState();
    vehicle.rpm01 = 0.9;
    const watch = new RollerWatch('hamster_wheel');
    let steps = 0;
    for (let i = 0; i < 60; i++) steps += watch.look(vehicle, DT).steps.length;
    const news = watch.look(vehicle, DT);
    assert.ok(news.spin > 8 && news.contact === 1 && steps > 2);
  });
});
