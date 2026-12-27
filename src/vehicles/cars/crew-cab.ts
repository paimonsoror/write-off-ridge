import type { Stowed } from '../effects/load.ts';
import { beam, cone, ladder, spanner } from '../mesh/clutter.ts';
import { curve, linear } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** Four doors, twin rear tyres and a bed full of a building site. */
export function buildCrewCab(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const white = paint(0xf1ede2);
  const amber = surf(0xffa51f, 0.3, 0, 0.6);
  const crease = curve([-2.9, -0.02], [-1.9, 0.02], [0, 0], [2.94, 0.02]);
  const built = buildBody(kit, {
    paint: body,
    step: 0.1,
    shell: {
      zf: -2.88,
      zr: 2.94,
      hw: curve([-2.88, 0.9], [-1.9, 0.965], [-1.1, 0.94], [0.7, 0.94], [1.3, 0.95], [1.9, 0.97], [2.94, 0.94]),
      bowF: 0.07,
      bowR: 0.015,
      rF: 0.13,
      rR: 0.06,
      bottom: curve([-2.88, -0.48], [-2.5, -0.55], [-1.2, -0.6], [1.2, -0.6], [2.5, -0.5], [2.94, -0.42]),
      top: curve([-2.88, 0.15], [-1.9, 0.2], [-1.3, 0.22], [0.6, 0.22], [0.72, 0.14], [2.94, 0.13]),
      lines: [
        { id: 'sill', y: linear([-1.3, -0.5], [1.2, -0.5]), gap: true },
        { id: 'bumper', y: linear([-2.6, -0.22], [-1.2, -0.28], [1.2, -0.28], [2.5, -0.2]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? (y - c) * 0.16 : ((c - y) / 0.55) ** 1.8 * 0.045;
      },
      front: linear([-0.5, 0.06], [-0.25, 0], [0.15, 0.03]),
      rear: linear([-0.45, 0.02], [0.13, 0]),
      edge: 0.045,
      gapWidth: 0.012,
      arches: [
        { z: -1.9, y: -0.7, r: 0.53 },
        { z: 1.9, y: -0.7, r: 0.54 },
      ],
    },
    cabin: {
      zw: -1.4,
      bowW: 0.1,
      zrf: -0.82,
      bowRf: 0.05,
      zrr: 0.5,
      bowRr: 0.015,
      zbl: 0.62,
      bowBl: 0.015,
      ledge: linear([-1.3, 0.05], [0.6, 0.05]),
      rise: 0.006,
      roofHW: linear([-0.8, 0.72], [0.5, 0.74]),
      roofY: curve([-0.8, 0.63], [-0.2, 0.665], [0.5, 0.65]),
      roofCrown: 0.03,
      roofEdge: 0.06,
      bulge: 0.012,
      pillarA: 0.055,
      pillarC: 0.13,
      nodes: [
        { zb: -1.16, zt: -0.7 },
        { zb: -0.4, zt: -0.4 },
        { zb: -0.28, zt: -0.28 },
        { zb: 0.42, zt: 0.38 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'black', { pane: 4, part: 'fixed' }, 'paint'],
      glass: [0.04, 0.9],
      seal: 0.02,
    },
    skin: (c) => (!c.above('sill') ? S.black : c.above('bumper') ? body : white),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -1.24, z1: -0.34 },
    seams: [0.5, 0.68],
    bumperFEnd: -2.54,
    bumperREnd: 2.56,
    hood: { x: 0.68, z: -2.66 },
    trunk: null,
    tailgateX: 0.78,
    openTail: true,
    // Twin power bulges with a valley between.
    hoodBump: (u, _z, v) => (0.045 * (1 - u ** 4) + (u > 0.24 && u < 0.56 ? 0.03 : 0)) * Math.min(1, v * 5),
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);
  const up = { dir: [0, 1, 0] as V3 };

  const [bedX, bedY, bedZ0, bedZ1] = [0.8, -0.26, 0.74, 2.87];
  kit.both(() => {
    // A tall chrome face with stacked lamps, and a bumper you could stand on.
    shell.patch(b, { s0: 0, s1: fx(0.56), y0: -0.2, y1: 0.12, off: 0.02, surf: S.chrome, bevel: 0.016 });
    shell.patch(b, { s0: 0, s1: fx(0.53), y0: -0.175, y1: 0.095, off: 0.024, base: 0.012, surf: S.well, bevel: 0.004 });
    shell.patch(b, { s0: 0, s1: fx(0.54), y0: -0.06, y1: -0.015, off: 0.04, base: 0.014, surf: S.chrome, bevel: 0.01 });
    for (const x of [0.14, 0.33]) shell.patch(b, { s0: fx(x - 0.012), s1: fx(x + 0.012), y0: -0.17, y1: 0.09, off: 0.032, base: 0.014, surf: S.chrome, bevel: 0.004 });
    shell.patch(b, { s0: fx(0.6), s1: fx(0.83), y0: -0.045, y1: 0.105, off: 0.022, surf: S.headR, bevel: 0.014 });
    shell.patch(b, { s0: fx(0.6), s1: fx(0.83), y0: -0.175, y1: -0.065, off: 0.02, surf: S.amberR, bevel: 0.012 });
    shell.patch(p.bumperF, { s0: 0, s1: z(-2.6), y0: -0.45, y1: -0.25, off: 0.06, base: -0.004, surf: S.chrome, bevel: 0.03, rows: 2, step: 0.06 });
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.4), y0: -0.41, y1: -0.3, off: 0.066, base: 0.05, surf: S.black, bevel: 0.006 });
    shell.patch(p.bumperF, { s0: fx(0.52), s1: fx(0.68), y0: -0.4, y1: -0.31, off: 0.068, base: 0.05, surf: S.auxR, bevel: 0.012 });
    b.casts = true;
    for (const x of [0, 0.2, 0.4]) b.box([x, 0.71, -0.62], [x === 0 ? 0.06 : 0.12, 0.036, 0.08], amber, { bevel: 0.014 });
    b.casts = false;

    for (const [part, zz] of [[p.doorR, -0.55], [b, 0.26]] as const) shell.patch(part, { s0: z(zz), s1: z(zz + 0.16), y0: 0.075, y1: 0.115, off: 0.024, surf: S.chrome, bevel: 0.008 });
    shell.flare(b, shell.def.arches[0]!, 0.07, 0.03, S.black);
    shell.flare(b, shell.def.arches[1]!, 0.15, 0.075, white, 0.86);
    shell.wells(b, 0.52, S.black);
    shell.undertray(b, 0.52);
    shell.backing(b, 0, z(-2.56), -0.46, -0.24, 0.06);
    shell.backing(b, z(2.58), shell.length, -0.42, -0.22, 0.06);
    b.tube([[0.86, -0.62, -1.26], [0.99, -0.63, -1.12], [0.99, -0.63, 1.06], [0.86, -0.62, 1.2]], 0.045, S.steel, 7);
    for (const zz of [-0.8, 0.1]) b.box([0.985, -0.585, zz], [0.12, 0.014, 0.36], S.black, { bevel: 0.004 });
    b.box([0.42, -0.62, 0], [0.09, 0.14, 5.2], S.under, { bevel: 0.012 });
    for (const zz of [-1.24, 2.56]) b.box([0.86, -0.66, zz], [0.34, 0.36, 0.015], S.rubber, { bevel: 0.003 });

    // Tail.
    shell.patch(b, { s0: rx(0.91), s1: rx(0.81), y0: -0.15, y1: 0.09, off: 0.018, surf: S.tailR, bevel: 0.01, rows: 2 });
    shell.patch(b, { s0: rx(0.9), s1: rx(0.82), y0: -0.09, y1: -0.05, off: 0.024, base: 0.014, surf: S.reverse, bevel: 0.004 });
    p.bumperR.box([0.45, -0.36, 3.0], [0.9, 0.15, 0.13], S.chrome, { bevel: 0.03 });
    p.bumperR.box([0.24, -0.28, 3.0], [0.48, 0.015, 0.11], S.black);
    shell.patch(p.trunk, { s0: rx(0.13), s1: shell.length, y0: 0.03, y1: 0.08, off: 0.016, surf: S.black, bevel: 0.008 });

    // Bed.
    const zs = [...new Set(shell.columns.filter((c) => c.z >= 0.7 && c.x > 0.5).map((c) => c.s))].map((s) => {
      const o = shell.topPoint(s);
      const zz = Math.min(o[2], bedZ1);
      return [o, [Math.min(bedX, o[0]), o[1], zz] as V3, [Math.min(bedX, o[0]), bedY, zz] as V3];
    });
    for (let i = 0; i + 1 < zs.length; i++) {
      const [q, r] = [zs[i]!, zs[i + 1]!];
      b.quad(q[0]!, q[1]!, r[1]!, r[0]!, S.black, up);
      b.quad(q[1]!, q[2]!, r[2]!, r[1]!, S.under, { dir: [-1, 0, 0] });
    }
    const gate = [...new Set(shell.columns.filter((c) => c.z > bedZ1 && c.x <= bedX + 0.02).map((c) => c.s))].map((s) => shell.topPoint(s));
    for (let i = 0; i + 1 < gate.length; i++) {
      const [q, r] = [gate[i]!, gate[i + 1]!];
      const inner = (v: V3): V3 => [Math.min(v[0], bedX), v[1], bedZ1];
      p.trunk.quad(q, r, inner(r), inner(q), S.black, up);
      p.trunk.quad(inner(q), inner(r), [inner(r)[0], bedY, bedZ1], [inner(q)[0], bedY, bedZ1], S.under, { dir: [0, 0, -1] });
    }
    b.quad([0, bedY, bedZ0], [bedX, bedY, bedZ0], [bedX, bedY, bedZ1], [0, bedY, bedZ1], S.under, up);
    b.quad([0, bedY, bedZ0], [bedX, bedY, bedZ0], [bedX, 0.14, bedZ0], [0, 0.14, bedZ0], S.under, { dir: [0, 0, 1] });
    b.quad([0, 0.14, bedZ0], [0.86, 0.14, bedZ0], [0.86, 0.16, 0.6], [0, 0.16, 0.6], S.black, up);
    b.box([0.7, -0.08, 1.9], [0.22, 0.3, 1.2], S.under, { bevel: 0.04 });
  });

  const alu = surf(0xc7ccd1, 0.4, 0.7);
  const yellow = surf(0xf4bd1b, 0.5, 0, 0.3);
  const rack = surf(0x2a2d32, 0.5, 0.2, 0.3);
  kit.fixture('ladder_rack', (f) => {
    f.mirrored(() => {
      for (const zz of [0.86, 2.7]) f.tube([[0.88, 0.14, zz], [0.86, 0.84, zz], [0.76, 0.93, zz], [0, 0.93, zz]], 0.028, rack, 6);
      f.tube([[0.84, 0.88, -0.9], [0.84, 0.88, 2.84]], 0.026, rack, 6);
      f.tube([[0.84, 0.88, -0.86], [0.76, 0.92, -0.86], [0, 0.92, -0.86]], 0.026, rack, 6);
    });
    ladder(f, [-0.38, 1.0, -1.5], [-0.38, 1.0, 2.95], [1, 0, 0], 0.46, alu, 0.32);
    ladder(f, [-0.34, 1.08, -1.2], [-0.34, 1.08, 2.7], [1, 0, 0], 0.4, yellow, 0.32);
    // Drainpipes, tied on with a rag.
    for (const [x, y] of [[0.2, 1.0], [0.33, 1.0], [0.265, 1.1]] as const) f.tube([[x, y, -1.3], [x, y, 2.98]], 0.055, surf(0x9a4a2c, 0.7), 7);
    f.box([0.26, 1.02, 2.99], [0.16, 0.2, 0.03], surf(0xe22a2a, 0.8), { rz: 0.2 });
  });
  kit.fixture('toolbox', (f) => {
    f.box([0, 0.12, 0.98], [1.62, 0.3, 0.42], alu, { bevel: 0.025 });
    f.box([0, 0.285, 0.98], [1.7, 0.05, 0.46], alu, { bevel: 0.015 });
    for (const x of [-0.5, 0.5]) f.box([x, 0.2, 1.2], [0.14, 0.05, 0.02], S.black, { bevel: 0.005 });
  });
  kit.fixture('mixer', (f) => {
    const orange = surf(0xef6a1f, 0.5, 0, 0.3);
    f.within(place([0.28, 0.33, 1.72], -0.55, -0.5), () => {
      f.lathe([[-0.26, 0], [-0.25, 0.16], [-0.12, 0.29], [0.06, 0.29], [0.27, 0.17], [0.3, 0.18]], 20, (i) => (i === 2 ? S.steel : orange));
      f.lathe([[0.3, 0.17], [0.1, 0.12], [0.1, 0]], 20, S.well);
      f.tube([[-0.34, 0, -0.02], [0.34, 0, -0.02]], 0.022, S.steel, 5);
    });
    for (const x of [-0.02, 0.58]) {
      f.tube([[x, -0.24, 1.46], [x, 0.34, 1.72], [x, -0.24, 1.98]], 0.022, S.black, 5);
    }
    f.box([0.62, 0.12, 1.66], [0.16, 0.22, 0.26], S.black, { bevel: 0.03 });
  });
  kit.fixture('barrow', (f) => {
    const green = surf(0x2f8f55, 0.5, 0, 0.3);
    // Upside down, as they travel.
    f.within(place([-0.36, 0.02, 1.9], 0.12, 0.12), () => {
      const top: V3[] = [[-0.3, -0.2, -0.46], [0.3, -0.2, -0.46], [0.3, -0.2, 0.42], [-0.3, -0.2, 0.42]];
      const low: V3[] = [[-0.17, 0.08, -0.24], [0.17, 0.08, -0.24], [0.17, 0.08, 0.26], [-0.17, 0.08, 0.26]];
      for (let i = 0; i < 4; i++) f.quad(top[i]!, top[(i + 1) % 4]!, low[(i + 1) % 4]!, low[i]!, green, { out: [0, -0.1, 0] });
      f.fan(low, green, up);
      for (const x of [-1, 1]) f.tube([[x * 0.1, 0.12, -0.62], [x * 0.2, 0.12, 0.2], [x * 0.28, 0.06, 0.86]], 0.02, S.steel, 5);
      f.within(place([0, 0.16, -0.6], 0, Math.PI / 2), () => f.lathe([[-0.045, 0], [-0.045, 0.15], [0, 0.19], [0.045, 0.15], [0.045, 0]], 18, S.tyre));
      for (const x of [-1, 1]) f.tube([[x * 0.19, 0.1, 0.24], [x * 0.21, 0.34, 0.34]], 0.018, S.steel, 5);
    });
  });
  kit.fixture('cones', (f) => {
    for (let i = 0; i < 3; i++) f.within(place([0.5, -0.25 + i * 0.09, 2.45], 0, 0.3 * i), () => cone(f, 0.46));
    beam(f, [-0.2, -0.22, 2.6], [-0.62, 0.62, 2.72], 0.05, 0.05, surf(0xb98a55, 0.8));
    f.within(place([-0.64, 0.66, 2.725], 0, 0, 0.46), () => f.box([0, 0.08, 0], [0.24, 0.32, 0.03], S.steel, { bevel: 0.01 }));
  });

  addMirror(kit, [1.1, 0.36, -1.06], [0.16, 0.26, 0.09], S.chrome, [0.88, 0.26, -1.08]);
  addPlate(p.bumperR, [0, -0.36, 3.072], true, 0, 0.36);
  addExhaust(b, [0.72, -0.6, 2.62], 0.05);
  addWipers(kit, screen, [-0.48, 0.05], 0.25, 0.22);
  buildInterior(kit, { floor: -0.42, waist: 0.16, z0: -1.3, z1: 0.6, hw: 0.82, seatZ: -0.4, seatX: 0.42, seatH: 0.62, dashZ: -1.1, trim: surf(0x4a4640, 0.85), rearSeatZ: 0.36 });
  buildBay(kit, { z0: -2.64, z1: -1.46, hw: 0.6, floor: -0.35, top: 0.12, engine: true, accent: 0x3b6fd0 });

  // Every ten-millimetre spanner the firm has ever bought.
  const tool = new PartBuilder();
  spanner(tool, 0.34);
  const tools = Array.from({ length: 18 }, (_, i): Stowed => ({ gate: 'toolbox', at: [((i % 6) - 2.5) * 0.25, 0.05 + Math.floor(i / 6) * 0.08, 0.98], turn: i * 1.7, out: [Math.sin(i * 1.9) * 0.8, 1, 0.4] }));

  return {
    ...bakeParts(kit),
    loads: [{ mesh: tool.build(), half: [0.05, 0.02, 0.17], bounce: 0.4, items: tools }],
    wheel: buildWheel({ radius: 0.44, width: 0.28, rim: 0.6, spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.035, dishRim: 0.05, hubRadius: 0.07, spoke: S.chrome, lip: S.chrome, hub: S.chrome, cap: S.black, segments: 24 }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.72,
      y1: 0.72,
      flank: (l) => {
        l.text('OVERTIME & SONS', -0.32, -0.08, 0.13, '#f1ede2', '900', 1.35);
        l.text('ROOFS · DRIVES · REGRETS', -0.32, -0.2, 0.062, '#f4bd1b', '900', 1.3);
        l.poly([[-2.4, 0.045], [-1.3, 0.06], [-1.3, 0.035], [-2.35, 0.02]], '#f1ede2');
      },
    },
    hinge: { hood: [0, 0.22, -1.4], trunk: [0, -0.22, 2.94], doorR: [0.93, 0, -1.24] },
    engine: [0, 0.16, -2.1],
    exhausts: [[0.72, -0.6, 2.64]],
    wheelSet: [
      { of: 0, dx: 0, dz: 0 },
      { of: 1, dx: 0, dz: 0 },
      ...([2, 3] as const).flatMap((of) => [{ of, dx: 0, dz: 0 }, { of, dx: 0.3, dz: 0 }]),
    ],
    suspension: { mountX: 0.5, mountY: -0.14, armX: 0.05, armY: -0.7, springRadius: 0.06 },
    chipColors: [color, 0xf1ede2, 0xc7ccd1],
  };
}
