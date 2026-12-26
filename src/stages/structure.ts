import {
  CHEVRON_CELL, DISTANCE_COUNT, DISTANCE_STEP_M, HAZARD_CELL, PAINT_ARROW, PAINT_CHECKER, PAINT_HAZARD, PAINT_SOLID, SHUTTER_CELL, SPONSOR_CELLS, TITLE_CELL, WINDOWS_CELL,
  distanceCell, numberCell, paintedDistance,
} from './atlas.ts';
import type { UvRect } from './atlas.ts';
import { END_WALL, RAIL_THICKNESS, RAIL_TOP, TRESTLE_LEG, endWall, trestles } from './layout.ts';
import type { StageCourse } from './layout.ts';
import type { ModelBuilder } from './model-builder.ts';
import type { Deck, SettingId, SolidPlan, StagePlan } from './plan-types.ts';
import type { Profile } from './profile.ts';

const RED = 0xe2251f;
const WHITE = 0xfaf6ea;
const YELLOW = 0xffc91a;
const DARK = 0x2b2f36;
const STEEL: Readonly<Record<SettingId, number>> = {
  car_park: 0x3d6fb5, harbour: 0xd9542b, beach: 0xf3ead6, quarry: 0xe5a823, gorge: 0x7b8794, depot: 0xc9c4b8, caravans: 0x4f9d69, railway: 0x5a6470,
};
const LIFT = 0.035;

/** Where everything drawn from the shared sheets goes. */
export interface Canvas {
  /** Atlas-textured solids. */
  solid: ModelBuilder;
  /** Asphalt on the decks. */
  road: ModelBuilder;
  /** See-through paint on the ground. */
  paint: ModelBuilder;
}

export function buildStructure(canvas: Canvas, stage: StageCourse): void {
  const { plan } = stage;
  drawDeck(canvas, plan.inRun);
  drawTrestles(canvas.solid, stage);
  drawStart(canvas, plan);
  drawLip(canvas, plan);
  if (plan.landingDeck) {
    drawDeck(canvas, plan.landingDeck);
    drawFarSpan(canvas, plan.landingDeck);
  }
  for (const solid of plan.solids) drawSolid(canvas.solid, plan, solid, plan.solids.indexOf(solid));
  drawSigns(canvas, stage);
  drawMarkings(canvas.paint, stage);
  drawEndWall(canvas.solid, plan);
}

// ------------------------------------------------------------------ decks

function drawDeck({ road, solid }: Canvas, deck: Deck): void {
  const { line, half, railFrom, railTo } = deck;
  const { points } = line;
  const tone: [number, number, number] = [1, 1, 1];
  const u = (x: number): number => 0.5 + x / 16;
  const outer = half + RAIL_THICKNESS;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const [za, zb, va, vb] = [-a.s, -b.s, a.s / 32, b.s / 32];
    road.tri([-half, a.y, za], [half, a.y, za], [half, b.y, zb], [u(-half), va, u(half), va, u(half), vb], tone);
    road.tri([-half, a.y, za], [half, b.y, zb], [-half, b.y, zb], [u(-half), va, u(half), vb, u(-half), vb], tone);
    solid.quad([-outer, b.y - 0.55, zb], [outer, b.y - 0.55, zb], [outer, a.y - 0.55, za], [-outer, a.y - 0.55, za], { color: 0x4a4f58 });
  }
  // Edge boards in long red and white lengths, and a two-bar rail on posts above them.
  const block = 4;
  const from = Math.max(railFrom, line.start.s);
  const count = Math.max(1, Math.round((line.end.s - line.start.s) / block));
  const step = (line.end.s - line.start.s) / count;
  for (let i = 0; i < count; i++) {
    const [s0, s1] = [line.start.s + i * step, line.start.s + (i + 1) * step];
    const [y0, y1] = [line.y(s0), line.y(s1)];
    const color = i % 2 ? WHITE : RED;
    for (const side of [-1, 1]) {
      const [x, inner] = [side * outer, side * half];
      const near = [x, y0 - 0.55, -s0] as const;
      const far = [x, y1 - 0.55, -s1] as const;
      const [nearTop, farTop] = [[x, y0 + 0.16, -s0] as const, [x, y1 + 0.16, -s1] as const];
      if (side > 0) solid.quad(near, far, farTop, nearTop, { color });
      else solid.quad(far, near, nearTop, farTop, { color });
      const [nearIn, farIn] = [[inner, y0 + 0.16, -s0] as const, [inner, y1 + 0.16, -s1] as const];
      const [nearLow, farLow] = [[inner, y0, -s0] as const, [inner, y1, -s1] as const];
      if (side > 0) {
        solid.quad(nearTop, farTop, farIn, nearIn, { color });
        solid.quad(nearIn, farIn, farLow, nearLow, { color });
      } else {
        solid.quad(farTop, nearTop, nearIn, farIn, { color });
        solid.quad(farIn, nearIn, nearLow, farLow, { color });
      }
      if (s0 < from - 0.01 || s1 > railTo + step) continue;
      const middle = side * (half + RAIL_THICKNESS / 2);
      const [e0, e1] = [Math.min(s0, railTo), Math.min(s1, railTo)];
      for (const h of [0.62, RAIL_TOP - 0.09]) solid.beam([middle, line.y(e0) + h, -e0], [middle, line.y(e1) + h, -e1], 0.085, color);
      solid.beam([middle, y0 + 0.1, -s0], [middle, y0 + RAIL_TOP, -s0], 0.07, DARK);
    }
  }
}

