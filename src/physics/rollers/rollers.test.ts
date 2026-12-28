import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import type { DriverInput, DynamicPropSpec, RoadConditions } from '../../shared/contract.ts';
import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import type { RollerModelId } from '../../shared/roller-catalog.ts';
import { StuntTracker } from '../../core/stunt-tracker.ts';
import { propShape } from '../../track/hazard-shapes.ts';
import { bumpAt, testTrack, wall } from '../test-tracks.ts';
import type { TestTrackOptions } from '../test-tracks.ts';
import { createRollerPhysics, ROLLER_STOCK } from './index.ts';
import type { RollerConfig, RollerSim } from './index.ts';

/** The machines that are nothing but a wheel. */

const ALL = Object.keys(ROLLER_CATALOG) as RollerModelId[];
const F = 1 / 60;
const engines: RollerSim[] = [];
after(() => engines.forEach((p) => p.dispose()));

async function on(options: TestTrackOptions = {}): Promise<RollerSim> {
  const p = await createRollerPhysics(testTrack({ length: 3000, width: 600, ...options }));
  engines.push(p);
  return p;
}

type Look = (time: number) => boolean | void;
/** Steps until time is up or `look` says stop. */
function run(p: RollerSim, seconds: number, input: Partial<DriverInput> | ((time: number) => Partial<DriverInput>) = {}, look?: Look): void {
  for (let i = 1; i <= Math.round(seconds / F); i++) {
    const now = typeof input === 'function' ? input(i * F) : input;
    p.step(F, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...now });
    if (look?.(i * F)) return;
  }
}

function start(p: RollerSim, id: RollerModelId, kmh = 0, change: Partial<RollerConfig> = {}): void {
  p.reset({ ...ROLLER_STOCK[id], ...change }, kmh > 0 ? { distanceMeters: 60, lateral: 0, speedKmh: kmh } : undefined);
}

/** Speed a few seconds after a hop, with this held in the air and nothing on the ground. */
function hop(p: RollerSim, id: RollerModelId, kmh: number, inAir: Partial<DriverInput>, change: Partial<RollerConfig> = {}): number {
  start(p, id, kmh, change);
  p.launch({ speed: kmh / 3.6, up: 11 });
  let hasLanded = false;
  let speed = 0;
  run(p, 6, () => (hasLanded ? {} : inAir), (t) => {
    if (t > 0.5 && !p.vehicle.isAirborne) hasLanded = true;
    if (t < 5) speed = p.vehicle.speedKmh;
  });
  assert.ok(hasLanded);
  return speed;
}

const flat = await on();
const hill = await on({ grade: 0.09 });

