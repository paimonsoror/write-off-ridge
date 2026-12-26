import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createReplayState } from './replay.ts';
import { Subject } from './subject.ts';

const DT = 1 / 60;

function machine() {
  const { vehicle, rider } = createReplayState();
  vehicle.rider = rider;
  vehicle.linearVelocity.z = -30;
  return { vehicle, rider };
}

describe('who the cameras follow', () => {
  it('is the vehicle itself for cars and seated riders', () => {
    const subject = new Subject();
    const { vehicle, rider } = machine();
    assert.equal(subject.follow(DT, vehicle), vehicle);
    vehicle.rider = undefined;
    assert.equal(subject.follow(DT, vehicle), vehicle);
    assert.equal(rider.isThrown, false);
  });

  it('is the rider once thrown, facing the way they fly', () => {
    const subject = new Subject();
    const { vehicle, rider } = machine();
    const torso = rider.parts[1]!.position;
    rider.isThrown = true;
    // Sideways, at 20 m/s, while the machine stands still.
    let seen = vehicle;
    for (let i = 0; i <= 60; i++) {
      torso.x = i * DT * 20;
      torso.y = 2;
      seen = subject.follow(DT, vehicle);
    }
    assert.notEqual(seen, vehicle);
    assert.ok(Math.abs(seen.position.x - 20) < 1e-6);
    assert.ok(Math.abs(seen.linearVelocity.x - 20) < 0.1 && Math.abs(seen.linearVelocity.z) < 0.1);
    assert.ok(Math.abs(seen.speedKmh - 72) < 1);
    // Nose along +X is a quarter turn to the right.
    assert.ok(Math.abs(seen.rotation.y + Math.SQRT1_2) < 0.01 && Math.abs(seen.rotation.w - Math.SQRT1_2) < 0.01);
  });

  it('starts at the speed of the machine, without a jolt', () => {
    const subject = new Subject();
    const { vehicle, rider } = machine();
    subject.follow(DT, vehicle);
    rider.isThrown = true;
    assert.equal(subject.follow(DT, vehicle).linearVelocity.z, -30);
  });

  it('goes back to the machine for the next run', () => {
    const subject = new Subject();
    const { vehicle, rider } = machine();
    rider.isThrown = true;
    subject.follow(DT, vehicle);
    rider.isThrown = false;
    assert.equal(subject.follow(DT, vehicle), vehicle);
  });
});
