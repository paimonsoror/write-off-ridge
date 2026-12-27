import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { VehicleState } from '../shared/contract.ts';
import { LINEUP } from '../shared/vehicle-catalog.ts';
import { createPhysics } from './index.ts';
import { FRAME, stock } from './test-kit.ts';
import type { Engine } from './test-kit.ts';
import { testTrack } from './test-tracks.ts';

const engines: Engine[] = [];
after(() => engines.forEach((p) => p.dispose()));

const metersPerSecond = ({ linearVelocity: v }: VehicleState): number => Math.hypot(v.x, v.y, v.z);

test('whatever is stopped at full speed stays where it is', async () => {
  const p: Engine = await createPhysics(testTrack({ length: 3000, width: 60 }));
  engines.push(p);
  for (const id of LINEUP) {
    p.reset(stock(id), { distanceMeters: 200, lateral: 0, speedKmh: 110 });
    for (let t = 0; t < 1; t += FRAME) p.step(FRAME, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    assert.ok(metersPerSecond(p.vehicle) > 12, `${id} was going ${metersPerSecond(p.vehicle).toFixed(1)} m/s`);
    const { x, y, z } = p.vehicle.position;
    p.halt();
    assert.ok(Math.hypot(p.vehicle.position.x - x, p.vehicle.position.y - y, p.vehicle.position.z - z) < 1, `${id} jumped`);
    for (let t = 0; t < 4; t += FRAME) p.step(FRAME, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    const { position } = p.vehicle;
    assert.ok(Math.hypot(position.x - x, position.z - z) < 4, `${id} went ${Math.hypot(position.x - x, position.z - z).toFixed(1)} m further`);
  }
});
