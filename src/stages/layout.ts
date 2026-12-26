import type {
  ColliderShape, ColliderSpec, DynamicPropSpec, ObstacleInfo, Quat, StageLayout, SurfaceKind, TrackFrame, TrackZone, Vec3,
} from '../shared/contract.ts';
import { yawRotation } from '../track/centerline.ts';
import { clamp } from '../track/rng.ts';
import { GroundSheet } from './ground-sheet.ts';
import { createStagePlan } from './plans.ts';
import type { Deck, StagePlan } from './plan-types.ts';
import { LEAD_IN_M } from './profile.ts';
import { STAGE_PROPS } from './prop-shapes.ts';

/** Tall enough that a truck at full ride height still hits it. */
export const RAIL_TOP = 1.25;
export const RAIL_THICKNESS = 0.3;
/** Bales across the end of the run-out: their distance past the finish, and size. */
export const END_WALL = { after: 14, halfHeight: 0.9, halfDepth: 0.7 } as const;
export const START_WALL = { halfHeight: 0.8, halfDepth: 0.3 } as const;

/** Below the ground by this much means fallen through; beside it by this much, gone for good. */
const LOST_BELOW_M = 8;
const LOST_BESIDE_M = 70;

/** The public layout plus what the view needs to draw it. */
export interface StageCourse extends StageLayout {
  readonly plan: StagePlan;
  readonly sheet: GroundSheet;
}

const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const FRICTION: Partial<Record<SurfaceKind, number>> = { asphalt: 1, grass: 0.55, rock: 0.7, concrete: 0.65, metal: 0.35 };

/** Rotation that tips the nose to a slope (rise per metre). */
export function slopeRotation(slope: number): Quat {
  const half = Math.atan(slope) / 2;
  return { x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) };
}

/** This far below a deck still counts as on it. Under the towers there is a bit more room than that. */
const UNDER_DECK_M = 3;

/** Everything physics, scoring and the view need to know about a stage. Same id, same stage. */
export function createStageLayout(id: string): StageCourse {
  const plan = createStagePlan(id);
  const sheet = new GroundSheet(plan);
  const { inRun, lip, landingDeck, ground } = plan;
  const lastS = ground.end.s;

  const lineAt = (s: number): Deck['line'] =>
    s <= lip.s ? inRun.line : landingDeck && s >= landingDeck.line.start.s ? landingDeck.line : ground;

  const frameAt = (distance: number): TrackFrame => {
    const s = clamp(distance, -LEAD_IN_M, lastS);
    const line = lineAt(s);
    const slope = line.slope(s);
    const k = 1 / Math.hypot(1, slope);
    return {
      position: { x: 0, y: line.y(s), z: -s },
      tangent: { x: 0, y: slope * k, z: -k },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: k, z: slope * k },
    };
  };
  // The course is dead straight, so distance is simply how far along -Z a point is.
  const locate = (p: Vec3): { distance: number; lateral: number; height: number } => {
    const distance = clamp(-p.z, -LEAD_IN_M, lastS);
    const line = lineAt(distance);
    return { distance, lateral: p.x, height: (p.y - line.y(distance)) / Math.hypot(1, line.slope(distance)) };
  };
  const groundHeight = (p: Vec3): number => {
    const s = -p.z;
    const land = Math.max(plan.seaLevel, sheet.heightAt(s, p.x));
    for (const deck of [inRun, landingDeck]) {
      if (!deck || Math.abs(p.x) > deck.half + 0.6 || s < deck.line.start.s || s > deck.line.end.s) continue;
      const y = deck.line.y(s);
      // Somewhere underneath it, the ground is the ground. But a chase camera trailing a car down the
      // in-run dips below the deck behind it, and has to be told to stay on top.
      if (p.y > y - UNDER_DECK_M) return Math.max(land, y);
    }
    return land;
  };

  const zones: TrackZone[] = [
    { id: 'run_in', name: 'In-run', startM: 0, endM: lip.s },
    { id: 'launch_ramps', name: 'Flight', startM: lip.s, endM: plan.landing },
    { id: 'run_out', name: 'Landing', startM: plan.landing, endM: lastS },
  ];
  return {
    stage: plan.spec,
    lipMeters: lip.s,
    targetMeters: plan.targets,
    landingMeters: plan.landing,
    lengthMeters: plan.end,
    roadWidth: inRun.half * 2,
    spawn: { position: { x: 0, y: inRun.line.y(0), z: 0 }, rotation: slopeRotation(inRun.line.slope(0)) },
    zones,
    colliders: buildColliders(plan, sheet),
    props: buildProps(plan, sheet),
    obstacles: buildObstacles(plan),
    frameAt,
    locate,
    zoneAt: (distance) => zones.find((zone) => distance < zone.endM) ?? zones[2]!,
    isOutOfBounds: (p) => {
      const s = -p.z;
      if (Math.abs(p.x) > plan.stripHalf + LOST_BESIDE_M) return true;
      // Past the end of the land there is only sea.
      if (s > lastS) return p.y < plan.seaLevel;
      return p.y < sheet.heightAt(s, p.x) - LOST_BELOW_M || (s > lip.s && p.y < plan.seaLevel - 0.3);
    },
    groundHeight,
    plan,
    sheet,
  };
}

