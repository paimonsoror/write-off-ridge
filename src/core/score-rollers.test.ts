import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { DriverInput } from '../shared/contract.ts';
import { ROLLER_CATALOG, ROLLER_STOCK, type RollerModelId } from '../shared/roller-catalog.ts';
import type { RollerLaunch, RollerSim } from '../physics/rollers/index.ts';
import { createRollerPhysics } from '../physics/rollers/index.ts';
import { testTrack, type TestTrackOptions } from '../physics/test-tracks.ts';
import { ROLLER_ACCIDENTS, rollerWatchers } from './score-rollers.ts';
import { RunScore, type ScoreReport } from './score.ts';
import { StuntTracker } from './stunt-tracker.ts';

const ALL = Object.keys(ROLLER_CATALOG) as RollerModelId[];
const F = 1 / 60;
const engines: RollerSim[] = [];
after(() => engines.forEach((p) => p.dispose()));
const roads = new Map<RollerSim, ReturnType<typeof testTrack>>();

async function on(options: TestTrackOptions = {}): Promise<RollerSim> {
  const road = testTrack({ length: 3000, width: 600, ...options });
  const p = await createRollerPhysics(road);
  engines.push(p);
  roads.set(p, road);
  return p;
}

type Input = Partial<DriverInput>;

/** A roller on a road, with its score kept as the game does it. */
class Ride {
  readonly stunts = new StuntTracker();
  readonly score = new RunScore(this.stunts);
  readonly physics: RollerSim;
  clock = 0;

  constructor(physics: RollerSim, id: RollerModelId, kmh = 0, launch?: RollerLaunch) {
    this.physics = physics;
    physics.reset(ROLLER_STOCK[id], kmh > 0 ? { distanceMeters: 60, lateral: 0, speedKmh: kmh } : undefined);
    if (launch) physics.launch({ speed: kmh / 3.6, ...launch });
    physics.drainImpacts();
    this.stunts.reset();
    this.score.reset({ track: roads.get(physics)!, hasRoof: false, hasRightWayUp: false }, rollerWatchers(id));
  }

  go(seconds: number, input: Input | ((p: RollerSim) => Input) = {}): this {
    const { physics: p, stunts, score } = this;
    for (let t = 0; t < seconds; t += F) {
      p.step(F, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...(typeof input === 'function' ? input(p) : input) });
      this.clock += F;
      const { vehicle, damage } = p;
      for (const hit of p.drainImpacts()) {
        stunts.onImpact(hit, this.clock, 0);
        score.onImpact(hit);
      }
      for (const part of p.drainLostParts()) score.onLostPart(part);
      stunts.update(F, vehicle, damage, this.clock, 0);
      score.update(F, this.clock, { vehicle, damage, movedProps: p.movedProps, seen: vehicle, distanceMeters: -vehicle.position.z });
    }
    return this;
  }

  /** What only a roller can have, and what anybody can. */
  get ids(): string[] {
    return [...this.score.ownTricks, ...this.score.accidentsSoFar].map(({ spec }) => spec.id);
  }

  end(): ScoreReport {
    this.score.end({ course: { isFinished: false, distanceMeters: 500, lengthMeters: 3000, elapsedSeconds: 30, totaledPercent: this.physics.damage.totaledPercent } });
    return this.score.report();
  }
}

const flat = await on();
const hill = await on({ grade: 0.09 });
/** Held in the air, and nothing on the ground. */
const inAir = (held: Input) => (p: RollerSim): Input => (p.vehicle.isAirborne ? held : {});