describe('rolling', () => {
  test('stands still until told to go, then gets near its top speed', () => {
    for (const id of ALL) {
      start(hill, id);
      run(hill, 4, { brake: 1, handbrake: true });
      assert.ok(Math.abs(hill.vehicle.position.z) < 0.5, `${id} crept ${hill.vehicle.position.z}`);
      start(flat, id);
      let top = 0;
      run(flat, 55, { throttle: 1 }, () => {
        top = Math.max(top, flat.vehicle.speedKmh);
        return -flat.vehicle.position.z > 2800;
      });
      const { topSpeedKmh } = ROLLER_CATALOG[id];
      assert.ok(top > topSpeedKmh * 0.85 && top < topSpeedKmh * 1.08, `${id} ${top}`);
      assert.equal(flat.damage.totaledPercent, 0);
    }
  });

  test('goes round without any of it counting as a flip', () => {
    for (const id of ALL) {
      const stunts = new StuntTracker();
      stunts.reset();
      start(hill, id);
      let clock = 0;
      run(hill, 15, { throttle: 1 }, (t) => {
        clock = t;
        stunts.update(F, hill.vehicle, hill.damage, t, -hill.vehicle.position.z);
        const { x, z } = hill.vehicle.angularVelocity;
        assert.ok(Math.hypot(x, z) < 0.6, `${id} turns over at ${Math.hypot(x, z)}`);
        assert.equal(hill.vehicle.isUpsideDown, false);
      });
      assert.ok(clock > 14 && hill.vehicle.roller.roll > 100, `${id} rolled ${hill.vehicle.roller.roll}`);
      assert.equal(stunts.stunts.length, 0);
      const { counts } = hill.vehicle.roller;
      assert.deepEqual({ ...counts, bounces: 0 }, { windups: 0, lastKick: 0, loops: 0, ownLoops: 0, cartwheels: 0, wobbles: 0, bounces: 0, topples: 0, recoveries: 0 });
    }
  });

  test('turns the shell exactly as far as it rolls', () => {
    for (const id of ALL) {
      start(flat, id, 40);
      const from = flat.vehicle.position.z, before = flat.vehicle.roller.roll;
      run(flat, 3);
      const rolled = (flat.vehicle.roller.roll - before) * ROLLER_CATALOG[id].radius;
      assert.ok(Math.abs(rolled - (from - flat.vehicle.position.z)) < 0.6, `${id} ${rolled}`);
    }
  });

  test('rolling down backwards, its back becomes its front, and whoever is inside stays where they were', () => {
    for (const id of ['hamster_wheel', 'giant_tire'] as const) {
      start(flat, id, 30);
      // Facing back up the road.
      const q = flat.body.rotation;
      Object.assign(q, { x: 0, y: 1, z: 0, w: 0 });
      flat.launch({ speed: -9, rim: -9 });
      const { roller } = flat.vehicle;
      const place = (): number[] => {
        // Across the ground, so that it doesn't matter which end is called the front.
        const { x, y, z, w } = flat.vehicle.rotation;
        const ahead = Math.sin(roller.passengerAngle);
        return [ahead * -2 * (x * z + w * y), -Math.cos(roller.passengerAngle), ahead * -(1 - 2 * (x * x + y * y))];
      };
      let last = place(), most = 0;
      run(flat, 3, {}, () => {
        const now = place();
        most = Math.max(most, Math.hypot(...now.map((n, i) => n - last[i]!)));
        last = now;
      });
      assert.ok(flat.vehicle.forwardSpeed > 5, `${id} ${flat.vehicle.forwardSpeed}`);
      assert.ok(most < 0.35, `${id} jumped by ${most}`);
    }
  });

  test('corners tighter the slower it goes, the wheel tightest of all', () => {
    const quarter = (id: RollerModelId, kmh: number): number => {
      start(flat, id, kmh);
      let meters = 0;
      run(flat, 12, () => ({ steer: 1, throttle: flat.vehicle.speedKmh < kmh ? 0.6 : 0 }), () => {
        meters += (flat.vehicle.speedKmh / 3.6) * F;
        const { x, z } = flat.vehicle.linearVelocity;
        return x > 0 && z >= 0;
      });
      return meters / (Math.PI / 2);
    };
    const wheel = quarter('hamster_wheel', 40), tire = quarter('giant_tire', 40);
    assert.ok(wheel < tire * 0.8, `${wheel} ${tire}`);
    for (const id of ALL) assert.ok(quarter(id, 100) > quarter(id, 40) * 2, id);
  });

  test('rolls over a speed bump at speed without taking off for long', async () => {
    const p = await on({ profile: bumpAt(120, 1.2, 0.14), segment: 0.1, length: 260, width: 20, grade: 0.09 });
    for (const id of ALL) {
      start(p, id, 100);
      let air = 0;
      run(p, 3, {}, () => void (air = Math.max(air, p.vehicle.airTimeSeconds)));
      assert.ok(air < 0.9, `${id} flew ${air} s`);
      assert.ok(p.damage.totaledPercent < 4, `${id} ${p.damage.totaledPercent}`);
    }
  });
});

