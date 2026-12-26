import { lerp, steps } from '../../vehicles/mesh/geo.ts';
import type { V3 } from '../../vehicles/mesh/geo.ts';
import { place } from '../../vehicles/mesh/part-builder.ts';
import type { PartBuilder, Transform } from '../../vehicles/mesh/part-builder.ts';
import { S, surf } from '../../vehicles/mesh/surfaces.ts';
import type { Surf } from '../../vehicles/mesh/surfaces.ts';
import { sidePipeAt, SIDE_PIPE_RADIUS, SPORT_RADIUS, sportTips, STACK_RADIUS } from '../parts.ts';
import { bend } from './bench.ts';
import type { Bench, Box } from './bench.ts';

/** Heat-tinted steel, cool to hot. */
const STRAW = surf(0xb99a63, 0.28, 0.95);
const PLUM = surf(0x6d5377, 0.26, 0.95);
const BLUED = surf(0x4a63a0, 0.24, 0.95);

/** Hollow end of a pipe, opening along local +Z at the origin of `xf`. */
function mouth(b: PartBuilder, xf: Transform, r: number, length: number, lip: Surf, body: Surf, sides = 12, flare = 1): void {
  b.within(xf, () => {
    b.lathe([[-length, r * 0.92], [-length * 0.3, r], [-0.004, r * flare], [0, r * flare * 0.98]], sides, (row) => (row > 0 ? lip : body));
    b.lathe([[0, r * flare * 0.98], [0, r * flare * 0.84]], sides, lip);
    b.casts = false;
    b.lathe([[-length * 0.7, r * 0.76], [0, r * flare * 0.84]], sides, S.well, true);
    b.lathe([[-length * 0.7, r * 0.76], [-length * 0.7, 0]], sides, S.well);
    b.casts = true;
  });
}

/** One big transverse silencer with two shy, turned-down tips. */
export function muffler(b: PartBuilder, k: Bench, box: Box): void {
  const pz = k.fit.pipes[0]![2];
  const y = (box.y0 + box.y1) / 2;
  const z = pz - 0.16;
  const r = Math.min(0.06, (box.y1 - box.y0) / 2 - 0.003);
  b.within(place([0, y, z], 0, Math.PI / 2), () => {
    b.lathe([[-0.29, 0], [-0.29, r * 0.8], [-0.275, r * 0.98], [-0.2, r], [0.2, r], [0.275, r * 0.98], [0.29, r * 0.8], [0.29, 0]], 14, (row) => (row === 3 ? S.steel : S.darkSteel));
    b.casts = false;
    for (const x of [-0.13, 0.13]) b.lathe([[x - 0.012, r + 0.003], [x + 0.012, r + 0.003]], 14, S.black);
    b.casts = true;
  });
  b.casts = false;
  b.tube(bend([[0.1, y + 0.01, z - 0.18], [0.1, y + 0.01, z - 0.04]], 0.03), 0.022, S.darkSteel, 7);
  b.mirrored(() => {
    const x = 0.2;
    mouth(b, place([x, y - 0.03, pz + 0.03], 0.55), 0.021, 0.1, S.chrome, S.steel, 9);
    b.tube([[x, y + 0.01, z + 0.03], [x, y + 0.012, pz - 0.05]], 0.018, S.steel, 7);
    // Rubber hangers up to the floor.
    b.box([0.24, y + r + 0.012, z], [0.02, 0.04, 0.02], S.rubber);
  });
  b.casts = true;
}

export function sportPipes(b: PartBuilder, k: Bench): void {
  const [, py, pz] = k.fit.pipes[0]!;
  for (const x of sportTips(k.fit.pipes)) {
    mouth(b, place([x, py, pz + 0.085], -0.03), SPORT_RADIUS, 0.24, PLUM, S.steel, 14, 1.0);
    b.casts = false;
    b.within(place([x, py, pz + 0.085], -0.03), () => {
      b.lathe([[-0.062, SPORT_RADIUS + 0.0012], [-0.03, SPORT_RADIUS + 0.0014]], 14, BLUED);
      b.lathe([[-0.1, SPORT_RADIUS * 0.99 + 0.0012], [-0.062, SPORT_RADIUS + 0.0012]], 14, STRAW);
    });
    b.casts = true;
  }
}

