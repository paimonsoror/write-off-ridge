import type { Stowed } from '../effects/load.ts';
import { letters } from '../mesh/clutter.ts';
import { curve, lerp, linear, steps } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addRoundLamp, addWipers, buildBay, buildBody, CarKit } from '../mesh/kit.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import type { Surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

const WAFER = surf(0xdf9a48, 0.7);
const CRUST = surf(0xb86f28, 0.8);
const PINK = surf(0xff8fb4, 0.45, 0, 0.3);
const VANILLA = surf(0xfff3d6, 0.45, 0, 0.3);
const MINT = surf(0x9be3c4, 0.45, 0, 0.3);
const CHERRY = surf(0xd4152c, 0.2, 0, 0.8);

/** Scoop standing on z = 0, `r` wide, with a skirt where it squashed. */
function scoop(b: PartBuilder, z: number, r: number, s: Surf, n: number): void {
  b.lathe([[z - r * 0.16, r * 0.9], [z - r * 0.02, r * 1.12], [z + r * 0.16, r * 1.04], [z + r * 0.55, r * 0.86], [z + r * 0.86, r * 0.52], [z + r, 0]], n, s);
}

/** Cone standing on its point at the origin, `h` tall without the ice cream. */
function cornet(b: PartBuilder, h: number, r: number, n: number, scoops: readonly Surf[], isBig = false): void {
  b.within(place([0, 0, 0], -Math.PI / 2), () => {
    const rows = isBig ? 6 : 1;
    // Waffle: alternate cells in two browns, following the spiral.
    for (let i = 0; i < rows; i++) {
      const [t0, t1] = [i / rows, (i + 1) / rows];
      const ring = (t: number): V3[] => Array.from({ length: n + 1 }, (_, k): V3 => [Math.cos((k / n) * Math.PI * 2) * lerp(r * 0.06, r, t), Math.sin((k / n) * Math.PI * 2) * lerp(r * 0.06, r, t), t * h]);
      b.grid([ring(t0), ring(t1)], (_j, k) => ((k + i) % 2 ? WAFER : isBig ? CRUST : WAFER), { out: [0, 0, h * (t0 + t1) * 0.6] });
    }
    b.lathe([[h * 0.94, r * 1.02], [h * 0.95, r * 1.1], [h * 1.02, r * 1.1], [h * 1.03, r * 0.9]], n, isBig ? CRUST : WAFER);
    scoops.forEach((s, i) => scoop(b, h * 1.02 + i * r * 0.78, r * (0.98 - i * 0.12), s, n));
  });
}