describe('in the air', () => {
  test('gas winds it up and it shoots off, brakes give backspin and it stops', () => {
    for (const id of ALL) {
      const nothing = hop(flat, id, 60, {}), gas = hop(flat, id, 60, { throttle: 1 });
      const { counts } = flat.vehicle.roller;
      assert.ok(counts.windups > 2 && counts.lastKick > 4, `${id} ${JSON.stringify(counts)}`);
      const brake = hop(flat, id, 60, { brake: 1 });
      assert.ok(gas > nothing + 15, `${id} ${nothing} -> ${gas}`);
      assert.ok(brake < nothing - 28, `${id} ${nothing} -> ${brake}`);
    }
  });

  test('with air control off, nothing it is told in the air matters', () => {
    for (const id of ALL) {
      const nothing = hop(flat, id, 60, {}, { airControl: 'off' }), gas = hop(flat, id, 60, { throttle: 1 }, { airControl: 'off' });
      assert.ok(Math.abs(gas - nothing) < 3, `${id} ${nothing} ${gas}`);
    }
  });

  test('left or right with the handbrake turns a wheel end over end, and that is counted', () => {
    for (const id of ['hamster_wheel', 'giant_tire'] as const) {
      start(flat, id, 60);
      flat.launch({ speed: 17, up: 16 });
      run(flat, 3, { steer: 1, handbrake: true }, () => flat.vehicle.airTimeSeconds > 2.6);
      assert.ok(flat.vehicle.roller.counts.cartwheels >= 1, id);
    }
  });

  test('in manual, left or right alone turns it over in the air', () => {
    for (const id of ['hamster_wheel', 'giant_tire'] as const) {
      const over = (airControl: RollerConfig['airControl']): number => {
        start(flat, id, 60, { airControl });
        flat.launch({ speed: 17, up: 16 });
        let most = 0;
        run(flat, 2.6, { steer: 1 }, () => void (most = Math.max(most, flat.body.tilt)));
        return most;
      };
      assert.ok(over('manual') > 1.2 && over('assist') < 0.6, `${id} ${over('manual')} ${over('assist')}`);
    }
  });

  test('the tire bounces highest and the wheel hardly at all; the slider changes it', () => {
    const back = (id: RollerModelId, crashBounce = ROLLER_STOCK[id].crashBounce): number => {
      start(flat, id, 40, { crashBounce });
      flat.launch({ speed: 11, lift: 5 });
      let top = 0, was = 0;
      run(flat, 4, {}, () => {
        const vy = flat.body.velocity.y;
        if (was > 0 && vy <= 0) top = Math.max(top, flat.body.position.y - ROLLER_CATALOG[id].radius);
        was = vy;
      });
      return top;
    };
    const [wheel, ball, tire] = ALL.map((id) => back(id)) as [number, number, number];
    assert.ok(tire > ball * 1.2 && ball > wheel * 2, `${wheel} ${ball} ${tire}`);
    for (const id of ALL) assert.ok(back(id, 1) > back(id, 0) * 1.6, id);
  });
});

describe('the runner', () => {
  test('brakes held at speed carry them over the top, and nothing they do counts until they are up', () => {
    start(flat, 'hamster_wheel', 100);
    const { roller } = flat.vehicle;
    let helpless = 0, sinceTrip = 0;
    run(flat, 8, { brake: 1 }, () => {
      sinceTrip = roller.passenger === 'tumbling' ? sinceTrip + F : 0;
      if (sinceTrip > 0) helpless += F;
      if (sinceTrip > 0.3) assert.ok(flat.vehicle.brake < 0.01);
    });
    assert.ok(roller.counts.loops >= 1 && helpless > 1, `${roller.counts.loops} loops, ${helpless} s`);
    assert.equal(roller.passenger, 'running');
  });

  test('brakes in short bursts do not', () => {
    start(flat, 'hamster_wheel', 100);
    run(flat, 8, (t) => ({ brake: t % 0.95 < 0.5 ? 1 : 0 }));
    assert.equal(flat.vehicle.roller.counts.loops, 0);
    assert.ok(flat.vehicle.speedKmh < 10);
  });

  test('the handbrake is hanging on: round they go, on purpose', () => {
    start(flat, 'hamster_wheel', 70);
    run(flat, 2, { handbrake: true });
    const { counts, passenger } = flat.vehicle.roller;
    assert.ok(counts.ownLoops >= 3, `${counts.ownLoops}`);
    assert.equal(passenger, 'wedged');
    run(flat, 4);
    assert.equal(flat.vehicle.roller.passenger, 'running');
  });
});

