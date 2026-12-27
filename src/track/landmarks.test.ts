import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Vec3 } from '../shared/contract.ts';
import { COURSES } from './courses/index.ts';
import { fallAt } from './landmarks.ts';
import { createTrackLayout } from './layout.ts';
import { lerp } from './rng.ts';
import { COL_CLIFF_BASE } from './terrain-grid.ts';

describe('waterfalls', () => {
  for (const spec of COURSES) {
    if (!spec.land.falls.length) continue;
    const { course } = createTrackLayout(1, spec);
    const { terrain, line } = course;
    for (const s of spec.land.falls) {
      it(`${spec.id} ${s} m: clear of the rock, close to it, and in one piece down to the verge`, () => {
        const row = terrain.rows.findIndex((r) => r.s >= s);
        const { right } = line.frame(terrain.rows[row]!.s);
        const outward = (p: Vec3): number => p.x * right.x + p.z * right.z;
        const vertex = (r: number, column: number): Vec3 => {
          const o = terrain.vertex(r, column) * 3;
          return { x: terrain.positions[o]!, y: terrain.positions[o + 1]!, z: terrain.positions[o + 2]! };
        };
        const forward = { x: right.z, z: -right.x };
        const along = (p: Vec3): number => p.x * forward.x + p.z * forward.z;
        /** In the upright slice through a point: metres from the face behind it, from the rock below it, and from the nearest rock. */
        const room = (p: Vec3): { behind: number; below: number; nearest: number } => {
          const slice = Array.from({ length: COL_CLIFF_BASE + 1 }, (_, column) => {
            const [a, b] = [vertex(row, column), vertex(row + 1, column)];
            const t = (along(p) - along(a)) / (along(b) - along(a));
            return { out: lerp(outward(a), outward(b), t), y: lerp(a.y, b.y, t) };
          });
          const at = outward(p);
          let [behind, below, nearest] = [Infinity, Infinity, Infinity];
          for (let column = 0; column < COL_CLIFF_BASE; column++) {
            const [a, b] = [slice[column]!, slice[column + 1]!];
            if (column % 2 === 0 && p.y <= a.y && p.y >= b.y) behind = Math.min(behind, at - lerp(a.out, b.out, (a.y - p.y) / (a.y - b.y)));
            if (at >= a.out && at <= b.out) below = Math.min(below, p.y - lerp(a.y, b.y, (at - a.out) / (b.out - a.out)));
            const [dx, dy] = [b.out - a.out, b.y - a.y];
            const t = Math.min(1, Math.max(0, ((at - a.out) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
            nearest = Math.min(nearest, Math.hypot(at - a.out - dx * t, p.y - a.y - dy * t));
          }
          return { behind, below, nearest };
        };
        const { steps, strikes } = fallAt(course, row);
        for (const side of [0, 1]) {
          steps.forEach((step, i) => {
            const [p, next] = [step[side]!, steps[i + 1]?.[side]];
            for (const t of next ? [0, 0.5] : [0]) {
              const q = next ? { x: lerp(p.x, next.x, t), y: lerp(p.y, next.y, t), z: lerp(p.z, next.z, t) } : p;
              const { behind, below, nearest } = room(q);
              assert.ok(behind > 0 && below > 0, `inside the rock at step ${i + t}: ${behind.toFixed(2)} m behind, ${below.toFixed(2)} m below`);
              assert.ok(nearest < 1.8, `hangs in the air at step ${i + t}, ${nearest.toFixed(2)} m from any rock`);
            }
            if (next) assert.ok(next.y < p.y + 0.3, `runs uphill at step ${i}`);
          });
          assert.ok(Math.abs(steps[0]![side]!.y - lerp(vertex(row, 0).y, vertex(row + 1, 0).y, side ? 0.7 : 0.3)) < 0.2, 'does not start at the top');
          assert.ok(steps.at(-1)![side]!.y - vertex(row, COL_CLIFF_BASE).y < 0.6, 'does not reach the verge');
        }
        assert.ok(strikes.length > 0, 'strikes nothing, not even the verge');
      });
    }
  }
});
