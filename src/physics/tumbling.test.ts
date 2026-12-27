import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { VehicleConfig } from '../shared/contract.ts';
import type { LaunchMotion } from './index.ts';
import { CARS, coast, drive, FRAME, kmh, on, rollDeg, run, stock, tiltDeg, turning, upright } from './test-kit.ts';
import { deriveParams } from './vehicle.ts';

const flat = await on({ length: 8000, width: 600 });
const hill = await on({ grade: 0.09, length: 4000 });

describe('tumbling', () => {
  const touchdowns: Record<string, LaunchMotion> = {
    sideways: { yaw: Math.PI / 2, roll: 0.5 },
    'side first': { yaw: Math.PI / 2, roll: -0.35 },
    'nose down': { pitch: -1 },
  };

  interface Outcome {
    rolls: number;
    /** Seconds until it stops, or is driving again. */
    settle: number;
    damage: number;
    top: number;
    /** Most mechanical energy gained over what it had in the last third of a second, J/kg. */
    gain: number;
    fastest: number;
  }

  function tumble(config: VehicleConfig, motion: LaunchMotion): Outcome {
    flat.reset(config);
    flat.launch({ speed: kmh(130), up: -5, lift: 2.5, ...motion });
    const { mass, inertia } = deriveParams(config);
    const recent: number[] = [];
    const out: Outcome = { rolls: 0, settle: 0, damage: 0, top: 0, gain: 0, fastest: 0 };
    let isOver = false, time = 0, upFor = 0;
    run(flat, 15, coast, () => {
      const { position, linearVelocity: v, angularVelocity: w, rotation, wheels } = flat.vehicle;
      time += FRAME;
      const spin = Math.hypot(w.x, w.y, w.z);
      assert.ok(Number.isFinite(spin + position.x + position.y + position.z));
      const u = upright(rotation);
      if (u < -0.3 && !isOver) out.rolls++;
      isOver = u < -0.3 || (isOver && u < 0.3);
      const { pitch, roll } = turning(flat);
      const yaw2 = Math.max(0, spin * spin - pitch * pitch - roll * roll);
      const energy =
        0.5 * (v.x ** 2 + v.y ** 2 + v.z ** 2 + (inertia.x * pitch ** 2 + inertia.y * yaw2 + inertia.z * roll ** 2) / mass) +
        9.81 * position.y;
      // The drop starts with the springs compressed, which gives a little back at once.
      if (time > 0.35) out.gain = Math.max(out.gain, energy - Math.max(...recent));
      recent.push(energy);
      if (recent.length > 20) recent.shift();
      out.fastest = Math.max(out.fastest, spin);
      out.top = Math.max(out.top, position.y);
      const isDriving = u > 0.9 && wheels.filter((wheel) => wheel.isGrounded).length >= 3 && spin < 0.6;
      upFor = isDriving ? upFor + FRAME : 0;
      if (!isDriving && spin > 0.6) out.settle = time;
      return upFor > 1.5;
    });
    out.damage = flat.damage.totaledPercent;
    return out;
  }

  const cars = ['86_coupe', 'muscle_gt', 'baja_hauler'] as const;
  const outcomes = [0, 0.4, 1].map((crashBounce) =>
    cars.flatMap((id) => Object.values(touchdowns).map((motion) => tumble(stock(id, { crashBounce }), motion))),
  );
  const mean = (list: Outcome[], key: keyof Outcome): number => list.reduce((sum, o) => sum + o[key], 0) / list.length;
  const [none, some, full] = outcomes as [Outcome[], Outcome[], Outcome[]];

  test('crashBounce sets how many times a bad touchdown at 130 km/h rolls the car', () => {
    const rolls = [none, some, full].map((list) => mean(list, 'rolls'));
    const [a, b, c] = rolls as [number, number, number];
    assert.ok(a <= 2 && b >= 1.8 && b <= 5 && c >= 4.5 && a < b && b < c, `${rolls.map((r) => r.toFixed(1))}`);
    assert.ok(mean(full, 'top') > mean(none, 'top') + 0.5);
    assert.ok(Math.max(...full.map((o) => o.top)) < 8, 'stays below the cliff tops');
  });

  test('every tumble dies out, and never gains energy', () => {
    for (const o of outcomes.flat()) {
      assert.ok(o.settle < 13, `settled after ${o.settle}`);
      assert.ok(o.gain < 3, `gained ${o.gain} J/kg`);
      assert.ok(o.fastest <= 20.5, `${o.fastest} rad/s`);
    }
    assert.ok(mean(outcomes.flat(), 'settle') < 9);
  });

  test('a long tumble at full bounce costs about what a short one costs without', () => {
    const [a, b, c] = [none, some, full].map((list) => mean(list, 'damage')) as [number, number, number];
    assert.ok(b > 20 && b < 65, `${b}`);
    assert.ok(Math.abs(a - c) < 15, `${a} ${c}`);
  });

  test('a square landing is the same whatever crashBounce is', () => {
    const land = (crashBounce: number): number[] => {
      flat.reset(stock('86_coupe', { crashBounce }));
      flat.launch({ speed: kmh(110), lift: 4 });
      const path: number[] = [];
      run(flat, 3, drive(0.3), () => {
        const { position: at, rotation: q } = flat.vehicle;
        path.push(at.x, at.y, at.z, q.x, q.w);
        return false;
      });
      return path;
    };
    const reference = land(0);
    // Not bit for bit: the wheels wear a little less at high bounce.
    for (const crashBounce of [0.4, 1]) {
      land(crashBounce).forEach((value, i) => assert.ok(Math.abs(value - reference[i]!) < 0.02, `${value} ${reference[i]}`));
    }
  });

  test('a car totaled halfway keeps rolling as a dead wreck until it stops', () => {
    flat.reset(stock('v12_wedge', { crashBounce: 1, chassisDurability: 0.5, massKg: 2500 }));
    flat.launch({ speed: kmh(180), up: -4, lift: 1.5, pitch: -0.9 });
    let turned = 0;
    run(flat, 12, drive(1, 0, 1), () => {
      const { x, y, z } = flat.vehicle.angularVelocity;
      if (flat.damage.isWrecked) turned += Math.hypot(x, y, z) * FRAME;
      return false;
    });
    assert.ok(flat.damage.isWrecked && turned > 2 * Math.PI, `${turned}`);
    assert.ok(flat.vehicle.speedKmh < 1 && flat.vehicle.rpm01 < 0.01);
  });

  test('tall and grippy trips in a hard corner; stock does not', () => {
    const worst = (config: VehicleConfig): number => {
      flat.reset(config);
      flat.launch({ speed: kmh(110) });
      let tilt = 0;
      run(flat, 4, drive(0.4, 0, 1), () => {
        tilt = Math.max(tilt, tiltDeg(flat));
        return tilt > 80;
      });
      return tilt;
    };
    for (const id of CARS) {
      assert.ok(worst(stock(id)) < 10, id);
      assert.ok(worst(stock(id, { rideHeight: 1, tireGrip: 3 })) > 80, id);
    }
  });

  test('no tune flips on the straight under full throttle and full brakes', () => {
    const extreme = { massKg: 800, rideHeight: 1, tireGrip: 3, airControl: 'off' as const };
    for (const id of CARS) {
      for (const [suspensionStiffness, suspensionDamping] of [[10, 1], [100, 1], [10, 20], [16, 1.5]] as const) {
        hill.reset(stock(id, { ...extreme, suspensionStiffness, suspensionDamping, downforce: 0 }));
        let tilt = 0;
        const watch = (): boolean => {
          tilt = Math.max(tilt, tiltDeg(hill));
          return false;
        };
        run(hill, 3.5, drive(1), watch);
        run(hill, 3, drive(0, 1), watch);
        assert.ok(tilt < 30, `${id} ${suspensionStiffness}/${suspensionDamping}: ${tilt}`);
      }
    }
  });
});