function drawTrestles(b: ModelBuilder, stage: StageCourse): void {
  const { plan, sheet } = stage;
  const { half } = plan.inRun;
  const steel = STEEL[plan.setting];
  const list = trestles(plan.inRun, sheet);
  list.forEach(({ s, top, feet }, i) => {
    const z = -s;
    const tall = top - feet;
    for (const side of [-1, 1]) {
      b.box([side * half, feet + tall / 2, z], [TRESTLE_LEG, tall / 2, TRESTLE_LEG], steel, { top: null, bottom: null });
      b.box([side * half, feet + 0.25, z], [0.55, 0.35, 0.55], 0xb9b4a8, { bottom: null });
    }
    b.beam([-half, top - 0.1, z], [half, top - 0.1, z], 0.2, steel);
    // Bays of cross-bracing about as tall as they are wide.
    const bays = Math.max(1, Math.round(tall / (half * 2.1)));
    for (let k = 0; k < bays; k++) {
      const [y0, y1] = [feet + (tall * k) / bays, feet + (tall * (k + 1)) / bays];
      if (k > 0) b.beam([-half, y0, z], [half, y0, z], 0.11, steel);
      b.beam([-half, y0, z], [half, y1, z], 0.08, steel).beam([half, y0, z], [-half, y1, z], 0.08, steel);
    }
    const next = list[i + 1];
    if (!next || next.s - s > 12) return;
    for (const side of [-1, 1]) {
      const x = side * half;
      const levels = Math.max(1, Math.round(Math.min(tall, next.top - next.feet) / 12));
      for (let k = 0; k < levels; k++) {
        const at = (t: typeof next, j: number): number => t.feet + ((t.top - t.feet) * j) / levels;
        const here = { s, top, feet };
        b.beam([x, at(here, k), z], [x, at(next, k + 1), -next.s], 0.075, steel).beam([x, at(here, k + 1), z], [x, at(next, k), -next.s], 0.075, steel);
        if (k > 0) b.beam([x, at(here, k), z], [x, at(next, k), -next.s], 0.09, steel);
      }
    }
  });
}

/** Hut behind the start line, on its own bit of platform, with a last word to the driver. */
function drawStart({ solid, paint }: Canvas, plan: StagePlan): void {
  const { line, half } = plan.inRun;
  const { s, y } = line.start;
  solid.box([0, y - 0.3, -s + 5.4], [half + 0.5, 0.3, 5.4], 0xb9b4a8, { top: { color: 0xa9adb3 } });
  solid.box([0, y + 0.8, -s + 0.3], [half + 0.6, 0.8, 0.3], { uv: HAZARD_CELL });
  solid.box([0, y + 1.5, -s + 7.2], [3, 1.5, 2], WHITE, { front: { uv: WINDOWS_CELL }, left: { uv: WINDOWS_CELL }, right: { uv: WINDOWS_CELL } });
  solid.box([0, y + 3.1, -s + 7], [3.5, 0.12, 2.7], RED);
  for (const side of [-1, 1]) {
    solid.beam([side * (half + 0.45), y, -s + 10.4], [side * (half + 0.45), y + 1.2, -s + 10.4], 0.08, DARK);
    solid.beam([side * (half + 0.45), y + 1.15, -s + 0.6], [side * (half + 0.45), y + 1.15, -s + 10.5], 0.07, WHITE);
  }
  decal(paint, line, 3, 3.9, -half + 0.25, half - 0.25, PAINT_CHECKER);
}

