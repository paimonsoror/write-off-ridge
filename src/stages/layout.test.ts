import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createPhysics } from '../physics/index.ts';
import { clampConfig } from '../shared/contract.ts';
import type { VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { triangleArea } from '../track/layout.ts';
import { createStageLayout } from './layout.ts';
import type { StageCourse } from './layout.ts';
import { STAGES } from './plans.ts';

const stages = STAGES.map((spec) => createStageLayout(spec.id));
const each = (check: (stage: StageCourse, id: string) => void): void => stages.forEach((s) => check(s, s.stage.id));

describe('stage list', () => {
  it('has eight distinct stages, and an unknown one is an error', () => {
    assert.equal(STAGES.length, 8);
    assert.equal(new Set(STAGES.map((s) => s.id)).size, 8);
    assert.equal(new Set(STAGES.map((s) => s.name)).size, 8);
    assert.throws(() => createStageLayout('nope'), /Unknown stage/);
  });

  it('builds the same stage every time', () => {
    for (const { stage, colliders, props } of stages) {
      const again = createStageLayout(stage.id);
      assert.deepEqual(again.colliders, colliders);
      assert.deepEqual(again.props, props);
    }
  });
});

describe('measurements', () => {
  it('every target is counted once, in order, between the lip and the landing', () => {
    each(({ stage, targetMeters, lipMeters, landingMeters, lengthMeters }, id) => {
      assert.equal(targetMeters.length, stage.count, id);
      targetMeters.forEach((far, i) => assert.ok(far > lipMeters + 2 && far <= landingMeters && far >= (targetMeters[i - 1] ?? 0), `${id} target ${i}`));
      assert.ok(lengthMeters > landingMeters + 40, id);
    });
  });

  it('locate inverts frameAt, and frames are orthonormal', () => {
    each((stage, id) => {
      for (let d = 0; d < stage.lengthMeters; d += 6.7) {
        const f = stage.frameAt(d);
        const p = { x: f.position.x + 2.5, y: f.position.y, z: f.position.z };
        const at = stage.locate(p);
        assert.ok(Math.abs(at.distance - d) < 1e-6 && Math.abs(at.lateral - 2.5) < 1e-6 && Math.abs(at.height) < 1e-6, `${id} at ${d}`);
        const { tangent: t, up: u, right: r } = f;
        assert.ok(Math.abs(t.x * u.x + t.y * u.y + t.z * u.z) < 1e-9 && Math.abs(Math.hypot(t.x, t.y, t.z) - 1) < 1e-9 && r.x === 1);
      }
    });
  });

  it('nothing on the way down or in the landing area is out of bounds, and the sea is', () => {
    each((stage, id) => {
      for (let d = 0; d < stage.landingMeters + 60; d += 5) {
        const { position } = stage.frameAt(d);
        assert.equal(stage.isOutOfBounds({ ...position, y: position.y + 0.6 }), false, `${id} at ${d}`);
      }
      const end = stage.plan.ground.end;
      assert.equal(stage.isOutOfBounds({ x: 0, y: stage.plan.seaLevel - 1, z: -end.s - 20 }), true, id);
      assert.equal(stage.isOutOfBounds({ x: 0, y: end.y + 30, z: -end.s - 20 }), false, id);
    });
  });
});

describe('the in-run', () => {
  it('drops well below the start, then bends smoothly up to its lip', () => {
    each(({ plan, lipMeters }, id) => {
      const { points } = plan.inRun.line;
      const steepest = Math.min(...points.map((p) => p.slope));
      assert.ok(steepest < -0.45, `${id} is only ${steepest} steep`);
      assert.ok(points[0]!.y - Math.min(...points.map((p) => p.y)) > 25, id);
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1]!, points[i]!];
        const bend = Math.abs(Math.atan(b.slope) - Math.atan(a.slope));
        assert.ok(bend < 0.03, `${id}: kink of ${bend} at ${b.s}`);
      }
      assert.equal(points.at(-1)!.s, lipMeters);
    });
  });

  it('the ground stays clear of the underside of the deck', () => {
    each(({ plan, sheet }, id) => {
      for (let s = -8; s <= plan.lip.s; s += 0.5) {
        for (const x of [-4.4, 0, 4.4]) {
          const room = plan.inRun.line.y(s) - sheet.heightAt(s, x);
          assert.ok(room > 1.5, `${id}: ${room.toFixed(2)} m under the deck at ${s}`);
        }
      }
    });
  });

  it('launches cars at both ends of the ride-height slider without a scratch', async () => {
    const tunes: Partial<VehicleConfig>[] = [{}, { rideHeight: 0.1, suspensionStiffness: 90, downforce: 500 }, { rideHeight: 0.9, suspensionStiffness: 25, downforce: 0 }];
    for (const id of ['twenty_containers', 'claims_backlog']) {
      const stage = createStageLayout(id);
      const physics = await createPhysics(stage);
      const { tangent } = stage.frameAt(stage.lipMeters - 1);
      for (const car of ['hyper_halo', 'micro_van'] as VehicleModelId[]) {
        for (const tune of tunes) {
          physics.reset(clampConfig({ ...stockConfig(car), ...tune }));
          for (let i = 0; i < 1200 && -physics.vehicle.position.z < stage.lipMeters + 2; i++) {
            physics.step(1 / 60, { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -physics.vehicle.position.x * 0.2)), handbrake: false });
          }
          const { linearVelocity: v, position } = physics.vehicle;
          assert.ok(-position.z >= stage.lipMeters + 2, `${id} ${car} never got there`);
          assert.ok(physics.damage.totaledPercent < 0.5, `${id} ${car}: ${physics.damage.totaledPercent}% before leaving`);
          assert.ok(Math.abs(Math.atan2(v.y, -v.z) - Math.atan2(tangent.y, -tangent.z)) < 0.07, `${id} ${car} leaves at the wrong angle`);
        }
      }
      physics.dispose();
    }
  });
});

