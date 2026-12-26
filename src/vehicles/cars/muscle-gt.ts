import { curve, lerp, linear, smoothstep } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addRoundLamp, addWing, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** Long-bonnet fastback: coke-bottle flanks, bonnet scoop, chrome and stripes. */
export function buildMuscle(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const crease = curve([-2.34, -0.01], [-1.4, 0.0], [-0.4, -0.03], [0.4, -0.02], [1.2, 0.06], [1.9, 0.055], [2.34, 0.03]);
  const built = buildBody(kit, {
    paint: body,
    shell: {
      zf: -2.32,
      zr: 2.32,
      hw: curve([-2.32, 0.86], [-1.4, 0.945], [-0.5, 0.91], [0.3, 0.915], [1.35, 0.972], [2.32, 0.875]),
      bowF: 0.1,
      bowR: 0.04,
      rF: 0.13,
      rR: 0.14,
      bottom: curve([-2.32, -0.42], [-1.9, -0.49], [-0.9, -0.52], [0.9, -0.52], [1.9, -0.47], [2.32, -0.36]),
      top: curve([-2.32, 0.075], [-1.39, 0.125], [-0.5, 0.12], [0.25, 0.108], [0.8, 0.155], [1.3, 0.222], [1.8, 0.215], [2.32, 0.17]),
      lines: [
        { id: 'sill', y: () => -0.42, gap: true },
        { id: 'bumper', y: linear([-1.9, -0.115], [-0.9, -0.2], [0.9, -0.2], [1.9, -0.1]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? ((y - c) / 0.16) ** 1.3 * 0.045 : ((c - y) / 0.5) ** 1.6 * 0.085;
      },
      front: linear([-0.42, 0.13], [-0.12, 0.06], [0.05, 0.0], [0.08, 0.005]),
      rear: linear([-0.4, 0.1], [-0.1, 0.03], [0.12, 0], [0.18, 0.005]),
      edge: 0.04,
      gapWidth: 0.01,
      arches: [
        { z: -1.39, y: -0.485, r: 0.405 },
        { z: 1.39, y: -0.485, r: 0.415 },
      ],
    },
    cabin: {
      zw: -0.62,
      bowW: 0.14,
      zrf: 0.06,
      bowRf: 0.05,
      zrr: 0.76,
      bowRr: 0.05,
      zbl: 1.84,
      bowBl: 0.1,
      ledge: curve([-0.5, 0.075], [0.4, 0.09], [1.1, 0.13], [1.74, 0.24]),
      rise: 0.006,
      roofHW: curve([0.05, 0.575], [0.4, 0.59], [0.76, 0.575]),
      roofY: curve([0.06, 0.482], [0.4, 0.5], [0.72, 0.478]),
      roofCrown: 0.034,
      roofEdge: 0.055,
      bulge: 0.016,
      pillarA: 0.045,
      pillarC: 0.1,
      nodes: [
        { zb: -0.4, zt: 0.17 },
        { zb: 0.49, zt: 0.46 },
        { zb: 0.55, zt: 0.51 },
        { zb: 0.92, zt: 0.64 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'black', { pane: 4, part: 'fixed' }, 'paint'],
      glass: [0.02, 0.92],
      seal: 0.018,
    },
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -0.45, z1: 0.52 },
    bumperFEnd: -1.86,
    bumperREnd: 1.87,
    hood: { x: 0.67, z: -2.14 },
    trunk: { x: 0.62, z: 2.2 },
    hoodBump: (u, _z, v) => (0.03 * (1 - u * u) + 0.022 * smoothstep(0.5, 0.36, u)) * smoothstep(0, 0.3, v),
    tailBump: (u, _z, v) => 0.012 * (1 - u * u) * smoothstep(0, 0.5, v),
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);

  kit.both(() => {
    // Full-width blacked-out grille with twin round lamps.
    shell.patch(b, { s0: 0, s1: fx(0.78), y0: -0.098, y1: 0.032, off: 0.004, surf: S.well, bevel: 0.004 });
    for (let i = 0; i < 4; i++) shell.patch(b, { s0: 0, s1: fx(0.36), y0: -0.088 + i * 0.03, y1: -0.076 + i * 0.03, off: 0.014, base: 0, surf: S.darkSteel, bevel: 0.003 });
    shell.patch(b, { s0: 0, s1: fx(0.795), y0: 0.03, y1: 0.044, off: 0.018, surf: S.chrome, bevel: 0.004 });
    shell.patch(b, { s0: 0, s1: fx(0.795), y0: -0.108, y1: -0.096, off: 0.018, surf: S.chrome, bevel: 0.004 });
    for (const x of [0.48, 0.67]) {
      const q = shell.point(fx(x), -0.032, 0.012);
      addRoundLamp(b, q, 0.062, S.headR);
    }
    shell.patch(b, { s0: fx(0.8), s1: z(-2.06), y0: -0.085, y1: 0.02, off: 0.014, surf: S.amberR, bevel: 0.006, step: 0.03 });

    // Chrome blades front and rear.
    shell.patch(p.bumperF, { s0: 0, s1: z(-1.9), y0: -0.225, y1: -0.13, off: 0.085, base: -0.004, surf: S.chrome, bevel: 0.026, rows: 2, step: 0.05 });
    p.bumperF.box([0.36, -0.18, -2.37], [0.05, 0.14, 0.09], S.chrome, { bevel: 0.016 });
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.6), y0: -0.37, y1: -0.265, off: 0.006, surf: S.well, bevel: 0.006 });
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.8), y0: -0.44, y1: -0.405, off: 0.045, base: -0.03, surf: S.black, bevel: 0.01 });
    shell.patch(p.bumperR, { s0: z(1.9), s1: shell.length, y0: -0.215, y1: -0.115, off: 0.08, base: -0.004, surf: S.chrome, bevel: 0.026, rows: 2, step: 0.05 });

    // Tail panel with three-bar lamps.
    shell.patch(b, { s0: rx(0.79), s1: shell.length, y0: -0.08, y1: 0.11, off: 0.005, surf: S.satin, bevel: 0.006 });
    for (let i = 0; i < 3; i++) {
      const x = 0.74 - i * 0.14;
      shell.patch(b, { s0: rx(x), s1: rx(x - 0.12), y0: -0.065, y1: 0.095, off: 0.02, base: 0.004, surf: S.chrome, bevel: 0.006 });
      shell.patch(b, { s0: rx(x - 0.01), s1: rx(x - 0.11), y0: -0.053, y1: 0.083, off: 0.026, base: 0.016, surf: S.tailR, bevel: 0.008 });
    }
    shell.patch(p.bumperR, { s0: rx(0.6), s1: rx(0.46), y0: -0.32, y1: -0.26, off: 0.012, surf: S.reverse, bevel: 0.006 });

    // Gills behind the front wheel, rocker trim, handles.
    for (let i = 0; i < 3; i++) {
      const a = -0.86 + i * 0.075;
      shell.patch(b, { s0: z(a), s1: z(a + 0.035), y0: -0.17, y1: -0.05, off: 0.005, surf: S.well, bevel: 0.003 });
    }
    shell.patch(b, { s0: z(-0.95), s1: z(0.95), y0: -0.5, y1: -0.445, off: 0.012, surf: S.chrome, bevel: 0.006 });
    shell.patch(p.doorR, { s0: z(0.3), s1: z(0.44), y0: 0.01, y1: 0.035, off: 0.02, surf: S.chrome, bevel: 0.007 });
    shell.flare(b, shell.def.arches[0]!, 0.03, 0.007, body);
    shell.flare(b, shell.def.arches[1]!, 0.03, 0.007, body);
    shell.wells(b, 0.53, body);
    shell.undertray(b, 0.53);
    shell.backing(b, 0, z(-1.86), -0.42, -0.13, 0.07);
    shell.backing(b, z(1.87), shell.length, -0.38, -0.12, 0.07);
    // Fuel filler.
    const cap = shell.sidePoint(1.5, 0.12, 0.004);
    b.within((q) => [cap[0] + q[2], cap[1] + q[1], cap[2] - q[0]], () => b.lathe([[0, 0.05], [0.008, 0.045], [0.01, 0]], 12, S.chrome));
  });

  // Shaker-style scoop, open to the front.
  const scoop = p.hood;
  const scoopY = kit.top(0, -1.41, 'hood');
  const at = (x: number, zz: number, h: number): V3 => [x, kit.top(Math.min(x, 0.6), zz, 'hood') + h, zz];
  scoop.mirrored(() => {
    const stations = [0, 0.18, 0.5, 0.8, 1].map((t) => {
      const zz = lerp(-1.42, -0.82, t);
      const h = lerp(0.085, 0.0, smoothstep(0.1, 1, t)) + 0.003;
      const w = lerp(0.2, 0.17, t);
      const ys = at(0, zz, 0)[1];
      return [[0, ys + h, zz], [w * 0.8, ys + h, zz], [w, ys + h * 0.72, zz], [w * 1.12, ys - 0.012, zz]] as V3[];
    });
    scoop.grid(stations, body, { out: [0, -0.4, -1.1] });
    const f = stations[0]!;
    const back = f.map((q): V3 => [q[0] * 0.92, q[1] - 0.008, q[2] + 0.05]);
    scoop.quad([0, f[3]![1], f[0]![2] + 0.04], back[0]!, back[1]!, [back[2]![0], f[3]![1], f[0]![2] + 0.04], S.well, { dir: [0, 0, -1] });
    scoop.grid([f, back], S.black, { in: [0, f[1]![1] - 0.04, f[0]![2]] });
  });
  scoop.box([0, scoopY + 0.042, -1.405], [0.012, 0.07, 0.03], S.black);

  addMirror(kit, [0.92, 0.175, -0.26], [0.13, 0.085, 0.09], S.chrome, [0.82, 0.12, -0.3]);
  addWing(p.spoiler, { z: 2.24, y: 0.218, half: 0.8, chord: 0.2, thick: 0.055, pitch: -0.3, surf: body, sweep: -0.05, dihedral: -0.015 });
  p.spoiler.mirrored(() => p.spoiler.box([0.5, 0.185, 2.2], [0.09, 0.05, 0.12], body, { bevel: 0.012 }));
  addPlate(b, [0, 0.015, 2.325], true, 0, 0.36);
  addPlate(p.bumperF, [0, -0.315, -2.255], false, 0.2, 0.36);
  addExhaust(b, [0.55, -0.42, 2.3], 0.04);
  addExhaust(b, [-0.55, -0.42, 2.3], 0.04);
  addWipers(kit, screen, [-0.42, 0.04], 0.19);
  buildInterior(kit, { floor: -0.45, waist: 0.06, z0: -0.58, z1: 1.15, hw: 0.76, seatZ: 0.28, seatX: 0.36, seatH: 0.52, dashZ: -0.34, trim: surf(0xd9d2c4, 0.7), rearSeatZ: 0.78 });
  buildBay(kit, { z0: -2.1, z1: -0.68, hw: 0.62, floor: -0.36, top: 0.04, engine: true, accent: 0x1f56b8 });

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.35, width: 0.27, rim: 0.66, spokes: 5, spokeHub: 0.042, spokeRim: 0.05, dishHub: 0.03, dishRim: 0.055, hubRadius: 0.07, spoke: surf(0x8d9297, 0.38, 0.8), lip: S.chrome, hub: S.chrome, sidewall: surf(0xe9e6dc, 0.7) }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.58,
      y1: 0.58,
      flank: (l) => {
        l.poly([[-2.4, -0.415], [2.4, -0.415], [2.4, -0.375], [-2.4, -0.375]], '#f4f1e8');
        l.text('427', -1.86, 0.035, 0.075, '#f4f1e8', '900 italic');
      },
      top: (l) => {
        for (const s of [-1, 1]) {
          l.poly([[-2.5, 0.075 * s], [2.5, 0.075 * s], [2.5, 0.27 * s], [-2.5, 0.27 * s]], '#f4f1e8');
          l.poly([[-2.5, 0.29 * s], [2.5, 0.29 * s], [2.5, 0.31 * s], [-2.5, 0.31 * s]], '#f4f1e8');
        }
      },
    },
    hinge: { hood: [0, 0.14, -0.62], trunk: [0, 0.23, 1.84], doorR: [0.89, 0, -0.45] },
    engine: [0, 0.12, -1.4],
    exhausts: [[0.55, -0.42, 2.32], [-0.55, -0.42, 2.32]],
    suspension: { mountX: 0.56, mountY: -0.08, armX: 0.32, armY: -0.44, springRadius: 0.05 },
    chipColors: [color, 0xf4f1e8, 0x9a9da0],
  };
}
