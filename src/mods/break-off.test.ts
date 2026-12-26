import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Quat, Vec3 } from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { BreakOff } from './break-off.ts';
import type { CarContact, CarMotion, CastSegment, ShellContact } from './break-off.ts';
import { resolveVehicle } from './resolve.ts';

const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const LEVEL: Quat = { x: 0, y: 0, z: 0, w: 1 };
const STEP = 1 / 120;
const CLEAR: CarContact = { isRoadClear: true, isShellTouching: false, travel: 0 };
const CLOSE: CarContact = { isRoadClear: false, isShellTouching: false, travel: 0 };
const ROUGH: CarContact = { isRoadClear: false, isShellTouching: true, travel: 0 };

const car = resolveVehicle({ ...stockConfig('86_coupe'), mods: { body: 'street_kit', aero: 'big_wing' } });
const groundY = -(car.spec.halfExtents.y + car.config.rideHeight);
const index = (id: string): number => car.parts.findIndex((p) => p.id === id);

/** Solid box from z0 to z1 (any x) up to `top`, on a flat road at y = 0. */
function world(z0: number, z1: number, top: number): CastSegment {
  return (a, b, n) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    let best = Infinity;
    const hit = (t: number, normal: Vec3): void => {
      if (t < 0 || t > 1 || t * length >= best) return;
      best = t * length;
      Object.assign(n, normal);
    };
    if (a.y >= 0 && b.y < 0) hit(a.y / (a.y - b.y), v3(0, 1, 0));
    const at = (t: number): Vec3 => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    if (a.z >= z1 && b.z < z1) {
      const t = (a.z - z1) / (a.z - b.z);
      if (at(t).y < top) hit(t, v3(0, 0, 1));
    }
    if (a.y >= top && b.y < top) {
      const t = (a.y - top) / (a.y - b.y);
      const { z } = at(t);
      if (z > z0 && z < z1) hit(t, v3(0, 1, 0));
    }
    return best === Infinity ? -1 : best;
  };
}

function motion(position: Vec3, velocity: Vec3, rotation = LEVEL, spin = v3(0, 0, 0)): CarMotion {
  const prevPosition = v3(position.x - velocity.x * STEP, position.y - velocity.y * STEP, position.z - velocity.z * STEP);
  return { prevPosition, prevRotation: rotation, position, rotation, com: position, velocity, spin };
}

/** Drive forward past z = 0 at a fixed height and list what came off. */
function driveOver(speed: number, bump: number, contact = ROUGH): string[] {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  const cast = world(-1, 0, bump);
  const lost: string[] = [];
  for (let z = 4; z > -4; z -= speed * STEP) {
    for (const s of parts.update(motion(v3(0, -groundY, z), v3(0, 0, -speed)), contact, [], 0, cast)) if (s.isLost) lost.push(car.parts[s.index]!.id);
  }
  return lost;
}

test('a kerb taller than the splitter takes it off at any speed, without tunnelling', () => {
  for (const speed of [8, 30, 90]) {
    for (const contact of [ROUGH, CLOSE]) assert.equal(driveOver(speed, 0.2, contact)[0], 'front_splitter', `${speed} m/s`);
  }
});

test('a low bump passes under everything', () => {
  for (const contact of [ROUGH, CLOSE]) assert.deepEqual(driveOver(40, 0.16, contact), []);
});

/** Press the car into the road so its splitter meets it at `speed`, for this many steps in a row. */
function scrape(parts: BreakOff, speed: number, steps: number): boolean {
  const splitter = index('front_splitter');
  const { probes } = car.parts[splitter]!;
  const y = -Math.min(...probes.map((p) => p.y)) - 0.002;
  let isLost = false;
  for (let i = 0; i < steps; i++) {
    isLost ||= parts.update(motion(v3(0, y, 0), v3(0, -speed, 0)), ROUGH, [], 0, world(0, 0, 0)).some((s) => s.index === splitter && s.isLost);
  }
  return isLost;
}

test('a bumper lip bends over a kiss of the road, but not over a long scrape or a hard slam', () => {
  const fresh = (): BreakOff => {
    const parts = new BreakOff();
    parts.reset(car.parts, groundY);
    return parts;
  };
  const { breakSpeed, isFlexible } = car.parts[index('front_splitter')]!;
  assert.ok(isFlexible);
  assert.equal(scrape(fresh(), breakSpeed * 3, 10), false);
  assert.equal(scrape(fresh(), breakSpeed * 3, 20), true);
  assert.equal(scrape(fresh(), breakSpeed * 6, 1), true);

  // Time off the ground lets it spring back.
  const parts = fresh();
  for (let i = 0; i < 6; i++) {
    assert.equal(scrape(parts, breakSpeed * 3, 8), false, `kiss ${i}`);
    for (let k = 0; k < 40; k++) parts.update(motion(v3(0, 5, 0), v3(0, 0, 0)), CLEAR, [], 0, () => -1);
  }
});

