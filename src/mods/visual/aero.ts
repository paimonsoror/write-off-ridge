import { lerp, smoothstep, steps } from '../../vehicles/mesh/geo.ts';
import type { V3 } from '../../vehicles/mesh/geo.ts';
import { addWing } from '../../vehicles/mesh/kit.ts';
import type { PartBuilder } from '../../vehicles/mesh/part-builder.ts';
import { S, surf } from '../../vehicles/mesh/surfaces.ts';
import { loft, plate } from './bench.ts';
import type { Bench, Box } from './bench.ts';

const WOOD = [surf(0xb98149, 0.68), surf(0xa9713c, 0.72), surf(0xc48d55, 0.66)] as const;
const LEG = surf(0x8a5a30, 0.75);

/** Painted lip that grows out of the boot lid and melts back into the wings at its ends. */
export function ducktail(b: PartBuilder, k: Bench, box: Box): void {
  const { lip } = k.fit;
  const z0 = lip.z - 0.165;
  const skinAt = (x: number, z: number): number => {
    const y = k.skin.top(x, z);
    return y !== null && y < lip.y + 0.07 ? Math.max(y, lip.y - 0.035) : lip.y - 0.01;
  };
  const rows = steps(0, box.x1, 0.07).map((x) => {
    const rise = lerp(0.012, box.y1 - lip.y, 1 - smoothstep(0.78, 1, x / box.x1));
    const [front, back] = [skinAt(x, z0), skinAt(x, lip.z - 0.02)];
    const ring: V3[] = [
      [x, front - 0.004, z0],
      [x, front + 0.003, z0 + 0.012],
      [x, lerp(front, back, 0.5) + rise * 0.3, z0 + 0.085],
      [x, back + rise * 0.72, lip.z - 0.005],
      [x, lip.y + rise, box.z1 - 0.008],
      [x, lip.y + rise - 0.01, box.z1],
      [x, lip.y + rise * 0.35, lip.z + 0.022],
      [x, back - 0.025, lip.z + 0.004],
    ];
    return { ring, core: [x, back - 0.02, lip.z - 0.05] as V3 };
  });
  b.mirrored(() => {
    loft(b, rows, (j) => (j < 5 ? k.paint : S.satin));
    const end = rows[rows.length - 1]!;
    b.fan(end.ring, k.paint, { dir: [1, 0, 0] });
  });
}

/** Two-element carbon wing on tall plates bolted to the deck. */
export function trackWing(b: PartBuilder, k: Bench, box: Box): void {
  const { wing } = k.fit;
  const z = wing.z + 0.12;
  const y = wing.height;
  const half = box.x1 - 0.015;
  addWing(b, { z: z - 0.045, y, half, chord: 0.31, thick: 0.05, pitch: 0.1, surf: S.carbon });
  addWing(b, { z: z + 0.135, y: y + 0.052, half, chord: 0.12, thick: 0.024, pitch: 0.45, surf: S.carbon });
  b.mirrored(() => {
    b.box([half + 0.005, y - 0.012, z - 0.02], [0.014, 0.2, 0.436], k.paint, { bevel: 0.005 });
    b.casts = false;
    b.box([half + 0.013, y - 0.045, z - 0.03], [0.004, 0.03, 0.34], S.satin);
    b.casts = true;
    const foot = (dz: number): V3 => [wing.x, (k.skin.top(wing.x, wing.z + dz) ?? wing.y) - 0.004, wing.z + dz];
    plate(b, [foot(-0.085), foot(0.075)], [[wing.x, y - 0.012, z - 0.13], [wing.x, y - 0.012, z + 0.02]], 0.016, S.satin);
    b.casts = false;
    // Mounting shoe and its bolts.
    const at = foot(0);
    b.box([wing.x, at[1] + 0.012, wing.z - 0.005], [0.06, 0.018, 0.19], S.darkSteel, { bevel: 0.005, rx: Math.atan2(foot(-0.085)[1] - foot(0.075)[1], 0.16) });
    for (const dz of [-0.07, 0.06]) for (const dx of [-0.019, 0.019]) b.box([wing.x + dx, foot(dz)[1] + 0.024, wing.z + dz], [0.014, 0.014, 0.014], S.steel, { bevel: 0.003 });
    b.casts = true;
  });
  if (y - wing.y > 0.45) {
    // Long legs need tying together.
    b.mirrored(() => b.tube([[-wing.x, wing.y + 0.08, wing.z], [wing.x, y - 0.08, z - 0.05]], 0.011, S.steel, 5));
  }
}

/** An actual picnic table, bolted on by someone with a drill and no doubts. */
export function picnicTable(b: PartBuilder, k: Bench, box: Box): void {
  const { wing } = k.fit;
  const z = (box.z0 + box.z1) / 2;
  const y = wing.table;
  const half = box.x1 - 0.005;
  const pitch = 0.16;
  // Planks run across the car, tilted so the trailing edge is high.
  const at = (dz: number): V3 => [0, y + 0.035 + dz * Math.tan(pitch), z + dz];
  [-0.27, -0.135, 0, 0.135, 0.27].forEach((dz, i) => {
    b.box(at(dz), [2 * (half - (i % 2) * 0.012), 0.038, 0.126], WOOD[i % 3]!, { bevel: 0.006, rx: -pitch });
  });
  // Benches double as extra elements.
  const seat = y - 0.23;
  for (const [dz, i] of [[-0.325, 1], [0.325, 2]] as const) {
    b.box([0, seat + dz * 0.1, z + dz], [2 * half * 0.94, 0.034, 0.14], WOOD[i], { bevel: 0.006, rx: -0.1 });
  }
  b.mirrored(() => {
    const x = Math.min(wing.x, half - 0.12);
    const foot = (dz: number): V3 => [x, (k.skin.top(x, wing.z + dz) ?? wing.y) - 0.004, wing.z + dz];
    // Crossed legs, with one bearer under the top and one under the benches.
    const under = (dz: number): V3 => [x, at(dz)[1] - 0.03, z + dz];
    const pairs = [[foot(-0.13), under(0.2)], [foot(0.12), under(-0.2)]] as const;
    pairs.forEach(([p, q], i) => {
      const dx = (i - 0.5) * 0.036;
      const wide = 0.036;
      plate(b, [[p[0] + dx, p[1], p[2] - wide], [p[0] + dx, p[1], p[2] + wide]], [[q[0] + dx, q[1], q[2] - wide], [q[0] + dx, q[1], q[2] + wide]], 0.034, LEG);
    });
    b.box([x, seat - 0.05, z], [0.034, 0.07, 0.74], LEG, { bevel: 0.005, rx: -0.1 });
    b.box([x, y - 0.02, z], [0.04, 0.06, 0.6], LEG, { bevel: 0.005, rx: -pitch });
    b.casts = false;
    b.box([x, foot(0)[1] + 0.02, wing.z], [0.085, 0.03, 0.34], S.steel, { bevel: 0.006 });
    for (const dz of [-0.27, -0.135, 0, 0.135, 0.27]) b.box([x, at(dz)[1] + 0.02, z + dz], [0.02, 0.008, 0.02], S.steel, { rx: -pitch });
    b.casts = true;
  });
}
