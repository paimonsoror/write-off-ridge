import type { CarBlueprint } from '../../vehicles/cars/blueprint.ts';
import { lerp } from '../../vehicles/mesh/geo.ts';
import type { V3 } from '../../vehicles/mesh/geo.ts';
import { PartBuilder, place } from '../../vehicles/mesh/part-builder.ts';
import type { PartData } from '../../vehicles/mesh/part-builder.ts';
import { S, surf } from '../../vehicles/mesh/surfaces.ts';
import type { Bench } from './bench.ts';

const FRAME = surf(0x22252a, 0.5, 0.5, 0.15);

/** Unit-length coil-over along +Y in the same proportions as the factory strut, with a chosen number of coils. */
export function coilStrut(color: number, turns: number): PartData {
  const b = new PartBuilder();
  const coil = surf(color, 0.36, 0.2, 0.5);
  b.within(place([0, 0, 0], -Math.PI / 2), () => {
    const rows: [number, number][] = [[0, 0.36]];
    for (let i = 0; i < turns; i++) rows.push([0.08 + (i / turns) * 0.78, 0.58], [0.08 + ((i + 0.5) / turns) * 0.78, 1]);
    rows.push([0.86, 0.58], [0.88, 0.36], [1, 0.36]);
    b.lathe(rows, 7, (r) => (r === 0 || r >= rows.length - 2 ? S.steel : coil));
  });
  return b.build();
}

/** Drop frame that carries the lower arms when the body is jacked up, so the links stay near level. */
export function dropFrame(k: Bench, anchors: CarBlueprint['suspension']): PartData {
  const { spec } = k.vehicle;
  const b = new PartBuilder();
  const top = k.fit.sill.y + 0.04;
  const low = anchors.armY;
  const x = anchors.armX;
  const zs = [-spec.wheelbase / 2, spec.wheelbase / 2];
  b.mirrored(() => {
    b.tube([[x, low, zs[0]! - 0.1], [x, low, zs[1]! + 0.1]], 0.026, FRAME, 6);
    for (const z of zs) {
      b.tube([[0, low, z], [x + 0.03, low, z]], 0.03, FRAME, 6);
      const inward = z < 0 ? 1 : -1;
      b.tube([[x + 0.12, top, z], [x, low, z]], 0.024, FRAME, 6);
      b.tube([[x, low, z + inward * 0.05], [x + 0.06, top, z + inward * 0.42]], 0.02, FRAME, 6);
      b.casts = false;
      b.box([x + 0.12, top - 0.01, z], [0.1, 0.03, 0.12], S.darkSteel, { bevel: 0.006 });
      b.casts = true;
    }
  });
  // Prop shaft and diffs, now with a view.
  const shaft = (z0: number, z1: number, y0: number, y1: number): V3[] => [[0, y0, z0], [0, y1, z1]];
  b.tube(shaft(zs[0]!, zs[1]!, low - 0.01, low + 0.005), 0.022, S.steel, 6);
  for (const z of zs) {
    b.within(place([0, low - 0.005, z]), () => b.lathe([[-0.1, 0], [-0.1, 0.05], [-0.04, 0.09], [0.04, 0.09], [0.1, 0.05], [0.1, 0]], 10, S.darkSteel));
  }
  return b.build();
}

/** Where the springs and arms attach once the suspension is changed. */
export function movedAnchors(k: Bench, stock: CarBlueprint['suspension'], hubDrop: number): CarBlueprint['suspension'] {
  if (hubDrop < 0.1) return stock;
  // Arms follow most of the way down; the springs keep their tops and grow.
  return { ...stock, armY: Math.min(stock.armY, lerp(stock.armY, stock.armY - hubDrop, 0.72)), springRadius: Math.max(0.055, stock.springRadius * 1.15), mountX: Math.min(stock.mountX, k.fit.sill.x - 0.1) };
}
