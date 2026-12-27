import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ColliderSpec, ObstacleInfo, Vec3 } from '../shared/contract.ts';
import { findCleanLine } from './clean-line.ts';
import { RAIL_LATERAL, ROAD_HALF, RUN_OUT_M } from './course-plan.ts';
import type { RampPlan } from './course-plan.ts';
import { rampHeight, rampStart, rampStations } from './hazard-shapes.ts';
import { LENGTH_M } from './courses/coast.ts';
import { GANTRY_BEAM_BOTTOM, createTrackLayout, triangleArea } from './layout.ts';
import type { CourseLayout } from './layout.ts';

const SEEDS = [1, 2, 3, 7, 42, 1234];
const layouts = SEEDS.map((seed) => createTrackLayout(seed));
const main = layouts[0];
const GRAVITY = 9.81;

/** Point-mass flight off a ramp (or the bare road when `ramp` is null). Returns the landing distance. */
function fly(layout: CourseLayout, lip: number, ramp: RampPlan | null, speedKmh: number): { landing: number; clearance: number; impact: number } {
  const { line, plan } = layout.course;
  const height = ramp ? rampHeight(ramp) : 0;
  const angle = Math.atan(-line.grade(lip)) + ((ramp?.angle ?? 0) * Math.PI) / 180;
  const approach = speedKmh / 3.6;
  const v = Math.sqrt(approach * approach - 2 * GRAVITY * height);
  const gap = plan.gaps.find((g) => Math.abs(g.s0 - lip) < 1);
  let s = lip;
  let y = line.surfaceY(lip - 0.01) + height;
  const vs = v * Math.cos(angle);
  let vy = v * Math.sin(angle);
  let clearance = Infinity;
  const dt = 0.002;
  for (let i = 0; i < 10000; i++) {
    s += vs * dt;
    vy -= GRAVITY * dt;
    y += vy * dt;
    const inGap = gap !== undefined && s < gap.s1;
    if (gap && inGap && s + vs * dt >= gap.s1) clearance = y - line.surfaceY(gap.s1);
    if (!inGap && y <= line.surfaceY(s)) break;
  }
  const slope = Math.atan(line.grade(s));
  return { landing: s, clearance, impact: -(vy * Math.cos(slope) + vs * Math.sin(slope)) };
}

const rampsAt = (layout: CourseLayout, lip: number): RampPlan[] =>
  layout.course.plan.ramps.filter((r) => Math.abs(r.lip - lip) < 1);

