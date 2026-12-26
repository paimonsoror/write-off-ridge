import type { CarModelId } from '../../shared/contract.ts';
import type { CarBlueprint } from '../../vehicles/cars/blueprint.ts';
import { add, lerp, scale, sub } from '../../vehicles/mesh/geo.ts';
import type { V3 } from '../../vehicles/mesh/geo.ts';
import type { PartBuilder } from '../../vehicles/mesh/part-builder.ts';
import { paint } from '../../vehicles/mesh/surfaces.ts';
import type { Surf } from '../../vehicles/mesh/surfaces.ts';
import { BODY_FIT } from '../body-fit.ts';
import type { BodyFit } from '../body-fit.ts';
import type { FittedPart, ResolvedVehicle } from '../types.ts';
import { Skin } from './skin.ts';

const skins = new WeakMap<CarBlueprint, Skin>();

/** What every bolt-on needs to know about the car it is being made for. */
export interface Bench {
  fit: BodyFit;
  skin: Skin;
  /** The car's own colour. */
  paint: Surf;
  vehicle: ResolvedVehicle;
}

export function benchFor(vehicle: ResolvedVehicle, bp: CarBlueprint): Bench {
  let skin = skins.get(bp);
  if (!skin) skins.set(bp, (skin = new Skin(bp)));
  return { fit: BODY_FIT[vehicle.base.modelId as CarModelId], skin, paint: paint(vehicle.spec.paint), vehicle };
}

/** The space a part may fill. Right-hand and central parts have x1 > 0. */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

export function boxOf({ position: p, halfExtents: h }: FittedPart): Box {
  return { x0: p.x - h.x, x1: p.x + h.x, y0: p.y - h.y, y1: p.y + h.y, z0: p.z - h.z, z1: p.z + h.z };
}

/** Flat plate between two edges: `foot` and `top` run front to back, thickness is across the car. */
export function plate(b: PartBuilder, foot: readonly [V3, V3], top: readonly [V3, V3], thick: number, s: Surf): void {
  const t: V3 = [thick / 2, 0, 0];
  const loop = [foot[0], foot[1], top[1], top[0]];
  const mid = scale(add(add(foot[0], foot[1]), add(top[0], top[1])), 0.25);
  const [r, l] = [loop.map((p) => add(p, t)), loop.map((p) => sub(p, t))];
  b.quad(r[0]!, r[1]!, r[2]!, r[3]!, s, { dir: [1, 0, 0] });
  b.quad(l[0]!, l[1]!, l[2]!, l[3]!, s, { dir: [-1, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4;
    b.quad(r[i]!, r[n]!, l[n]!, l[i]!, s, { out: mid });
  }
}

/** Skin of sections: joins equal-length outlines, each facing away from its own `core` point. */
export function loft(b: PartBuilder, rows: readonly { ring: readonly V3[]; core: V3 }[], s: (j: number) => Surf, isClosed = false): void {
  for (let i = 0; i + 1 < rows.length; i++) {
    const [p, q] = [rows[i]!, rows[i + 1]!];
    const out = { out: scale(add(p.core, q.core), 0.5) };
    const n = p.ring.length;
    for (let j = 0; j < (isClosed ? n : n - 1); j++) {
      const k = (j + 1) % n;
      b.quad(p.ring[j]!, p.ring[k]!, q.ring[k]!, q.ring[j]!, s(j), out);
    }
  }
}

/** Smooth bend through `points` for tubes: rounds each corner over `radius` metres. */
export function bend(points: readonly V3[], radius: number, stepsPerCorner = 3): V3[] {
  const out: V3[] = [points[0]!];
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, c, e] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const toward = (p: V3): V3 => {
      const d = sub(p, c);
      const l = Math.hypot(...d);
      return add(c, scale(d, Math.min(0.48, radius / l)));
    };
    const [p, q] = [toward(a), toward(e)];
    for (let k = 0; k <= stepsPerCorner; k++) {
      const t = k / stepsPerCorner;
      const mix = (u: number, v: number, w: number): number => lerp(lerp(u, v, t), lerp(v, w, t), t);
      out.push([mix(p[0], c[0], q[0]), mix(p[1], c[1], q[1]), mix(p[2], c[2], q[2])]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}
