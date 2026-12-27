import type { Stowed } from '../effects/load.ts';
import { ladder, letters } from '../mesh/clutter.ts';
import { curve, linear, steps } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addRoundLamp, addWipers, buildBody, CarKit } from '../mesh/kit.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** The stretch of each side that is only a sheet screwed over the living room. */
const WALL = { z0: -0.9, z1: 3.3, foot: -0.62 };
const FLOOR = -0.66;

const TOILET = surf(0xf4f6f6, 0.25, 0, 0.5);

function toilet(b: PartBuilder): void {
  b.within(place([0, -0.38, 0], -Math.PI / 2), () => {
    b.lathe([[0, 0.12], [0.1, 0.1], [0.2, 0.13], [0.36, 0.2], [0.4, 0.21], [0.4, 0.13], [0.3, 0.1], [0.28, 0]], 20, TOILET);
  });
  b.box([0, 0.2, 0.24], [0.42, 0.4, 0.18], TOILET, { bevel: 0.03 });
  b.box([0, 0.42, 0.24], [0.45, 0.05, 0.21], TOILET, { bevel: 0.015 });
  b.box([0.1, 0.46, 0.24], [0.06, 0.03, 0.06], S.chrome, { bevel: 0.01 });
  // Seat, left up.
  b.within(place([0, 0.2, 0.12], 0.12), () => {
    const ring = (r: number): V3[] => Array.from({ length: 13 }, (_, i): V3 => [Math.cos((i / 12) * Math.PI * 2) * r * 0.9, Math.sin((i / 12) * Math.PI * 2) * r, 0]);
    b.grid([ring(0.19), ring(0.12)], surf(0xe88aa8, 0.5), { dir: [0, 0, -1] });
  });
}

