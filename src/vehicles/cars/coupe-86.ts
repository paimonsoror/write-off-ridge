import { curve, linear, smoothstep } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addWing, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** 80s notchback coupe: flat planes, square lamps, rubber bumpers. */
export function buildCoupe(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const crease = curve([-2, -0.075], [-1.2, -0.03], [0, -0.005], [2, 0.005]);
  const built = buildBody(kit, {
    paint: body,
    shell: {
      zf: -2.0,
      zr: 2.0,
      hw: curve([-2, 0.745], [-1.2, 0.795], [-0.5, 0.8], [0.6, 0.8], [1.2, 0.8], [2, 0.755]),
      bowF: 0.05,
      bowR: 0.03,
      rF: 0.13,
      rR: 0.1,
      bottom: curve([-2, -0.45], [-1.6, -0.5], [-0.8, -0.51], [0.8, -0.51], [1.6, -0.46], [2, -0.4]),
      top: curve([-2, -0.005], [-1.2, 0.05], [-0.65, 0.078], [0.6, 0.095], [1.4, 0.105], [2, 0.1]),
      lines: [
        { id: 'sill', y: () => -0.405, gap: true },
        { id: 'bumper', y: linear([-1.5, -0.165], [-0.8, -0.2], [0.8, -0.2], [1.5, -0.135]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? (y - c) * 0.3 : y < -0.2 ? ((-0.2 - y) / 0.3) ** 1.5 * 0.05 : 0;
      },
      front: linear([-0.45, 0.05], [-0.3, 0], [-0.16, 0], [0, 0.045]),
      rear: linear([-0.45, 0.06], [-0.25, 0], [-0.1, 0], [0.1, 0.03]),
      edge: 0.026,
      gapWidth: 0.009,
      arches: [
        { z: -1.2, y: -0.5, r: 0.35 },
        { z: 1.2, y: -0.5, r: 0.35 },
      ],
    },
    cabin: {
      zw: -0.76,
      bowW: 0.11,
      zrf: -0.08,
      bowRf: 0.05,
      zrr: 0.74,
      bowRr: 0.04,
      zbl: 1.29,
      bowBl: 0.07,
      ledge: linear([-0.7, 0.06], [1.2, 0.075]),
      rise: 0.006,
      roofHW: curve([-0.08, 0.565], [0.3, 0.58], [0.74, 0.565]),
      roofY: curve([-0.05, 0.468], [0.3, 0.49], [0.72, 0.468]),
      roofCrown: 0.03,
      roofEdge: 0.05,
      bulge: 0.012,
      pillarA: 0.045,
      pillarC: 0.075,
      nodes: [
        { zb: -0.545, zt: 0.035 },
        { zb: 0.44, zt: 0.36 },
        { zb: 0.5, zt: 0.42 },
        { zb: 0.99, zt: 0.61 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'black', { pane: 4, part: 'fixed' }, 'paint'],
      glass: [0.02, 0.92],
      seal: 0.018,
    },
    skin: (c) => (c.above('sill') ? body : S.black),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -0.6, z1: 0.475 },
    bumperFEnd: -1.6,
    bumperREnd: 1.6,
    hood: { x: 0.64, z: -1.86 },
    trunk: { x: 0.63, z: 1.9 },
    hoodBump: (u, _z, v) => (0.03 * (1 - u * u) + 0.012 * smoothstep(0.62, 0.52, u)) * smoothstep(0, 0.5, v),
    tailBump: (u, _z, v) => 0.018 * (1 - u * u) * smoothstep(0, 0.4, v),
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);
  const trim = S.black;
  const b = p.body;

  kit.both(() => {
    // Nose: full-width black panel, twin rectangular lamps, slatted grille.
    shell.patch(b, { s0: 0, s1: fx(0.69), y0: -0.152, y1: -0.03, off: 0.006, surf: S.satin, bevel: 0.004 });
    for (const y of [-0.13, -0.1, -0.07]) shell.patch(b, { s0: 0, s1: fx(0.3), y0: y, y1: y + 0.012, off: 0.02, base: 0.004, surf: trim, bevel: 0.003 });
    for (const [x0, x1] of [[0.325, 0.49], [0.505, 0.67]] as const) {
      shell.patch(b, { s0: fx(x0), s1: fx(x1), y0: -0.147, y1: -0.035, off: 0.022, base: 0.004, surf: S.chrome, bevel: 0.006 });
      shell.patch(b, { s0: fx(x0 + 0.012), s1: fx(x1 - 0.012), y0: -0.137, y1: -0.045, off: 0.027, base: 0.02, surf: S.headR, bevel: 0.006 });
    }
    shell.patch(b, { s0: fx(0.7), s1: z(-1.84), y0: -0.145, y1: -0.04, off: 0.012, surf: S.amberR, bevel: 0.006, step: 0.03 });

    // Impact bumpers.
    shell.patch(p.bumperF, { s0: 0, s1: z(-1.61), y0: -0.325, y1: -0.185, off: 0.065, base: -0.005, surf: trim, bevel: 0.022, rows: 2, step: 0.05 });
    shell.patch(p.bumperF, { s0: 0, s1: z(-1.64), y0: -0.262, y1: -0.246, off: 0.071, base: 0.06, surf: S.steel, bevel: 0.003, step: 0.05 });
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.42), y0: -0.42, y1: -0.35, off: 0.008, surf: S.well, bevel: 0.004 });
    shell.patch(p.bumperF, { s0: fx(0.48), s1: fx(0.62), y0: -0.415, y1: -0.355, off: 0.014, surf: S.amberR, bevel: 0.005 });
    shell.patch(p.bumperR, { s0: z(1.61), s1: shell.length, y0: -0.3, y1: -0.155, off: 0.065, base: -0.005, surf: trim, bevel: 0.022, rows: 2, step: 0.05 });
    shell.patch(p.bumperR, { s0: z(1.64), s1: shell.length, y0: -0.235, y1: -0.219, off: 0.071, base: 0.06, surf: S.steel, bevel: 0.003, step: 0.05 });

    // Tail: lamp clusters either side of a black plate panel.
    shell.patch(b, { s0: rx(0.7), s1: shell.length, y0: -0.115, y1: 0.05, off: 0.006, surf: S.satin, bevel: 0.004 });
    shell.patch(b, { s0: rx(0.69), s1: rx(0.5), y0: -0.105, y1: 0.04, off: 0.02, base: 0.004, surf: S.tailR, bevel: 0.007 });
    shell.patch(b, { s0: rx(0.49), s1: rx(0.4), y0: -0.105, y1: 0.04, off: 0.02, base: 0.004, surf: S.amberR, bevel: 0.007 });
    shell.patch(b, { s0: rx(0.39), s1: rx(0.3), y0: -0.105, y1: 0.04, off: 0.02, base: 0.004, surf: S.reverse, bevel: 0.007 });

    // Rub strips and handles.
    const strip = { y0: -0.262, y1: -0.212, off: 0.014, surf: trim, bevel: 0.006 };
    shell.patch(b, { s0: z(-0.83), s1: z(-0.608), ...strip });
    shell.patch(p.doorR, { s0: z(-0.592), s1: z(0.467), ...strip });
    shell.patch(b, { s0: z(0.483), s1: z(0.835), ...strip });
    shell.patch(p.doorR, { s0: z(0.26), s1: z(0.41), y0: 0.015, y1: 0.05, off: 0.016, surf: trim, bevel: 0.006 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.045, 0.012, trim);
    shell.wells(b, 0.47, S.black);
    shell.undertray(b, 0.47);
    shell.backing(b, 0, z(-1.6), -0.44, -0.18, 0.06);
    shell.backing(b, z(1.6), shell.length, -0.4, -0.15, 0.06);
    // Bonnet vents.
    p.hood.box([0.27, kit.top(0.27, -0.98, 'hood') + 0.003, -0.98], [0.24, 0.012, 0.085], S.satin, { bevel: 0.004, rx: 0.03 });
    // Drip rail along the roof.
    b.tube([[0.575, 0.47, -0.02], [0.59, 0.492, 0.3], [0.575, 0.47, 0.7]], 0.007, trim, 4);
  });
  addMirror(kit, [0.845, 0.165, -0.44], [0.13, 0.1, 0.07], S.black, [0.75, 0.11, -0.47]);
  addWing(p.spoiler, { z: 1.9, y: 0.185, half: 0.69, chord: 0.19, thick: 0.035, pitch: -0.16, surf: S.black, sweep: -0.02, dihedral: -0.012 });
  p.spoiler.mirrored(() => {
    p.spoiler.box([0.6, 0.135, 1.9], [0.05, 0.09, 0.12], S.black, { bevel: 0.012 });
    p.spoiler.box([0.2, 0.135, 1.9], [0.03, 0.08, 0.1], S.black, { bevel: 0.01 });
  });
  addPlate(b, [0, -0.032, 2.012], true, 0.05, 0.4);
  addPlate(p.bumperF, [0, -0.255, -2.076], false, 0, 0.4);
  addExhaust(b, [0.46, -0.44, 2.03], 0.034);
  addWipers(kit, screen, [-0.42, 0.06], 0.17);
  b.tube([[-0.6, 0.1, -0.72], [-0.63, 0.5, -0.52]], 0.004, S.steel, 3);
  buildInterior(kit, { floor: -0.44, waist: 0.05, z0: -0.72, z1: 1.0, hw: 0.68, seatZ: 0.2, seatX: 0.33, seatH: 0.52, dashZ: -0.5, trim: surf(0x6b2f2a, 0.8), rearSeatZ: 0.6 });
  buildBay(kit, { z0: -1.8, z1: -0.82, hw: 0.6, floor: -0.38, top: 0.0, engine: true, accent: 0xb3261e });

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.3, width: 0.2, rim: 0.69, spokes: 8, spokeHub: 0.032, spokeRim: 0.044, dishHub: 0.012, dishRim: 0.02, hubRadius: 0.075, spoke: surf(0xd9dcdf, 0.3, 0.75, 0.3), lip: S.chrome, hub: S.black }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.56,
      y1: 0.56,
      flank: (l) => {
        // Triple sunset stripe that kicks up over the rear quarter.
        ['#d8262c', '#f0701e', '#f6b21c'].forEach((c, i) => {
          const y = -0.105 - i * 0.032;
          const h = 0.024;
          l.poly([[-2.1, y - 0.02], [0.55, y], [0.8, y + 0.0], [1.5, y + 0.165 - i * 0.012], [2.1, y + 0.17 - i * 0.012], [2.1, y + 0.17 - i * 0.012 - h], [1.5, y + 0.165 - i * 0.012 - h], [0.8, y - h], [0.55, y - h], [-2.1, y - 0.02 - h]], c);
        });
        l.text('1600', 1.72, -0.035, 0.075, '#26282c', '900 italic');
      },
    },
    hinge: { hood: [0, 0.09, -0.76], trunk: [0, 0.12, 1.29], doorR: [0.78, 0, -0.6] },
    engine: [0, 0.05, -1.35],
    exhausts: [[0.46, -0.44, 2.05]],
    suspension: { mountX: 0.5, mountY: -0.12, armX: 0.28, armY: -0.44, springRadius: 0.045 },
    chipColors: [color, 0x17181a, 0x9a9da0],
  };
}
