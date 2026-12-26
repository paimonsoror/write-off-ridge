import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stageCameraAt, stageCameras, stageShot } from './cameras.ts';
import { createStageLayout } from './layout.ts';
import { STAGES } from './plans.ts';

const RAD = Math.PI / 180;

describe('stageCameras', () => {
  for (const { id } of STAGES) {
    const stage = createStageLayout(id);
    const cameras = stageCameras(stage);

    it(`${id}: one camera or another covers every metre, from above ground`, () => {
      assert.equal(cameras[0]!.fromMeters, -Infinity);
      assert.equal(cameras[cameras.length - 1]!.toMeters, Infinity);
      cameras.slice(1).forEach((c, i) => assert.equal(c.fromMeters, cameras[i]!.toMeters));
      for (const { id: name, position } of cameras) assert.ok(position.y > stage.groundHeight({ ...position, y: 1e4 }) + 0.5, name);
      assert.equal(stageCameraAt(cameras, stage.landingMeters + 20).id, 'landing');
    });

    it(`${id}: a car flying over the targets stays in the picture`, () => {
      const camera = cameras.find((c) => c.id === 'targets')!;
      for (let s = stage.lipMeters + 12; s < stage.landingMeters - 4; s += 6) {
        const ground = stage.groundHeight({ x: 0, y: 1e4, z: -s });
        const car = { x: 0, y: Math.max(ground + 2, stage.plan.lip.y + 6), z: -s };
        const { position: p, target: t, fov } = stageShot(camera, car, ground);
        const [a, b] = [t, car].map((q) => ({ x: q.x - p.x, y: q.y - p.y, z: q.z - p.z })) as [typeof car, typeof car];
        const off = Math.acos((a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z))) / RAD;
        assert.ok(off < fov / 2, `${off.toFixed(1)} deg off with ${fov.toFixed(1)} to play with, ${s.toFixed(0)} m`);
      }
    });
  }
});