describe('zones and frames', () => {
  it('zones are contiguous and cover the course', () => {
    const { zones, lengthMeters } = main;
    assert.equal(zones[0].startM, 0);
    for (let i = 1; i < zones.length; i++) assert.equal(zones[i].startM, zones[i - 1].endM);
    assert.equal(zones.at(-1)?.endM, lengthMeters + RUN_OUT_M);
    assert.equal(zones.at(-1)?.startM, lengthMeters);
    for (const zone of zones) {
      assert.equal(main.zoneAt(zone.startM), zone);
      assert.equal(main.zoneAt(zone.endM - 0.01), zone);
    }
    assert.equal(main.zoneAt(-20).id, 'run_in');
    assert.equal(main.zoneAt(99999).id, 'run_out');
  });

  it('locate inverts frameAt, with and without a hint, at any lateral offset and height', () => {
    for (let d = -50; d <= LENGTH_M + RUN_OUT_M; d += 7.3) {
      const f = main.frameAt(d);
      for (const [lateral, height] of [[0, 0], [-7.5, 0.6], [8, 4], [14, -6]]) {
        const p: Vec3 = {
          x: f.position.x + f.right.x * lateral + f.up.x * height,
          y: f.position.y + f.right.y * lateral + f.up.y * height,
          z: f.position.z + f.right.z * lateral + f.up.z * height,
        };
        for (const hint of [undefined, d, d - 12, d + 400, NaN]) {
          const at = main.locate(p, hint);
          const expected = Math.min(LENGTH_M + RUN_OUT_M, Math.max(-50, d));
          assert.ok(Math.abs(at.distance - expected) < (Math.abs(height) > 1 ? 0.9 : 0.5), `d=${d} got ${at.distance}`);
          assert.ok(Math.abs(at.lateral - lateral) < 0.15, `lateral ${at.lateral} vs ${lateral} at ${d}`);
          // A few centimetres of slide along the course can cross a drop's edge.
          const nearDrop = main.course.plan.drops.some((o) => Math.abs(o.s0 - d) < 2);
          if (!nearDrop) assert.ok(Math.abs(at.height - height) < 0.15, `height ${at.height} vs ${height} at ${d}`);
        }
      }
    }
  });

  it('frames are orthonormal and face down the course', () => {
    for (let d = -50; d <= LENGTH_M + RUN_OUT_M; d += 3.1) {
      const { right, up, tangent } = main.frameAt(d);
      const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
      for (const v of [right, up, tangent]) assert.ok(Math.abs(dot(v, v) - 1) < 1e-9);
      for (const [a, b] of [[right, up], [up, tangent], [right, tangent]]) assert.ok(Math.abs(dot(a, b)) < 1e-9);
      assert.ok(up.y > 0.95 && tangent.z < -0.85);
      assert.ok(Math.abs(main.course.line.heading(d)) < (25 * Math.PI) / 180);
    }
  });

  it('out-of-bounds: pits and hard landings are in play, the valley and a fall are not', () => {
    const at = (d: number, lateral: number, height: number): Vec3 => main.course.line.point(d, lateral, height);
    for (let d = 0; d < LENGTH_M; d += 40) {
      assert.equal(main.isOutOfBounds(at(d, 0, 0.5), d), false);
      assert.equal(main.isOutOfBounds(at(d, 12, 0.5), d), false);
      assert.equal(main.isOutOfBounds(at(d, 24, -8), d), true);
      assert.equal(main.isOutOfBounds(at(d, 0, -12), d), true);
    }
    for (const gap of main.course.plan.gaps) {
      const s = (gap.s0 + gap.s1) / 2;
      assert.equal(main.isOutOfBounds(at(s, 6, -gap.depth + 0.5), s), false);
      assert.equal(main.isOutOfBounds(at(s, 0, 12), s), false);
    }
  });
});

describe('road shape', () => {
  it('grades, curves and vertical transitions stay within limits', () => {
    const { line, plan } = main.course;
    const total = line.surfaceY(0) - line.surfaceY(LENGTH_M);
    assert.ok(total / LENGTH_M > 0.08 && total / LENGTH_M < 0.1, `average grade ${total / LENGTH_M}`);
    const smooth = (s: number): boolean => ![...plan.gaps, ...plan.drops].some((f) => s > f.s0 - 1.5 && s < f.s1 + 1.5);
    let steepest = 0;
    for (let s = 0; s < LENGTH_M; s += 1) {
      const grade = line.grade(s);
      steepest = Math.max(steepest, grade);
      assert.ok(grade >= 0.045 && grade <= 0.145, `grade ${grade} at ${s}`);
      assert.ok(Math.abs(line.curvature(s)) < 1 / 395, `radius ${1 / line.curvature(s)} at ${s}`);
      // 0.0016/m keeps vertical acceleration under 0.4 g even at 180 km/h.
      if (smooth(s)) assert.ok(Math.abs(line.grade(s + 1) - grade) < 0.0016, `crest at ${s}`);
    }
    assert.ok(steepest > 0.115);
  });

  it('gentle curvature wherever cars are airborne', () => {
    const { line, plan } = main.course;
    for (const gap of plan.gaps) {
      for (let s = gap.s0 - 10; s < gap.s1 + 30; s += 2) assert.ok(Math.abs(line.curvature(s)) < 1 / 520, `curve at ${s}`);
    }
  });
});

