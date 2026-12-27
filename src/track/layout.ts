import type {
  ColliderSpec,
  DynamicPropSpec,
  ObstacleInfo,
  Quat,
  SurfaceKind,
  TrackFrame,
  TrackLayout,
  TrackZone,
  Vec3,
} from '../shared/contract.ts';
import { Centerline, frameRotation } from './centerline.ts';
import { bridgeColliders } from './bridge.ts';
import { BARRIER_HALF_THICKNESS, LEAD_IN_M, RAIL_LATERAL, ROAD_HALF, ROAD_WIDTH, RUN_OUT_M } from './course-plan.ts';
import type { CoursePlan, PropPlan } from './course-plan.ts';
import type { CourseSpec } from './course-spec.ts';
import { COAST } from './courses/coast.ts';
import {
  BARREL_RADIUS,
  COIN_RADIUS,
  DUCK,
  PLOUGH,
  POLE,
  POT,
  SNOWBALL_RADIUS,
  SNOWMAN,
  SNOWED_CAR,
  TRACTOR,
  barrierHull,
  bumpHull,
  hull,
  propShape,
  rampHulls,
  rampStart,
  washboardLength,
  washboardMesh,
} from './hazard-shapes.ts';
import type { PlacedShape } from './hazard-shapes.ts';
import { TOILET, TRAMPOLINE } from './models/blown-shapes.ts';
import { SHEEP } from './models/sheep-shape.ts';
import { createConditions } from '../weather/conditions.ts';
import type { WeatherConditions } from '../weather/conditions.ts';
import { clamp, createRng, hash2 } from './rng.ts';
import { FlankGrid } from './flank-grid.ts';
import { idolCollider, placeIdol } from './idols.ts';
import type { IdolPlace } from './idols.ts';
import { COLUMN_COUNT, COL_CLIFF_BASE, COL_LEDGE_EDGE, TERRAIN_START, TerrainGrid } from './terrain-grid.ts';

export const RAIL_THICKNESS = 0.3;
export const RAIL_BOTTOM = 0.12;
/** Tall enough that a truck at maximum ride height still hits it. */
export const RAIL_TOP = 1.25;

export const GANTRY_BEAM_BOTTOM = 7;
export const GANTRY_BEAM_TOP = 9;
export const GANTRY = { right: RAIL_LATERAL + 0.75, postHalf: 0.2, beamHalfDepth: 0.35 } as const;

/** The tunnel mouth behind the start. */
export const START_WALL_S = -56;

export interface RailRun {
  /** 1 on the valley side, -1 on the other edge of a bridge. */
  side: 1 | -1;
  /** Inner-face stations along the course. */
  s: readonly number[];
  /** Starts after a break, so its end bends away from the road. */
  isFlared: boolean;
}

const RAIL_FLARE_LENGTH = 11;
const RAIL_FLARE_OFFSET = 1.5;

/** Inner face of a rail. Flared ends guide a car sliding along the edge back in, instead of stopping it dead. */
export function railLateral(run: RailRun, s: number): number {
  const t = Math.min(1, (s - run.s[0]!) / RAIL_FLARE_LENGTH);
  return run.side * (RAIL_LATERAL + (run.isFlared ? RAIL_FLARE_OFFSET * (1 - t) ** 2 : 0));
}

export interface GantrySpec {
  s: number;
  zone: TrackZone;
  kind: 'start' | 'zone' | 'finish';
  /** Lateral of the cliff-side post, footed inside the rock so a car on the verge can't catch it. */
  left: number;
}

export interface PalmSpec {
  s: number;
  lateral: number;
  position: Vec3;
  height: number;
  /** Horizontal lean direction (world yaw) and amount at the crown, metres. */
  leanYaw: number;
  lean: number;
  yaw: number;
}

export interface BillboardSpec {
  s: number;
  position: Vec3;
  rotation: Quat;
  /** Index into the billboard artwork. */
  art: number;
}

export const BILLBOARD = { halfWidth: 3.6, halfHeight: 1.8, centerHeight: 4.6, postOffset: 2.4, postHalf: 0.14 } as const;

/** A natural arch from the cliff over to a leg standing outside the rail. */
export interface ArchSpec {
  s: number;
  halfDepth: number;
  seed: number;
}

