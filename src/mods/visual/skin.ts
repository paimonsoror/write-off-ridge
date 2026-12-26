import type { CarBlueprint } from '../../vehicles/cars/blueprint.ts';
import type { V3 } from '../../vehicles/mesh/geo.ts';
import type { PartName } from '../../vehicles/mesh/kit.ts';

const SLAB = 0.06;

/**
 * Finds the outside of a finished car body by casting lines at its triangles, so bolt-on parts can
 * follow any car's real lines without knowing how it was modelled.
 */
export class Skin {
  private readonly corners: number[] = [];
  /** Triangle ids by height (for level lines) and by z (for upright ones). */
  private readonly byY = new Map<number, number[]>();
  private readonly byZ = new Map<number, number[]>();

  constructor(bp: Pick<CarBlueprint, 'parts'>, skip: readonly PartName[] = ['mirrorR', 'mirrorL', 'spoiler']) {
    for (const [name, data] of Object.entries(bp.parts)) {
      if (skip.includes(name as PartName)) continue;
      const { position: p, index } = data;
      for (let t = 0; t < index.length; t += 3) {
        const id = this.corners.length / 9;
        const ys: number[] = [];
        const zs: number[] = [];
        for (let k = 0; k < 3; k++) {
          const v = index[t + k]! * 3;
          this.corners.push(p[v]!, p[v + 1]!, p[v + 2]!);
          ys.push(p[v + 1]!);
          zs.push(p[v + 2]!);
        }
        file(this.byY, id, Math.min(...ys), Math.max(...ys));
        file(this.byZ, id, Math.min(...zs), Math.max(...zs));
      }
    }
  }

  /** Outermost x on the right-hand side. */
  side(z: number, y: number): number | null {
    return this.farthest([0, y, z], [1, 0, 0]);
  }

  front(x: number, y: number): number | null {
    const t = this.farthest([x, y, 0], [0, 0, -1]);
    return t === null ? null : -t;
  }

  rear(x: number, y: number): number | null {
    return this.farthest([x, y, 0], [0, 0, 1]);
  }

  top(x: number, z: number): number | null {
    const t = this.farthest([x, -2, z], [0, 1, 0]);
    return t === null ? null : t - 2;
  }

  bottom(x: number, z: number): number | null {
    const t = this.farthest([x, 2, z], [0, -1, 0]);
    return t === null ? null : 2 - t;
  }

  /** Outside of the level cut at height y, seen from (0, z) at a bearing: 0 = dead ahead, PI = dead astern. */
  around(y: number, z: number, bearing: number): V3 | null {
    const [dx, dz] = [Math.sin(bearing), -Math.cos(bearing)];
    const t = this.farthest([0, y, z], [dx, 0, dz]);
    return t === null ? null : [dx * t, y, z + dz * t];
  }

  /** Distance to the last triangle a level or upright line meets, or null. */
  private farthest(o: V3, d: V3): number | null {
    const c = this.corners;
    const ids = d[1] === 0 ? this.byY.get(Math.floor(o[1] / SLAB)) : this.byZ.get(Math.floor(o[2] / SLAB));
    let best: number | null = null;
    for (const id of ids ?? []) {
      const i = id * 9;
      const [ax, ay, az] = [c[i]!, c[i + 1]!, c[i + 2]!];
      const [e1x, e1y, e1z] = [c[i + 3]! - ax, c[i + 4]! - ay, c[i + 5]! - az];
      const [e2x, e2y, e2z] = [c[i + 6]! - ax, c[i + 7]! - ay, c[i + 8]! - az];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-9) continue;
      const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
      const u = (sx * px + sy * py + sz * pz) / det;
      if (u < -1e-4 || u > 1.0001) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (v < -1e-4 || u + v > 1.0001) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t > 0 && (best === null || t > best)) best = t;
    }
    return best;
  }
}

function file(map: Map<number, number[]>, id: number, lo: number, hi: number): void {
  for (let k = Math.floor((lo - 1e-6) / SLAB); k <= Math.floor((hi + 1e-6) / SLAB); k++) {
    const list = map.get(k);
    if (list) list.push(id);
    else map.set(k, [id]);
  }
}