test('clear road is swept now and then without skipping any of the path', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  const swept: [number, number][] = [];
  const first = car.parts[index('front_splitter')]!.probes[0]!;
  const cast: CastSegment = (a, b) => {
    if (Math.abs(a.x - first.x) < 1e-6 && Math.abs(a.y - (first.y - groundY)) < 1e-6) swept.push([a.z, b.z]);
    return -1;
  };
  const low: CarContact = { isRoadClear: true, isShellTouching: false, travel: 0.12 };
  const at = (i: number): CarMotion => motion(v3(0, -groundY, -i * 40 * STEP), v3(0, 0, -40));
  for (let i = 0; i < 9; i++) parts.update(at(i), low, [], 0, cast);
  // Road that stops being clear mid-pair must not lose the step that was held back.
  for (let i = 9; i < 12; i++) parts.update(at(i), ROUGH, [], 0, cast);
  // ...nor suspension that springs back.
  parts.update(at(12), low, [], 0, cast);
  parts.update(at(13), low, [], 0, cast);
  parts.update(at(14), CLEAR, [], 0, cast);
  assert.ok(swept.length < 10, `${swept.length} sweeps`);
  for (let i = 1; i < swept.length; i++) assert.ok(swept[i]![0] >= swept[i - 1]![1] - 1e-6, `gap before sweep ${i}`);
  assert.ok(swept.at(-1)![1] <= first.z - 13 * 40 * STEP + 1e-6, 'the last step held back was never swept');
});

test('clear road costs no rays while the suspension is quiet', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  let rays = 0;
  const cast: CastSegment = () => (rays++, -1);
  parts.update(motion(v3(0, -groundY, 0), v3(0, 0, -50)), CLEAR, [], 0, cast);
  assert.equal(rays, 0);
  parts.update(motion(v3(0, -groundY, 0), v3(0, 0, -50)), { isRoadClear: true, isShellTouching: false, travel: 0.12 }, [], 0, cast);
  assert.ok(rays > 0 && rays <= 15, `${rays} rays under compression`);
});

test('hard landings drop the low parts and leave the wing', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  const lost: string[] = [];
  const step = (y: number, vy: number): void => {
    for (const s of parts.update(motion(v3(0, y, 0), v3(0, vy, -20)), ROUGH, [], 0, world(0, 0, 0))) if (s.isLost) lost.push(car.parts[s.index]!.id);
  };
  let y = -groundY + 0.4;
  for (; y > -groundY - 0.26; y -= 6 * STEP) step(y, -6);
  // Then held down for a moment, as a car is before its springs push it back up.
  for (let i = 0; i < 16; i++) step(y, 0);
  assert.ok(lost.includes('front_splitter') && lost.includes('side_skirt_r') && lost.includes('side_skirt_l'), lost.join());
  assert.ok(parts.isAttached(index('track_wing')));
});

test('a rollover takes the wing', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  const upsideDown: Quat = { x: 0, y: 0, z: 1, w: 0 };
  let strike = null;
  for (let y = 1.2; y > 0.4 && !strike; y -= 7 * STEP) {
    strike = parts.update(motion(v3(0, y, 0), v3(0, -7, -15), upsideDown), ROUGH, [], 0, world(0, 0, 0)).find((s) => s.isLost) ?? null;
  }
  assert.equal(strike && car.parts[strike.index]!.id, 'track_wing');
  assert.ok(strike!.velocity.y > -7 && Number.isFinite(strike!.velocity.x) && Math.abs(strike!.worldPoint.y) < 0.02);
});

test('spin counts: a wing tip whipped into the ground breaks even when the car barely falls', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  const onSide: Quat = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
  const wing = car.parts[index('track_wing')]!;
  const y = wing.position.x + wing.halfExtents.x - 0.005;
  const strikes = parts.update({ ...motion(v3(0, y, 0), v3(0, -1, 0), onSide), spin: v3(5, 0, 0) }, ROUGH, [], 0, world(0, 0, 0));
  assert.ok(strikes.some((s) => s.index === index('track_wing') && s.isLost));
});

test('light touches wear a part out instead of lasting forever', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  const wing = car.parts[index('track_wing')]!;
  const tap: ShellContact = { localPoint: wing.position, worldPoint: v3(0, 0, 0), dv: wing.breakSpeed * 0.8 };
  let taps = 0;
  while (parts.isAttached(index('track_wing')) && taps < 50) {
    parts.update(motion(v3(0, 5, 0), v3(0, 0, 0)), CLEAR, [tap], 1, () => -1);
    taps++;
  }
  assert.ok(taps > 2 && taps < 8, `${taps} taps`);
});

test('shell hits only count near the part, and only up to hitCount', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  const nose: ShellContact = { localPoint: v3(0, 0, -2.05), worldPoint: v3(0, 0, 0), dv: 40 };
  parts.update(motion(v3(0, 5, 0), v3(0, 0, 0)), CLEAR, [nose], 1, () => -1);
  assert.ok(parts.isAttached(index('track_wing')));
  const wing: ShellContact = { ...nose, localPoint: car.parts[index('track_wing')]!.position };
  parts.update(motion(v3(0, 5, 0), v3(0, 0, 0)), CLEAR, [nose, wing], 1, () => -1);
  assert.ok(parts.isAttached(index('track_wing')));
});

test('parts stay gone until reset', () => {
  const parts = new BreakOff();
  parts.reset(car.parts, groundY);
  parts.drop(0);
  assert.equal(parts.lostMask, 1);
  assert.deepEqual([...parts.update(motion(v3(0, -groundY, 0.01), v3(0, 0, -30)), ROUGH, [], 0, world(-5, 5, 5))].filter((s) => s.index === 0), []);
  parts.reset(car.parts, groundY);
  assert.equal(parts.lostMask, 0);
});