describe('falling over', () => {
  /** Rolls out, and tells how the low side goes round. */
  const fall = (p: RollerSim): { flatAfter: number; rates: number[] } => {
    let since = -1, flatAfter = 0, last = 0;
    const rates: number[] = [];
    run(p, 25, {}, (t) => {
      const { right, tilt } = p.body;
      const side = Math.sign(right.y), way = Math.atan2(right.z * side, right.x * side);
      if (tilt > 0.75) {
        if (since < 0) since = t;
        else if (tilt < 1.45) rates.push(Math.abs(((way - last + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / F);
      }
      last = way;
      if (tilt > 1.55) flatAfter = t - since;
      return flatAfter > 0;
    });
    return { flatAfter, rates };
  };

  test('a tire that runs out of speed goes down like a coin, faster and faster', () => {
    start(flat, 'giant_tire', 11);
    const { flatAfter, rates } = fall(flat);
    assert.ok(flatAfter > 1.5 && flatAfter < 6, `flat after ${flatAfter}`);
    const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / list.length;
    const third = Math.floor(rates.length / 3);
    assert.ok(mean(rates.slice(-third)) > mean(rates.slice(0, third)) * 1.4, `${mean(rates.slice(0, third))} ${mean(rates.slice(-third))}`);
    run(flat, 1);
    assert.ok(flat.vehicle.isUpsideDown);
    assert.ok(flat.vehicle.roller.toppled01 > 0.95 && flat.vehicle.roller.counts.wobbles >= 2);
    assert.equal(flat.vehicle.roller.counts.topples, 1);
  });

  test('left or right held gets it up again, and it can be driven off', () => {
    for (const id of ['hamster_wheel', 'giant_tire'] as const) {
      for (const lies of [0, 0.8, 2, 3.1, 4.2, 5.5]) {
        start(hill, id, 10);
        Object.assign(hill.body.rotation, { x: 0, y: Math.sin(lies / 2), z: 0, w: Math.cos(lies / 2) });
        hill.launch({ speed: 1, lean: 1.4 });
        run(hill, 4);
        run(hill, 2, () => ({ steer: hill.vehicle.isUpsideDown ? -1 : 0 }));
        run(hill, 4, { throttle: 1 });
        assert.ok(hill.vehicle.linearVelocity.z < -8, `${id} lying at ${lies} goes at ${hill.vehicle.linearVelocity.z}`);
      }
      start(hill, id, 10);
      hill.launch({ speed: 1, lean: 1.4 });
      run(hill, 4);
      assert.ok(hill.vehicle.isUpsideDown, id);
      run(hill, 1.6, { steer: 1 });
      assert.equal(hill.vehicle.isUpsideDown, false, id);
      run(hill, 5, { throttle: 1 });
      assert.ok(hill.vehicle.speedKmh > 40 && hill.vehicle.linearVelocity.z < -10, `${id} ${hill.vehicle.speedKmh}`);
      assert.equal(hill.vehicle.roller.counts.recoveries, 1, id);
    }
  });

  test('the wheel is steady when fast and wobbles when slow', () => {
    const sway = (kmh: number): number => {
      start(flat, 'hamster_wheel', kmh);
      let most = 0;
      run(flat, 4, () => ({ throttle: flat.vehicle.speedKmh < kmh ? 0.5 : 0 }), () => void (most = Math.max(most, Math.abs(flat.body.lean))));
      return most;
    };
    const slow = sway(12), fast = sway(90);
    assert.ok(slow > 0.08 && fast < 0.02, `${slow} ${fast}`);
  });

  test('a ball held to one side turns, and gets no faster by it', () => {
    start(flat, 'hamster_ball', 30);
    let most = 0;
    run(flat, 12, { steer: 1 }, () => void (most = Math.max(most, flat.vehicle.speedKmh)));
    assert.ok(most < 34, String(most));
  });

  test('a ball never does, and can be pushed sideways from a standstill', () => {
    start(flat, 'hamster_ball');
    run(flat, 1.2, { steer: 1 });
    assert.ok(flat.vehicle.position.x > 1.5, `${flat.vehicle.position.x}`);
    assert.ok(Math.abs(flat.vehicle.position.z) < flat.vehicle.position.x);
    start(flat, 'hamster_ball', 80);
    flat.launch({ speed: 10, side: 18, lift: 6 });
    run(flat, 8, {}, () => assert.equal(flat.vehicle.roller.toppled01, 0));
  });
});

test('after bouncing off a wall, gas still means down the road', async () => {
  const p = await on({ grade: 0.09, objects: [{ distance: 110, height: 1.5, halfExtents: { x: 3, y: 2, z: 0.5 } }], width: 60, length: 600 });
  // The wheel hardly bounces: it is still leaning on the wall.
  for (const id of ['hamster_ball', 'giant_tire'] as const) {
    start(p, id, 60, { chassisDurability: 2 });
    run(p, 4.5);
    assert.ok(p.vehicle.linearVelocity.z > 2, `${id} never bounced`);
    let back = Infinity, isOnItsWay = false;
    // The tire has fallen over by now, and has to be lifted first.
    run(p, 10, () => (p.vehicle.isUpsideDown ? { steer: 1 } : { throttle: 1 }), () => {
      const at = -p.vehicle.position.z;
      back = Math.min(back, at);
      isOnItsWay ||= at > back + 5 && p.vehicle.linearVelocity.z < -4;
    });
    assert.ok(isOnItsWay, `${id} is at ${-p.vehicle.position.z}, having been at ${back}`);
  }
});

describe('breaking', () => {
  test('at 100% whoever was inside is out on the road, and a ball is gone', async () => {
    const p = await on({ grade: 0.09, objects: [wall(110)], width: 40, length: 1200 });
    for (const id of ALL) {
      start(p, id, 160, { chassisDurability: 0.5 });
      run(p, 12, { throttle: 1 }, () => p.damage.isWrecked);
      if (!p.damage.isWrecked) {
        // Some take more than one wall.
        for (let i = 0; i < 8 && !p.damage.isWrecked; i++) {
          p.launch({ speed: 40, up: 30, lift: 20 });
          run(p, 9, {}, () => p.damage.isWrecked);
        }
      }
      assert.ok(p.damage.isWrecked, `${id} ${p.damage.totaledPercent}`);
      const { roller, rider } = p.vehicle;
      assert.equal(roller.passenger, 'out');
      assert.ok(rider?.isThrown && roller.outside);
      const from = roller.outside.position.z;
      run(p, 17.5);
      assert.ok(rider.isSettled, id);
      assert.ok(Math.abs(roller.outside.position.z - from) > 1, id);
      const total = Object.values(p.damage.zones).reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(total - 100) < 1e-6);
      start(p, id);
      assert.equal(p.vehicle.roller.outside, undefined);
      assert.equal(p.vehicle.rider?.isThrown, false);
      assert.equal(p.damage.totaledPercent, 0);
    }
  });

  test('out of a tire they go through the hole, whichever way it stands', () => {
    // Upright facing down the road, upright facing back up it, and flat with the open side on top.
    for (const [turn, lean] of [[0, 0], [Math.PI, 0], [0, -Math.PI / 2]] as const) {
      start(flat, 'giant_tire', 60);
      Object.assign(flat.body.rotation, { x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) });
      flat.launch({ speed: 12, lift: 3, lean });
      const { x, y, z, w } = flat.body.shell;
      const open = { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) };
      flat.harm.explode(300, flat.body);
      let isClear = false;
      run(flat, 0.4, {}, () => {
        const { outside } = flat.vehicle.roller;
        if (!outside || isClear) return;
        const { position: at } = flat.vehicle;
        const off = { x: outside.position.x - at.x, y: outside.position.y - at.y, z: outside.position.z - at.z };
        const along = off.x * open.x + off.y * open.y + off.z * open.z;
        isClear = along > ROLLER_CATALOG.giant_tire.width / 2;
        const across = Math.hypot(off.x - open.x * along, off.y - open.y * along, off.z - open.z * along);
        assert.ok(across < 0.3, `${turn} ${lean}: ${across} off the middle, ${along} out`);
      });
      assert.ok(isClear, `${turn} ${lean}`);
    }
  });

  test('an airbag throws whoever is out up once more', () => {
    for (const id of ALL) {
      start(hill, id, 70);
      hill.harm.explode(300, hill.body);
      run(hill, 17, {}, () => hill.vehicle.rider?.isSettled);
      const { roller, rider } = hill.vehicle;
      assert.ok(rider?.isSettled && roller.outside, id);
      const before = roller.outside.position.y;
      hill.blow({ x: 0, y: 8, z: -3 });
      let top = before;
      run(hill, 1, {}, () => { top = Math.max(top, roller.outside!.position.y); });
      assert.ok(top > before + 1.5, `${id}: ${before} to ${top}`);
      assert.equal(rider.isSettled, false);
      run(hill, 17, {}, () => rider.isSettled);
      assert.ok(rider.isSettled, `${id} never came to rest again`);
    }
  });

  test('whoever is out stops on a slope too, and stays there', () => {
    for (const id of ALL) {
      start(hill, id, 70);
      hill.harm.explode(300, hill.body);
      run(hill, 17, {}, () => hill.vehicle.rider?.isSettled);
      const { roller, rider } = hill.vehicle;
      assert.ok(rider?.isSettled && roller.outside, id);
      const at = { ...roller.outside.position };
      run(hill, 5);
      const { x, y, z } = roller.outside.position;
      assert.ok(Math.hypot(x - at.x, y - at.y, z - at.z) < 0.02, `${id} crept ${z - at.z}`);
    }
  });

  test('strength counts, and a tire shoves aside what stops a wheel', async () => {
    const p = await on({ objects: [wall(110)], width: 40, length: 300 });
    const crash = (id: RollerModelId, chassisDurability: number): number => {
      start(p, id, 90, { chassisDurability });
      run(p, 2.5);
      return p.damage.totaledPercent;
    };
    for (const id of ALL) assert.ok(crash(id, 0.6) > crash(id, 1.8) * 1.8, id);

    const crates = await on({ objects: [0, 1, 2].map((i) => ({ distance: 100 + i * 1.6, height: 0.7, halfExtents: { x: 1.5, y: 0.7, z: 0.7 }, massKg: 250 })), width: 40, length: 400 });
    const left = (id: RollerModelId): number => {
      start(crates, id, 80);
      run(crates, 2);
      return crates.vehicle.forwardSpeed;
    };
    assert.ok(left('giant_tire') > left('hamster_wheel') + 3, `${left('giant_tire')} ${left('hamster_wheel')}`);
  });
});

