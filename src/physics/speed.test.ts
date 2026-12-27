import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as RAPIER from '@dimforge/rapier3d-compat';
import { drive, FRAME, on, stock } from './test-kit.ts';
import { bumpAt, rampTo, testTrack } from './test-tracks.ts';
import type { TestTrackOptions } from './test-tracks.ts';

/** Fixed steps in one timed block. */
const BLOCK = 120;
/**
 * Most a step of a plain car may cost, in steps of the yardstick below. Milliseconds won't do: the same
 * engine takes 0.17 ms alone on the machine and 1.2 ms next to a few busy programs, even counted as
 * processor time. Against the yardstick it came to 1.8-2.2 through all of that, and doing everything
 * twice to 3.7-4.1. With the machine to itself the limit is about 0.25 ms.
 */
const MOST = 2.8;

const course: TestTrackOptions = {
  grade: 0.09,
  length: 900,
  segment: 0.25,
  profile: (d) => bumpAt(60, 1.4, 0.12)(d) + rampTo(160, 10)(d),
  objects: [
    { distance: 100, lateral: 0.3, height: 0.46, halfExtents: { x: 0.3, y: 0.45, z: 0.3 }, massKg: 40 },
    { distance: 330, lateral: 4.5, height: 1.5, halfExtents: { x: 0.4, y: 2, z: 0.4 } },
  ],
};

/**
 * The least any car on this road could cost: Rapier alone, moving a box and casting twelve rays at
 * the same mesh. A busy or slow machine slows this down as much as it does the engine.
 */
async function yardstick(): Promise<() => void> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const [road] = testTrack(course).colliders;
  if (road?.shape.type !== 'trimesh') throw new Error('the road comes first');
  world.createCollider(RAPIER.ColliderDesc.trimesh(road.shape.vertices, road.shape.indices));
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1, -20).setCanSleep(false));
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 0.5, 2).setMass(1000).setFriction(0), body);
  world.timestep = 1 / 120;
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  let step = 0;
  return () => {
    const at = body.translation();
    if (step++ % 600 === 0) {
      body.setTranslation({ x: 0, y: 1, z: -20 }, true);
      body.setLinvel({ x: 0, y: 0, z: -20 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    for (let i = 0; i < 12; i++) {
      ray.origin.x = at.x + (i % 4) - 1.5; ray.origin.y = at.y; ray.origin.z = at.z + i * 0.3 - 1.5;
      world.castRayAndGetNormal(ray, 2, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
    }
    world.step();
  };
}

/** Processor time in ms: of this thread alone, and of the compiler and all the others too. */
const own = (): number => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1000; };
const everyone = (): number => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const median = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1]!;

test('a fixed step takes little more than Rapier alone would', async (t) => {
  const p = await on(course);
  const measure = await yardstick();
  let frame = 0;
  const engine = (): void => {
    for (let i = 0; i < BLOCK / 2; i++) {
      if (frame++ % 720 === 0) {
        p.reset(stock('86_coupe'));
        p.launch({ speed: 20 });
      }
      p.step(FRAME, drive(p.vehicle.speedKmh < 120 ? 1 : 0));
    }
  };
  const rapier = (): void => {
    for (let i = 0; i < BLOCK; i++) measure();
  };
  const cost = (block: () => void): number => {
    const start = own();
    block();
    return (own() - start) / BLOCK;
  };

  // Until the compiler has finished with it, this would time the compiler.
  let rounds = 0;
  for (let isWarm = false; !isWarm && rounds < 25; rounds++) {
    const [mine, all] = [own(), everyone()];
    for (let i = 0; i < 12; i++) {
      engine();
      rapier();
    }
    isWarm = rounds > 3 && everyone() - all < (own() - mine) * 1.1;
  }

  const steps: number[] = [], shares: number[] = [];
  for (let i = 0; i < 48; i++) {
    const step = cost(engine);
    steps.push(step);
    shares.push(step / cost(rapier));
  }
  const [perStep, share] = [median(steps), median(shares)];
  t.diagnostic(`${perStep.toFixed(3)} ms per 1/120 s step, ${share.toFixed(2)} times the yardstick, warm after ${rounds} rounds`);
  assert.ok(share < MOST, `${share} times what Rapier alone takes`);
});