describe('hazards', () => {
  it('sit in the right zone and inside the road', () => {
    const allowed: Record<string, readonly ObstacleInfo['kind'][]> = {
      bumps: ['speed_bump', 'washboard', 'prop'],
      launch_ramps: ['ramp', 'gap', 'prop'],
      pillar_gauntlet: ['pillar', 'prop'],
      meat_grinder: ['speed_bump', 'washboard', 'ramp', 'gap', 'pillar', 'barrier', 'drop', 'narrows', 'prop'],
    };
    for (const layout of layouts) {
      for (const o of layout.obstacles) {
        const zone = layout.zoneAt(o.distance);
        assert.ok(allowed[zone.id]?.includes(o.kind), `${o.kind} at ${o.distance} in ${zone.id}`);
        assert.equal(layout.zoneAt(o.distance + o.length), zone, `${o.kind} at ${o.distance} crosses a boundary`);
        assert.ok(Math.abs(o.lateral) <= RAIL_LATERAL && o.halfWidth > 0 && o.length > 0);
      }
    }
  });

  it('every gap offers a choice of ramps', () => {
    for (const gap of main.course.plan.gaps) assert.ok(rampsAt(main, gap.s0).length >= 2);
  });

  it('a slow car clears every gap at 80 km/h on its best ramp', () => {
    for (const gap of main.course.plan.gaps) {
      const best = Math.max(...rampsAt(main, gap.s0).map((r) => fly(main, gap.s0, r, 80).landing));
      // Three metres past the edge: a whole wheelbase, so the rear axle makes it too.
      assert.ok(best > gap.s1 + 3, `gap at ${gap.s0}: lands ${best - gap.s1} m past the edge`);
    }
  });

  it('crawling into a gap without a ramp fails', () => {
    for (const gap of main.course.plan.gaps) {
      assert.ok(fly(main, gap.s0, null, 45).clearance < 0);
      const mildest = rampsAt(main, gap.s0).sort((a, b) => a.angle - b.angle)[0];
      assert.ok(fly(main, gap.s0, mildest, 45).clearance < 0, `gap at ${gap.s0} is clearable at 45 km/h`);
    }
  });

  it('a very fast car on the steep ramp overshoots badly', () => {
    for (const gap of main.course.plan.gaps) {
      const ramps = rampsAt(main, gap.s0).sort((a, b) => a.angle - b.angle);
      const steep = fly(main, gap.s0, ramps[ramps.length - 1], 240);
      const mild = fly(main, gap.s0, ramps[0], 240);
      assert.ok(steep.landing - gap.s1 > 90, `only ${steep.landing - gap.s1} m`);
      assert.ok(steep.impact > mild.impact + 3, `${steep.impact} vs ${mild.impact}`);
      assert.ok(steep.impact > 9);
    }
  });

  it('landings at a sensible speed fall on clear road', () => {
    for (const layout of layouts) {
      for (const gap of layout.course.plan.gaps) {
        for (const ramp of rampsAt(layout, gap.s0)) {
          const { landing } = fly(layout, gap.s0, ramp, 115);
          for (const o of layout.obstacles) {
            if (!o.isSolid || o.distance < gap.s1) continue;
            assert.ok(o.distance > landing + 18, `${o.kind} at ${o.distance} right after landing at ${landing}`);
          }
        }
      }
    }
  });

  it('ramp entries are flush and curves are gentle', () => {
    for (const ramp of main.course.plan.ramps) {
      const stations = rampStations(ramp);
      assert.equal(stations[0].h, 0);
      let slope = 0;
      for (let i = 1; i < stations.length; i++) {
        const next = (stations[i].h - stations[i - 1].h) / (stations[i].s - stations[i - 1].s);
        assert.ok(next - slope < 0.05 && next >= slope - 1e-9, `kink of ${next - slope} in ramp at ${ramp.lip}`);
        slope = next;
      }
      assert.ok(Math.abs(Math.atan(slope) - (ramp.angle * Math.PI) / 180) < 0.01);
    }
  });

  it('gantries clear a normal flight', () => {
    for (const gantry of main.course.gantries) {
      for (const ramp of main.course.plan.ramps) {
        const { landing } = fly(main, ramp.lip, ramp, 140);
        assert.ok(landing < gantry.s || ramp.lip > gantry.s, `ramp at ${ramp.lip} flies under gantry at ${gantry.s}`);
      }
      assert.ok(GANTRY_BEAM_BOTTOM > 6);
    }
  });
});