/** Sells one thing and drops the rest. The cone on the roof has never once survived a day. */
export function buildIceCream(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const cream = paint(0xfff6e4);
  const built = buildBody(kit, {
    paint: body,
    step: 0.14,
    shell: {
      zf: -2.44,
      zr: 2.46,
      hw: curve([-2.44, 0.76], [-1.9, 0.87], [-1.2, 0.92], [2.46, 0.92]),
      bowF: 0.12,
      bowR: 0.015,
      rF: 0.2,
      rR: 0.08,
      bottom: curve([-2.44, -0.74], [-1.9, -0.84], [1.9, -0.84], [2.46, -0.78]),
      top: curve([-2.44, -0.12], [-2.1, -0.03], [-1.7, 0.02], [2.46, 0.02]),
      lines: [
        { id: 'sill', y: () => -0.77, gap: true },
        { id: 'bumper', y: linear([-2.2, -0.5], [-1.6, -0.52], [2.46, -0.52]), gap: true },
        { id: 'band', y: linear([-2.3, -0.3], [-1.2, -0.26], [2.46, -0.26]), crisp: true },
      ],
      side: (y) => (y < -0.26 ? 0.008 : 0),
      front: linear([-0.76, 0.05], [-0.45, 0], [-0.1, 0.05]),
      rear: () => 0,
      edge: 0.05,
      gapWidth: 0.012,
      arches: [
        { z: -1.45, y: -1.0, r: 0.43 },
        { z: 1.45, y: -1.0, r: 0.43 },
      ],
    },
    cabin: {
      zw: -1.88,
      bowW: 0.12,
      zrf: -1.5,
      bowRf: 0.08,
      zrr: 2.36,
      bowRr: 0.012,
      zbl: 2.4,
      bowBl: 0.01,
      ledge: () => 0.014,
      rise: 0.004,
      roofHW: curve([-1.5, 0.82], [-1.1, 0.86], [2.4, 0.86]),
      roofY: curve([-1.5, 0.84], [-1.0, 0.92], [2.4, 0.92]),
      roofCrown: 0.07,
      roofEdge: 0.1,
      bulge: 0.012,
      pillarA: 0.055,
      pillarC: 0.2,
      nodes: [
        { zb: -1.64, zt: -1.36 },
        { zb: -0.82, zt: -0.82 },
        { zb: -0.32, zt: -0.32 },
        { zb: 1.12, zt: 1.12 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'paint', { pane: 4, part: 'fixed' }, 'paint'],
      glass: [0.06, 0.8],
      seal: 0.024,
      roof: cream,
    },
    skin: (c) => (!c.above('sill') ? S.black : c.above('band') ? body : cream),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -1.68, z1: -0.76 },
    bumperFEnd: -2.0,
    bumperREnd: 2.3,
    hood: { x: 0.56, z: -2.26 },
    trunk: null,
    tailgateX: 0.76,
    gateHasWindow: true,
    hoodBump: (u, _z, v) => 0.09 * (1 - u ** 4) * Math.min(1, v * 3),
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);
  const red = surf(0xe23a5a, 0.4, 0, 0.5);

  kit.both(() => {
    // Round lamps with chrome brows and a small, optimistic mouth.
    addRoundLamp(b, [0.6, -0.25, -2.36], 0.12, S.headR);
    shell.patch(b, { s0: 0, s1: fx(0.36), y0: -0.42, y1: -0.2, off: 0.018, surf: S.chrome, bevel: 0.05 });
    shell.patch(b, { s0: 0, s1: fx(0.33), y0: -0.395, y1: -0.225, off: 0.022, base: 0.01, surf: S.well, bevel: 0.04 });
    for (let i = 0; i < 3; i++) shell.patch(b, { s0: 0, s1: fx(0.32), y0: -0.375 + i * 0.05, y1: -0.35 + i * 0.05, off: 0.034, base: 0.014, surf: S.chrome, bevel: 0.006 });
    shell.patch(b, { s0: fx(0.5), s1: fx(0.68), y0: -0.46, y1: -0.41, off: 0.016, surf: S.amberR, bevel: 0.01 });
    shell.patch(p.bumperF, { s0: 0, s1: z(-2.04), y0: -0.7, y1: -0.55, off: 0.05, base: -0.004, surf: S.chrome, bevel: 0.03, rows: 2, step: 0.06 });
    shell.patch(p.bumperR, { s0: z(2.32), s1: shell.length, y0: -0.7, y1: -0.55, off: 0.05, base: -0.004, surf: S.chrome, bevel: 0.03, rows: 2, step: 0.06 });
    const mould = { y0: -0.275, y1: -0.245, off: 0.014, surf: S.chrome, bevel: 0.005 };
    shell.patch(p.doorR, { s0: z(-1.67), s1: z(-0.77), ...mould });
    shell.patch(b, { s0: z(-0.75), s1: z(2.4), ...mould });
    shell.patch(p.doorR, { s0: z(-0.98), s1: z(-0.84), y0: -0.12, y1: -0.085, off: 0.02, surf: S.chrome, bevel: 0.007 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.05, 0.016, cream);
    shell.wells(b, 0.5, S.black);
    shell.undertray(b, 0.5);
    shell.backing(b, 0, z(-2.02), -0.73, -0.53, 0.06);
    shell.backing(b, z(2.32), shell.length, -0.76, -0.53, 0.06);
    shell.patch(b, { s0: rx(0.86), s1: rx(0.78), y0: -0.46, y1: -0.3, off: 0.016, surf: S.tailR, bevel: 0.01 });
    shell.patch(b, { s0: rx(0.86), s1: rx(0.78), y0: -0.2, y1: -0.1, off: 0.016, surf: S.amberR, bevel: 0.01 });
    // Counter under the serving window.
    b.box([0.99, 0.02, 0.4], [0.18, 0.035, 1.42], S.steel, { bevel: 0.01 });
    // Scalloped icing round the roof.
    const drip = steps(-1.3, 2.34, 0.13);
    b.grid([drip.map((zz): V3 => [0.872, 0.93, zz]), drip.map((zz, i): V3 => [0.888, 0.8 - (i % 2) * 0.05 - (i % 5 === 2 ? 0.07 : 0), zz])], VANILLA, { dir: [1, 0, 0] });
  });
  p.trunk.within(place([0, -0.02, 2.475]), () => letters(p.trunk, 'STOP ME AND CRY', 0.1, red));

  // ---------------------------------------------------------------- what comes off
  kit.fixture('cone', (f) => {
    f.box([0, 1.02, -0.45], [0.5, 0.06, 0.5], S.steel, { bevel: 0.015 });
    f.within(place([0, 1.03, -0.45], 0.06, 0.3), () => {
      cornet(f, 0.74, 0.34, 14, [PINK, VANILLA], true);
      // Sauce, a flake and a cherry.
      f.within(place([0, 1.36, 0]), () => {
        f.within(place([0, 0, 0], -Math.PI / 2), () => f.lathe([[-0.02, 0], [0.01, 0.07], [0.08, 0.085], [0.14, 0.05], [0.16, 0]], 9, CHERRY));
        f.tube([[0, 0.13, 0], [0.02, 0.2, 0], [0.06, 0.25, 0]], 0.009, surf(0x4f7a2a, 0.7), 4);
      });
      f.within(place([0.2, 1.0, -0.06], 0, 0, -0.42), () => f.box([0, 0.14, 0], [0.085, 0.42, 0.085], surf(0x5b3218, 0.8), { bevel: 0.02 }));
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4;
        const h = 0.8 + ((i * 0.37) % 1) * 0.24;
        f.box([Math.cos(a) * 0.335, h, Math.sin(a) * 0.335], [0.018, 0.06, 0.018], [CHERRY, MINT, surf(0xffd21f, 0.5), surf(0x5aa9e6, 0.5)][i % 4]!, { rx: a, rz: a * 1.7 });
      }
    });
  });
  kit.fixture('awning', (f) => {
    f.lining = cream;
    const zs = steps(-0.42, 1.22, 0.164);
    const stripe = (_i: number, j: number): Surf => (j % 2 ? surf(0xfff6e4, 0.8) : red);
    f.grid([[0.9, 0.9], [1.14, 0.82], [1.36, 0.68]].map(([x, y]) => zs.map((zz): V3 => [x!, y!, zz])), stripe, { dir: [0.4, 1, 0] });
    f.grid([0, 1].map((i) => zs.map((zz, j): V3 => [1.36 + i * 0.01, 0.68 - i * (j % 2 ? 0.13 : 0.085), zz])), stripe, { dir: [1, 0, 0] });
    f.lining = null;
    for (const zz of [-0.4, 1.2]) f.tube([[0.93, 0.42, zz], [1.34, 0.67, zz]], 0.013, S.steel, 5);
  });
  kit.fixture('menu', (f) => {
    // Prices crossed out until only the expensive one is left.
    f.box([0.945, -0.38, 0.4], [0.03, 0.5, 1.2], surf(0xfffaf0, 0.6), { bevel: 0.008 });
    for (let i = 0; i < 6; i++) {
      const [zz, y] = [-0.02 + (i % 3) * 0.42, -0.26 - Math.floor(i / 3) * 0.24];
      f.within(place([0.968, y - 0.08, zz], 0, Math.PI / 2), () => {
        const tint = [PINK, MINT, VANILLA, CHERRY, surf(0x5aa9e6, 0.5), surf(0xffd21f, 0.5)][i]!;
        if (i % 2) {
          f.box([0, 0.1, 0], [0.085, 0.13, 0.02], tint, { bevel: 0.008 });
          f.box([0, 0.012, 0], [0.02, 0.06, 0.012], WAFER);
        } else {
          f.fan([[0, 0, 0.004], [0.045, 0.1, 0.004], [-0.045, 0.1, 0.004]], WAFER, { dir: [0, 0, 1] });
          f.box([0, 0.125, 0], [0.1, 0.07, 0.02], tint, { bevel: 0.008 });
        }
        f.box([0.12, 0.075, 0], [0.09, 0.03, 0.008], S.black);
        f.box([0.12, 0.075, 0.006], [0.12, 0.009, 0.004], red, { rz: 0.35 });
      });
    }
  });
  kit.fixture('horn', (f) => {
    // The chimes: two horns and nobody's idea of a tune.
    f.box([0, 1.0, -1.24], [0.5, 0.05, 0.16], S.steel, { bevel: 0.012 });
    for (const x of [-0.15, 0.15]) {
      f.within(place([x, 1.13, -1.2], 0, Math.PI + x * 1.2), () => f.lathe([[-0.12, 0], [-0.1, 0.05], [0.04, 0.045], [0.14, 0.09], [0.22, 0.145]], 18, (i) => (i > 1 ? red : S.chrome)));
      f.within(place([x, 1.13, -1.2], 0, Math.PI + x * 1.2), () => f.lathe([[0.215, 0.14], [0.05, 0.03], [0.05, 0]], 18, S.black));
    }
  });
  kit.fixture('sign', (f) => {
    f.box([0, 1.17, 1.9], [1.3, 0.34, 0.05], surf(0xffd21f, 0.5), { bevel: 0.012 });
    for (const x of [-0.5, 0.5]) f.box([x, 1.0, 1.9], [0.05, 0.12, 0.05], S.steel);
    f.within(place([0, 1.25, 1.929]), () => letters(f, 'BRAIN', 0.12, S.black, 0.22));
    f.within(place([0, 1.09, 1.929]), () => letters(f, 'FREEZE', 0.12, S.black, 0.22));
    f.within(place([0, 1.17, 1.871], 0, Math.PI), () => letters(f, 'LICK IT', 0.17, S.black, 0.2));
  });
  // Lollies as tall as a customer, one on each flank.
  kit.fixturePair('lolly', (f) => {
    f.box([0.95, 0.02, 1.86], [0.05, 0.62, 0.34], MINT, { bevel: 0.025 });
    f.box([0.955, 0.22, 1.86], [0.055, 0.2, 0.35], PINK, { bevel: 0.025 });
    f.box([0.95, -0.42, 1.86], [0.03, 0.3, 0.07], WAFER, { bevel: 0.01 });
    // A bite is missing.
    f.box([0.98, 0.3, 1.99], [0.012, 0.12, 0.1], VANILLA, { bevel: 0.004 });
  });

  addMirror(kit, [1.06, 0.2, -1.6], [0.14, 0.2, 0.07], S.chrome, [0.88, 0.1, -1.6]);
  addPlate(p.bumperF, [0, -0.625, -2.51], false, 0, 0.34);
  addPlate(p.trunk, [0, -0.42, 2.468], true, 0, 0.34);
  addExhaust(b, [0.56, -0.8, 2.42], 0.03);
  addWipers(kit, screen, [-0.46, 0.04], 0.26, 0.24);

  // Inside: a freezer, a counter, and tubs of three flavours.
  // Clear of the wheel wells.
  const floor = -0.555;
  b.isStandIn = true;
  const steel = surf(0xc9ced2, 0.35, 0.4);
  b.quad([-0.88, floor, -1.8], [0.88, floor, -1.8], [0.88, floor, 2.36], [-0.88, floor, 2.36], surf(0xe9e4da, 0.5), { dir: [0, 1, 0] });
  b.quad([-0.88, floor, -1.8], [0.88, floor, -1.8], [0.88, 0, -1.84], [-0.88, 0, -1.84], S.cabin, { dir: [0, 0, 1] });
  kit.both(() => b.quad([0.89, floor, -0.7], [0.89, 0, -0.7], [0.89, 0, 2.36], [0.89, floor, 2.36], surf(0xf6e4ea, 0.7), { dir: [-1, 0, 0] }));
  b.box([0.5, floor + 0.3, 0.45], [0.5, 0.58, 1.3], steel, { bevel: 0.015 });
  [PINK, VANILLA, MINT].forEach((s, i) => {
    b.within(place([0.5, floor + 0.59, 0.02 + i * 0.42], -Math.PI / 2), () => {
      b.lathe([[0, 0.17], [0.05, 0.17], [0.05, 0.14]], 12, S.chrome);
      b.lathe([[0.02, 0.15], [0.08, 0.1], [0.11, 0]], 18, s);
    });
  });
  b.box([-0.56, floor + 0.6, 0.9], [0.56, 1.2, 1.1], steel, { bevel: 0.03 });
  b.box([-0.27, floor + 0.7, 0.9], [0.02, 0.5, 0.04], S.chrome);
  b.box([-0.42, floor + 0.3, -1.0], [0.48, 0.14, 0.46], red, { bevel: 0.05 });
  b.box([-0.42, floor + 0.7, -0.74], [0.48, 0.72, 0.13], red, { bevel: 0.05, rx: 0.14 });
  b.box([0, -0.06, -1.62], [1.6, 0.2, 0.3], S.black, { bevel: 0.05 });
  b.isStandIn = false;
  buildBay(kit, { z0: -2.28, z1: -1.92, hw: 0.5, floor: -0.56, top: -0.06, engine: true, accent: 0xff8fb4 });

  const small = new PartBuilder();
  small.within(place([0, -0.13, 0]), () => cornet(small, 0.17, 0.055, 9, [PINK, VANILLA]));
  const cones = Array.from({ length: 28 }, (_, i): Stowed => ({
    gate: i % 3 ? 'trunk' : 'pane:4',
    at: i % 3 ? [((i * 0.41) % 1.2) - 0.6, -0.3 + ((i * 0.23) % 0.7), 2.1 - ((i * 0.17) % 0.5)] : [0.6, 0.15 + (i % 4) * 0.08, -0.1 + ((i * 0.31) % 1.0)],
    turn: i * 1.7,
    out: i % 3 ? [Math.sin(i * 2.1) * 0.5, 0.6, 1] : [1, 0.8, Math.sin(i * 1.3) * 0.5],
  }));

  return {
    ...bakeParts(kit),
    loads: [{ mesh: small.build(), half: [0.055, 0.13, 0.055], bounce: 0.25, items: cones }],
    wheel: buildWheel({ radius: 0.35, width: 0.22, rim: 0.66, spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.025, dishRim: 0.04, hubRadius: 0.07, spoke: surf(0xffa9c4, 0.45, 0, 0.6), lip: surf(0xfff6e4, 0.45, 0, 0.6), hub: S.chrome, cap: S.chrome, sidewall: surf(0xefeade, 0.7) }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.9,
      y1: 1.0,
      isLarge: true,
      flank: (l) => {
        // Icing running down from the roof, hundreds and thousands below it.
        const tints = ['#e23a5a', '#ffd21f', '#5aa9e6', '#8bd3b0', '#ffffff'];
        for (let i = 0; i < 132; i++) {
          const zz = -1.72 + ((i * 0.6180339) % 1) * 4.12;
          const y = -0.2 + ((i * 0.3819) % 1) * 0.2;
          l.ctx.save();
          l.ctx.translate(l.X(zz), l.Y(y));
          l.ctx.rotate(i * 2.1);
          l.ctx.fillStyle = tints[i % 5]!;
          l.ctx.fillRect(-0.028 * l.sy, -0.008 * l.sy, 0.056 * l.sy, 0.016 * l.sy);
          l.ctx.restore();
        }
        l.text('Brain Freeze', 1.84, 0.6, 0.18, '#e23a5a', 'italic 900', 0.86);
        l.text('SOFT SERVE', -0.49, -0.4, 0.11, '#e23a5a', '900', 0.4);
        l.text('HARD LANDINGS', -0.49, -0.55, 0.075, '#c98aa0', '900', 0.4);
      },
      top: (l) => {
        l.across('NOW MELTING', 1.2, 0.3, '#e23a5a', 1.5);
      },
    },
    hinge: { hood: [0, 0.05, -1.92], trunk: [0, 0.86, 2.36], doorR: [0.9, 0, -1.68] },
    engine: [0, -0.25, -2.1],
    exhausts: [[0.56, -0.8, 2.44]],
    suspension: { mountX: 0.52, mountY: -0.55, armX: 0.24, armY: -0.95, springRadius: 0.045 },
    chipColors: [color, 0xfff6e4, 0xe23a5a],
  };
}