/** What the view needs beyond the public layout. Built once, shared by colliders and meshes. */
export interface Course {
  spec: CourseSpec;
  plan: CoursePlan;
  line: Centerline;
  terrain: TerrainGrid;
  flank: FlankGrid;
  rails: readonly RailRun[];
  gantries: readonly GantrySpec[];
  palms: readonly PalmSpec[];
  billboards: readonly BillboardSpec[];
  arches: readonly ArchSpec[];
  idols: readonly IdolPlace[];
  /** The barrier that closes the road after the run-out. */
  endWallS: number;
}

export interface CourseLayout extends TrackLayout {
  readonly course: Course;
  readonly conditions?: WeatherConditions;
}

const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const FRICTION: Readonly<Record<SurfaceKind, number>> = {
  asphalt: 1,
  ramp: 1,
  bump: 1,
  grass: 0.55,
  rock: 0.7,
  concrete: 0.65,
  metal: 0.35,
  prop: 0.5,
};

export function createTrackLayout(seed = 1, spec: CourseSpec = COAST): CourseLayout {
  const plan = spec.plan(seed);
  const { lengthM } = plan;
  const line = new Centerline({
    startS: -80,
    endS: lengthM + RUN_OUT_M + 60,
    heading: plan.heading,
    grade: plan.grade,
    bank: plan.bank,
    steps: [...plan.gaps, ...plan.drops].sort((a, b) => a.s0 - b.s0),
  });
  const terrain = new TerrainGrid(line, plan, spec.land);
  const endWallS = terrain.roadEndS - 2;
  const course: Course = {
    spec,
    plan,
    line,
    terrain,
    flank: new FlankGrid(line, plan, terrain, spec.land),
    rails: buildRails(plan, terrain, endWallS),
    gantries: buildGantries(plan, terrain),
    palms: buildPalms(spec, plan, line, terrain),
    billboards: buildBillboards(spec, line),
    arches: spec.land.arches.map((s, i) => ({ s, halfDepth: spec.land.archHalfDepth, seed: seed * 7 + i })),
    idols: (spec.land.idols ?? []).map((idol) => placeIdol(line, terrain, idol)),
    endWallS,
  };

  const minS = -LEAD_IN_M;
  const maxS = lengthM + RUN_OUT_M;
  const zones = plan.zones;

  const frameAt = (distance: number): TrackFrame => line.frame(clamp(distance, minS, maxS));

  const locate = (p: Vec3, hint?: number): { distance: number; lateral: number; height: number } => {
    const distance = clamp(line.project(p, hint), minS, maxS);
    const f = line.frame(distance);
    const dx = p.x - f.position.x;
    const dy = p.y - f.position.y;
    const dz = p.z - f.position.z;
    return {
      distance,
      lateral: dx * f.right.x + dy * f.right.y + dz * f.right.z,
      height: dx * f.up.x + dy * f.up.y + dz * f.up.z,
    };
  };

  return {
    lengthMeters: lengthM,
    roadWidth: ROAD_WIDTH,
    spawn: { position: line.point(0, 0), rotation: frameRotation(line.frame(0)) },
    zones,
    colliders: buildColliders(course),
    ...(spec.weather && { conditions: createConditions(spec.weather, plan, line) }),
    props: buildProps(plan, line, terrain),
    obstacles: buildObstacles(plan),
    frameAt,
    locate,
    zoneAt: (distance) => zones.find((zone) => distance < zone.endM) ?? zones[zones.length - 1],
    isOutOfBounds: (p, hint) => {
      const at = locate(p, hint);
      if (at.height < -9) return true;
      const edge = terrain.ledgeEdge(at.distance);
      if (terrain.isOpen(at.distance)) return at.height < -2.2 && (Math.abs(at.lateral) > edge + 0.8 || at.height < -5);
      return (at.lateral > edge + 0.8 && at.height < -2.2) || at.lateral > edge + 30 || at.lateral < -60;
    },
    groundHeight: (p, hint) => {
      const at = locate(p, hint);
      const beyond = at.lateral - terrain.ledgeEdge(at.distance);
      const road = line.surfaceY(at.distance);
      if (terrain.isOpen(at.distance)) return Math.abs(at.lateral) < terrain.ledgeEdge(at.distance) ? road : course.flank.sea;
      if (beyond <= 0) return road;
      // The steep bank between the ledge and the open mountainside.
      const bank = road - 12.5 * Math.min(1, beyond / 5.6);
      return Math.max(course.flank.heightAt(p.x, p.z) ?? -Infinity, beyond < 5.6 ? bank : -Infinity, course.flank.sea);
    },
    course,
  };
}

