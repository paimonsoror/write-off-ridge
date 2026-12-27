import type { Stowed } from '../effects/load.ts';
import { beachBall, bicycle, suitcase } from '../mesh/clutter.ts';
import { curve, linear } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** Three rows, square shoulders, black cladding, and everything the family owns on the outside. */
export function buildSuv(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const clad = surf(0x222428, 0.7);
  const crease = curve([-2.38, -0.06], [-1.5, -0.01], [0, -0.03], [2.36, 0.0]);
  const built = buildBody(kit, {
    paint: body,
    shell: {
      zf: -2.36,
      zr: 2.36,
      hw: curve([-2.36, 0.87], [-1.5, 0.945], [-0.7, 0.93], [0.7, 0.93], [1.5, 0.95], [2.36, 0.91]),
      bowF: 0.1,
      bowR: 0.03,
      rF: 0.17,
      rR: 0.09,
      bottom: curve([-2.36, -0.5], [-2.05, -0.58], [-0.85, -0.62], [0.85, -0.62], [2.0, -0.58], [2.36, -0.5]),
      top: curve([-2.36, 0.07], [-1.6, 0.13], [-0.9, 0.16], [2.36, 0.17]),
      lines: [
        { id: 'sill', y: linear([-1.0, -0.53], [1.0, -0.53]), gap: true },
        { id: 'clad', y: linear([-2.2, -0.36], [-0.9, -0.4], [0.9, -0.4], [2.2, -0.36]), crisp: true },
        { id: 'bumper', y: linear([-2.1, -0.2], [-0.9, -0.24], [0.9, -0.24], [2.1, -0.18]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? (y - c) * 0.2 : ((c - y) / 0.5) ** 1.8 * 0.05;
      },
      front: linear([-0.62, 0.13], [-0.36, 0.02], [-0.1, 0], [0.09, 0.05]),
      rear: linear([-0.6, 0.06], [-0.36, 0], [0.17, 0.02]),
      edge: 0.045,
      gapWidth: 0.011,
      arches: [
        { z: -1.45, y: -0.58, r: 0.475 },
        { z: 1.45, y: -0.58, r: 0.475 },
      ],
    },
    cabin: {
      zw: -1.06,
      bowW: 0.12,
      zrf: -0.44,
      bowRf: 0.05,
      zrr: 2.06,
      bowRr: 0.02,
      zbl: 2.27,
      bowBl: 0.02,
      ledge: linear([-0.9, 0.04], [2.2, 0.04]),
      rise: 0.006,
      roofHW: curve([-0.4, 0.7], [0.4, 0.725], [2.0, 0.7]),
      roofY: curve([-0.4, 0.6], [0.4, 0.635], [1.4, 0.63], [2.04, 0.6]),
      roofCrown: 0.03,
      roofEdge: 0.06,
      bulge: 0.012,
      pillarA: 0.055,
      pillarC: 0.12,
      nodes: [
        { zb: -0.8, zt: -0.3 },
        { zb: 0.24, zt: 0.24 },
        { zb: 0.35, zt: 0.34 },
        { zb: 1.12, zt: 1.08 },
        { zb: 1.25, zt: 1.2 },
        { zb: 2.02, zt: 1.88 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'black', { pane: 4, part: 'fixed' }, 'paint', { pane: 6, part: 'fixed' }, 'paint'],
      glass: [0.04, 0.9],
      seal: 0.02,
    },
    skin: (c) => (c.above('clad') ? body : clad),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -0.88, z1: 0.3 },
    seams: [1.17],
    bumperFEnd: -2.02,
    bumperREnd: 2.02,
    hood: { x: 0.68, z: -2.13 },
    trunk: null,
    tailgateX: 0.76,
    gateHasWindow: true,
    hoodBump: (u, _z, v) => 0.05 * (1 - u ** 4) * Math.min(1, v * 4) + (u < 0.5 ? 0.012 : 0),
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);
  const cream = surf(0xf2ead6, 0.6);

  kit.both(() => {
    // Face: a wide chrome grin between square lamps.
    shell.patch(b, { s0: 0, s1: fx(0.52), y0: -0.17, y1: 0.03, off: 0.016, surf: S.chrome, bevel: 0.012 });
    shell.patch(b, { s0: 0, s1: fx(0.5), y0: -0.15, y1: 0.012, off: 0.02, base: 0.01, surf: S.well, bevel: 0.004 });
    for (let i = 0; i < 3; i++) shell.patch(b, { s0: 0, s1: fx(0.5), y0: -0.135 + i * 0.05, y1: -0.112 + i * 0.05, off: 0.034, base: 0.014, surf: S.chrome, bevel: 0.006 });
    shell.patch(b, { s0: fx(0.55), s1: z(-2.12), y0: -0.15, y1: 0.02, off: 0.016, surf: S.black, bevel: 0.01 });
    shell.patch(b, { s0: fx(0.57), s1: fx(0.8), y0: -0.135, y1: 0.004, off: 0.024, base: 0.01, surf: S.headR, bevel: 0.012 });
    shell.patch(b, { s0: fx(0.83), s1: z(-2.14), y0: -0.13, y1: 0.0, off: 0.022, base: 0.01, surf: S.amberR, bevel: 0.008, step: 0.03 });
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.5), y0: -0.5, y1: -0.4, off: 0.03, surf: S.steel, bevel: 0.014 });
    shell.patch(p.bumperF, { s0: fx(0.6), s1: fx(0.76), y0: -0.35, y1: -0.26, off: 0.014, surf: S.auxR, bevel: 0.012 });
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.52), y0: -0.35, y1: -0.26, off: 0.01, surf: S.well, bevel: 0.008 });

    // Flanks: door moulding, handles, roof rails.
    for (const [part, z0, z1] of [[p.doorR, -0.86, 0.28], [b, 0.32, 0.96]] as const) shell.patch(part, { s0: z(z0), s1: z(z1), y0: -0.3, y1: -0.25, off: 0.016, surf: clad, bevel: 0.007 });
    shell.patch(p.doorR, { s0: z(0.07), s1: z(0.22), y0: 0.03, y1: 0.066, off: 0.022, surf: S.chrome, bevel: 0.007 });
    shell.patch(b, { s0: z(0.94), s1: z(1.09), y0: 0.03, y1: 0.066, off: 0.022, surf: S.chrome, bevel: 0.007 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.07, 0.026, clad);
    shell.wells(b, 0.55, clad);
    shell.undertray(b, 0.55);
    shell.backing(b, 0, z(-2.03), -0.5, -0.21, 0.06);
    shell.backing(b, z(2.03), shell.length, -0.5, -0.2, 0.06);
    b.tube([[0.86, -0.63, -0.86], [0.96, -0.64, -0.74], [0.96, -0.64, 0.74], [0.86, -0.63, 0.86]], 0.03, S.steel, 6);
    b.casts = true;
    b.tube([[0.655, 0.63, -0.26], [0.655, 0.69, -0.18], [0.655, 0.695, 1.72], [0.655, 0.63, 1.82]], 0.018, S.black, 5);
    b.casts = false;

    // Tail: tall lamps up the corner posts.
    shell.patch(b, { s0: rx(0.88), s1: rx(0.79), y0: -0.12, y1: 0.13, off: 0.018, surf: S.tailR, bevel: 0.01, rows: 2 });
    shell.patch(b, { s0: rx(0.88), s1: rx(0.79), y0: -0.165, y1: -0.128, off: 0.016, surf: S.reverse, bevel: 0.006 });
    shell.patch(p.trunk, { s0: rx(0.3), s1: shell.length, y0: 0.0, y1: 0.05, off: 0.02, surf: S.chrome, bevel: 0.008 });
    shell.patch(p.bumperR, { s0: rx(0.7), s1: shell.length, y0: -0.48, y1: -0.4, off: 0.03, surf: S.steel, bevel: 0.012 });
    p.trunk.box([0, 0.63, 2.1], [1.2, 0.03, 0.2], body, { bevel: 0.012, rx: 0.12 });
  });

  // Aftermarket parenting: a sticker family and a yellow warning triangle in the back window.
  p.trunk.within(place([0.42, 0.075, 2.345]), () => {
    [0.07, 0.062, 0.045, 0.045, 0.036, 0.03].forEach((h, i) => {
      p.trunk.box([-i * 0.05, h / 2, 0], [0.026, h, 0.006], S.plate);
      p.trunk.box([-i * 0.05, h + 0.014, 0], [0.026, 0.022, 0.006], S.plate, { bevel: 0.002 });
    });
  });

  kit.fixture('roof_box', (f) => f.within(place([0, -0.025, 0]), () => {
    const shellTop = surf(0x34373d, 0.3, 0.1, 0.5);
    const rings = ([[-0.62, 0.12, 0.8], [-0.5, 0.33, 0.93], [-0.1, 0.42, 1.06], [0.9, 0.43, 1.09], [1.42, 0.41, 1.05], [1.5, 0.34, 0.95]] as const).map(([zz, w, y]) =>
      ([[-w, 0.74], [-w * 1.03, 0.82], [-w * 0.94, y - 0.05], [-w * 0.78, y], [w * 0.78, y], [w * 0.94, y - 0.05], [w * 1.03, 0.82], [w, 0.74], [-w, 0.74]] as const).map(([x, y1]): V3 => [x, y1, zz]));
    f.grid(rings, (_i, j) => (j === 0 || j === 6 ? S.black : shellTop), { out: [0, 0.86, 0.4] });
    f.fan(rings[0]!.slice(0, 8), shellTop, { dir: [0, 0, -1] });
    f.fan(rings[5]!.slice(0, 8), shellTop, { dir: [0, 0, 1] });
    for (const zz of [-0.05, 1.05]) f.box([0, 0.735, zz], [1.36, 0.03, 0.07], S.black, { bevel: 0.01 });
    f.box([0, 1.085, 0.5], [0.5, 0.012, 0.36], surf(0xf0a81e, 0.5), { bevel: 0.004 });
    f.box([0, 1.09, 0.5], [0.4, 0.012, 0.09], S.black);
  }));

  kit.fixture('bikes', (f) => {
    f.tube([[-0.36, -0.42, 2.5], [-0.36, 0.3, 2.62], [-0.36, 0.34, 2.9]], 0.018, S.black, 5);
    f.tube([[0.36, -0.42, 2.5], [0.36, 0.3, 2.62], [0.36, 0.34, 2.9]], 0.018, S.black, 5);
    f.tube([[-0.36, -0.1, 2.56], [0.36, -0.1, 2.56]], 0.015, S.black, 5);
    f.within(place([0.06, -0.38, 2.7], 0, Math.PI / 2, 0.06), () => bicycle(f, 0.25, surf(0xe23a5a, 0.4, 0, 0.4)));
    f.within(place([-0.08, -0.3, 2.84], 0, -Math.PI / 2, -0.1), () => bicycle(f, 0.19, surf(0x35b6e0, 0.4, 0, 0.4)));
  });

  addMirror(kit, [1.02, 0.27, -0.7], [0.15, 0.16, 0.09], S.black, [0.86, 0.2, -0.72]);
  addPlate(p.bumperF, [0, -0.3, -2.385], false);
  addPlate(p.trunk, [0, -0.08, 2.385], true);
  addExhaust(b, [0.6, -0.56, 2.28], 0.032);
  addWipers(kit, screen, [-0.46, 0.04], 0.24, 0.22);
  const trim = surf(0x8d8472, 0.85);
  buildInterior(kit, { floor: -0.45, waist: 0.12, z0: -0.95, z1: 2.05, hw: 0.8, seatZ: 0.02, seatX: 0.4, seatH: 0.62, dashZ: -0.74, trim, rearSeatZ: 0.86 });
  b.isStandIn = true;
  // Third row, two child seats and the school run in progress.
  kit.both(() => {
    b.box([0.38, -0.05, 1.62], [0.42, 0.62, 0.13], trim, { bevel: 0.045, rx: 0.2 });
    b.box([0.42, 0.06, 0.92], [0.34, 0.5, 0.16], surf(0xd8443c, 0.8), { bevel: 0.05, rx: 0.2 });
  });
  b.within(place([0.3, 0.2, 1.92], Math.PI / 2), () => {
    b.lathe([[-0.17, 0], [-0.12, 0.12], [0, 0.17], [0.12, 0.12], [0.17, 0]], 14, (i) => (i % 2 ? cream : surf(0xe8482f, 0.5)));
  });
  b.box([-0.34, 0.1, 1.9], [0.4, 0.3, 0.26], surf(0x3e77c8, 0.8), { bevel: 0.07 });
  b.isStandIn = false;
  buildBay(kit, { z0: -2.12, z1: -1.12, hw: 0.6, floor: -0.35, top: 0.05, engine: true, accent: 0x9aa0a6 });

  // A fortnight's packing in the roof box, and the seaside behind the third row.
  const luggage = new PartBuilder();
  suitcase(luggage, [0, 0, 0], [0.4, 0.15, 0.28], surf(0xc7752e, 0.6));
  const cases = Array.from({ length: 9 }, (_, i): Stowed => ({
    gate: 'roof_box',
    at: [((i % 2) - 0.5) * 0.4, 0.85 + (i % 3) * 0.05, -0.3 + i * 0.18],
    turn: i * 0.4,
    out: [i % 2 ? 0.7 : -0.7, 0.8, 0.5],
    size: ([[1, 1, 1], [0.7, 0.8, 0.8], [1.25, 1.1, 1.1]] as const)[i % 3]!,
  }));
  const ball = new PartBuilder();
  beachBall(ball, 0.2, surf(0xe8482f, 0.5));
  const balls = Array.from({ length: 6 }, (_, i): Stowed => ({ gate: 'trunk', at: [((i % 3) - 1) * 0.45, 0.0 + (i > 2 ? 0.35 : 0), 1.95], turn: i, out: [((i % 3) - 1) * 0.4, 0.5, 1] }));

  return {
    ...bakeParts(kit),
    loads: [
      { mesh: luggage.build(), half: [0.2, 0.075, 0.14], bounce: 0.25, items: cases },
      { mesh: ball.build(), half: [0.2, 0.2, 0.2], bounce: 0.8, items: balls },
    ],
    wheel: buildWheel({ radius: 0.4, width: 0.26, rim: 0.66, spokes: 6, spokeHub: 0.036, spokeRim: 0.05, dishHub: 0.045, dishRim: 0.03, hubRadius: 0.07, spoke: surf(0xc3c8cd, 0.35, 0.7, 0.3), lip: S.chrome, hub: S.black }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.7,
      y1: 0.7,
      flank: (l) => {
        l.text('CARPOOL 7', 1.86, 0.075, 0.07, '#f2ead6', '900 italic');
        // A gutter ball's worth of car park on the back door.
        l.ctx.strokeStyle = 'rgba(235,235,230,0.85)';
        l.ctx.lineWidth = 2;
        for (const dy of [0, 0.018, 0.034]) {
          l.ctx.beginPath();
          l.ctx.moveTo(l.X(0.5), l.Y(-0.12 - dy));
          l.ctx.lineTo(l.X(0.92 - dy * 4), l.Y(-0.16 - dy * 1.4));
          l.ctx.stroke();
        }
      },
    },
    hinge: { hood: [0, 0.17, -1.06], trunk: [0, 0.6, 2.06], doorR: [0.92, 0, -0.88] },
    fixtureOn: { bikes: 'trunk' },
    engine: [0, 0.1, -1.6],
    exhausts: [[0.6, -0.56, 2.3]],
    suspension: { mountX: 0.56, mountY: -0.1, armX: 0.3, armY: -0.62, springRadius: 0.05 },
    chipColors: [color, 0x222428, 0xc3c8cd],
  };
}