describe('fairness', () => {
  /** Widest clear interval across the road at a distance, from the solid obstacles alone. */
  function widestOpening(layout: CourseLayout, from: number, to: number): number {
    const blocked = layout.obstacles
      .filter((o) => o.isSolid && o.distance < to && o.distance + o.length > from)
      .map((o) => [o.lateral - o.halfWidth, o.lateral + o.halfWidth])
      .sort((a, b) => a[0] - b[0]);
    let edge = -ROAD_HALF;
    let widest = 0;
    for (const [left, right] of blocked) {
      widest = Math.max(widest, Math.min(left, ROAD_HALF) - edge);
      edge = Math.max(edge, right);
    }
    return Math.max(widest, ROAD_HALF - edge);
  }

  it('a 2 m car fits through every pillar row and narrows', () => {
    for (const layout of layouts) {
      for (const o of layout.obstacles) {
        if (!o.isSolid) continue;
        const width = widestOpening(layout, o.distance - 1, o.distance + o.length + 1);
        assert.ok(width > 2.9, `${width.toFixed(2)} m opening at ${o.distance} (seed ${layout.course.plan.seed})`);
      }
    }
  });

  it('a clean line exists at 100 km/h for a 2.1 m wide car, on every seed', () => {
    for (const layout of layouts) {
      const { line, reachedM } = findCleanLine(layout.course.plan, layout.obstacles, LENGTH_M + 60, {
        speedKmh: 100,
        carWidth: 2.3,
        carLength: 5,
      });
      assert.ok(line, `seed ${layout.course.plan.seed}: no line past ${reachedM} m`);
      assert.ok(line.maxLateralSpeed <= 5, `lateral speed ${line.maxLateralSpeed}`);
    }
  });

  it('the gauntlet cannot be driven in a straight line', () => {
    for (const layout of layouts) {
      const pillars = layout.course.plan.pillars.filter((p) => layout.zoneAt(p.s).id === 'pillar_gauntlet');
      for (let lateral = -7; lateral <= 7; lateral += 0.25) {
        const hits = pillars.filter((p) => Math.abs(p.lateral - lateral) < p.size + 0.9).length;
        assert.ok(hits >= 3, `only ${hits} pillars in the way at lateral ${lateral}, seed ${layout.course.plan.seed}`);
      }
    }
  });

  it('hazards are visible for 2.5 s at 130 km/h', () => {
    const { line, plan } = main.course;
    const sight = (130 / 3.6) * 2.5;
    // Chase camera height, looking over the road profile and over any ramp in the way.
    const roof = (s: number): number => {
      let y = line.surfaceY(s);
      for (const ramp of plan.ramps) {
        const start = rampStart(ramp);
        if (s < start || s > ramp.lip) continue;
        const h = rampHeight(ramp) * ((s - start) / (ramp.lip - start)) ** 1.6;
        y = Math.max(y, line.surfaceY(s) + h);
      }
      return y;
    };
    const heights: Partial<Record<ObstacleInfo['kind'], number>> = { pillar: 4.5, barrier: 1.1, ramp: 0.4, speed_bump: 0.1, washboard: 0.05 };
    for (const o of main.obstacles) {
      const target = heights[o.kind];
      if (target === undefined) continue;
      const from = o.distance - sight;
      const eye = line.surfaceY(from) + 2.6;
      const goalS = o.distance + o.length;
      const goal = line.surfaceY(goalS) + (o.kind === 'ramp' ? rampHeight(plan.ramps.find((r) => Math.abs(rampStart(r) - o.distance) < 0.01) as RampPlan) : target);
      for (let s = from + 1; s < o.distance - 0.5; s += 1) {
        const ray = eye + ((goal - eye) * (s - from)) / (goalS - from);
        assert.ok(ray > roof(s) - 0.02, `${o.kind} at ${o.distance.toFixed(0)} hidden by the road at ${s.toFixed(0)}`);
      }
    }
    // Gaps are announced by the ramps checked above; a drop has only its painted edge and poles.
    for (const drop of plan.drops) {
      const from = drop.s0 - sight;
      const eye = line.surfaceY(from) + 2.6;
      const goal = line.surfaceY(drop.s0 - 0.1) + 0.05;
      for (let s = from + 1; s < drop.s0 - 1; s += 1) {
        assert.ok(eye + ((goal - eye) * (s - from)) / sight > roof(s) - 0.02, `edge of the drop at ${drop.s0} hidden at ${s.toFixed(0)}`);
      }
    }
  });
});