// ------------------------------------------------------------------ roadside furniture

function buildRails(plan: CoursePlan, terrain: TerrainGrid, endWallS: number): RailRun[] {
  // Rails stop at breaks and hop over drops, where the ground itself steps down.
  const cuts: [number, number][] = [
    ...plan.railBreaks.map(([a, b]): [number, number] => [a, b]),
    ...plan.drops.map((d): [number, number] => [d.s0 - 0.3, d.s1 + 0.3]),
  ].sort((a, b) => a[0] - b[0]);
  const rowS = [...new Set(terrain.rows.map((row) => row.s))];
  const runs: RailRun[] = [];
  let from = START_WALL_S;
  let isFlared = false;
  for (const [cutStart, cutEnd] of [...cuts, [endWallS, endWallS] as [number, number]]) {
    const start = from;
    const bend = isFlared ? [1.5, 3, 5, 7.5, RAIL_FLARE_LENGTH].map((d) => start + d) : [];
    const inner = [...rowS, ...bend].filter((s) => s > start + 0.5 && s < cutStart - 0.5).sort((a, b) => a - b);
    runs.push({ side: 1, s: [start, ...new Set([...inner, cutStart])], isFlared });
    from = cutEnd;
    isFlared = cutEnd - cutStart > 5;
  }
  const bends = plan.railBreaksLeft ?? [];
  for (const [open, end] of terrain.openStretches) {
    let start = open;
    let isBent = false;
    const breaks = [...bends.filter(([a, b]) => a > open && b < end), ...plan.drops.filter((d) => d.s0 > open && d.s1 < end).map((d) => [d.s0 - 0.3, d.s1 + 0.3] as const), [end, end] as const];
    for (const [cutStart, cutEnd] of breaks.toSorted((a, b) => a[0] - b[0])) {
      const bend = isBent ? [1.5, 3, 5, 7.5, RAIL_FLARE_LENGTH].map((d) => start + d) : [];
      const inner = [...rowS, ...bend].filter((s) => s > start + 0.5 && s < cutStart - 0.5).sort((a, b) => a - b);
      runs.push({ side: -1, s: [start, ...new Set([...inner, cutStart])], isFlared: isBent });
      start = cutEnd;
      isBent = cutEnd - cutStart > 5;
    }
  }
  return runs;
}

function buildGantries(plan: CoursePlan, terrain: TerrainGrid): GantrySpec[] {
  return plan.zones.map((zone, i) => {
    const s = i === 0 ? 12 : zone.startM;
    return { s, zone, kind: i === 0 ? 'start' : zone.id === 'run_out' ? 'finish' : 'zone', left: terrain.isOpen(s) ? -GANTRY.right : terrain.cliffFoot(s) - 0.35 };
  });
}

/** Opening and outside of an arch as [lateral, height], from the cliff side round to the valley side. */
const ARCH_INNER = [[-10.9, -3], [-10.9, 7], [-8.8, 10.4], [-4.5, 12.6], [0.6, 13.2], [5.6, 12.4], [9.6, 10], [11.6, 6.6], [11.9, -8]] as const;
const ARCH_OUTER = [[-19, -3], [-19, 10], [-15, 16.5], [-7.5, 18.4], [0.8, 18], [8.6, 17], [14.4, 13.6], [17.4, 8], [18.6, -8]] as const;

export interface ArchFace {
  inner: Vec3[];
  outer: Vec3[];
}

/** World-space corner rings of an arch, shared by its hulls and its mesh. */
export function archRing(line: Centerline, arch: ArchSpec): { front: ArchFace; back: ArchFace } {
  const f = line.frame(arch.s);
  const flat = Math.hypot(f.tangent.x, f.tangent.z);
  const forward = { x: f.tangent.x / flat, z: f.tangent.z / flat };
  const face = (along: number, key: number): ArchFace => {
    const place = (points: readonly (readonly [number, number])[], rough: number, ring: number): Vec3[] =>
      points.map(([lateral, height], i) => {
        const jitter = (k: number): number => (hash2(i + ring * 20, k + key * 5, arch.seed) - 0.5) * rough;
        const a = along + jitter(1);
        const l = lateral + jitter(2) * 0.6;
        return {
          x: f.position.x - forward.z * l + forward.x * a,
          y: f.position.y + height + jitter(3) * 0.6,
          z: f.position.z + forward.x * l + forward.z * a,
        };
      });
    return { inner: place(ARCH_INNER, 0.8, 0), outer: place(ARCH_OUTER, 2.4, 1) };
  };
  return { front: face(-arch.halfDepth, 0), back: face(arch.halfDepth, 1) };
}

