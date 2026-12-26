import type { V3 } from '../../vehicles/mesh/geo.ts';
import { place } from '../../vehicles/mesh/part-builder.ts';
import type { PartBuilder } from '../../vehicles/mesh/part-builder.ts';
import { S, surf } from '../../vehicles/mesh/surfaces.ts';
import type { Surf } from '../../vehicles/mesh/surfaces.ts';
import { BOTTLES, CRADLE } from '../parts.ts';
import type { NitrousStyle } from '../types.ts';
import { bend } from './bench.ts';
import type { Bench } from './bench.ts';

const BLUE = surf(0x1450c8, 0.3, 0.2, 0.8);
const LABEL = surf(0xf1f4f7, 0.4, 0, 0.5);
const TANK = surf(0xd9dbd2, 0.42, 0.15, 0.6);
const HAZARD = surf(0xf2b61c, 0.45, 0, 0.5);
const STRAP = surf(0xe8641b, 0.75);
const WARN = surf(0xc81e1e, 0.42, 0, 0.6);

/** Gas bottle about local +Z, valve at the +Z end. */
function bottle(b: PartBuilder, r: number, length: number, body: Surf, band: Surf): void {
  const h = length / 2;
  const neck = h - 0.075;
  b.lathe(
    [[-h, 0], [-h, r * 0.72], [-h + r * 0.3, r], [-h * 0.42, r], [h * 0.12, r], [neck - r * 0.95, r], [neck - r * 0.35, r * 0.78], [neck, r * 0.36], [neck, 0.0]],
    16,
    (row) => (row === 3 ? band : body),
  );
  b.lathe([[neck, r * 0.34], [neck + 0.03, r * 0.34], [neck + 0.03, 0]], 10, S.chrome);
  b.casts = false;
  // Valve body, handwheel and burst disc.
  b.box([0, 0, neck + 0.042], [r * 0.5, r * 0.5, 0.03], S.chrome, { bevel: 0.005 });
  b.within(place([0, 0, neck + 0.056]), () => b.lathe([[0, r * 0.42], [0.014, r * 0.46], [0.014, 0]], 9, S.black));
  b.box([r * 0.36, 0, neck + 0.042], [r * 0.35, r * 0.2, 0.018], S.steel, { bevel: 0.003 });
  b.casts = true;
}

export function nitrousBottles(b: PartBuilder, k: Bench, style: NitrousStyle): void {
  const { radius: r, length } = BOTTLES[style];
  const isTank = style === 'tank';
  const at = isTank ? { x: 0, along: 'z' as const, ...k.fit.roof } : k.fit.bottle;
  const base = at.y + CRADLE;
  // Work with the bottle along local Z; the frame turns it to suit the car.
  const frame = place([at.x, base + r, at.z], 0, at.along === 'x' ? Math.PI / 2 : 0);
  const lanes = style === 'twin' ? [-r - 0.008, r + 0.008] : [0];
  /** Straps go round the straight part. On the van the tank's land on two of the roof bars. */
  const feet = isTank ? [-0.25, 0.25] : [-length * 0.27, length * 0.15];
  b.within(frame, () => {
    for (const x of lanes) b.within(place([x, 0, 0]), () => bottle(b, r, length, isTank ? TANK : BLUE, isTank ? HAZARD : LABEL));
    const wide = (lanes.length > 1 ? r + 0.008 : 0) + r;
    b.casts = false;
    // Cradle feet run down past the skin, since decks are never flat.
    for (const z of feet) {
      b.box([0, -r - CRADLE / 2 - 0.012, z], [wide * 1.7, CRADLE + 0.03, isTank ? 0.07 : 0.035], S.darkSteel, { bevel: 0.004 });
      for (const x of lanes) {
        b.within(place([x, 0, z]), () => {
          const half = isTank ? 0.026 : 0.013;
          b.lathe([[-half, r + 0.001], [-half, r + 0.006], [half, r + 0.006], [half, r + 0.001]], 16, isTank ? STRAP : S.steel);
        });
      }
    }
    if (isTank) {
      // Ratchets, a warning placard and a pressure gauge. None of it reassuring.
      for (const z of feet) b.box([r * 0.72, r * 0.72, z], [0.05, 0.05, 0.075], S.steel, { bevel: 0.008, rz: Math.PI / 4 });
      for (const side of [-1, 1]) {
        const p = (y: number, z: number): V3 => [side * Math.sqrt(Math.max(0, (r + 0.004) ** 2 - y * y)), y, z];
        b.quad(p(-0.06, -0.09), p(-0.06, 0.03), p(0.055, 0.03), p(0.055, -0.09), WARN, { dir: [side, 0, 0] });
        b.tri([p(-0.035, -0.07)[0] + side * 0.004, -0.035, -0.07], [p(-0.035, 0.01)[0] + side * 0.004, -0.035, 0.01], [p(0.035, -0.03)[0] + side * 0.004, 0.035, -0.03], HAZARD, { dir: [side, 0, 0] });
      }
      b.within(place([0, r * 0.3, length / 2 - 0.03], -Math.PI / 2), () => b.lathe([[0, 0.016], [0.05, 0.016], [0.055, 0.034], [0.075, 0.034], [0.076, 0]], 10, (row) => (row > 3 ? LABEL : S.chrome)));
    }
    // Braided line from the valve down through the bodywork.
    const neck = length / 2 - 0.035;
    const lane = lanes[lanes.length - 1]!;
    b.tube(bend([[lane + r * 0.5, 0, neck], [lane + r * 0.95, -r * 0.2, neck], [lane + r * 0.9, -r - CRADLE - 0.02, neck - 0.05]], 0.03), isTank ? 0.014 : 0.008, S.steel, 5);
    if (lanes.length > 1) b.tube([[lanes[0]! + r * 0.4, 0, neck], [lane - r * 0.4, 0, neck]], 0.007, S.steel, 5);
    b.casts = true;
  });
}