describe('colliders and props', () => {
  const points = (c: ColliderSpec): Float32Array =>
    c.shape.type === 'hull' ? c.shape.points : c.shape.type === 'trimesh' ? c.shape.vertices : new Float32Array(0);

  it('are finite, few enough and free of degenerate triangles', () => {
    for (const layout of layouts) {
      assert.ok(layout.colliders.length < 700, `${layout.colliders.length} colliders`);
      for (const c of layout.colliders) {
        for (const n of [c.position.x, c.position.y, c.position.z, c.rotation.x, c.rotation.y, c.rotation.z, c.rotation.w]) {
          assert.ok(Number.isFinite(n));
        }
        assert.ok(points(c).every(Number.isFinite));
        if (c.shape.type !== 'trimesh') continue;
        const { vertices, indices } = c.shape;
        for (let i = 0; i < indices.length; i += 3) {
          assert.ok(indices[i] < vertices.length / 3 && indices[i + 1] < vertices.length / 3 && indices[i + 2] < vertices.length / 3);
          assert.ok(triangleArea(vertices, indices[i], indices[i + 1], indices[i + 2]) > 5e-5);
        }
      }
    }
  });

  it('the road is one crack-free, up-facing sheet between its gaps', () => {
    for (const c of main.colliders) {
      if (c.shape.type !== 'trimesh' || (c.surface !== 'asphalt' && c.surface !== 'grass')) continue;
      const { vertices: v, indices } = c.shape;
      const edges = new Set<string>();
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, d] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
        const ny = (v[b + 2] - v[a + 2]) * (v[d] - v[a]) - (v[b] - v[a]) * (v[d + 2] - v[a + 2]);
        assert.ok(ny > 0, `${c.surface} triangle faces down`);
        for (const [p, q] of [[indices[i], indices[i + 1]], [indices[i + 1], indices[i + 2]], [indices[i + 2], indices[i]]]) {
          assert.ok(!edges.has(`${p}>${q}`), 'edge used twice in the same direction');
          edges.add(`${p}>${q}`);
        }
      }
    }
  });

  it('gantries, arches, rails and roadside furniture leave the road clear', () => {
    for (const layout of layouts) {
      for (const c of layout.colliders) {
        const { distance, lateral, height } = layout.locate(c.position);
        if (c.shape.type === 'box' && c.surface === 'metal') {
          // Gantry posts and beams, billboards.
          const inRoad = Math.abs(lateral) - c.shape.halfExtents.x < ROAD_HALF;
          if (inRoad) assert.ok(height - c.shape.halfExtents.y > 6, `metal box over the road at ${distance}`);
        }
        if (c.shape.type === 'cylinder' && c.surface === 'prop') assert.ok(lateral > RAIL_LATERAL + 1);
        if (c.shape.type !== 'hull' || c.surface !== 'rock') continue;
        for (let i = 0; i < c.shape.points.length; i += 3) {
          const p = { x: c.position.x + c.shape.points[i], y: c.position.y + c.shape.points[i + 1], z: c.position.z + c.shape.points[i + 2] };
          const at = layout.locate(p, distance);
          assert.ok(at.height > 8.5 || Math.abs(at.lateral) > RAIL_LATERAL + 0.6, `arch at ${distance} intrudes at ${at.lateral}, ${at.height}`);
        }
      }
    }
  });

  it('Rapier accepts every collider and rays land on the surface frameAt describes', async () => {
    const { default: RAPIER } = await import('@dimforge/rapier3d-compat');
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    for (const c of main.colliders) {
      const { shape } = c;
      const desc =
        shape.type === 'box' ? RAPIER.ColliderDesc.cuboid(shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z)
          : shape.type === 'cylinder' ? RAPIER.ColliderDesc.cylinder(shape.halfHeight, shape.radius)
            : shape.type === 'hull' ? RAPIER.ColliderDesc.convexHull(shape.points)
              : RAPIER.ColliderDesc.trimesh(shape.vertices, shape.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
      assert.ok(desc, `Rapier rejected a ${shape.type}`);
      desc.setTranslation(c.position.x, c.position.y, c.position.z).setRotation(c.rotation);
      world.createCollider(desc);
    }
    world.step();
    const covered = (s: number, lateral: number): boolean =>
      main.obstacles.some((o) => o.kind !== 'narrows' && o.kind !== 'prop' && s > o.distance - 0.6 && s < o.distance + o.length + 0.6 && Math.abs(lateral - o.lateral) < o.halfWidth + 0.3);
    let probes = 0;
    for (let s = -48; s < LENGTH_M + RUN_OUT_M; s += 1.37) {
      for (const lateral of [-7.9, -3.7, -1.3, 0.21, 4.3, 7.9]) {
        if (covered(s, lateral)) continue;
        const from = main.course.line.point(s, lateral, 1.5);
        const hit = world.castRay(new RAPIER.Ray(from, { x: 0, y: -1, z: 0 }), 20, true);
        assert.ok(hit, `hole in the road at ${s}, ${lateral}`);
        const height = 1.5 - hit.timeOfImpact;
        assert.ok(Math.abs(height) < 0.03, `surface is ${height.toFixed(3)} m off at ${s.toFixed(1)}, ${lateral}`);
        probes++;
      }
    }
    assert.ok(probes > 12000);
    // Every gap really is a pit, and its floor is solid.
    for (const gap of main.course.plan.gaps) {
      for (const lateral of [-9, 0.3, 8.6]) {
        const from = main.course.line.point(gap.s0 + 2, lateral, 0.2);
        const hit = world.castRay(new RAPIER.Ray(from, { x: 0, y: -1, z: 0 }), 20, true);
        assert.ok(hit && Math.abs(hit.timeOfImpact - 0.2 - gap.depth) < 0.15, `pit at ${gap.s0}, ${lateral}`);
      }
    }
    world.free();
  });

  it('the valley side is solid where it is drawn, and groundHeight agrees with it', () => {
    const { flank } = main.course;
    for (let row = 6; row < flank.rows.length - 5; row += 3) {
      for (const k of [0, 2, 5]) {
        const [a, b, c] = [flank.rights[row][k], flank.rights[row][k + 1], flank.rights[row + 1][k + 1]];
        const p = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 };
        const height = flank.heightAt(p.x, p.z);
        assert.ok(height !== null && Math.abs(height - p.y) < 0.01, `row ${row}, column ${k}: ${height} vs ${p.y}`);
      }
    }
    for (let s = 100; s < LENGTH_M; s += 90) {
      const road = main.course.line.point(s, 3, 1);
      assert.ok(Math.abs(main.groundHeight(road, s) - main.course.line.surfaceY(s)) < 0.5);
      const valley = main.course.line.point(s, 45, 0);
      assert.ok(main.groundHeight(valley, s) < road.y - 10, `no drop beside the road at ${s}`);
    }
  });

  it('props stand on the road, clear of solids', () => {
    for (const layout of layouts) {
      assert.ok(layout.props.length >= 30 && layout.props.length <= 45, `${layout.props.length} props`);
      layout.props.forEach((prop, i) => {
        assert.equal(prop.id, i);
        const at = layout.locate(prop.position);
        assert.ok(at.height > 0.3 && at.height < 0.6);
        for (const o of layout.obstacles) {
          if (o.kind === 'prop' || o.kind === 'gap' || o.kind === 'narrows') continue;
          const inside =
            at.distance > o.distance - 0.4 && at.distance < o.distance + o.length + 0.4 &&
            Math.abs(at.lateral - o.lateral) < o.halfWidth + 0.35;
          assert.ok(!inside, `prop ${i} (${prop.kind} at ${at.distance.toFixed(1)}) overlaps a ${o.kind} at ${o.distance}`);
        }
      });
    }
  });

  it('same seed, same course; different seed, different course', () => {
    const strip = (l: CourseLayout): string =>
      JSON.stringify([l.obstacles, l.props, l.colliders.map((c) => [c.position, Array.from(points(c)).slice(0, 60)])]);
    assert.equal(strip(createTrackLayout(7)), strip(createTrackLayout(7)));
    assert.notEqual(strip(createTrackLayout(7)), strip(createTrackLayout(8)));
  });
});