/** A drainpipe with ambitions. */
export function straightPipe(b: PartBuilder, k: Bench, box: Box): void {
  const [x, y, z] = k.fit.pipes[0]!;
  const r = 0.043;
  const tilt = -0.262;
  const end: V3 = [x, y + 0.045, z + 0.215];
  const back = (d: number): V3 => [x, end[1] + Math.sin(tilt) * d, end[2] - Math.cos(tilt) * d];
  b.tube(bend([[x, y - 0.005, box.z0 + 0.01], [x, y - 0.005, z - 0.02], back(0.13)], 0.06), r, S.steel, 10);
  mouth(b, place(end, tilt), 0.05, 0.16, BLUED, STRAW, 14, 1.42);
  b.casts = false;
  // Weld beads and one honest hose clamp.
  b.within(place(back(0.14), tilt), () => b.lathe([[-0.008, r + 0.002], [0, r + 0.007], [0.008, r + 0.002]], 12, PLUM));
  b.within(place([x, y - 0.005, z - 0.22]), () => b.lathe([[-0.014, r + 0.004], [0.014, r + 0.004]], 12, S.chrome));
  b.box([x, y - 0.005 + r + 0.012, z - 0.22], [0.024, 0.016, 0.02], S.steel, { bevel: 0.003 });
  b.casts = true;
}

/** Right-hand side pipe with a slotted heat shield. */
export function sidePipe(b: PartBuilder, k: Bench, box: Box, body: 'street' | 'wide' | 'armor' | null): void {
  const { sill } = k.fit;
  const at = sidePipeAt(body, k.fit);
  const r = SIDE_PIPE_RADIUS;
  const x = at.x;
  const y = Math.max(at.y, box.y0 + r + 0.002);
  const [z0, z1] = [box.z0 + 0.02, box.z1 - 0.01];
  const inside = Math.min(sill.x - 0.03, x - 0.06);
  // Header pokes out behind the front wheel and folds along the sill.
  b.tube(bend([[inside, y + 0.05, z0 + r], [x - 0.02, y + 0.03, z0 + r + 0.01], [x, y, z0 + 0.2], [x, y, z1 - 0.2], [x + 0.004, y, z1 - 0.12]], 0.09), r * 0.8, S.steel, 10);
  b.within(place([x, y, 0]), () => {
    b.lathe([[z0 + 0.22, r * 0.82], [z0 + 0.26, r], [z1 - 0.26, r], [z1 - 0.2, r * 0.82]], 12, S.chrome);
  });
  const turn = 0.8;
  mouth(b, place([x + 0.045, y, z1 - 0.03], 0, turn), r * 0.86, 0.13, BLUED, S.chrome, 12, 1.08);
  b.casts = false;
  const slots = steps(z0 + 0.32, z1 - 0.32, 0.075);
  for (const z of slots) b.box([x + r * 0.93, y + r * 0.32, z], [0.004, 0.012, 0.045], S.well, { rz: 0.32 });
  for (const z of [z0 + 0.3, z1 - 0.3]) {
    b.box([lerp(sill.x, x, 0.4), y + r * 0.6, z], [Math.max(0.05, x - sill.x + 0.02), 0.012, 0.035], S.darkSteel, { bevel: 0.003 });
  }
  b.casts = true;
}

/** Right-hand chimney. */
export function stackPipe(b: PartBuilder, k: Bench, box: Box): void {
  const { x, y, z } = k.fit.stack;
  const r = STACK_RADIUS;
  const top = box.y1 - 0.03;
  const guard = [y + 0.16, top - 0.2] as const;
  // Pipe leans its mouth back over the last hand's width.
  b.tube(bend([[x, y - 0.03, z], [x, top - 0.06, z], [x, top, z + 0.08]], 0.09), r * 0.68, S.chrome, 12);
  mouth(b, place([x, top + 0.004, z + 0.165], -0.12), r * 0.68, 0.14, S.chrome, S.chrome, 12, 1.05);
  b.within(place([x, 0, z], -Math.PI / 2), () => {
    b.lathe([[y - 0.004, r], [y + 0.018, r], [y + 0.03, r * 0.72]], 12, S.darkSteel);
    b.lathe([[guard[0], r * 0.7], [guard[0] + 0.006, r * 0.96], [guard[1] - 0.006, r * 0.96], [guard[1], r * 0.7]], 14, S.chrome);
  });
  b.casts = false;
  // Slots all the way round the heat guard.
  const rows = steps(guard[0] + 0.05, guard[1] - 0.05, 0.085);
  rows.forEach((yy, i) => {
    for (let n = 0; n < 7; n++) {
      const a = ((n + (i % 2) * 0.5) / 7) * Math.PI * 2;
      b.within(place([x, yy, z], 0, a), () => b.box([r * 0.965, 0, 0], [0.004, 0.05, 0.014], S.well));
    }
  });
  // Brace to the bodywork.
  b.tube([[x, guard[0] + 0.04, z], [x - r - 0.02, y + 0.005, z + 0.03]], 0.009, S.darkSteel, 5);
  b.casts = true;
}
