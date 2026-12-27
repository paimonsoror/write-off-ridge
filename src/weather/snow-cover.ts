import type { Vec3 } from '../shared/contract.ts';
import { sampleKeys } from '../track/centerline.ts';
import { PLOUGH } from '../track/hazard-shapes.ts';
import { BILLBOARD, GANTRY, GANTRY_BEAM_TOP, PILLAR_SINK, RAIL_TOP, railLateral } from '../track/layout.ts';
import type { Course } from '../track/layout.ts';
import { hash2, noise2 } from '../track/rng.ts';
import { SpanBuilder, rgb } from '../track/span-mesh.ts';
import type { Rgb, Uv } from '../track/span-mesh.ts';
import { patchCover, patchDepth, patchReach } from './patches.ts';
import type { PatchPlan } from './patches.ts';
import { LANE_MARGIN_M, LANE_TILE_M, LANE_TORN } from './textures.ts';

const WHITE: Rgb = [1, 1, 1];
const FLAT: readonly [Uv, Uv, Uv, Uv] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const UV: readonly [Uv, Uv, Uv] = [[0, 0], [0, 0], [0, 0]];

const RINGS = [1, 0.965, 0.9, 0.78, 0.6, 0.38, 0.18] as const;
const SECTORS = 26;

/** Heaps of snow in the road, as high as the plan says they are deep. */
export function addDrift(out: SpanBuilder, { line, plan, spec }: Course, patch: PatchPlan): void {
  const [snow, shade] = [rgb(spec.paint.snow[0]), rgb(spec.paint.snow[1])];
  const height = (ds: number, dl: number): number => {
    const h = patchDepth(patch, patchCover(patch, ds, dl));
    return h * (1 + 0.16 * noise2((patch.s + ds) * 0.7, (patch.lateral + dl) * 0.9, plan.seed + 81));
  };
  const at = (ring: number, sector: number): { ds: number; dl: number } => {
    const angle = (sector / SECTORS) * Math.PI * 2;
    const k = (RINGS[ring] ?? 0) * patchReach(patch, angle);
    return { ds: Math.cos(angle) * k * patch.halfLength, dl: Math.sin(angle) * k * patch.halfWidth };
  };
  const place = ({ ds, dl }: { ds: number; dl: number }, isRim: boolean): Vec3 => line.point(patch.s + ds, patch.lateral + dl, isRim ? -0.02 : height(ds, dl));
  const normal = ({ ds, dl }: { ds: number; dl: number }): Vec3 => {
    const f = line.frame(patch.s + ds);
    const e = 0.25;
    const a = (height(ds + e, dl) - height(ds - e, dl)) / (2 * e);
    const b = (height(ds, dl + e) - height(ds, dl - e)) / (2 * e);
    const l = Math.hypot(1, a, b);
    return {
      x: (f.up.x - f.tangent.x * a - f.right.x * b) / l,
      y: (f.up.y - f.tangent.y * a - f.right.y * b) / l,
      z: (f.up.z - f.tangent.z * a - f.right.z * b) / l,
    };
  };
  out.span(patch.s - patch.halfLength, patch.s + patch.halfLength);
  for (let j = 0; j < SECTORS; j++) {
    for (let i = 0; i < RINGS.length; i++) {
      const corners = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] as const;
      const [a, d, c, b] = corners.map((p, k) => place(p, i === 0 && (k === 0 || k === 3))) as [Vec3, Vec3, Vec3, Vec3];
      const [na, nd, nc, nb] = corners.map(normal) as [Vec3, Vec3, Vec3, Vec3];
      const color = i < 3 ? shade : snow;
      out.tri(a, d, b, UV, [color, color, color], [na, nd, nb]);
      if (i < RINGS.length - 1) out.tri(d, c, b, UV, [color, color, color], [nd, nc, nb]);
    }
  }
}

/** Across the top of a rail: metres out from its face, and height as a share of the snow's depth. */
const RAIL_CAP = [[-0.06, -0.5], [-0.07, 0.35], [0.05, 0.95], [0.2, 1], [0.36, 0.1]] as const;

