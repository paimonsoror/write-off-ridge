import type { Stowed } from '../effects/load.ts';
import { curve, linear, steps } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import type { CabinSpan } from '../mesh/cabin.ts';
import { addExhaust, addMirror, addPlate, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

const GOLD = surf(0xf0c04a, 0.2, 0.9, 0.3);
const PANE_LONG = 0.56;
const POST = 0.055;
const FIRST = -0.98;
const PANES = [4, 4, 6, 6, 8, 8] as const;

/** Eight and a half metres of prom night on a wheelbase that was never meant to be this long. */
export function buildLimo(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const nodes = [{ zb: -2.28, zt: -1.92 }, { zb: -1.1, zt: -1.1 }];
  const spans: CabinSpan[] = ['paint', { pane: 2, part: 'door' }];
  PANES.forEach((pane, i) => {
    const z = FIRST + i * (PANE_LONG + POST);
    nodes.push({ zb: z, zt: z }, { zb: z + PANE_LONG, zt: z + PANE_LONG - (i === PANES.length - 1 ? 0.12 : 0) });
    spans.push('black', { pane, part: 'fixed' });
  });
  spans.push('paint');
  const crease = curve([-4.2, -0.1], [-2.8, -0.05], [2.8, -0.05], [4.2, -0.1]);
  const built = buildBody(kit, {
    paint: body,
    step: 0.12,
    shell: {
      zf: -4.2,
      zr: 4.2,
      hw: curve([-4.2, 0.84], [-3.3, 0.93], [-2.4, 0.915], [2.4, 0.915], [3.3, 0.93], [4.2, 0.85]),
      bowF: 0.09,
      bowR: 0.06,
      rF: 0.13,
      rR: 0.12,
      bottom: curve([-4.2, -0.36], [-3.6, -0.44], [-2.5, -0.47], [2.5, -0.47], [3.6, -0.44], [4.2, -0.34]),
      top: curve([-4.2, -0.02], [-3.4, 0.05], [-2.6, 0.08], [2.8, 0.09], [3.6, 0.07], [4.2, 0.0]),
      lines: [
        { id: 'sill', y: () => -0.4, gap: true },
        { id: 'bumper', y: linear([-3.9, -0.2], [-3.5, -0.23], [3.5, -0.23], [3.9, -0.2]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? (y - c) * 0.22 : ((c - y) / 0.4) ** 2 * 0.045;
      },
      front: linear([-0.4, 0.07], [-0.2, 0], [0, 0.03]),
      rear: linear([-0.4, 0.06], [-0.15, 0], [0, 0.03]),
      edge: 0.035,
      gapWidth: 0.01,
      arches: [
        { z: -3.1, y: -0.41, r: 0.4 },
        { z: 3.1, y: -0.41, r: 0.4 },
      ],
    },
    cabin: {
      zw: -2.68,
      bowW: 0.16,
      zrf: -2.0,
      bowRf: 0.06,
      zrr: 2.4,
      bowRr: 0.04,
      zbl: 3.02,
      bowBl: 0.12,
      ledge: () => 0.05,
      rise: 0.006,
      roofHW: curve([-2.0, 0.66], [-1.2, 0.69], [1.8, 0.69], [2.4, 0.65]),
      roofY: curve([-2.0, 0.46], [-1.2, 0.5], [1.8, 0.5], [2.4, 0.46]),
      roofCrown: 0.03,
      roofEdge: 0.055,
      bulge: 0.014,
      pillarA: 0.05,
      pillarC: 0.16,
      nodes,
      spans,
      glass: [0.05, 0.9],
      seal: 0.016,
    },
    skin: (c) => (c.above('sill') ? body : S.chrome),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -2.3, z1: -1.06 },
    seams: [2.46],
    bumperFEnd: -3.62,
    bumperREnd: 3.62,
    hood: { x: 0.74, z: -4.02 },
    trunk: { x: 0.72, z: 4.02 },
    hoodBump: (u, _z, v) => 0.05 * (1 - u ** 4) * Math.min(1, v * 5) + (u < 0.24 ? 0.014 : 0),
    tailBump: (u, _z, v) => 0.03 * (1 - u ** 4) * Math.min(1, v * 5),
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);
  const neon = S.neon;

  kit.both(() => {
    // Upright temple of a grille between quad lamps.
    b.box([0.12, -0.04, -4.22], [0.24, 0.26, 0.07], S.chrome, { bevel: 0.02 });
    for (const x of [0.03, 0.09, 0.15]) b.box([x, -0.045, -4.262], [0.018, 0.2, 0.02], S.steel, { bevel: 0.004 });
    b.box([0.2, -0.045, -4.258], [0.02, 0.2, 0.012], S.well);
    shell.patch(b, { s0: fx(0.3), s1: fx(0.52), y0: -0.15, y1: -0.02, off: 0.016, surf: S.headR, bevel: 0.012 });
    shell.patch(b, { s0: fx(0.55), s1: fx(0.76), y0: -0.15, y1: -0.02, off: 0.016, surf: S.headR, bevel: 0.012 });
    shell.patch(b, { s0: fx(0.8), s1: z(-3.98), y0: -0.14, y1: -0.03, off: 0.014, surf: S.amberR, bevel: 0.01, step: 0.04 });
    for (const [part, s0, s1] of [[p.bumperF, 0, z(-3.66)], [p.bumperR, z(3.66), shell.length]] as const) shell.patch(part, { s0, s1, y0: -0.34, y1: -0.24, off: 0.04, base: -0.004, surf: S.chrome, bevel: 0.02, rows: 2, step: 0.06 });
    // One long bright line down each side, and the neon under it.
    const mould = { y0: -0.2, y1: -0.175, off: 0.014, surf: S.chrome, bevel: 0.005 };
    shell.patch(p.doorR, { s0: z(-2.29), s1: z(-1.07), ...mould });
    shell.patch(b, { s0: z(-1.05), s1: z(2.64), ...mould });
    // In lengths, so that it can sag along with the rest.
    b.tube(steps(-2.55, 2.55, 0.42).map((zz): V3 => [0.84, -0.488, zz]), 0.018, neon, 6);
    b.box([0.45, -0.46, -3.96], [0.86, 0.025, 0.03], neon, { bevel: 0.006 });
    b.box([0.45, -0.45, 3.98], [0.86, 0.025, 0.03], neon, { bevel: 0.006 });
    for (const [part, z0] of [[p.doorR, -1.24], [b, 2.2]] as const) shell.patch(part, { s0: z(z0), s1: z(z0 + 0.14), y0: -0.02, y1: 0.012, off: 0.018, surf: S.chrome, bevel: 0.007 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.03, 0.014, S.chrome);
    shell.wells(b, 0.52, S.black);
    shell.undertray(b, 0.52);
    shell.backing(b, 0, z(-3.64), -0.36, -0.21, 0.05);
    shell.backing(b, z(3.64), shell.length, -0.35, -0.21, 0.05);
    // Full-width tail lamp.
    shell.patch(b, { s0: rx(0.78), s1: rx(0.3), y0: -0.15, y1: -0.05, off: 0.016, surf: S.tailR, bevel: 0.01 });
    shell.patch(b, { s0: rx(0.27), s1: shell.length, y0: -0.15, y1: -0.05, off: 0.012, surf: S.chrome, bevel: 0.01 });
    // Chrome hub-to-hub trim round the roof.
    b.tube([[0.7, 0.505, -1.9], ...steps(-1.2, 1.8, 0.42).map((zz): V3 => [0.725, 0.53, zz]), [0.69, 0.49, 2.36]], 0.008, S.chrome, 4);
  });
  p.hood.box([0, 0.075, -4.0], [0.03, 0.02, 0.14], S.chrome, { bevel: 0.006 });

  // ---------------------------------------------------------------- what comes off
  kit.fixture('tiara', (f) => {
    // Prom queen, by a landslide.
    const n = 20;
    const base = Array.from({ length: n + 1 }, (_, i): V3 => [Math.sin((i / n) * Math.PI * 2) * 0.4, 0.55, -0.6 - Math.cos((i / n) * Math.PI * 2) * 0.3]);
    f.lining = GOLD;
    f.grid([base, base.map((q, i): V3 => [q[0] * 1.1, 0.68 + (i % 4 === 2 ? 0.24 : i % 2 ? 0.07 : 0), -0.6 + (q[2] + 0.6) * 1.1])], GOLD, { out: [0, 0.6, -0.6] });
    f.lining = null;
    f.tube(base.slice(0, n), 0.02, GOLD, 5, true);
    for (let i = 2; i < n; i += 4) {
      const q = base[i]!;
      const gem = [surf(0xff4fa3, 0.1, 0, 1), surf(0x5ad1ff, 0.1, 0, 1)][(i / 2) % 2 ? 0 : 1]!;
      f.box([q[0] * 1.12, 0.93, -0.6 + (q[2] + 0.6) * 1.12], [0.05, 0.06, 0.05], gem, { bevel: 0.02, ry: i });
      f.box([q[0] * 1.07, 0.64, -0.6 + (q[2] + 0.6) * 1.07], [0.05, 0.05, 0.05], gem, { bevel: 0.02, ry: i });
    }
  });
  kit.fixture('sunroof', (f) => {
    f.box([0, 0.545, 0.6], [0.78, 0.02, 0.92], S.black, { bevel: 0.006 });
    f.within(place([0, 0.56, 1.04], 0.3), () => {
      f.box([0, 0.012, -0.44], [0.74, 0.02, 0.88], surf(0x1b252b, 0.06, 0, 0.9), { bevel: 0.006 });
    });
    for (const x of [-0.3, 0.3]) f.tube([[x, 0.55, 0.3], [x, 0.76, 0.32]], 0.01, S.steel, 4);
  });
  kit.fixture('aerial', (f) => {
    // Boomerang. It did receive a channel once.
    f.tube([[0, 0.1, 3.42], [0, 0.34, 3.44]], 0.016, S.chrome, 5);
    for (const s of [-1, 1]) f.within(place([s * 0.2, 0.38, 3.5], 0, s * -0.42, s * 0.16), () => f.box([0, 0, 0], [0.46, 0.026, 0.1], S.black, { bevel: 0.01 }));
  });
  kit.fixture('ribbon', (f) => {
    const satin = surf(0xff3f93, 0.3, 0, 0.5);
    f.lining = satin;
    for (const s of [-1, 1]) {
      const loop = steps(0, Math.PI * 2, 0.45).map((t): V3 => [s * (0.24 - Math.cos(t) * 0.22), 0.2 + Math.sin(t) * 0.075, -3.36]);
      f.grid([loop.map((q): V3 => [q[0], q[1], q[2] - 0.09]), loop.map((q): V3 => [q[0], q[1], q[2] + 0.09])], satin, { out: [s * 0.24, 0.2, -3.36] });
      // Tails down over the wings.
      f.grid([[0.04, 0.19, 0], [0.4, 0.15, 0.1], [0.74, 0.11, 0.24]].map(([x, y, dz]) => [-0.06, 0.06].map((q): V3 => [s * x!, y!, -3.3 + dz! + q])), satin, { dir: [0, 1, 0] });
    }
    f.lining = null;
    f.box([0, 0.195, -3.36], [0.1, 0.1, 0.2], satin, { bevel: 0.04 });
  });
  kit.fixture('cans', (f) => {
    for (let i = 0; i < 5; i++) {
      const x = -0.5 + i * 0.25;
      const len = 0.34 + ((i * 0.37) % 1) * 0.3;
      f.tube([[x * 0.5, -0.3, 4.22], [x * 0.8, -0.44, 4.22 + len * 0.5], [x, -0.49, 4.22 + len]], 0.006, S.plate, 3);
      f.within(place([x, -0.5, 4.28 + len], 0.15, i * 0.7), () => f.lathe([[-0.07, 0], [-0.07, 0.05], [0.07, 0.05], [0.07, 0]], 14, (r) => (r === 1 ? [surf(0xd2442f, 0.4), surf(0x5aa9e6, 0.4)][i % 2]! : S.steel)));
    }
  });

  addMirror(kit, [1.0, 0.2, -2.2], [0.14, 0.1, 0.07], body, [0.88, 0.13, -2.2]);
  addPlate(p.bumperF, [0, -0.29, -4.25], false, 0, 0.32);
  addPlate(p.trunk, [0, 0.0, 4.2], true, 0, 0.32);
  addExhaust(b, [0.6, -0.42, 4.1], 0.032);
  addExhaust(b, [-0.6, -0.42, 4.1], 0.032);
  addWipers(kit, screen, [-0.44, 0.04], 0.24, 0.24);

  const leather = surf(0xe9dcc6, 0.6);
  buildInterior(kit, { floor: -0.38, waist: 0.02, z0: -2.6, z1: 2.8, hw: 0.78, seatZ: -1.62, seatX: 0.38, seatH: 0.5, dashZ: -2.38, trim: leather });
  b.isStandIn = true;
  // Party in the back: one endless sofa, a bar, and lights along the floor.
  b.box([-0.56, -0.14, 0.6], [0.4, 0.26, 3.4], leather, { bevel: 0.05 });
  b.box([-0.74, 0.1, 0.6], [0.12, 0.34, 3.4], leather, { bevel: 0.04 });
  b.box([0, -0.14, 2.3], [1.4, 0.26, 0.46], leather, { bevel: 0.05 });
  b.box([0, 0.1, 2.56], [1.4, 0.36, 0.13], leather, { bevel: 0.04, rx: 0.2 });
  b.box([0.6, -0.1, 0.2], [0.3, 0.42, 1.8], surf(0x5a2f1c, 0.3, 0, 0.5), { bevel: 0.02 });
  for (let i = 0; i < 6; i++) b.box([0.58, 0.16, -0.5 + i * 0.27], [0.045, 0.13, 0.045], [surf(0x3f8f5a, 0.15, 0, 0.8), GOLD, surf(0xc22a4a, 0.15, 0, 0.8)][i % 3]!, { bevel: 0.012 });
  b.box([0.42, -0.3, 0.2], [0.02, 0.03, 1.8], neon);
  b.box([-0.34, -0.3, 0.6], [0.02, 0.03, 3.3], neon);
  b.isStandIn = false;
  buildBay(kit, { z0: -4.0, z1: -2.76, hw: 0.62, floor: -0.34, top: 0.0, engine: true, accent: 0xf0c04a });
  buildBay(kit, { z0: 3.08, z1: 4.0, hw: 0.62, floor: -0.3, top: 0.02, engine: false, accent: 0 });

  const bottle = new PartBuilder();
  bottle.within(place([0, -0.15, 0], -Math.PI / 2), () => {
    bottle.lathe([[0, 0], [0, 0.045], [0.15, 0.045], [0.21, 0.018], [0.24, 0.018]], 10, surf(0x1f5a35, 0.12, 0, 0.8));
    bottle.lathe([[0.235, 0.02], [0.3, 0.02], [0.305, 0]], 10, GOLD);
    bottle.lathe([[0.05, 0.0465], [0.12, 0.0465]], 10, surf(0xf3ead2, 0.7));
  });
  const bottles = Array.from({ length: 20 }, (_, i): Stowed => ({
    gate: i % 4 ? 'trunk' : 'sunroof',
    at: i % 4 ? [((i * 0.43) % 1.1) - 0.55, -0.12, 3.3 + ((i * 0.29) % 0.6)] : [((i * 0.31) % 0.5) - 0.25, 0.4, 0.6],
    turn: i * 1.3,
    out: i % 4 ? [Math.sin(i * 2.1) * 0.5, 1, 0.8] : [Math.sin(i * 1.7) * 0.6, 1.2, 0.3],
  }));
  const ball = new PartBuilder();
  const facets = steps(0, Math.PI, Math.PI / 8).map((a) => Array.from({ length: 15 }, (_, i): V3 => [Math.sin(a) * Math.cos((i / 14) * Math.PI * 2) * 0.22, Math.cos(a) * 0.22, Math.sin(a) * Math.sin((i / 14) * Math.PI * 2) * 0.22]));
  ball.grid(facets, (i, j) => ((i + j) % 3 ? S.chrome : surf(0xb9c4e8, 0.1, 1)), { out: [0, 0, 0] });
  ball.box([0, 0.23, 0], [0.05, 0.05, 0.05], S.steel);

  return {
    ...bakeParts(kit),
    fixtureOn: { aerial: 'trunk', ribbon: 'hood' },
    loads: [
      { mesh: bottle.build(), half: [0.045, 0.15, 0.045], bounce: 0.35, items: bottles },
      { mesh: ball.build(), half: [0.22, 0.22, 0.22], bounce: 0.6, items: [{ gate: 'sunroof', at: [0, 0.24, 0.6], turn: 0, out: [0.3, 1.6, 0.4] }] },
    ],
    // Longer than it has any right to be: enough blows and it folds in the middle.
    fold: { z: 0.1, reach: 3.1, drop: 0.24, points: 75 },
    wheel: buildWheel({ radius: 0.35, width: 0.24, rim: 0.7, spokes: 12, spokeHub: 0.016, spokeRim: 0.02, dishHub: 0.02, dishRim: 0.03, hubRadius: 0.08, spoke: S.chrome, lip: S.chrome, hub: S.chrome, sidewall: surf(0xefeade, 0.7) }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.5,
      y1: 0.56,
      isLarge: true,
      flank: (l) => {
        l.text('Prom Night XL', 0.6, -0.12, 0.1, '#f0c04a', 'italic 900', 1.2);
        // Somebody has been at the back door with a key.
        l.text('GARY WOZ HERE', 3.62, -0.1, 0.05, 'rgba(235,235,230,0.85)', '700', 0.6);
      },
    },
    hinge: { hood: [0, 0.12, -2.72], trunk: [0, 0.12, 3.06], doorR: [0.9, 0, -2.3] },
    engine: [0, 0.0, -3.3],
    exhausts: [[0.6, -0.42, 4.14], [-0.6, -0.42, 4.14]],
    suspension: { mountX: 0.54, mountY: -0.05, armX: 0.28, armY: -0.42, springRadius: 0.045 },
    chipColors: [color, 0xe6e9ec, 0xff3f93],
  };
}