function drawLip({ solid, paint }: Canvas, plan: StagePlan): void {
  const { line, half } = plan.inRun;
  const { s, y } = plan.lip;
  const outer = half + RAIL_THICKNESS;
  // Fascia hanging under the lip, seen from the landing and by anyone who comes up short.
  solid.quad([outer, y - 1.7, -s - 0.02], [-outer, y - 1.7, -s - 0.02], [-outer, y - 0.02, -s - 0.02], [outer, y - 0.02, -s - 0.02], { uv: CHEVRON_CELL });
  solid.quad([-outer, y - 1.7, -s + 0.1], [outer, y - 1.7, -s + 0.1], [outer, y - 0.5, -s + 0.1], [-outer, y - 0.5, -s + 0.1], { color: DARK });
  decal(paint, line, s - 1.15, s - 0.05, -half + 0.05, half - 0.05, PAINT_HAZARD);
  for (const back of [12, 22, 32]) decal(paint, line, s - back, s - back + 4.2, -1.1, 1.1, PAINT_ARROW);
}

/** The end of the broken bridge: snapped girders over the gorge, and a proper pier where it meets the wall. */
function drawFarSpan({ solid, paint }: Canvas, deck: Deck): void {
  const { line, half, slab } = deck;
  const { s, y } = line.start;
  const outer = half + RAIL_THICKNESS;
  solid.box([0, y - slab / 2 - 0.05, -s - 1.05], [outer, slab / 2, 1], 0xb9b4a8, { front: { color: 0x8f8a80 }, back: { uv: HAZARD_CELL }, top: null });
  for (let i = 0; i < 9; i++) {
    const x = -outer + 0.4 + (i * (outer * 2 - 0.8)) / 8;
    const reach = 0.5 + ((i * 7) % 5) * 0.28;
    solid.beam([x, y - 0.5 - ((i * 3) % 4) * 0.3, -s], [x + (((i * 5) % 3) - 1) * 0.25, y - 0.7 - ((i * 5) % 4) * 0.35, -s + reach], 0.045, 0x8a4a2a);
  }
  for (const side of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const [s0, s1] = [s + 1 + k * 7, s + 1 + (k + 1) * 7];
      const [d0, d1] = [2.2 + k * 0.6, 2.2 + (k + 1) * 0.6];
      const x = side * (half - 0.5);
      solid.beam([x, line.y(s0) - 0.6, -s0], [x, line.y(s0) - d0 - 0.6, -s0], 0.14, 0x7b8794);
      solid.beam([x, line.y(s0) - d0 - 0.6, -s0], [x, line.y(s1) - d1 - 0.6, -s1], 0.2, 0x7b8794);
      solid.beam([x, line.y(s0) - 0.6, -s0], [x, line.y(s1) - d1 - 0.6, -s1], 0.12, 0x7b8794);
    }
  }
  decal(paint, line, s + 0.1, s + 1.2, -half + 0.05, half - 0.05, PAINT_HAZARD);
}

// ------------------------------------------------------------------ fixed targets

