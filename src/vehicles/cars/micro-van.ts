import { curve, linear } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addRoundLamp, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** Kei-sized delivery van: one tall box, round lamps, tiny wheels. */
export function buildVan(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const cream = paint(0xf6efdc);
  const crease = curve([-1.56, -0.2], [-1.2, -0.17], [1.56, -0.17]);
  const built = buildBody(kit, {
    paint: body,
    shell: {
      zf: -1.56,
      zr: 1.55,
      hw: curve([-1.56, 0.62], [-1.2, 0.682], [-0.6, 0.692], [1.2, 0.692], [1.55, 0.68]),
      bowF: 0.07,
      bowR: 0.015,
      rF: 0.15,
      rR: 0.05,
      bottom: curve([-1.56, -0.71], [-1.2, -0.76], [1.2, -0.76], [1.55, -0.7]),
      top: curve([-1.56, -0.03], [-1.25, 0.0], [-0.6, 0.03], [1.55, 0.03]),
      lines: [
        { id: 'sill', y: () => -0.69, gap: true },
        { id: 'bumper', y: linear([-1.3, -0.49], [-0.9, -0.44], [0.9, -0.44], [1.3, -0.5]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? 0.012 + (y - c) * 0.05 : ((c - y) / 0.55) ** 2 * 0.035;
      },
      front: linear([-0.72, 0.05], [-0.45, 0.0], [-0.3, 0.0], [-0.03, 0.035]),
      rear: linear([-0.7, 0.02], [-0.4, 0.0], [0.03, 0.006]),
      edge: 0.016,
      gapWidth: 0.009,
      arches: [
        { z: -0.975, y: -0.8, r: 0.325 },
        { z: 0.975, y: -0.8, r: 0.325 },
      ],
    },
    cabin: {
      zw: -1.41,
      bowW: 0.13,
      zrf: -0.98,
      bowRf: 0.08,
      zrr: 1.45,
      bowRr: 0.015,
      zbl: 1.5,
      bowBl: 0.012,
      ledge: linear([-1.3, 0.014], [1.5, 0.014]),
      rise: 0.004,
      roofHW: curve([-0.98, 0.585], [-0.4, 0.61], [1.46, 0.61]),
      roofY: curve([-0.98, 0.69], [-0.4, 0.72], [1.46, 0.705]),
      roofCrown: 0.045,
      roofEdge: 0.07,
      bulge: 0.018,
      pillarA: 0.05,
      pillarC: 0.12,
      nodes: [
        { zb: -1.17, zt: -0.8 },
        { zb: -0.46, zt: -0.46 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'paint'],
      glass: [0.05, 0.86],
      seal: 0.02,
      roof: cream,
    },
    skin: (c) => (!c.above('sill') ? S.black : c.above('bumper') ? body : cream),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -1.27, z1: -0.41 },
    bumperFEnd: -1.31,
    bumperREnd: 1.32,
    hood: null,
    trunk: null,
    tailgateX: 0.58,
    gateHasWindow: true,
    hoodBump: (u, _z, v) => 0.012 * (1 - u * u) * v,
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);

  kit.both(() => {
    // Friendly face: round lamps, slim grille, cream bumper.
    const lamp = shell.point(fx(0.42), -0.24, 0.02);
    b.within((q) => q, () => addRoundLamp(b, lamp, 0.092, S.headR));
    const ind = shell.point(fx(0.42), -0.395, 0.01);
    addRoundLamp(b, ind, 0.034, S.amberR);
    shell.patch(b, { s0: 0, s1: fx(0.27), y0: -0.29, y1: -0.19, off: 0.012, surf: S.chrome, bevel: 0.008 });
    shell.patch(b, { s0: 0, s1: fx(0.255), y0: -0.278, y1: -0.202, off: 0.016, base: 0.008, surf: S.well, bevel: 0.004 });
    for (const y of [-0.262, -0.24, -0.218]) shell.patch(b, { s0: 0, s1: fx(0.255), y0: y - 0.004, y1: y + 0.004, off: 0.022, base: 0.012, surf: S.chrome, bevel: 0.002 });
    shell.patch(p.bumperF, { s0: 0, s1: z(-1.315), y0: -0.62, y1: -0.515, off: 0.045, base: -0.004, surf: cream, bevel: 0.022, rows: 2, step: 0.05 });
    shell.patch(p.bumperF, { s0: 0, s1: z(-1.33), y0: -0.578, y1: -0.556, off: 0.052, base: 0.04, surf: S.black, bevel: 0.004, step: 0.05 });
    shell.patch(p.bumperR, { s0: z(1.33), s1: shell.length, y0: -0.625, y1: -0.525, off: 0.045, base: -0.004, surf: cream, bevel: 0.022, rows: 2, step: 0.05 });

    // Side: swage moulding, sliding-door track, handles.
    const mould = { y0: -0.425, y1: -0.405, off: 0.012, surf: S.chrome, bevel: 0.004 };
    shell.patch(p.doorR, { s0: z(-1.262), s1: z(-0.418), ...mould });
    shell.patch(b, { s0: z(-0.402), s1: z(1.45), ...mould });
    shell.patch(b, { s0: z(0.42), s1: z(1.4), y0: -0.03, y1: -0.008, off: 0.012, surf: S.black, bevel: 0.004 });
    shell.patch(p.doorR, { s0: z(-0.6), s1: z(-0.47), y0: -0.09, y1: -0.058, off: 0.018, surf: S.chrome, bevel: 0.006 });
    shell.patch(b, { s0: z(-0.35), s1: z(-0.22), y0: -0.09, y1: -0.058, off: 0.018, surf: S.chrome, bevel: 0.006 });

    // Tail lamps stacked in the corner posts, gate handle.
    shell.patch(b, { s0: rx(0.665), s1: rx(0.6), y0: -0.42, y1: -0.27, off: 0.014, surf: S.tailR, bevel: 0.008, rows: 2 });
    shell.patch(b, { s0: rx(0.665), s1: rx(0.6), y0: -0.262, y1: -0.205, off: 0.014, surf: S.amberR, bevel: 0.008 });
    shell.patch(b, { s0: rx(0.665), s1: rx(0.6), y0: -0.197, y1: -0.15, off: 0.014, surf: S.reverse, bevel: 0.008 });
    shell.patch(p.trunk, { s0: rx(0.14), s1: shell.length, y0: -0.2, y1: -0.165, off: 0.02, surf: S.chrome, bevel: 0.006 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.028, 0.012, body);
    shell.wells(b, 0.42, S.black);
    shell.undertray(b, 0.42);
    shell.backing(b, 0, z(-1.31), -0.68, -0.5, 0.05);
    shell.backing(b, z(1.32), shell.length, -0.68, -0.5, 0.05);
    // Gutter along the roof edge.
    b.tube([[0.596, 0.7, -0.86], [0.622, 0.728, -0.35], [0.622, 0.722, 0.6], [0.62, 0.713, 1.44]], 0.009, S.chrome, 4);
    // Roof rack.
    b.tube([[0.46, 0.815, -0.3], [0.46, 0.815, 1.2]], 0.012, S.black, 5);
    for (const zz of [-0.3, 0.2, 0.7, 1.2]) b.tube([[0, 0.818, zz], [0.46, 0.815, zz], [0.52, 0.76, zz]], 0.012, S.black, 5);
  });
  addMirror(kit, [0.755, 0.13, -1.12], [0.09, 0.15, 0.05], S.chrome, [0.66, 0.05, -1.14]);
  addPlate(b, [0, -0.395, -1.578], false, 0, 0.32);
  addPlate(p.trunk, [0, -0.3, 1.558], true, 0, 0.32);
  addExhaust(b, [0.42, -0.7, 1.55], 0.024);
  addWipers(kit, screen, [-0.36, 0.04], 0.17, 0.2);
  buildInterior(kit, { floor: -0.62, waist: -0.02, z0: -1.4, z1: -0.25, hw: 0.6, seatZ: -0.72, seatX: 0.29, seatH: 0.6, dashZ: -1.24, trim: surf(0x7a5236, 0.8) });
  buildBay(kit, { z0: -1.5, z1: -1.36, hw: 0.45, floor: -0.6, top: -0.1, engine: true, accent: 0xc62a20 });

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.27, width: 0.17, rim: 0.66, spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.02, dishRim: 0.03, hubRadius: 0.05, spoke: surf(0xf6efdc, 0.45, 0, 0.6), lip: surf(0xf6efdc, 0.45, 0, 0.6), hub: S.chrome, cap: S.chrome, sidewall: surf(0xefeade, 0.7) }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.82,
      y1: 0.82,
      flank: (l) => {
        // Sliding-door shut-lines.
        l.ctx.strokeStyle = 'rgba(14,20,20,0.9)';
        l.ctx.lineWidth = 3;
        l.ctx.strokeRect(Math.min(l.X(-0.37), l.X(0.46)), l.Y(0.64), Math.abs(l.X(0.46) - l.X(-0.37)), l.Y(-0.66) - l.Y(0.64));
        // Loaf badge.
        const blob = (cx: number, cy: number, r: number): void => {
          l.ctx.beginPath();
          l.ctx.ellipse(l.X(cx), l.Y(cy), r * l.sx, r * l.sy, 0, 0, Math.PI * 2);
          l.ctx.fill();
        };
        l.ctx.fillStyle = '#f6efdc';
        blob(0.55, 0.3, 0.29);
        l.ctx.fillStyle = '#a45a22';
        for (const dx of [-0.13, 0, 0.13]) blob(0.55 + dx, 0.36, 0.1);
        l.poly([[0.34, 0.36], [0.76, 0.36], [0.74, 0.18], [0.36, 0.18]], '#a45a22');
        l.ctx.fillStyle = '#e9b26a';
        for (const dx of [-0.13, 0, 0.13]) blob(0.55 + dx, 0.35, 0.074);
        l.poly([[0.365, 0.34], [0.735, 0.34], [0.72, 0.205], [0.38, 0.205]], '#e9b26a');
        l.text('BREADBOX', 0.5, -0.1, 0.13, '#f6efdc', '900', 1.3);
      },
    },
    hinge: { hood: [0, 0, -1.4], trunk: [0, 0.7, 1.46], doorR: [0.67, 0, -1.27] },
    engine: [0, -0.3, -1.4],
    exhausts: [[0.42, -0.7, 1.57]],
    suspension: { mountX: 0.44, mountY: -0.5, armX: 0.25, armY: -0.74, springRadius: 0.035 },
    chipColors: [color, 0xf6efdc, 0x9a9da0],
  };
}