describe('colliders and props', () => {
  it('meshes are finite, free of slivers, crack-free and face up', () => {
    each(({ colliders }, id) => {
      for (const { shape, surface } of colliders) {
        if (shape.type !== 'trimesh') continue;
        const { vertices: v, indices } = shape;
        assert.ok(v.every(Number.isFinite), id);
        const edges = new Set<string>();
        for (let i = 0; i < indices.length; i += 3) {
          const [ia, ib, ic] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
          assert.ok(triangleArea(v, ia, ib, ic) > 5e-5, `${id} sliver`);
          for (const e of [`${ia}>${ib}`, `${ib}>${ic}`, `${ic}>${ia}`]) {
            assert.ok(!edges.has(e), `${id} ${surface}: edge used twice in the same direction`);
            edges.add(e);
          }
          // Rails stand upright.
          if (surface === 'metal') continue;
          const [a, b, c] = [ia * 3, ib * 3, ic * 3];
          const ny = (v[b + 2]! - v[a + 2]!) * (v[c]! - v[a]!) - (v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!);
          assert.ok(ny > 0, `${id} ${surface} triangle faces down`);
        }
      }
    });
  });

  it('rays from above land where frameAt and groundHeight say the ground is', async () => {
    const { default: RAPIER } = await import('@dimforge/rapier3d-compat');
    await RAPIER.init();
    for (const stage of stages) {
      const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
      for (const c of stage.colliders) {
        if (c.shape.type !== 'trimesh' || c.surface === 'metal') continue;
        world.createCollider(RAPIER.ColliderDesc.trimesh(c.shape.vertices, c.shape.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES));
      }
      world.step();
      const down = (x: number, y: number, s: number): number | null => {
        const hit = world.castRay(new RAPIER.Ray({ x, y, z: -s }, { x: 0, y: -1, z: 0 }), 200, true);
        return hit && y - hit.timeOfImpact;
      };
      const { plan } = stage;
      for (let s = -7; s < plan.ground.end.s - 1; s += 1.73) {
        if (Math.abs(s - plan.lip.s) < 0.5) continue;
        const y = stage.frameAt(s).position.y;
        for (const x of [-3.7, 0.3, 3.1]) {
          const hit = down(x, y + 2, s);
          assert.ok(hit !== null && Math.abs(hit - y) < 0.02, `${stage.stage.id}: surface at ${hit} not ${y} at ${s.toFixed(1)}, ${x}`);
          assert.ok(Math.abs(stage.groundHeight({ x, y: y + 1, z: -s }) - Math.max(y, plan.seaLevel)) < 0.02, `${stage.stage.id}: groundHeight at ${s}`);
        }
        // Out on the verges: no holes, and the same height as drawn.
        for (const x of [-plan.stripHalf - 6, plan.stripHalf + 15]) {
          const land = stage.sheet.heightAt(s, x);
          const hit = down(x, land + 1.5, s);
          assert.ok(hit !== null && Math.abs(hit - land) < 0.02, `${stage.stage.id}: verge at ${s.toFixed(1)}, ${x} is ${hit} not ${land}`);
        }
      }
      world.free();
    }
  });

  it('props are few, and stay asleep until something hits them', async () => {
    for (const stage of stages) {
      assert.ok(stage.props.length < 60, `${stage.stage.id} has ${stage.props.length}`);
      if (!stage.props.length) continue;
      const physics = await createPhysics(stage);
      physics.reset(stockConfig('86_coupe'));
      for (let i = 0; i < 90; i++) physics.step(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: true });
      assert.equal(physics.movedProps.length, 0, stage.stage.id);
      physics.dispose();
    }
  });
});