describe('rolling along', () => {
  it('is worth nothing: downhill, round corners, over bumps, in circles', async () => {
    const bumpy = await on({ segment: 0.5, width: 60, length: 600, profile: (d) => (d > 100 && d < 400 ? 0.06 * Math.max(0, Math.sin(d / 2)) : 0) });
    for (const id of ALL) {
      assert.deepEqual(new Ride(hill, id).go(20, { throttle: 1 }).ids, [], `${id} downhill`);
      assert.deepEqual(new Ride(flat, id, 70).go(3, { throttle: 0.6, steer: 0.6 }).go(3, { throttle: 0.6, steer: -0.6 }).ids, [], `${id} round corners`);
      assert.deepEqual(new Ride(bumpy, id, 70).go(12, { throttle: 0.7 }).ids, [], `${id} over bumps`);
      assert.deepEqual(new Ride(flat, id, 25).go(15, { throttle: 0.5, steer: 1 }).ids, [], `${id} in circles`);
    }
  });

  it('is worth nothing hopping along', () => {
    for (const id of ALL) {
      const ride = new Ride(flat, id, 60, { up: 9 }).go(5);
      assert.ok(ride.physics.vehicle.roller.counts.bounces >= 1);
      assert.deepEqual(ride.ids, [], id);
    }
  });
});

describe('on purpose', () => {
  it('winding up in the air is a slingshot, and backspin a yo-yo', () => {
    for (const id of ALL) {
      assert.equal(new Ride(flat, id, 60, { up: 14 }).go(5, inAir({ throttle: 1 })).ids[0], 'slingshot', id);
      assert.equal(new Ride(flat, id, 90, { up: 14 }).go(3.2, inAir({ brake: 1 })).ids[0], 'yo_yo', id);
    }
  });

  it('hanging on is a trick, for whoever has feet', () => {
    assert.deepEqual(new Ride(flat, 'hamster_wheel', 90).go(2, { handbrake: true }).ids, ['no_feet']);
    assert.ok(!new Ride(flat, 'giant_tire', 90).go(2, { handbrake: true }).ids.includes('no_feet'));
  });

  it('a twirl that ends upright is a trick', () => {
    let turned = 0;
    const ride = new Ride(flat, 'hamster_wheel', 70, { up: 13 }).go(5, (p) => {
      const { angularVelocity: w, isAirborne } = p.vehicle;
      turned += Math.hypot(w.x, w.z) * F;
      return isAirborne && turned < Math.PI * 2 ? { handbrake: true, steer: 1 } : {};
    });
    assert.ok(ride.ids.includes('baton_twirl') && !ride.ids.includes('cartwheel'), `${ride.ids}`);
  });

  it('is no crash, and no part of a disaster', () => {
    const { score } = new Ride(flat, 'hamster_wheel', 60, { up: 14 }).go(3, inAir({ throttle: 1 }));
    assert.deepEqual([score.last?.kind, score.last?.isLanded, score.times, score.isGoingNowhere], ['trick', true, 1, false]);
    assert.deepEqual([score.last?.label, score.last?.points], ['Slingshot!', score.points]);
    assert.equal(score.highlight()?.label, 'Slingshot!');
  });

  it('is worth less every time, and in the end nothing', () => {
    const ride = new Ride(flat, 'hamster_ball', 60);
    for (let i = 0; i < 6; i++) {
      ride.physics.launch({ speed: 60 / 3.6, up: 14, lift: 0.2 });
      ride.go(4, inAir({ throttle: 1 }));
    }
    const report = ride.end();
    const shots = report.lines.filter((l) => l.id === 'slingshot');
    assert.equal(shots.length, 3);
    assert.ok(shots[0]!.points > shots[1]!.points && shots[1]!.points > shots[2]!.points);
    assert.equal(report.points, report.lines.reduce((n, l) => n + l.points, 0));
  });
});