describe('settings', () => {
  test('weight, grip and bounce matter; suspension, ground clearance and downforce do not', () => {
    const after = (id: RollerModelId, change: Partial<RollerConfig>): string => {
      start(flat, id, 70, change);
      run(flat, 3, { throttle: 1, steer: 0.6 });
      return JSON.stringify(flat.vehicle.position);
    };
    for (const id of ALL) {
      const stock = after(id, {});
      assert.equal(after(id, { suspensionStiffness: 90, suspensionDamping: 2, rideHeight: 0.8, downforce: 400 }), stock);
      assert.notEqual(after(id, { massKg: ROLLER_CATALOG[id].massKg * 1.6 }), stock);
      const turned = (tireGrip: number): number => {
        start(flat, id, 60, { tireGrip });
        run(flat, 2, { steer: 1 });
        return flat.vehicle.position.x;
      };
      assert.ok(turned(3) > turned(0.5) * 1.5, `${id} ${turned(0.5)} ${turned(3)}`);
    }
  });

  test('nitrous is the one part from the workshop that fits', () => {
    for (const id of ALL) {
      const after = (mods: RollerConfig['mods'], nitrous: boolean): number => {
        start(flat, id, 50, { mods });
        run(flat, 2, { throttle: 1, nitrous });
        return flat.vehicle.speedKmh;
      };
      const without = after(undefined, true);
      assert.ok(after({ nitrous: 'double_shot' }, true) > without + 20, id);
      assert.equal(flat.vehicle.nitrous01 !== undefined, true);
      assert.ok(Math.abs(after({ nitrous: 'double_shot' }, false) - without) < 0.5);
    }
  });
});