/** Snow lying along the top of everything that stands still. */
export function addCaps(out: SpanBuilder, course: Course): void {
  const { line, plan, rails, gantries, billboards, spec } = course;
  const [snow, shade] = [rgb(spec.paint.snow[0]), rgb(spec.paint.snow[1])];
  const { seed } = plan;
  for (const run of rails) {
    const deep = (i: number): number => 0.12 + 0.17 * hash2(Math.round(run.s[i]! * 3), 4, seed + 82);
    for (let i = 0; i < run.s.length - 1; i++) {
      const [s, n] = [run.s[i]!, run.s[i + 1]!];
      const [l0, l1] = [railLateral(run, s), railLateral(run, n)];
      const [h0, h1] = [deep(i), deep(i + 1)];
      const { up } = line.frame(s);
      out.span(s, n);
      for (let k = 1; k < RAIL_CAP.length; k++) {
        const [[x0, y0], [x1, y1]] = [RAIL_CAP[k - 1]!, RAIL_CAP[k]!];
        // Lit as if it all faced the sky: the side toward the road never sees the sun.
        out.quad(
          line.point(n, l1 + x0, RAIL_TOP + y0 * h1), line.point(s, l0 + x0, RAIL_TOP + y0 * h0), line.point(s, l0 + x1, RAIL_TOP + y1 * h0), line.point(n, l1 + x1, RAIL_TOP + y1 * h1),
          FLAT, k === 1 ? shade : snow, [up, up, up, up]);
      }
    }
  }

  /** Lumps in a row across the road, or across a board. */
  const ridge = (s: number, origin: Vec3, from: number, to: number, top: number, halfDepth: number, lumps: number): void => {
    const f = line.frame(s);
    const flat = Math.hypot(f.tangent.x, f.tangent.z);
    const right = { x: -f.tangent.z / flat, z: f.tangent.x / flat };
    out.span(s - 1, s + 1);
    for (let i = 0; i < lumps; i++) {
      const [x0, x1] = [from + ((to - from) * i) / lumps, from + ((to - from) * (i + 1)) / lumps];
      const middle = (x0 + x1) / 2;
      const h = 0.09 + 0.13 * hash2(Math.round(s) + i, 5, seed + 83);
      const half = ((x1 - x0) / 2) * 1.03;
      out.box(
        { x: origin.x + right.x * middle, y: origin.y + top + h - 0.02, z: origin.z + right.z * middle },
        { x: right.x * half, y: 0, z: right.z * half },
        { x: 0, y: h, z: 0 },
        { x: (-f.tangent.x / flat) * halfDepth, y: 0, z: (-f.tangent.z / flat) * halfDepth },
        snow,
      );
    }
  };
  for (const g of gantries) ridge(g.s, line.point(g.s, 0), g.left - 0.5, GANTRY.right + 0.5, GANTRY_BEAM_TOP, GANTRY.beamHalfDepth + 0.1, 11);
  for (const b of billboards) ridge(b.s, b.position, -BILLBOARD.halfWidth, BILLBOARD.halfWidth, BILLBOARD.centerHeight + BILLBOARD.halfHeight + 0.18, 0.2, 5);

  for (const p of plan.pillars) {
    const base = line.point(p.s, p.lateral);
    const top = base.y + p.height - PILLAR_SINK;
    const sides = p.round ? 12 : 4;
    const reach = p.size * (p.round ? 1.1 : Math.SQRT2 * 1.06);
    const turn = p.round ? 0 : Math.PI / 4 - line.heading(p.s);
    const rim = (k: number, h: number, r: number): Vec3 => {
      const a = turn + (k / sides) * Math.PI * 2;
      return { x: base.x + Math.cos(a) * r, y: top + h, z: base.z - Math.sin(a) * r };
    };
    out.span(p.s - p.size, p.s + p.size);
    for (let k = 0; k < sides; k++) {
      const drip = (n: number): number => -0.12 - 0.3 * hash2(n % sides, Math.round(p.s + p.lateral * 5), seed + 84);
      out.quad(rim(k, drip(k), reach), rim(k + 1, drip(k + 1), reach), rim(k + 1, 0.16, reach), rim(k, 0.16, reach), FLAT, shade);
      out.tri(rim(k, 0.16, reach), rim(k + 1, 0.16, reach), { x: base.x, y: top + 0.42, z: base.z }, UV, [snow, snow, snow]);
    }
  }

  for (const { kind, s, lateral } of plan.parked) if (kind === 'plough') ridge(s, line.point(s - 0.6, lateral), -PLOUGH.halfWidth, PLOUGH.halfWidth, PLOUGH.halfHeight * 2, 2.6, 3);
}

/** The lane the plough has bared: one strip, laid over the snow. */
export function addClearedLane(middle: SpanBuilder, edges: SpanBuilder, { line, plan }: Course): void {
  const { cleared } = plan;
  if (!cleared) return;
  const half = cleared.halfWidth + LANE_MARGIN_M;
  const step = 4;
  const solid = 1 - LANE_MARGIN_M / half - LANE_TORN * 2;
  // The middle is halved, so that a corner of the strip stays on the road's own crown.
  const strips = [[middle, -solid, 0], [middle, 0, solid], [edges, -1, -solid], [edges, solid, 1]] as const;
  for (let s = cleared.center[0]![0]; s < cleared.endS - 0.01; s += step) {
    const n = Math.min(cleared.endS, s + step);
    const [l0, l1] = [sampleKeys(cleared.center, s), sampleKeys(cleared.center, n)];
    const [v0, v1] = [s / LANE_TILE_M, n / LANE_TILE_M];
    const [n0, n1] = [line.frame(s).up, line.frame(n).up];
    middle.span(s, n);
    edges.span(s, n);
    for (const [out, a, b] of strips) {
      out.quad(
        line.point(s, l0 + a * half, 0.006), line.point(s, l0 + b * half, 0.006), line.point(n, l1 + b * half, 0.006), line.point(n, l1 + a * half, 0.006),
        [[(a + 1) / 2, v0], [(b + 1) / 2, v0], [(b + 1) / 2, v1], [(a + 1) / 2, v1]], WHITE, [n0, n0, n1, n1]);
    }
  }
}