/** Everything the family needs, held together by optimism. The walls are the first to lose it. */
export function buildMotorhome(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const brown = paint(0x7a4526);
  const orange = paint(0xe0812b);
  const built = buildBody(kit, {
    paint: body,
    step: 0.2,
    shell: {
      zf: -3.64,
      zr: 3.68,
      hw: curve([-3.64, 0.98], [-3.2, 1.08], [-2.6, 1.09], [3.68, 1.09]),
      bowF: 0.07,
      bowR: 0.01,
      rF: 0.16,
      rR: 0.07,
      bottom: curve([-3.64, -0.94], [-3.1, -1.0], [3.0, -1.0], [3.68, -0.94]),
      top: () => 0,
      lines: [
        { id: 'sill', y: () => -0.93, gap: true },
        { id: 'bumper', y: () => WALL.foot, gap: true },
        { id: 'stripe', y: () => -0.42, crisp: true },
      ],
      side: () => 0,
      front: linear([-0.95, 0.02], [-0.6, 0], [0, 0.03]),
      rear: () => 0,
      edge: 0.03,
      gapWidth: 0.013,
      rowStep: 0.16,
      arches: [
        { z: -2.5, y: -1.2, r: 0.47 },
        { z: 1.6, y: -1.2, r: 0.47 },
      ],
    },
    cabin: {
      zw: -3.5,
      bowW: 0.12,
      zrf: -3.26,
      bowRf: 0.1,
      zrr: 3.58,
      bowRr: 0.01,
      zbl: 3.61,
      bowBl: 0.01,
      ledge: () => 0.015,
      rise: 0.004,
      roofHW: () => 1.03,
      roofY: curve([-3.3, 0.98], [-2.6, 1.08], [3.6, 1.06]),
      roofCrown: 0.09,
      roofEdge: 0.09,
      bulge: 0.006,
      pillarA: 0.07,
      pillarC: 0.34,
      nodes: [
        { zb: -3.26, zt: -3.02 },
        { zb: -2.08, zt: -2.08 },
        { zb: -1.8, zt: -1.8 },
        { zb: -1.28, zt: -1.28 },
        { zb: WALL.z0, zt: WALL.z0 },
        { zb: WALL.z1, zt: WALL.z1 },
      ],
      spans: ['paint', { pane: 4, part: 'fixed' }, 'paint', { pane: 2, part: 'door' }, 'paint', 'open', 'paint'],
      glass: [0.08, 0.84],
      seal: 0.024,
    },
    hole: (c) => c.above('bumper') && c.z > WALL.z0 && c.z < WALL.z1 && c.x > 0.9,
    skin: (c) => (!c.above('sill') ? S.black : c.above('bumper') && !c.above('stripe') && Math.abs(c.z) > 3.5 ? brown : body),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -1.9, z1: -1.16 },
    bumperFEnd: -3.16,
    bumperREnd: 3.5,
    hood: null,
    trunk: null,
    hoodBump: () => 0,
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);

  kit.both(() => {
    // Face: a grin of a grille between twin round lamps, stripes meeting in a point.
    shell.patch(b, { s0: 0, s1: fx(0.44), y0: -0.55, y1: -0.3, off: 0.02, surf: S.chrome, bevel: 0.014 });
    shell.patch(b, { s0: 0, s1: fx(0.42), y0: -0.53, y1: -0.32, off: 0.025, base: 0.01, surf: S.well, bevel: 0.006 });
    for (let i = 0; i < 4; i++) shell.patch(b, { s0: 0, s1: fx(0.42), y0: -0.51 + i * 0.05, y1: -0.49 + i * 0.05, off: 0.034, base: 0.014, surf: S.chrome, bevel: 0.005 });
    addRoundLamp(b, shell.point(fx(0.56), -0.43, 0.02), 0.095, S.headR);
    addRoundLamp(b, shell.point(fx(0.77), -0.43, 0.02), 0.095, S.headR);
    shell.patch(b, { s0: fx(0.48), s1: fx(0.84), y0: -0.6, y1: -0.555, off: 0.02, surf: S.amberR, bevel: 0.008 });
    shell.patch(b, { s0: 0, s1: fx(0.9), y0: (t) => -0.2 + t * 0.09, y1: (t) => -0.12 + t * 0.09, off: 0.006, surf: orange, bevel: 0.002 });
    shell.patch(b, { s0: 0, s1: fx(0.9), y0: (t) => -0.11 + t * 0.09, y1: (t) => -0.07 + t * 0.09, off: 0.006, surf: brown, bevel: 0.002 });
    shell.patch(p.bumperF, { s0: 0, s1: z(-3.2), y0: -0.84, y1: -0.67, off: 0.05, base: -0.004, surf: S.chrome, bevel: 0.03, rows: 2 });
    shell.patch(p.bumperR, { s0: z(3.52), s1: shell.length, y0: -0.84, y1: -0.67, off: 0.05, base: -0.004, surf: S.chrome, bevel: 0.03, rows: 2 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.06, 0.016, body);
    shell.wells(b, 0.6, S.black);
    shell.undertray(b, 0.6);
    shell.backing(b, 0, z(-3.18), -0.92, -0.64, 0.06);
    shell.backing(b, z(3.52), shell.length, -0.92, -0.64, 0.06);
    b.box([0.5, -1.04, 0], [0.12, 0.16, 6.2], S.under, { bevel: 0.02 });
    // Step under the door, waste tank, mud flaps.
    b.box([0.98, -1.12, -1.5], [0.3, 0.05, 0.55], S.steel, { bevel: 0.012 });
    b.box([0.72, -1.14, 0.2], [0.5, 0.26, 1.2], surf(0x8a8f94, 0.6), { bevel: 0.05 });
    b.box([0.9, -1.22, 2.24], [0.36, 0.42, 0.016], S.rubber);
    shell.patch(p.doorR, { s0: z(-1.34), s1: z(-1.22), y0: -0.2, y1: -0.16, off: 0.024, surf: S.chrome, bevel: 0.008 });
    // Tail lamps, and marker lamps along the roof.
    shell.patch(b, { s0: rx(0.98), s1: rx(0.8), y0: -0.56, y1: -0.4, off: 0.02, surf: S.tailR, bevel: 0.012 });
    shell.patch(b, { s0: rx(0.98), s1: rx(0.8), y0: -0.38, y1: -0.3, off: 0.02, surf: S.amberR, bevel: 0.01 });
    for (const x of [0.28, 0.72]) b.box([x, 1.13 - x * 0.04, -3.1], [0.1, 0.045, 0.06], surf(0xffa51f, 0.3, 0, 0.6), { bevel: 0.012 });
  });
  p.bumperR.within(place([-0.2, -0.78, 3.755]), () => letters(p.bumperR, 'HONK IF PARTS FALL OFF', 0.07, S.black));

  // ---------------------------------------------------------------- the house
  b.isStandIn = true;
  const wood = surf(0x9a6b3e, 0.7);
  const cloth = surf(0xc7663a, 0.9);
  const tile = surf(0x9fd4d8, 0.35);
  const lino = surf(0xb9a987, 0.8);
  b.quad([-1.05, FLOOR, -3.3], [1.05, FLOOR, -3.3], [1.05, FLOOR, 3.56], [-1.05, FLOOR, 3.56], lino, { dir: [0, 1, 0] });
  b.quad([-1.0, 1.03, -3.1], [1.0, 1.03, -3.1], [1.0, 1.03, 3.5], [-1.0, 1.03, 3.5], surf(0xe8e2d2, 0.9), { dir: [0, -1, 0] });
  b.quad([-1.05, FLOOR, 3.55], [1.05, FLOOR, 3.55], [1.0, 0.1, 3.55], [-1.0, 0.1, 3.55], wood, { dir: [0, 0, -1] });
  b.quad([-1.05, FLOOR, -3.35], [1.05, FLOOR, -3.35], [1.05, 0, -3.42], [-1.05, 0, -3.42], S.cabin, { dir: [0, 0, 1] });
  // Frame between the walls, so that the roof has something to stand on.
  kit.both(() => {
    for (const zz of [WALL.z0 + 0.02, 0.5, 1.9, WALL.z1 - 0.02]) b.box([1.005, 0.2, zz], [0.045, 1.7, 0.05], wood);
    b.box([0.995, 1.0, (WALL.z0 + WALL.z1) / 2], [0.05, 0.05, WALL.z1 - WALL.z0], wood);
    // Cab seats.
    b.box([0.5, FLOOR + 0.42, -2.6], [0.52, 0.16, 0.5], cloth, { bevel: 0.05 });
    b.box([0.5, FLOOR + 0.86, -2.3], [0.52, 0.82, 0.14], cloth, { bevel: 0.05, rx: 0.14 });
  });
  b.box([0, -0.08, -3.2], [1.9, 0.2, 0.34], S.black, { bevel: 0.05 });
  // Kitchen along the left, with the kettle on.
  b.box([-0.74, FLOOR + 0.42, 0.3], [0.52, 0.84, 1.5], wood, { bevel: 0.01 });
  b.box([-0.74, FLOOR + 0.86, 0.3], [0.56, 0.04, 1.54], surf(0xe9e4d4, 0.4), { bevel: 0.01 });
  b.box([-0.74, FLOOR + 0.89, 0.0], [0.4, 0.02, 0.5], S.black);
  b.within(place([-0.74, FLOOR + 0.9, 0.12], -Math.PI / 2), () => b.lathe([[0, 0.1], [0.1, 0.1], [0.17, 0.05], [0.2, 0.02], [0.2, 0]], 14, surf(0xd8443c, 0.3, 0, 0.6)));
  b.box([-0.86, 0.78, 0.3], [0.3, 0.42, 1.5], wood, { bevel: 0.01 });
  for (const zz of [-0.2, 0.3, 0.8]) b.box([-0.475, FLOOR + 0.42, zz], [0.012, 0.7, 0.44], surf(0xb98a56, 0.6), { bevel: 0.004 });
  // Table and bench on the right.
  b.box([0.7, FLOOR + 0.68, -0.1], [0.56, 0.04, 0.7], wood, { bevel: 0.012 });
  b.box([0.7, FLOOR + 0.34, -0.1], [0.06, 0.66, 0.06], S.steel);
  for (const zz of [-0.68, 0.5]) {
    b.box([0.7, FLOOR + 0.24, zz], [0.6, 0.44, 0.38], cloth, { bevel: 0.05 });
    b.box([0.7, FLOOR + 0.64, zz + (zz < 0 ? -0.15 : 0.17)], [0.6, 0.5, 0.1], cloth, { bevel: 0.04 });
  }
  // Bathroom: three tiled walls, a basin, and a curtain that hides nothing.
  const [w0, w1] = [1.0, 2.2];
  b.quad([0.16, FLOOR, w0], [1.02, FLOOR, w0], [1.0, 1.02, w0], [0.16, 1.02, w0], tile, { dir: [0, 0, 1] });
  b.quad([0.16, FLOOR, w1], [1.02, FLOOR, w1], [1.0, 1.02, w1], [0.16, 1.02, w1], tile, { dir: [0, 0, -1] });
  b.quad([0.16, FLOOR, w0], [0.16, FLOOR, w1], [0.16, 1.02, w1], [0.16, 1.02, w0], tile, { dir: [1, 0, 0] });
  b.quad([0.15, FLOOR, w0], [0.15, FLOOR, w1], [0.15, 1.02, w1], [0.15, 1.02, w0], wood, { dir: [-1, 0, 0] });
  b.box([0.34, 0.1, w1 - 0.2], [0.34, 0.1, 0.3], TOILET, { bevel: 0.04 });
  b.quad([0.18, 0.3, w1 - 0.012], [0.5, 0.3, w1 - 0.012], [0.5, 0.75, w1 - 0.012], [0.18, 0.75, w1 - 0.012], S.chrome, { dir: [0, 0, -1] });
  const folds = steps(0, 1, 0.1).map((t, i): V3 => [0.9 + (i % 2) * 0.05, 0, w0 + 0.03 + t * 0.4]);
  for (const dir of [1, -1]) b.grid([folds.map((q): V3 => [q[0], FLOOR + 0.1, q[2]]), folds.map((q): V3 => [q[0], 0.92, q[2]])], (_i, j) => (j % 4 < 2 ? surf(0xffd21f, 0.7) : surf(0xf6f1e2, 0.7)), { dir: [dir, 0, 0] });
  // Bed, unmade, across the back.
  b.box([0, FLOOR + 0.24, 2.86], [2.0, 0.46, 1.24], wood, { bevel: 0.01 });
  b.box([0, FLOOR + 0.54, 2.86], [1.96, 0.16, 1.2], surf(0xf1ece0, 0.9), { bevel: 0.05 });
  b.box([0.12, FLOOR + 0.64, 2.76], [1.5, 0.12, 0.96], surf(0x5a8fc0, 0.9), { bevel: 0.05, ry: 0.08 });
  for (const x of [-0.5, 0.5]) b.box([x, FLOOR + 0.68, 3.32], [0.6, 0.14, 0.3], surf(0xf6f1e2, 0.9), { bevel: 0.06 });
  b.isStandIn = false;

  // ---------------------------------------------------------------- what comes off
  kit.fixturePair('wall', (f) => {
    f.lining = surf(0xc9a878, 0.9);
    const rows = [[1.1, WALL.foot - 0.02], [1.1, -0.42], [1.1, -0.2], [1.098, 0], [1.085, 0.3], [1.068, 0.6], [1.055, 0.85], [1.05, 1.06], [1.03, 1.1]] as const;
    const zs = steps(WALL.z0 - 0.015, WALL.z1 + 0.015, 0.3);
    f.grid(rows.map(([x, y]) => zs.map((zz): V3 => [x, y, zz])), body, { dir: [1, 0, 0] });
    f.lining = null;
    // Folded edges, front and back.
    for (const zz of [zs[0]!, zs[zs.length - 1]!]) f.grid(rows.map(([x, y]): V3[] => [[x, y, zz], [x - 0.07, y, zz]]), body, { dir: [0, 0, zz < 0 ? -1 : 1] });
    f.box([1.108, WALL.foot - 0.005, (WALL.z0 + WALL.z1) / 2], [0.02, 0.04, WALL.z1 - WALL.z0], S.chrome);
    // Windows, and a frosted one where it matters.
    for (const [z0, z1, y0, y1, pane] of [[-0.62, 0.72, 0.16, 0.74, surf(0x1b252b, 0.08, 0, 0.7)], [1.36, 1.86, 0.36, 0.76, surf(0xc9dde2, 0.6)], [2.35, 3.1, 0.2, 0.74, surf(0x1b252b, 0.08, 0, 0.7)]] as const) {
      const c: V3 = [1.082, (y0 + y1) / 2, (z0 + z1) / 2];
      f.box(c, [0.045, y1 - y0 + 0.07, z1 - z0 + 0.07], S.steel, { bevel: 0.012, rz: 0.055 });
      f.box([c[0] + 0.006, c[1], c[2]], [0.045, y1 - y0, z1 - z0], pane, { bevel: 0.008, rz: 0.055 });
    }
  });
  kit.fixture('awning', (f) => {
    // Somebody forgot to roll it in.
    const red = surf(0xd2442f, 0.85);
    const cream = surf(0xf6efdc, 0.85);
    f.lining = cream;
    const zs = steps(-0.5, 2.9, 0.2);
    f.grid([[1.1, 1.04], [1.36, 0.93], [1.6, 0.8]].map(([x, y]) => zs.map((zz): V3 => [x!, y!, zz])), (_i, j) => (j % 2 ? cream : red), { dir: [0.3, 1, 0] });
    f.grid([[1.6, 0.8], [1.61, 0.69]].map(([x, y], i) => zs.map((zz, j): V3 => [x!, y! - (i && j % 2 ? 0.035 : 0), zz])), (_i, j) => (j % 2 ? cream : red), { dir: [1, 0, 0] });
    f.lining = null;
    f.tube([[1.115, 1.045, -0.52], [1.115, 1.045, 2.92]], 0.045, S.plate, 7);
    for (const zz of [-0.44, 2.84]) f.tube([[1.11, 0.5, zz], [1.58, 0.79, zz]], 0.016, S.steel, 5);
  });
  kit.fixture('ac', (f) => {
    f.box([0, 1.27, 0.2], [0.72, 0.24, 0.86], S.plate, { bevel: 0.06 });
    f.box([0, 1.29, -0.24], [0.5, 0.12, 0.02], S.black);
    f.within(place([0, 1.395, 0.24], -Math.PI / 2), () => f.lathe([[0, 0.24], [0.02, 0.22], [0.02, 0.07], [0.03, 0.05], [0.03, 0]], 18, (i) => (i === 1 ? S.black : S.steel)));
  });
  kit.fixture('dish', (f) => {
    f.tube([[0.4, 1.12, 1.9], [0.4, 1.42, 1.9]], 0.03, S.steel, 6);
    f.within(place([0.4, 1.56, 1.86], 0.5, 0.35), () => {
      for (const s of [1, -1]) f.lathe([[-0.02, 0.36], [0.06, 0.24], [0.1, 0]].map(([d, r]): [number, number] => [d!, r!]), 16, s > 0 ? S.plate : surf(0xd8dcdf, 0.5), s < 0);
      f.tube([[0, -0.32, 0], [0, -0.05, -0.34]], 0.012, S.steel, 5);
      f.box([0, -0.05, -0.34], [0.07, 0.07, 0.09], S.black, { bevel: 0.015 });
    });
  });
  kit.fixture('spare', (f) => {
    f.within(place([-0.45, -0.12, 3.68]), () => {
      f.lathe([[0, 0.36], [0.02, 0.385], [0.17, 0.385], [0.2, 0.35], [0.205, 0]], 18, (i) => (i < 3 ? S.black : surf(0xffd21f, 0.5)));
      // It is having a lovely time.
      for (const x of [-0.12, 0.12]) f.box([x, 0.1, 0.207], [0.05, 0.1, 0.012], S.black, { bevel: 0.004 });
      f.tube(steps(Math.PI * 1.12, Math.PI * 1.88, 0.3).map((t): V3 => [Math.cos(t) * 0.22, Math.sin(t) * 0.22 + 0.02, 0.207]), 0.016, S.black, 4);
    });
  });
  kit.fixture('ladder', (f) => {
    ladder(f, [0.62, -0.5, 3.79], [0.62, 1.16, 3.79], [1, 0, 0], 0.4, S.steel, 0.28, [0.035, 0.035, 0.035]);
    for (const x of [0.42, 0.82]) {
      f.tube([[x, 1.14, 3.79], [x, 1.26, 3.7], [x, 1.24, 3.42]], 0.018, S.steel, 5);
      for (const y of [-0.42, 0.6]) f.tube([[x, y, 3.79], [x, y, 3.68]], 0.014, S.steel, 4);
    }
  });

  addMirror(kit, [1.3, 0.2, -3.42], [0.17, 0.42, 0.09], S.black, [1.02, 0.34, -3.34]);
  addPlate(p.bumperF, [0, -0.755, -3.712], false, 0, 0.36);
  addPlate(b, [0.12, -0.5, 3.69], true, 0, 0.36);
  addExhaust(b, [0.62, -1.0, 3.62], 0.035);
  addWipers(kit, screen, [-0.62, 0.04], 0.42, 0.3);

  const roll = new PartBuilder();
  roll.within(place([0, 0, 0], -Math.PI / 2), () => {
    roll.lathe([[-0.055, 0.025], [-0.055, 0.065], [0.055, 0.065], [0.055, 0.025]], 10, surf(0xf7f5ee, 0.95));
    roll.lathe([[-0.055, 0.025], [0.055, 0.025]], 8, surf(0xb98a55, 0.9), true);
  });
  // The end of the paper.
  roll.lining = surf(0xf7f5ee, 0.95);
  roll.grid([[-0.05, 0.05]].flatMap(() => [[0.065, 0], [0.075, -0.08], [0.06, -0.17]].map(([x, y]) => [-0.055, 0.055].map((q): V3 => [x!, y! * 0.9, q]))), surf(0xf7f5ee, 0.95), { dir: [1, 0, 0] });
  roll.lining = null;
  const rolls = Array.from({ length: 26 }, (_, i): Stowed => ({
    gate: i % 3 ? 'wall_r' : 'wall_l',
    at: [(i % 3 ? 0.62 : -0.62) + ((i * 0.31) % 0.3), -0.4 + ((i * 0.37) % 1.1), 1.2 + ((i * 0.29) % 0.9)],
    turn: i * 1.9,
    out: [i % 3 ? 1 : -1, 0.7, Math.sin(i * 2.3) * 0.6],
  }));
  const throne = new PartBuilder();
  toilet(throne);

  return {
    ...bakeParts(kit),
    loads: [
      { mesh: roll.build(), half: [0.065, 0.055, 0.065], bounce: 0.45, items: rolls },
      { mesh: throne.build(), half: [0.21, 0.4, 0.26], bounce: 0.2, items: [{ gate: 'wall_r', at: [0.66, FLOOR + 0.42, 1.62], turn: -Math.PI / 2, out: [1, 0.7, 0] }] },
    ],
    wheel: buildWheel({ radius: 0.39, width: 0.26, rim: 0.62, spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.03, dishRim: 0.05, hubRadius: 0.08, spoke: surf(0xe9e4d4, 0.45, 0, 0.5), lip: S.chrome, hub: S.chrome, cap: S.chrome }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -1.0,
      y1: 1.15,
      isLarge: true,
      flank: (l) => {
        // Three stripes that set off along the side and then lose interest.
        const band = (y: number, w: number, tint: string): void => {
          const top: [number, number][] = [[-3.64, y + 0.09], [-1.0, y], [1.4, y], [2.5, y + 0.42], [3.7, y + 0.95]];
          l.poly([...top, ...top.map(([a, c]): [number, number] => [a, c - w]).reverse()], tint);
        };
        band(-0.16, 0.13, '#7a4526');
        band(-0.3, 0.09, '#e0812b');
        band(-0.41, 0.05, '#f0c04a');
        l.text('Dunroamin', 2.55, -0.2, 0.2, '#7a4526', 'italic 900', 1.3);
        l.text('28', -2.55, -0.3, 0.2, '#e9e2cf', '900');
      },
      top: (l) => {
        l.across('IS THIS THE RIGHT WAY UP?', 2.9, 0.17, '#7a4526', 1.8);
      },
    },
    hinge: { hood: [0, 0, -3.5], trunk: [0, 1.0, 3.6], doorR: [1.09, 0, -1.9] },
    engine: [0, -0.5, -3.3],
    exhausts: [[0.62, -1.0, 3.64]],
    suspension: { mountX: 0.6, mountY: -0.72, armX: 0.2, armY: -1.14, springRadius: 0.055 },
    chipColors: [color, 0x7a4526, 0xe0812b],
  };
}