describe('not on purpose', () => {
  it('brakes held too long carry a runner over the top', () => {
    assert.ok(new Ride(flat, 'hamster_wheel', 110).go(4, { brake: 1 }).ids.includes('whos_driving'));
  });

  it('a tire that runs out of speed settles like a coin, and does nothing else', () => {
    const { score, ids } = new Ride(flat, 'giant_tire', 11).go(16);
    assert.deepEqual(ids, ['heads_or_tails']);
    const [coin] = score.accidentsSoFar;
    assert.ok(coin!.amount >= 2 && coin!.endS - coin!.startS > 1, 'from the first wobble to the last');
  });

  it('falling flat and getting up again are two things', () => {
    for (const id of ['hamster_wheel', 'giant_tire'] as const) {
      const ride = new Ride(hill, id, 10, { speed: 1, lean: 1.4 }).go(4);
      assert.equal(ride.ids.length, 1, `${id} ${ride.ids}`);
      assert.match(ride.ids[0]!, /^(timber|heads_or_tails)$/);
      ride.go(1.6, { steer: 1 }).go(5, { throttle: 1 });
      assert.deepEqual(ride.ids.slice(1), ['up_you_get'], id);
    }
  });

  it('a big drop is announced as one', () => {
    for (const id of ALL) {
      const drop = new Ride(flat, id, 40, { lift: 30 }).go(4).score.ownTricks.find(({ spec }) => spec.id === 'boing');
      assert.ok(drop && Math.abs(drop.amount - 30) < 4, `${id} ${drop?.amount}`);
    }
  });

  it('at 100% a ball bursts, and the others roll on by themselves', () => {
    for (const id of ALL) {
      const ride = new Ride(flat, id, 110).go(1, { throttle: 1 });
      ride.physics.harm.explode(200, ride.physics.body);
      ride.go(9);
      assert.ok(ride.physics.damage.isWrecked, id);
      const { ids } = ride;
      for (const yes of ['write_off', 'cannonball', id === 'hamster_ball' ? 'pop' : 'self_driving']) assert.ok(ids.includes(yes), `${id} without ${yes}: ${ids}`);
      for (const no of ['turtle', 'convertible', 'wheel_of_fortune', 'yard_sale', 'merry_go_round', 'lawn_dart', 'pancake', 'tumble_dryer']) assert.ok(!ids.includes(no), `${id} with ${no}`);
    }
  });
});

describe('what to watch again', () => {
  it('has the whole of the throw, however long the trouble before it', () => {
    for (const id of ALL) {
      const ride = new Ride(flat, id, 110);
      // One thing after another, and then the end of it.
      for (let i = 0; i < 9; i++) {
        ride.physics.launch({ speed: 25, up: 12, lift: 0.2 });
        ride.go(2.6, inAir({ brake: 1 }));
      }
      ride.physics.harm.explode(200, ride.physics.body);
      let thrownS = 0, stillS = 0;
      ride.go(10, ({ vehicle: { rider } }) => {
        if (rider?.isThrown) thrownS ||= ride.clock;
        if (rider?.isThrown && !rider.isSettled) stillS = ride.clock;
        return {};
      });
      const shot = ride.score.accidentsSoFar.find(({ spec }) => spec.id === 'cannonball');
      assert.ok(shot && Math.abs(shot.startS - thrownS) < 0.1, `${id}: thrown at ${thrownS}, not ${shot?.startS}`);
      assert.ok(shot.endS - shot.startS > 0.5 && shot.endS <= stillS + 0.5, `${id}: still at ${stillS}, not ${shot.endS}`);
      const clip = ride.score.highlight(11)!;
      assert.ok(clip.endS - clip.startS <= 11 + 1e-6);
      if (clip.label === 'Human cannonball') assert.ok(clip.startS <= thrownS + 0.1 && clip.endS >= Math.min(shot.endS, shot.startS + 11) - 1e-6, id);
    }
  });
});

describe('the list', () => {
  it('has a name, a line and a price for everything, and is only for rollers', () => {
    for (const [key, spec] of Object.entries(ROLLER_ACCIDENTS)) {
      assert.equal(spec.id, key);
      assert.ok(spec.name.length <= 20 && spec.why(3).length < 95 && spec.points > 0, key);
    }
    assert.deepEqual([rollerWatchers('86_coupe'), rollerWatchers('dirt_bike')], [[], []]);
    for (const id of ALL) assert.equal(rollerWatchers(id).length, 1);
  });

  it('starts afresh with every run', () => {
    const watchers = rollerWatchers('giant_tire');
    const ride = new Ride(flat, 'giant_tire', 11);
    const again = (): void => ride.score.reset({ track: roads.get(flat)!, hasRoof: false, hasRightWayUp: false }, watchers);
    again();
    assert.equal(ride.go(16).ids.length, 1);
    ride.physics.reset(ROLLER_STOCK.giant_tire);
    ride.stunts.reset();
    again();
    assert.deepEqual(ride.go(3, { throttle: 1 }).ids, []);
  });
});