function nearFurniture(spec: CourseSpec, plan: CoursePlan, s: number, margin: number): boolean {
  return (
    plan.zones.some((zone) => Math.abs(s - zone.startM) < margin) ||
    spec.land.arches.some((arch) => Math.abs(s - arch) < spec.land.archHalfDepth + 4.5) ||
    plan.gaps.some((gap) => s > gap.s0 - margin - 6 && s < gap.s1 + margin + 6)
  );
}

function buildBillboards(spec: CourseSpec, line: Centerline): BillboardSpec[] {
  return spec.signs.billboards.map(({ s }, art) => {
    const position = line.point(s, RAIL_LATERAL + 5.2);
    // Turned a little toward the road so it reads from the driver's seat.
    return { s, position, rotation: frameRotation(line.frame(s), -0.3), art };
  });
}

function buildPalms(spec: CourseSpec, plan: CoursePlan, line: Centerline, terrain: TerrainGrid): PalmSpec[] {
  const rng = createRng(plan.seed + 500);
  const palms: PalmSpec[] = [];
  const boards = buildBillboards(spec, line);
  let s = -40;
  while (s < plan.lengthM + RUN_OUT_M + 24) {
    const cluster = rng.pick([1, 1, 2, 2, 3]);
    for (let i = 0; i < cluster; i++) {
      const at = s + rng.range(-3.5, 3.5);
      if (nearFurniture(spec, plan, at, 7) || boards.some((b) => at > b.s - 26 && at < b.s + 4)) continue;
      const edge = terrain.ledgeEdge(at);
      if (edge - RAIL_LATERAL < 3) continue;
      const lateral = rng.range(RAIL_LATERAL + 1.8, edge - 0.5);
      if (palms.some((p) => Math.abs(p.s - at) < 2.4 && Math.abs(p.lateral - lateral) < 1.6)) continue;
      const heading = line.heading(at);
      // Lean out over the drop, with some scatter. Yaw 0 leans toward +X.
      const leanYaw = -heading + rng.range(-0.9, 0.9);
      palms.push({
        s: at,
        lateral,
        position: line.point(at, lateral, -0.15),
        height: rng.range(6.5, 10.5),
        leanYaw,
        lean: rng.range(0.6, 3.2),
        yaw: rng.range(0, Math.PI * 2),
      });
    }
    s += rng.range(16, 46);
  }
  const { trees = 1 } = spec.plants;
  return trees < 1 ? palms.filter((_, i) => hash2(i, 63, plan.seed) < trees) : palms;
}

// ------------------------------------------------------------------ colliders