// ------------------------------------------------------------------ colliders

export interface Trestle {
  s: number;
  /** Underside of the deck, and the ground each leg stands on. */
  top: number;
  feet: number;
}

const TRESTLE_PITCH_M = 9;
export const TRESTLE_LEG = 0.24;

/** The scaffold that holds a deck up: a pair of legs every few metres, wherever there is room for one. */
export function trestles(deck: Deck, sheet: GroundSheet): Trestle[] {
  const { line } = deck;
  const [from, to] = [line.start.s + 1.2, line.end.s - 1.6];
  const count = Math.round((to - from) / TRESTLE_PITCH_M);
  const list: Trestle[] = [];
  for (let i = 0; i <= count; i++) {
    const s = from + ((to - from) * i) / count;
    const feet = Math.min(sheet.heightAt(s, -deck.half), sheet.heightAt(s, deck.half));
    const top = line.y(s) - 0.55;
    if (top - feet > 0.8) list.push({ s, top, feet });
  }
  return list;
}

function buildColliders(plan: StagePlan, sheet: GroundSheet): ColliderSpec[] {
  const colliders: ColliderSpec[] = [];
  const add = (shape: ColliderShape, position: Vec3, surface: SurfaceKind, rotation = IDENTITY): void => {
    colliders.push({ shape, position, rotation, surface, friction: FRICTION[surface] ?? 0.6, restitution: 0 });
  };
  const box = (x: number, y: number, z: number): ColliderShape => ({ type: 'box', halfExtents: { x, y, z } });
  const origin = { x: 0, y: 0, z: 0 };

  for (const { surface, shape } of sheet.meshes()) add(shape, origin, surface);
  for (const deck of [plan.inRun, plan.landingDeck]) {
    if (!deck) continue;
    add(deckMesh(deck), origin, 'asphalt');
    for (const side of [-1, 1]) add(railMesh(deck, side), origin, 'metal');
    if (deck.slab > 0) {
      const { s, y } = deck.line.start;
      add(box(deck.half + RAIL_THICKNESS, deck.slab / 2, 1), { x: 0, y: y - deck.slab / 2 - 0.45, z: -s - 1.05 }, 'concrete');
    }
  }
  for (const { s, top, feet } of trestles(plan.inRun, sheet)) {
    const tall = (top - feet) / 2;
    for (const side of [-1, 1]) add(box(TRESTLE_LEG, tall, TRESTLE_LEG), { x: side * plan.inRun.half, y: feet + tall, z: -s }, 'metal');
  }
  const { line, half } = plan.inRun;
  add(box(half + 0.6, START_WALL.halfHeight, START_WALL.halfDepth), { x: 0, y: line.start.y + START_WALL.halfHeight, z: LEAD_IN_M + START_WALL.halfDepth }, 'concrete');

  for (const solid of plan.solids) {
    const floor = plan.ground.y(solid.s);
    add({ type: 'box', halfExtents: { ...solid.half } }, { x: solid.lateral, y: floor + solid.lift + solid.half.y, z: -solid.s }, solid.surface);
  }
  const end = endWall(plan);
  if (end) add(box(end.half, END_WALL.halfHeight, END_WALL.halfDepth), end.position, 'prop');
  return colliders;
}