test('a bottle that is hit hard enough goes off, once', async () => {
  const p = await on({ objects: [wall(110)], width: 40, length: 300 });
  for (const id of ALL) {
    start(p, id, 130, { mods: { nitrous: 'double_shot' } });
    const lost: string[] = [];
    run(p, 3, {}, () => void lost.push(...p.drainLostParts().map((part) => part.partId)));
    assert.deepEqual(lost, ['nitrous_bottle'], id);
    assert.ok(!p.vehicle.nitrous01, id);
  }
});

test('goes through sheep, who all get up again', async () => {
  const who = 'boss' as const;
  const props = Array.from({ length: 6 }, (_, id): DynamicPropSpec => {
    const across = ((id % 3) - 1) * 1.5, at = 110 + Math.floor(id / 3) * 2;
    const { shape, massKg, standHeight } = propShape({ kind: 'sheep', who, s: at, lateral: across, yaw: 0 });
    return { id, kind: 'sheep', shape: shape as DynamicPropSpec['shape'], massKg, position: { x: across, y: standHeight, z: -at }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
  });
  const p = await createRollerPhysics({ ...testTrack({ length: 800, width: 200 }), props });
  engines.push(p);
  for (const id of ALL) {
    start(p, id, 80);
    const last = new Map<number, number>();
    let slowest = Infinity;
    run(p, 14, (t) => ({ throttle: t < 3 ? 1 : 0 }), (t) => {
      if (t < 3) slowest = Math.min(slowest, p.vehicle.speedKmh);
      for (const { id: sheep, rotation: q } of p.movedProps) last.set(sheep, 1 - 2 * (q.x * q.x + q.z * q.z));
    });
    assert.ok(last.size > 0, id);
    assert.ok([...last.values()].every((up) => up > 0.9), `${id} ${[...last]}`);
    assert.ok(p.damage.totaledPercent < 15 && slowest > 20, `${id} ${p.damage.totaledPercent}% ${slowest}`);
  }
});

test('floats: the ball high, the wheel on its feet, the tire flat like a ring', async () => {
  const conditions: RoadConditions = {
    gripAt: () => 1, dragAt: () => 0, wind: { x: 0, y: 0, z: 0 },
    water: { surfaceAt: () => 2.6, currentAt: (_, out) => void Object.assign(out, { x: 0, y: 0, z: -6 }) },
  };
  const p = await on({ conditions });
  const heights: number[] = [];
  for (const id of ALL) {
    start(p, id);
    p.launch({ speed: 3, lift: 2 });
    run(p, 8);
    assert.ok(p.vehicle.isAfloat, id);
    assert.equal(p.vehicle.isUpsideDown, false, id);
    assert.ok(p.vehicle.linearVelocity.z < -3, `${id} drifts at ${p.vehicle.linearVelocity.z}`);
    heights.push(p.vehicle.position.y);
    assert.ok(id === 'giant_tire' ? p.body.tilt > 1.1 : p.body.tilt < 0.4, `${id} ${p.body.tilt}`);
  }
  assert.ok(heights[1]! > heights[0]!, String(heights));
});

test('the same drive twice ends in exactly the same place, whatever came before', async () => {
  const p = await on({ grade: 0.09, profile: bumpAt(120, 3, 0.2), objects: [{ distance: 200, height: 0.5, halfExtents: { x: 0.5, y: 0.5, z: 0.5 }, massKg: 60 }, wall(320)], segment: 0.5, length: 600, width: 60 });
  const drive = (id: RollerModelId): string => {
    start(p, id);
    run(p, 16, (t) => ({ throttle: t < 11 ? 1 : 0, steer: Math.sin(t * 1.3) * 0.25, brake: t > 12 ? 1 : 0 }));
    return JSON.stringify([p.vehicle.position, p.vehicle.roller.shell.rotation, p.vehicle.roller.counts, p.damage]);
  };
  const first = ALL.map(drive);
  // However often the screen is drawn.
  const end = (id: RollerModelId, frames: number): number => {
    start(p, id);
    for (let i = 0; i < 10 * frames; i++) p.step(1 / frames, { throttle: 1, brake: 0, steer: 0.1, handbrake: false });
    return p.body.position.z;
  };
  for (const id of ALL) assert.ok(Math.abs(end(id, 144) - end(id, 60)) < 1, id);
  assert.deepEqual([...ALL].reverse().map(drive).reverse(), first);
});
