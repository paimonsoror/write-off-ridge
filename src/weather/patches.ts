import type { SurfaceKind } from '../shared/contract.ts';
import { hash2 } from '../track/rng.ts';
import type { StruckPlan } from './roadside.ts';

/** Something the weather has left on the road. Distances along the course, laterals + = right. */
export interface PatchPlan {
  kind: 'ice' | 'water' | 'drift';
  /** Centre. */
  s: number;
  lateral: number;
  halfLength: number;
  halfWidth: number;
  /** Metres at the middle: how high a drift is piled, how deep water stands. */
  depth: number;
}

/** What the weather does to a course as a whole; `null` for a dry, still day. */
export interface WeatherSpec {
  /** What falls, and how much of it: particles around the camera. */
  falling: { kind: 'snow' | 'rain'; count: number } | null;
  /** Grip left away from any patch, per surface; 1 where nothing is said. */
  grip: Partial<Record<SurfaceKind, number>>;
  /** Extra rolling drag away from any patch. */
  drag: Partial<Record<SurfaceKind, number>>;
  /** Grip where the plough has been. */
  clearedGrip: number;
  /** Air crossing the road, m/s, + = toward the valley; gusts add up to `gust` on top. */
  wind: number;
  gust: number;
  /** Seconds between flashes, on average. */
  lightningEvery?: number;
  /** Who and what beside the road has been hit already. */
  struck?: readonly StruckPlan[];
}

/**
 * Outline of a patch: the share of its half length and width it reaches at an angle, 0.68..1.
 * Tires and meshes both ask here, so what you see is what you slide on.
 */
export function patchReach(patch: PatchPlan, angle: number): number {
  const key = Math.round(patch.s * 10);
  const a = hash2(key, Math.round(patch.lateral * 10), 71) * Math.PI * 2;
  const b = hash2(key, Math.round(patch.lateral * 10), 72) * Math.PI * 2;
  return 0.84 + 0.1 * Math.sin(angle * 2 + a) + 0.06 * Math.sin(angle * 5 + b);
}

/** 1 in the middle of a patch, 0 on its rim, negative outside. `ds` and `dl` from its centre. */
export function patchCover(patch: PatchPlan, ds: number, dl: number): number {
  const u = ds / patch.halfLength;
  const v = dl / patch.halfWidth;
  const r = Math.sqrt(u * u + v * v);
  return r > 1 ? 1 - r / 0.84 : 1 - r / patchReach(patch, Math.atan2(v, u));
}

/** Height of the snow, or depth of the water, at a cover. Drifts have a blunt shoulder, puddles a flat bed. */
export function patchDepth(patch: PatchPlan, cover: number): number {
  if (cover <= 0) return 0;
  const k = 1 - cover;
  return patch.depth * (1 - k * k * k);
}