/** Where the bales stand, or null when the ground runs out first. */
export function endWall(plan: StagePlan): { position: Vec3; half: number } | null {
  const s = plan.end + END_WALL.after;
  const line = plan.landingDeck?.line ?? plan.ground;
  if (s > line.end.s - 1 || plan.ground.y(s) < plan.seaLevel) return null;
  const half = plan.landingDeck ? plan.landingDeck.half : plan.stripHalf;
  return { position: { x: 0, y: line.y(s) + END_WALL.halfHeight - 0.1, z: -s }, half };
}

/** Roadway of a deck: its top, and a rounded-over edge at either end for nothing to catch on. */
function deckMesh(deck: Deck): ColliderShape {
  const { points } = deck.line;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const rows = [
    { s: first.s - 0.06, y: first.y - 0.4 },
    ...points,
    { s: last.s + 0.06, y: last.y - 0.4 },
  ];
  const columns = Math.max(2, Math.round(deck.half / 2) * 2);
  const vertices: number[] = [];
  const indices: number[] = [];
  rows.forEach((row, i) => {
    for (let c = 0; c <= columns; c++) vertices.push(deck.half * ((2 * c) / columns - 1), row.y, -row.s);
    if (i === 0) return;
    const stride = columns + 1;
    for (let c = 0; c < columns; c++) {
      const a = (i - 1) * stride + c;
      indices.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
    }
  });
  return { type: 'trimesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** Inner and outer face of a side rail, as on the main course: upright ribbons a sliding car can't catch on. */
function railMesh(deck: Deck, side: number): ColliderShape {
  const { line, half, railFrom, railTo } = deck;
  const stations = railStations(deck);
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const [offset, isInner] of [[0, true], [RAIL_THICKNESS, false]] as const) {
    const base = vertices.length / 3;
    stations.forEach((s, i) => {
      const y = line.y(clamp(s, railFrom, railTo));
      for (const h of [RAIL_TOP, -0.4]) vertices.push(side * (half + offset), y + h, -s);
      if (i === 0) return;
      const a = base + (i - 1) * 2;
      if (isInner === side > 0) indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
      else indices.push(a, a + 3, a + 2, a, a + 1, a + 3);
    });
  }
  return { type: 'trimesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

export function railStations({ line, railFrom, railTo }: Deck): number[] {
  return [railFrom, ...line.points.map((p) => p.s).filter((s) => s > railFrom + 0.3 && s < railTo - 0.3), railTo];
}

// ------------------------------------------------------------------ props and obstacle list

function buildProps(plan: StagePlan, sheet: GroundSheet): DynamicPropSpec[] {
  return plan.props.map((prop, id) => {
    const { shape, massKg, standHeight } = STAGE_PROPS[prop.kind];
    return {
      id, kind: prop.kind, shape, massKg,
      position: { x: prop.lateral, y: sheet.heightAt(prop.s, prop.lateral) + prop.lift + standHeight + 0.004, z: -prop.s },
      rotation: yawRotation(prop.yaw),
    };
  });
}

function buildObstacles(plan: StagePlan): ObstacleInfo[] {
  const { lip, landing, inRun } = plan;
  const list: ObstacleInfo[] = [{ kind: 'gap', distance: lip.s, length: landing - lip.s, lateral: 0, halfWidth: inRun.half, isSolid: false }];
  for (const solid of plan.solids) {
    list.push({ kind: 'pillar', distance: solid.s - solid.half.z, length: solid.half.z * 2, lateral: solid.lateral, halfWidth: solid.half.x, isSolid: true });
  }
  for (const prop of plan.props) list.push({ kind: 'prop', distance: prop.s - 1, length: 2, lateral: prop.lateral, halfWidth: 1, isSolid: false });
  return list.sort((a, b) => a.distance - b.distance);
}