function buildColliders(course: Course): ColliderSpec[] {
  const { plan, line } = course;
  const colliders: ColliderSpec[] = [];
  const add = (
    shape: ColliderSpec['shape'],
    position: Vec3,
    surface: SurfaceKind,
    rotation: Quat = IDENTITY,
  ): void => {
    colliders.push({ shape, position, rotation, surface, friction: FRICTION[surface], restitution: surface === 'metal' ? 0.1 : 0 });
  };
  const place = (placed: PlacedShape, surface: SurfaceKind): void => add(placed.shape, placed.position, surface);

  addTerrain(course.terrain, add);
  const valley = course.flank.valleyShape();
  add(valley.shape, valley.position, 'rock');
  for (const run of course.rails) {
    add(railMesh(line, run), line.point(run.s[0], run.side * RAIL_LATERAL), 'metal');
    // Solid end facing the traffic. Set back a centimetre so nothing sliding along the rail finds it.
    add(
      { type: 'box', halfExtents: { x: RAIL_THICKNESS / 2 - 0.01, y: (RAIL_TOP - RAIL_BOTTOM) / 2, z: 0.08 } },
      line.point(run.s[0] + 0.08, railLateral(run, run.s[0]) + run.side * (RAIL_THICKNESS / 2 + 0.01), (RAIL_TOP + RAIL_BOTTOM) / 2),
      'metal',
      frameRotation(line.frame(run.s[0])),
    );
  }

  for (const ramp of plan.ramps) for (const slab of rampHulls(line, ramp)) place(slab, 'ramp');
  for (const bump of plan.bumps) place(bumpHull(line, bump), 'bump');
  for (const board of plan.washboards) place(washboardMesh(line, board), 'bump');
  for (const barrier of plan.barriers) place(barrierHull(line, barrier), 'concrete');

  for (const { kind, s, lateral } of plan.parked) {
    if (kind === 'car') {
      const { halfWidth, halfHeight, halfLength } = SNOWED_CAR;
      add({ type: 'box', halfExtents: { x: halfWidth, y: halfHeight, z: halfLength } }, line.point(s, lateral, halfHeight), 'metal', frameRotation(line.frame(s)));
      continue;
    }
    if (kind === 'tractor') {
      const { halfWidth, halfHeight, halfLength } = TRACTOR;
      add({ type: 'box', halfExtents: { x: halfWidth, y: halfHeight - 0.1, z: halfLength } }, line.point(s, lateral, halfHeight + 0.1), 'metal', frameRotation(line.frame(s)));
      continue;
    }
    const rotation = uprightRotation(line.frame(s));
    const at = (ahead: number, height: number): Vec3 => ({ ...line.point(s + ahead, lateral), y: line.point(s + ahead, lateral).y + height });
    const { halfWidth, halfHeight, halfLength, blade, bladeHalfWidth } = PLOUGH;
    add({ type: 'box', halfExtents: { x: halfWidth, y: halfHeight, z: halfLength } }, at(0, halfHeight), 'metal', rotation);
    add({ type: 'box', halfExtents: { x: bladeHalfWidth, y: 0.6, z: blade / 2 } }, at(halfLength + blade / 2, 0.6), 'metal', rotation);
  }

  for (const pillar of plan.pillars) {
    const base = line.point(pillar.s, pillar.lateral);
    const halfHeight = pillar.height / 2;
    const position = { x: base.x, y: base.y + halfHeight - PILLAR_SINK, z: base.z };
    if (pillar.round) add({ type: 'cylinder', halfHeight, radius: pillar.size }, position, 'concrete');
    else {
      add(
        { type: 'box', halfExtents: { x: pillar.size, y: halfHeight, z: pillar.size } },
        position,
        'concrete',
        pillarRotation(line, pillar.s),
      );
    }
  }

  for (const gantry of course.gantries) {
    const f = line.frame(gantry.s);
    const rotation = uprightRotation(f);
    const halfHeight = (GANTRY_BEAM_TOP + 0.6) / 2;
    for (const lateral of [gantry.left, GANTRY.right]) {
      const p = line.point(gantry.s, lateral);
      add(
        { type: 'box', halfExtents: { x: GANTRY.postHalf, y: halfHeight, z: GANTRY.postHalf } },
        { x: p.x, y: p.y + halfHeight - 0.6, z: p.z },
        'metal',
        rotation,
      );
    }
    const middle = line.point(gantry.s, (gantry.left + GANTRY.right) / 2);
    add(
      {
        type: 'box',
        halfExtents: {
          x: (GANTRY.right - gantry.left) / 2 + 0.4,
          y: (GANTRY_BEAM_TOP - GANTRY_BEAM_BOTTOM) / 2,
          z: GANTRY.beamHalfDepth,
        },
      },
      { x: middle.x, y: middle.y + (GANTRY_BEAM_TOP + GANTRY_BEAM_BOTTOM) / 2, z: middle.z },
      'metal',
      rotation,
    );
  }

  for (const palm of course.palms) {
    add({ type: 'cylinder', halfHeight: 1.6, radius: 0.24 }, { ...palm.position, y: palm.position.y + 1.6 }, 'prop');
  }

  for (const board of course.billboards) {
    const { halfWidth, halfHeight, centerHeight } = BILLBOARD;
    add(
      { type: 'box', halfExtents: { x: halfWidth, y: halfHeight, z: 0.15 } },
      { ...board.position, y: board.position.y + centerHeight },
      'metal',
      uprightOf(board.rotation),
    );
  }

  for (const arch of course.arches) {
    const { front, back } = archRing(line, arch);
    for (let i = 1; i < front.inner.length; i++) {
      const points: Vec3[] = [];
      for (const face of [front, back]) points.push(face.inner[i - 1], face.inner[i], face.outer[i - 1], face.outer[i]);
      place(hull(points), 'rock');
    }
  }

  for (const idol of course.idols) {
    const { shape, position, rotation } = idolCollider(idol);
    add(shape, position, 'rock', rotation);
  }

  if (course.spec.land.bridge) colliders.push(...bridgeColliders(line, course.spec.land.bridge));

  addEndWalls(line, course.endWallS, add);
  return colliders;
}