function drawSolid(b: ModelBuilder, plan: StagePlan, { kind, s, lateral, lift, half }: SolidPlan, index: number): void {
  const floor = plan.ground.y(s) + lift;
  const top = floor + half.y * 2;
  const z = -s;
  const number = numberCell(index + 1);
  const { x: w, z: l } = half;
  const onTop = (size: number, at = z): void => b.quad([lateral - size, top + 0.02, at + size], [lateral + size, top + 0.02, at + size], [lateral + size, top + 0.02, at - size], [lateral - size, top + 0.02, at - size], { uv: number });
  const bogies = (): void => {
    for (const end of [-1, 1]) for (const k of [-1, 1]) for (const side of [-1, 1]) b.drum([side * 0.78, floor + 0.48, z + end * (l - 1.7) + k * 0.85], 0.46, 0.09, 12, 0x3a3f47, { axis: 'x', cap: 0x8c929b });
    b.box([lateral, floor + 0.98, z], [w * 0.8, 0.16, l + 0.45], DARK);
    for (const end of [-1, 1]) for (const side of [-1, 1]) b.drum([side * 0.85, floor + 0.98, z + end * (l + 0.62)], 0.2, 0.18, 8, 0x3a3f47, { axis: 'z' });
  };
  if (kind === 'pier') {
    // Hammerhead with rebar where the deck used to be.
    const head = 2.2;
    b.box([lateral, (floor + top - head) / 2, z], [w * 0.62, (top - head - floor) / 2, l * 0.86], 0xc2bbab, { top: null, bottom: null });
    b.box([lateral, top - head / 2, z], [w, head / 2, l], 0xd4cdbd, { back: { color: 0xd4cdbd } });
    b.quad([lateral - 1, top - 2.1, z + l + 0.02], [lateral + 1, top - 2.1, z + l + 0.02], [lateral + 1, top - 0.1, z + l + 0.02], [lateral - 1, top - 0.1, z + l + 0.02], { uv: number });
    for (let i = 0; i < 6; i++) b.beam([lateral - w + 0.4 + i * 1.08, top, z - l + 0.25], [lateral - w + 0.5 + i * 1.02, top + 0.35 + ((i * 7) % 4) * 0.12, z - l + 0.2], 0.035, 0x8a4a2a);
    onTop(0.95);
    // Wall of the pier flares into its footing.
    b.box([lateral, floor + 1.6, z], [w * 0.95, 1.6, l * 1.35], 0xa9a294, { bottom: null });
  } else if (kind === 'garage') {
    b.box([lateral, (floor + top) / 2, z], [w, half.y, l], 0xb5532f, { back: null, bottom: null, top: { color: 0x8b8f96 } });
    b.quad([lateral - w, floor, z + l], [lateral + w, floor, z + l], [lateral + w, top, z + l], [lateral - w, top, z + l], { color: 0xc4633b });
    for (let i = 0; i < 9; i++) {
      const x = lateral - w + 3.6 + i * ((w * 2 - 7.2) / 8);
      const y = floor + 1;
      b.quad([x - 2.3, y, z + l + 0.04], [x + 2.3, y, z + l + 0.04], [x + 2.3, y + 5.4, z + l + 0.04], [x - 2.3, y + 5.4, z + l + 0.04], { uv: SHUTTER_CELL });
      b.quad([x - 1.1, y + 6.2, z + l + 0.05], [x + 1.1, y + 6.2, z + l + 0.05], [x + 1.1, y + 8.4, z + l + 0.05], [x - 1.1, y + 8.4, z + l + 0.05], { uv: numberCell(i + 1) });
    }
    b.box([lateral, top + 0.35, z + l - 0.2], [w + 0.3, 0.45, 0.5], WHITE);
    for (const x of [-18, 0, 18]) b.box([lateral + x, top + 1, z], [2.6, 1, 3], 0xa9adb3, { bottom: null });
    const board = SPONSOR_CELLS[0]!;
    b.quad([lateral - 8, top + 1, z + l], [lateral + 8, top + 1, z + l], [lateral + 8, top + 7, z + l], [lateral - 8, top + 7, z + l], { uv: board });
    b.quad([lateral + 8, top + 1, z + l - 0.1], [lateral - 8, top + 1, z + l - 0.1], [lateral - 8, top + 7, z + l - 0.1], [lateral + 8, top + 7, z + l - 0.1], { color: DARK });
    for (const x of [-7, 7]) b.beam([lateral + x, top, z + l - 3], [lateral + x, top + 6, z + l - 0.2], 0.12, DARK);
  } else if (kind === 'tanker') {
    bogies();
    const r = Math.min(w, (top - floor - 1.1) / 2);
    const colors = [0xf2efe6, 0x2b2f36, 0xd9812b];
    const color = colors[index % 3]!;
    b.drum([lateral, top - r, z], r, l - 0.25, 16, color, { axis: 'z', cap: 0xc9c4b8 });
    for (const k of [-0.55, 0, 0.55]) b.drum([lateral, top - r, z + k * l], r + 0.03, 0.1, 16, 0x8c929b, { axis: 'z' });
    b.box([lateral, top - 0.04, z], [0.45, 0.08, l * 0.86], 0x9aa0a8);
    onTop(0.85);
    for (const side of [-1, 1]) b.quad([side * (r + 0.05), top - r - 0.9, z + side * 0.9], [side * (r + 0.05), top - r - 0.9, z - side * 0.9], [side * (r + 0.05), top - r + 0.9, z - side * 0.9], [side * (r + 0.05), top - r + 0.9, z + side * 0.9], { uv: number });
  } else if (kind === 'flatbed') {
    bogies();
    b.box([lateral, top - 0.09, z], [w, 0.09, l], 0xb98a50);
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) b.box([lateral + side * (w - 0.04), top - 0.22, z - l + 0.8 + (i * (l * 2 - 1.6)) / 5], [0.05, 0.2, 0.09], DARK);
    onTop(1.1);
  } else {
    // Box wagon.
    bogies();
    const colors = [0x9b3a2a, 0x3c6e8f, 0x6d7f4a];
    const color = colors[index % 3]!;
    b.box([lateral, (floor + 1.12 + top) / 2, z], [w, (top - floor - 1.12) / 2, l], color, { top: { color: 0xc3bfb4 } });
    for (const side of [-1, 1]) {
      const x = side * (w + 0.02);
      for (let i = 0; i < 9; i++) b.box([lateral + side * w, (floor + 1.12 + top) / 2, z - l + 0.2 + (i * (l * 2 - 0.4)) / 8], [0.05, (top - floor - 1.2) / 2, 0.07], 0x2b2f36, { top: null, bottom: null });
      const at = z + side * 2.2;
      b.quad([x + side * 0.05, top - 2.3, at + side * 0.95], [x + side * 0.05, top - 2.3, at - side * 0.95], [x + side * 0.05, top - 0.4, at - side * 0.95], [x + side * 0.05, top - 0.4, at + side * 0.95], { uv: number });
    }
    onTop(1.15);
  }
}