describe('air control', () => {
  const flight: LaunchMotion = { speed: kmh(105), up: 6, lift: 1.2 };
  const fly = (airControl: VehicleConfig['airControl'], motion: LaunchMotion): void => {
    flat.reset(stock('86_coupe', { airControl }));
    flat.launch({ ...flight, ...motion });
  };

  test('trick mode turns a full flip or roll in about 1.1-1.3 s, the way it is steered', () => {
    const tricks = [
      [drive(1, 0, 0, true), 'pitch', 1],
      [drive(0, 1, 0, true), 'pitch', -1],
      [drive(0, 0, 1, true), 'roll', -1],
      [drive(0, 0, -1, true), 'roll', 1],
    ] as const;
    for (const airControl of ['assist', 'manual'] as const) {
      for (const [input, axis, way] of tricks) {
        fly(airControl, { lift: 20 });
        let turned = 0;
        const time = run(flat, 3, input, () => {
          turned += turning(flat)[axis] * FRAME;
          return Math.abs(turned) >= 2 * Math.PI;
        });
        assert.equal(Math.sign(turned), way);
        assert.ok(time > 1 && time <= 1.3, `${airControl} ${axis} ${time}`);
      }
    }
  });

  test('letting go catches a trick in time to land it', () => {
    for (const input of [drive(1, 0, 0, true), drive(0, 0, 1, true)]) {
      for (const release of [0.9, 1]) {
        fly('assist', { up: 7.6 });
        run(flat, release, input);
        run(flat, 3, coast);
        assert.ok(tiltDeg(flat) < 5 && flat.damage.totaledPercent < 6, `${flat.damage.totaledPercent}`);
      }
    }
  });

  test('from the same crooked launch, assist levels, off keeps turning and manual can be steered straight', () => {
    const crooked = { rollRate: 0.9 };
    const inFlight = (steer: () => number): number => {
      run(flat, 1.15, () => drive(0, 0, steer()));
      assert.ok(flat.vehicle.isAirborne);
      return tiltDeg(flat);
    };
    fly('assist', crooked);
    assert.ok(inFlight(() => 0) < 8);
    fly('off', crooked);
    const free = inFlight(() => 0);
    assert.ok(free > 50, `${free}`);
    fly('off', crooked);
    assert.ok(Math.abs(inFlight(() => 1) - free) < 1, 'off ignores the keys');
    fly('manual', crooked);
    const drifting = inFlight(() => 0);
    assert.ok(drifting > 12, `${drifting}`);
    fly('manual', crooked);
    // The left side is dropping: steer right in taps until it is level and still.
    const steered = inFlight(() => {
      const want = (rollDeg(flat.vehicle.rotation) * Math.PI) / 90 - 0.6 * turning(flat).roll;
      return Math.abs(want) < 0.15 ? 0 : -Math.sign(want);
    });
    assert.ok(steered < 8 && steered < drifting / 2, `${steered} ${drifting}`);
  });

  test('holding steer rocks a car off its roof in every mode, unless it is wrecked', () => {
    for (const airControl of ['assist', 'manual', 'off'] as const) {
      for (const steer of [-1, 1]) {
        flat.reset(stock('86_coupe', { airControl }));
        flat.launch({ lift: 0.6, roll: Math.PI });
        run(flat, 2, coast);
        assert.ok(flat.vehicle.isUpsideDown);
        const time = run(flat, 4, drive(0, 0, steer), () => tiltDeg(flat) < 10);
        assert.ok(time < 2, `${airControl} ${time}`);
      }
    }
    flat.reset(stock('86_coupe', { chassisDurability: 0.5, massKg: 3000 }));
    flat.launch({ lift: 60 });
    run(flat, 5, coast);
    if (!flat.vehicle.isUpsideDown) flat.launch({ lift: 1, roll: Math.PI });
    run(flat, 3, coast);
    assert.ok(flat.damage.isWrecked && flat.vehicle.isUpsideDown);
    run(flat, 3, drive(0, 0, 1));
    assert.ok(flat.vehicle.isUpsideDown);
  });
});