export const PILLAR_SINK = 0.4;

/** Square columns stand upright but line up with the road. */
export function pillarRotation(line: Centerline, s: number): Quat {
  return uprightRotation(line.frame(s));
}

/** World-vertical rotation facing down the course. */
export function uprightRotation(f: TrackFrame): Quat {
  const yaw = -Math.atan2(f.tangent.x, -f.tangent.z);
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** Keep only the yaw of a rotation that is close to upright. */
export function uprightOf(q: Quat): Quat {
  const l = Math.hypot(q.y, q.w);
  return { x: 0, y: q.y / l, z: 0, w: q.w / l };
}

type AddCollider = (shape: ColliderSpec['shape'], position: Vec3, surface: SurfaceKind, rotation?: Quat) => void;

export const START_WALL = { halfWidth: 26, halfHeight: 11, halfDepth: 1.5 } as const;
export const END_WALL = { halfHeight: 0.75, halfDepth: 0.45 } as const;

function addEndWalls(line: Centerline, endWallS: number, add: AddCollider): void {
  const start = line.frame(START_WALL_S);
  const back = line.point(START_WALL_S - START_WALL.halfDepth, 0);
  add(
    { type: 'box', halfExtents: { x: START_WALL.halfWidth, y: START_WALL.halfHeight, z: START_WALL.halfDepth } },
    { ...back, y: back.y + START_WALL.halfHeight - 1 },
    'rock',
    uprightRotation(start),
  );
  const end = line.frame(endWallS);
  const p = line.point(endWallS, (RAIL_LATERAL - ROAD_HALF - 2) / 2);
  add(
    {
      type: 'box',
      halfExtents: { x: (RAIL_LATERAL + ROAD_HALF + 2) / 2, y: END_WALL.halfHeight, z: END_WALL.halfDepth },
    },
    { ...p, y: p.y + END_WALL.halfHeight - 0.2 },
    'concrete',
    uprightRotation(end),
  );
}

/**
 * One mesh per surface for the whole course. Splitting it along the road would leave open edges
 * that a sliding chassis catches on; where two surfaces do meet, each gets a skirt that dives
 * under its neighbour, so there is no exposed edge there either.
 */
function addTerrain(terrain: TerrainGrid, add: AddCollider): void {
  const { rows, positions } = terrain;
  for (const surface of ['asphalt', 'grass', 'rock', 'concrete'] as const) {
    const mesh = new TrimeshBuilder(positions);
    const has = (row: number, column: number): boolean =>
      row >= 0 && row < rows.length - 1 && column >= 0 && column < COLUMN_COUNT - 1 && terrain.cell(row, column)?.surface === surface;
    const isFlat = surface === 'asphalt' || surface === 'grass';
    for (let row = 0; row < rows.length - 1; row++) {
      for (let column = 0; column < COLUMN_COUNT - 1; column++) {
        if (!has(row, column)) continue;
        const a = terrain.vertex(row, column);
        const b = a + 1;
        const c = b + COLUMN_COUNT;
        const d = a + COLUMN_COUNT;
        mesh.quad(a, b, c, d);
        if (!isFlat) continue;
        if (!has(row, column - 1) && column > COL_CLIFF_BASE) mesh.skirt(d, a, c, b, 0.8, 0.14);
        if (!has(row, column + 1) && column < COL_LEDGE_EDGE - 1) mesh.skirt(b, c, a, d, 0.8, 0.14);
        // Steeper than a pit's exit slope, so it stays buried there too.
        if (!has(row - 1, column) && row > 0) mesh.skirt(a, b, d, c, 0.5, 0.42);
      }
    }
    const built = mesh.build();
    if (built) add(built.shape, built.position, surface);
  }
}

/** Collects quads from a shared vertex lattice, dropping zero-area halves and unused vertices. */
class TrimeshBuilder {
  private readonly source: Float64Array;
  private readonly remap = new Map<number, number>();
  private readonly extra: number[] = [];
  private readonly extraIds = new Map<string, number>();
  private readonly indices: number[] = [];

  constructor(source: Float64Array) {
    this.source = source;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  /** Continue the surface past edge p-q, away from the inner edge (pi beside p, qi beside q), dropping as it goes. */
  skirt(p: number, q: number, pi: number, qi: number, reach: number, drop: number): void {
    const po = this.outward(p, pi, reach, drop);
    const qo = this.outward(q, qi, reach, drop);
    this.triangle(q, p, po);
    this.triangle(q, po, qo);
  }

  private outward(p: number, inner: number, reach: number, drop: number): number {
    const key = `${p}:${inner}`;
    const known = this.extraIds.get(key);
    if (known !== undefined) return known;
    const [px, py, pz] = this.at(p);
    const [ix, iy, iz] = this.at(inner);
    const length = Math.hypot(px - ix, pz - iz);
    const k = reach / length;
    this.extra.push(px + (px - ix) * k, py + (py - iy) * k - drop, pz + (pz - iz) * k);
    const id = this.source.length / 3 + this.extra.length / 3 - 1;
    this.extraIds.set(key, id);
    return id;
  }

  private at(v: number): [number, number, number] {
    const lattice = this.source.length / 3;
    const [from, o] = v < lattice ? [this.source, v * 3] : [this.extra, (v - lattice) * 3];
    return [from[o], from[o + 1], from[o + 2]];
  }

  private triangle(a: number, b: number, c: number): void {
    if (triangleArea([...this.at(a), ...this.at(b), ...this.at(c)], 0, 1, 2) < 1e-4) return;
    for (const v of [a, b, c]) {
      let index = this.remap.get(v);
      if (index === undefined) {
        index = this.remap.size;
        this.remap.set(v, index);
      }
      this.indices.push(index);
    }
  }

  build(): { shape: ColliderSpec['shape']; position: Vec3 } | null {
    if (this.indices.length === 0) return null;
    const vertices = new Float32Array(this.remap.size * 3);
    const [first] = this.remap.keys();
    const [ox, oy, oz] = this.at(first);
    for (const [from, to] of this.remap) {
      const [x, y, z] = this.at(from);
      vertices.set([x - ox, y - oy, z - oz], to * 3);
    }
    return { shape: { type: 'trimesh', vertices, indices: new Uint32Array(this.indices) }, position: { x: ox, y: oy, z: oz } };
  }
}

export function triangleArea(p: ArrayLike<number>, a: number, b: number, c: number): number {
  const ux = p[b * 3] - p[a * 3];
  const uy = p[b * 3 + 1] - p[a * 3 + 1];
  const uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3];
  const vy = p[c * 3 + 1] - p[a * 3 + 1];
  const vz = p[c * 3 + 2] - p[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}

/**
 * Two upright ribbons: the rail's inner and outer face, reaching below ground. Deliberately not a
 * closed prism: a car sliding along one of those catches on its top and bottom triangles (16 snags
 * in 60 test slides, against none for this shape).
 */
function railMesh(line: Centerline, run: RailRun): ColliderSpec['shape'] {
  const origin = line.point(run.s[0], run.side * RAIL_LATERAL);
  const vertices: number[] = [];
  const indices: number[] = [];
  const faces = [
    { offset: 0, heights: [RAIL_TOP, -0.4] },
    { offset: RAIL_THICKNESS, heights: [-0.4, RAIL_TOP] },
  ];
  for (const { offset, heights } of faces) {
    const base = vertices.length / 3;
    run.s.forEach((s, i) => {
      for (const height of heights) {
        const p = line.point(s, railLateral(run, s) + run.side * offset, height);
        vertices.push(p.x - origin.x, p.y - origin.y, p.z - origin.z);
      }
      if (i === 0) return;
      const a = base + (i - 1) * 2;
      if (run.side > 0) indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
      else indices.push(a, a + 3, a + 2, a, a + 1, a + 3);
    });
  }
  return { type: 'trimesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

// ------------------------------------------------------------------ props and obstacle list

/** The public layout has no names for what only one course has. The view goes by the plan. */
const PUBLIC_KIND: Readonly<Record<PropPlan['kind'], DynamicPropSpec['kind']>> = {
  barrel: 'barrel', cone: 'cone', crate: 'crate', snowman: 'barrel', snowball: 'barrel', gate_pole: 'cone', duck: 'cone', coin: 'cone', pot: 'barrel', sheep: 'sheep', trampoline: 'barrel', toilet: 'crate',
};
/** Room each takes up on the road, as half a side. */
const PROP_SIZE: Readonly<Record<PropPlan['kind'], number>> = {
  barrel: BARREL_RADIUS, cone: BARREL_RADIUS, crate: 0.6, snowman: SNOWMAN[0][1], snowball: SNOWBALL_RADIUS, gate_pole: POLE.half * 2, duck: DUCK.body[1][0], coin: COIN_RADIUS, pot: POT.radius * POT.size, sheep: SHEEP.halfWidth,
  trampoline: TRAMPOLINE.radius, toilet: TOILET.halfLength,
};

function buildProps(plan: CoursePlan, line: Centerline, terrain: TerrainGrid): DynamicPropSpec[] {
  return plan.props.map((prop, id) => {
    const { shape, massKg, standHeight } = propShape(prop);
    const ledge = prop.ledge === undefined ? null : terrain.ledge(prop.s, prop.ledge);
    return {
      id,
      kind: PUBLIC_KIND[prop.kind],
      shape,
      massKg,
      position: ledge ? { ...ledge, y: ledge.y + standHeight } : line.point(prop.s, prop.lateral, standHeight + 0.004 + (prop.lift ?? 0)),
      rotation: frameRotation(line.frame(prop.s), prop.yaw),
    };
  });
}

function buildObstacles(plan: CoursePlan): ObstacleInfo[] {
  const list: ObstacleInfo[] = [];
  const add = (
    kind: ObstacleInfo['kind'],
    distance: number,
    length: number,
    lateral: number,
    halfWidth: number,
    isSolid = false,
  ): void => {
    list.push({ kind, distance, length, lateral, halfWidth, isSolid });
  };

  for (const b of plan.bumps) add('speed_bump', b.s, b.length, b.lateral, b.halfWidth);
  for (const w of plan.washboards) add('washboard', w.s, washboardLength(w), w.lateral, w.halfWidth);
  for (const r of plan.ramps) add('ramp', rampStart(r), r.lip - rampStart(r), r.lateral, r.halfWidth);
  for (const g of plan.gaps) add('gap', g.s0, g.s1 - g.s0, 0, ROAD_HALF);
  for (const d of plan.drops) add('drop', d.s0, d.s1 - d.s0, 0, ROAD_HALF);
  for (const n of plan.narrows) add('narrows', n.s, n.length, n.lateral, n.halfWidth);
  for (const p of plan.pillars) add('pillar', p.s - p.size, p.size * 2, p.lateral, p.size, true);
  for (const p of plan.props) {
    if (p.ledge !== undefined) continue;
    const size = PROP_SIZE[p.kind];
    add('prop', p.s - size, size * 2, p.lateral, size);
  }
  for (const p of plan.patches) add(p.kind, p.s - p.halfLength, p.halfLength * 2, p.lateral, p.halfWidth);
  for (const p of plan.parked) {
    if (p.kind === 'tractor') add('barrier', p.s - TRACTOR.halfLength, TRACTOR.halfLength * 2, p.lateral, TRACTOR.halfWidth, true);
    else if (p.kind === 'car') add('barrier', p.s - SNOWED_CAR.halfLength, SNOWED_CAR.halfLength * 2, p.lateral, SNOWED_CAR.halfWidth, true);
    else add('barrier', p.s - PLOUGH.halfLength, PLOUGH.halfLength * 2 + PLOUGH.blade, p.lateral, PLOUGH.bladeHalfWidth, true);
  }
  // Angled walls become a run of short slices, so their footprint in (distance, lateral) is tight.
  for (const b of plan.barriers) {
    const length = b.s1 - b.s0;
    const sweep = b.lateral1 - b.lateral0;
    const slices = Math.max(1, Math.ceil(Math.max(Math.abs(sweep) / 1.2, length / 12)));
    // Half thickness measured across the road rather than across the wall.
    const across = BARRIER_HALF_THICKNESS * Math.hypot(1, sweep / length);
    for (let i = 0; i < slices; i++) {
      const lateral = b.lateral0 + (sweep * (i + 0.5)) / slices;
      add('barrier', b.s0 + (length * i) / slices, length / slices, lateral, Math.abs(sweep) / slices / 2 + across, true);
    }
  }
  return list.sort((a, b) => a.distance - b.distance);
}

/** First distance with ground, for anything that wants to look back past the start line. */
export const COURSE_START = TERRAIN_START;