// ------------------------------------------------------------------ signs and paint

/** Board on two posts, with its picture on both sides: drivers see the front, cameras mostly the back. */
function board(b: ModelBuilder, x: number, y: number, s: number, halfWidth: number, height: number, uv: UvRect, feet: number): void {
  const post = halfWidth > 3 ? 0.18 : 0.07;
  const [front, back] = [-s, -s - post * 2 - 0.08];
  const middle = (front + back) / 2;
  b.quad([x - halfWidth, y, front], [x + halfWidth, y, front], [x + halfWidth, y + height, front], [x - halfWidth, y + height, front], { uv });
  b.quad([x + halfWidth, y, back], [x - halfWidth, y, back], [x - halfWidth, y + height, back], [x + halfWidth, y + height, back], { uv });
  b.box([x, y + height / 2, middle], [halfWidth, height / 2, post + 0.03], DARK);
  const posts = halfWidth > 1 ? [-halfWidth * 0.7, halfWidth * 0.7] : [0];
  for (const px of posts) b.box([x + px, (feet - 0.4 + y) / 2, middle], [post, (y - feet + 0.4) / 2, post], DARK, { bottom: null, top: null });
}

function drawSigns({ solid }: Canvas, stage: StageCourse): void {
  const { plan, sheet, lipMeters: lip, landingMeters: landing } = stage;
  const { half } = plan.inRun;
  const edge = plan.stripHalf;
  const land = (s: number, x: number): number => Math.max(plan.seaLevel, sheet.heightAt(s, x));

  // The stage's name, beside the lip where the driver is looking.
  const nameX = -(half + 9.5);
  const nameS = lip - 6;
  board(solid, nameX, Math.max(plan.lip.y - 1, land(nameS, nameX) + 1.5), nameS, 8, 4, TITLE_CELL, land(nameS, nameX));
  const spots: [number, number][] = [[half + 10, lip + 4], [edge + 14, landing + 34]];
  spots.forEach(([x, s], i) => board(solid, x, land(s, x) + 2.4, s, 5, 5, SPONSOR_CELLS[i]!, land(s, x)));

  for (let i = 0; i < DISTANCE_COUNT; i++) {
    const s = lip + (i + 1) * DISTANCE_STEP_M;
    if (s > stage.lengthMeters) break;
    const x = edge + 2.6;
    for (const side of [-1, 1]) board(solid, side * x, land(s, side * x) + 1.3, s, 1.6, 1.6, distanceCell(i), land(s, side * x));
  }
  const every = stage.stage.count > 24 ? 5 : 1;
  stage.targetMeters.forEach((far, i) => {
    const n = i + 1;
    if (n % every || (plan.targets[i + 1] === far)) return;
    const s = far - 0.5;
    const x = edge + 0.6;
    for (const side of [-1, 1]) board(solid, side * x, land(s, side * x) + 1, s, 0.6, 1.2, numberCell(n), land(s, side * x));
  });
  if (plan.setting === 'quarry') {
    // Shelf numbers, painted on the faces the car is flying at.
    plan.targets.forEach((_, i) => {
      const s = plan.targetsFrom + i * ((landing - plan.targetsFrom) / plan.targets.length);
      const y = plan.ground.y(s - 0.02);
      for (const x of [-9.5, 9.5]) solid.quad([x - 1.6, y + 0.9, -s + 0.05], [x + 1.6, y + 0.9, -s + 0.05], [x + 1.6, y + 4.1, -s + 0.05], [x - 1.6, y + 4.1, -s + 0.05], { uv: numberCell(i + 1) });
    });
  }
}

