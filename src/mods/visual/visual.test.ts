import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ModLoadout, CarModelId } from '../../shared/contract.ts';
import { stockConfig, VEHICLE_ORDER } from '../../shared/vehicle-catalog.ts';
import { blueprintFor } from '../../vehicles/cars/index.ts';
import type { PartData } from '../../vehicles/mesh/part-builder.ts';
import { BODY_FIT } from '../body-fit.ts';
import { modsFor } from '../catalog.ts';
import { resolveVehicle } from '../resolve.ts';
import { buildModVisuals } from './index.ts';
import type { ModVisuals } from './index.ts';
import { Skin } from './skin.ts';

const near = (actual: number | null, wanted: number, slack: number, what: string): void => {
  assert.ok(actual !== null && Math.abs(actual - wanted) <= slack, `${what}: measured ${actual?.toFixed(3)}, table says ${wanted}`);
};

function build(id: CarModelId, mods: ModLoadout): { look: ModVisuals; vehicle: ReturnType<typeof resolveVehicle> } {
  const vehicle = resolveVehicle({ ...stockConfig(id), mods });
  return { vehicle, look: buildModVisuals(vehicle, blueprintFor(id)) };
}

function bounds(d: PartData): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  d.position.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3]!, v);
    max[i % 3] = Math.max(max[i % 3]!, v);
  });
  return { min, max };
}

test('the fit table still matches the finished cars', () => {
  for (const id of VEHICLE_ORDER) {
    const s = new Skin(blueprintFor(id));
    const f = BODY_FIT[id];
    const [a, b] = [f.front, f.rear];
    near(s.side((a.z + b.z) / 2, f.sill.y + 0.03), f.sill.x, 0.06, `${id} sill`);
    near(s.bottom(f.sill.x - 0.06, (a.z + b.z) / 2), f.sill.y, 0.05, `${id} sill height`);
    near(s.front(0, f.nose.y + 0.03), f.nose.z, 0.12, `${id} nose`);
    near(s.rear(0, f.tail.y + 0.03), f.tail.z, 0.14, `${id} tail`);
    near(s.top(0, f.lip.z - 0.02), f.lip.y, 0.03, `${id} lip`);
    near(s.top(f.wing.x, f.wing.z), f.wing.y, 0.03, `${id} wing foot`);
    // The truck's roll hoop passes right over its bottle shelf.
    near(s.top(f.bottle.x, f.bottle.z - (id === 'baja_hauler' ? 0.1 : 0)), f.bottle.y, 0.03, `${id} bottle`);
    near(s.top(0, f.roof.z), f.roof.y, 0.04, `${id} roof`);
    // Beside the bodywork on these two, with nothing underneath.
    if (id !== 'micro_van' && id !== 'semi') near(s.top(f.stack.x, f.stack.z), f.stack.y, 0.03, `${id} stack`);
    // Big Dolores breathes out through her stacks, which go when another exhaust comes.
    if (id !== 'semi') blueprintFor(id).exhausts.forEach((p) => {
      assert.ok(f.pipes.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.05), `${id} tailpipe`);
    });
  }
});

test('every mod on every car has clean meshes that fill their part boxes', () => {
  const SLACK = 0.035;
  for (const id of VEHICLE_ORDER) {
    for (const slot of ['tires', 'suspension', 'aero', 'body', 'exhaust', 'nitrous'] as const) {
      for (const mod of modsFor(slot)) {
        const { look, vehicle } = build(id, { [slot]: mod.id });
        assert.deepEqual([...look.parts.keys()].sort(), vehicle.parts.map((p) => p.id).sort(), `${id} ${mod.id}: part list`);
        const all: [string, PartData][] = [...look.parts, ...(['wheel', 'strut', 'frame'] as const).flatMap((k): [string, PartData][] => (look[k] ? [[k, look[k]]] : []))];
        for (const [name, d] of all) {
          const where = `${id} ${name}`;
          assert.ok(d.index.length > 0 && d.position.every(Number.isFinite) && d.normal.every(Number.isFinite), `${where}: broken numbers`);
          assert.ok(d.index.every((i) => i < d.position.length / 3), `${where}: index out of range`);
          for (let i = 0; i < d.normal.length; i += 3) {
            assert.ok(Math.abs(Math.hypot(d.normal[i]!, d.normal[i + 1]!, d.normal[i + 2]!) - 1) < 0.02, `${where}: normal ${i / 3}`);
          }
        }
        for (const p of vehicle.parts) {
          const { min, max } = bounds(look.parts.get(p.id)!);
          (['x', 'y', 'z'] as const).forEach((axis, i) => {
            const [lo, hi] = [p.position[axis] - p.halfExtents[axis], p.position[axis] + p.halfExtents[axis]];
            assert.ok(min[i]! > lo - SLACK && max[i]! < hi + SLACK, `${id} ${p.id} ${axis}: mesh ${min[i]!.toFixed(3)}..${max[i]!.toFixed(3)}, box ${lo.toFixed(3)}..${hi.toFixed(3)}`);
            assert.ok(max[i]! - min[i]! > (hi - lo) * 0.55, `${id} ${p.id} ${axis}: mesh is much smaller than its box`);
          });
        }
        if (look.wheel) {
          const { min, max } = bounds(look.wheel);
          assert.ok(Math.abs(max[1]! - vehicle.spec.wheelRadius) < 0.02 && Math.abs(max[0]! - min[0]! - vehicle.spec.wheelWidth) < 0.05, `${id} ${mod.id}: wheel size`);
        }
      }
    }
  }
});

test('a full loadout stays inside the drawing budget', () => {
  for (const id of VEHICLE_ORDER) {
    const bp = blueprintFor(id);
    for (const mods of [
      { tires: 'balloons', suspension: 'stilts', aero: 'picnic_table', body: 'trail_armor', exhaust: 'stacks', nitrous: 'bad_idea' },
      { tires: 'mud', suspension: 'lift', aero: 'big_wing', body: 'widebody', exhaust: 'side_pipes', nitrous: 'double_shot' },
      { tires: 'tall', suspension: 'stilts', aero: 'big_wing', body: 'trail_armor', exhaust: 'stacks', nitrous: 'double_shot' },
    ]) {
      const { look, vehicle } = build(id, mods);
      const size = (d: PartData | null): number => (d ? d.index.length / 3 : 0);
      const added = vehicle.parts.filter((p) => p.slot !== 'fixture').map((p) => look.parts.get(p.id)!);
      let extra = size(look.frame) + added.reduce((n, d) => n + size(d), 0);
      if (look.wheel) extra += (bp.wheelSet?.length ?? 4) * (size(look.wheel) - size(bp.wheel));
      if (look.strut) extra += 8 * (size(look.strut) - size(bp.strut));
      const meshes = added.length + (look.frame ? 1 : 0);
      // Ten wheels cost more than four, and nothing else about a lorry is small either.
      assert.ok(meshes <= 9 && extra <= (bp.wheelSet ? 24_000 : 12_000), `${id} ${mods.tires}: ${meshes} meshes, ${Math.round(extra)} triangles`);
    }
  }
});