const STEEPEST_PAINT = 0.8;

/** Lay a picture on a profile, bending with it. Its top points down the course. */
function decal(b: ModelBuilder, line: Profile, s0: number, s1: number, x0: number, x1: number, [u0, v0, u1, v1]: UvRect, lift = LIFT): void {
  const stations = [s0, ...line.points.map((p) => p.s).filter((s) => s > s0 + 0.05 && s < s1 - 0.05), s1];
  for (let i = 1; i < stations.length; i++) {
    const [a, c] = [stations[i - 1]!, stations[i]!];
    const [va, vc] = [v0 + ((a - s0) / (s1 - s0)) * (v1 - v0), v0 + ((c - s0) / (s1 - s0)) * (v1 - v0)];
    const [ya, yc] = [line.y(a) + lift, line.y(c) + lift];
    // Nobody paints the face of a bank.
    if (Math.abs(yc - ya) > (c - a) * STEEPEST_PAINT) continue;
    b.quad([x0, ya, -a], [x1, ya, -a], [x1, yc, -c], [x0, yc, -c], { uv: [u0, va, u1, vc] });
  }
}

function drawMarkings(b: ModelBuilder, stage: StageCourse): void {
  const { plan, lipMeters: lip, landingMeters: landing } = stage;
  const line = plan.landingDeck?.line ?? plan.ground;
  const half = plan.landingDeck ? plan.landingDeck.half : plan.stripHalf;
  const last = Math.min(stage.lengthMeters, line.end.s - 8);
  // Distances across the landing, as on a ski jump: big number, full-width line.
  for (let i = 0; i < DISTANCE_COUNT; i++) {
    const s = lip + (i + 1) * DISTANCE_STEP_M;
    if (s < landing + 1 || s + 8 > last) continue;
    decal(b, line, s, s + 0.45, -half + 0.4, half - 0.4, PAINT_SOLID);
    const size = plan.landingDeck ? 2.6 : 4.4;
    decal(b, line, s + 1.4, s + 1.4 + size * 1.5, -size, size, paintedDistance(i));
  }
  for (let s = Math.ceil((landing - lip) / 5) * 5 + lip; s < last; s += 5) {
    for (const side of [-1, 1]) decal(b, line, s, s + 0.2, side > 0 ? half - 2.2 : -half + 0.4, side > 0 ? half - 0.4 : -half + 2.2, PAINT_SOLID);
  }
  decal(b, line, landing + 0.2, landing + 1.3, -half + 0.4, half - 0.4, PAINT_HAZARD);
  if (stage.lengthMeters < line.end.s - 6 && plan.ground.y(stage.lengthMeters) > plan.seaLevel && plan.setting !== 'depot') decal(b, line, stage.lengthMeters, stage.lengthMeters + 2.4, -half + 0.4, half - 0.4, PAINT_CHECKER);
  if (plan.setting === 'car_park') {
    // Bays between the parked cars.
    const pitch = (landing - 9 - plan.targetsFrom) / plan.targets.length;
    for (let i = 0; i <= plan.targets.length; i++) decal(b, plan.ground, plan.targetsFrom + i * pitch - 0.06, plan.targetsFrom + i * pitch + 0.06, -2.7, 2.7, PAINT_SOLID);
  }
}

function drawEndWall(b: ModelBuilder, plan: StagePlan): void {
  const wall = endWall(plan);
  if (!wall) return;
  const { position: p, half } = wall;
  const count = Math.round(half);
  const step = half / count;
  for (let i = 0; i < count; i++) {
    b.box([-half + (2 * i + 1) * step, p.y, p.z], [step * 0.97, END_WALL.halfHeight, END_WALL.halfDepth], i % 2 ? WHITE : RED, { bottom: null });
    b.box([-half + (2 * i + 1) * step, p.y + 0.1, p.z], [step * 0.98, 0.09, END_WALL.halfDepth + 0.03], YELLOW, { bottom: null, top: null });
  }
}
