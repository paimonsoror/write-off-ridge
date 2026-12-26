import { curve, linear, smoothstep } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addWing, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** 70s mid-engined wedge: one rising line from the nose to the rear haunches. */
export function buildWedge(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const crease = linear([-2.1, -0.222], [-1.25, -0.1], [-0.4, -0.085], [0.6, -0.05], [1.25, -0.005], [2.02, 0.03]);
  const top = curve([-2.1, -0.185], [-1.72, -0.035], [-1.3, 0.125], [-0.9, 0.122], [-0.4, 0.112], [0.3, 0.15], [0.9, 0.225], [1.3, 0.245], [2.02, 0.215]);
  const built = buildBody(kit, {
    paint: body,
    shell: {
      zf: -2.1,
      zr: 2.02,
      hw: curve([-2.1, 0.86], [-1.25, 0.93], [-0.5, 0.9], [0.2, 0.915], [1.25, 0.978], [2.02, 0.93]),
      bowF: 0.075,
      bowR: 0.03,
      rF: 0.07,
      rR: 0.07,
      bottom: curve([-2.1, -0.315], [-1.7, -0.4], [-0.8, -0.42], [0.8, -0.42], [1.7, -0.36], [2.02, -0.24]),
      top,
      lines: [
        { id: 'sill', y: linear([-2.1, -0.303], [-1.6, -0.35], [1.6, -0.35], [2.02, -0.2]), gap: true },
        { id: 'bumper', y: linear([-2.1, -0.238], [-1.6, -0.2], [-0.8, -0.2], [0.8, -0.2], [1.6, -0.1]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? (y - c) * 0.42 : ((c - y) / 0.35) ** 1.4 * 0.06;
      },
      front: linear([-0.315, 0.09], [-0.238, 0], [-0.185, 0.01]),
      rear: linear([-0.24, 0.14], [0.05, 0.03], [0.2, 0]),
      edge: 0.02,
      gapWidth: 0.009,
      arches: [
        { z: -1.25, y: -0.28, r: 0.372 },
        { z: 1.25, y: -0.28, r: 0.385 },
      ],
    },
    cabin: {
      zw: -1.0,
      bowW: 0.24,
      zrf: -0.02,
      bowRf: 0.06,
      zrr: 0.44,
      bowRr: 0.03,
      zbl: 1.02,
      bowBl: 0.05,
      ledge: linear([-0.8, 0.075], [0.3, 0.1], [1.0, 0.2]),
      rise: 0.006,
      roofHW: linear([0, 0.5], [0.45, 0.49]),
      roofY: curve([0, 0.378], [0.25, 0.388], [0.44, 0.38]),
      roofCrown: 0.024,
      roofEdge: 0.04,
      bulge: 0.008,
      pillarA: 0.04,
      pillarC: 0.12,
      nodes: [
        { zb: -0.62, zt: 0.09 },
        { zb: 0.27, zt: 0.27 },
        { zb: 0.35, zt: 0.32 },
        { zb: 0.66, zt: 0.38 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'black', { pane: 4, part: 'fixed' }, 'paint'],
      glass: [0.03, 0.93],
      seal: 0.016,
      backlight: 'black',
    },
    skin: (c) => (c.above('sill') ? body : S.black),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -0.7, z1: 0.31 },
    bumperFEnd: -1.68,
    bumperREnd: 1.68,
    hood: { x: 0.52, z: -1.9 },
    trunk: { x: 0.62, z: 1.92 },
    hoodBump: (u, z, v) => (-0.05 * smoothstep(-1.9, -1.35, z) * smoothstep(-0.9, -1.2, z) * smoothstep(0.7, 0.5, u) + 0.022 * (1 - u * u)) * smoothstep(0, 0.12, v),
    tailBump: (u, _z, v) => -0.03 * smoothstep(0.85, 0.62, u) * smoothstep(0, 0.3, v),
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);

  kit.both(() => {
    // Chin: driving lamps and indicators under the blade nose.
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.8), y0: -0.3, y1: -0.25, off: 0.012, surf: S.satin, bevel: 0.004 });
    shell.patch(p.bumperF, { s0: fx(0.4), s1: fx(0.6), y0: -0.296, y1: -0.254, off: 0.022, base: 0.01, surf: S.headR, bevel: 0.004 });
    shell.patch(p.bumperF, { s0: fx(0.62), s1: fx(0.78), y0: -0.296, y1: -0.254, off: 0.022, base: 0.01, surf: S.amberR, bevel: 0.004 });
    // Blade splitter.
    shell.patch(p.bumperF, { s0: 0, s1: z(-1.7), y0: -0.33, y1: -0.31, off: 0.02, base: -0.08, surf: S.black, bevel: 0.006, step: 0.05 });

    // Flank intake with strakes, cut into the haunch ahead of the rear wheel.
    const lean = (t: number): number => 0.02 * t;
    shell.patch(b, { s0: z(0.42), s1: z(0.8), y0: (t) => -0.17 + lean(t), y1: (t) => 0.0 + 0.09 * t, off: 0.004, surf: S.well, bevel: 0.004 });
    for (let i = 0; i < 4; i++) {
      const s0 = 0.46 + i * 0.09;
      shell.patch(b, { s0: z(s0), s1: z(s0 + 0.03), y0: -0.165 + 0.005 * i, y1: 0.005 + 0.021 * i, off: 0.022, base: 0, surf: body, bevel: 0.005 });
    }
    // Shoulder scoop behind the glass.
    for (const [zz, w] of [[0.86, 0.2], [0.95, 0.17]] as const) {
      const y = kit.top(0.68, zz, 'body');
      b.box([0.7, y + 0.012, zz], [w, 0.035, 0.05], S.satin, { bevel: 0.01, rx: 0.25 });
    }

    // Tail: slatted black panel, wide lamps, quad pipes.
    shell.patch(b, { s0: rx(0.87), s1: shell.length, y0: -0.055, y1: 0.155, off: 0.006, surf: S.satin, bevel: 0.006 });
    for (let i = 0; i < 3; i++) {
      const y = -0.02 + i * 0.05;
      shell.patch(b, { s0: rx(0.84), s1: rx(0.36), y0: y, y1: y + 0.038, off: 0.018, base: 0.004, surf: i === 1 ? S.amberR : S.tailR, bevel: 0.005 });
    }
    shell.patch(b, { s0: rx(0.34), s1: rx(0.27), y0: -0.02, y1: 0.118, off: 0.018, base: 0.004, surf: S.reverse, bevel: 0.005 });
    for (let i = 0; i < 5; i++) shell.patch(b, { s0: rx(0.25), s1: shell.length, y0: -0.03 + i * 0.034, y1: -0.018 + i * 0.034, off: 0.02, base: 0.004, surf: S.black, bevel: 0.003 });
    shell.patch(p.bumperR, { s0: z(1.72), s1: shell.length, y0: -0.19, y1: -0.115, off: 0.03, base: -0.03, surf: S.black, bevel: 0.012, step: 0.05 });
    for (const x of [0.12, 0.38]) b.box([x, -0.31, 1.86], [0.018, 0.1, 0.3], S.black, { bevel: 0.005 });

    // Door handle recess and sill blade.
    shell.patch(p.doorR, { s0: z(0.1), s1: z(0.24), y0: -0.02, y1: 0.02, off: 0.003, surf: S.well, bevel: 0.003 });
    shell.patch(b, { s0: z(-0.86), s1: z(0.85), y0: -0.42, y1: -0.385, off: 0.03, base: -0.03, surf: S.black, bevel: 0.01 });
    shell.flare(b, shell.def.arches[0]!, 0.035, 0.01, body);
    shell.flare(b, shell.def.arches[1]!, 0.04, 0.012, body);
    shell.wells(b, 0.6, body);
    shell.undertray(b, 0.6);
    shell.backing(b, 0, z(-1.68), -0.3, -0.24, 0.06);
    shell.backing(b, z(1.68), shell.length, -0.24, -0.12, 0.06);
  });

  // Engine-cover louvres climb from the deck to the roof.
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const zz = 0.56 + t * 0.44;
    const y = 0.375 - t * 0.135;
    b.box([0, y + 0.012, zz], [0.78 - t * 0.02, 0.016, 0.085], body, { bevel: 0.006, rx: 0.02 });
  }
  for (let i = 0; i < 5; i++) {
    const zz = 1.2 + i * 0.11;
    p.trunk.box([0, kit.top(0, zz, 'trunk') + 0.012, zz], [0.82, 0.018, 0.075], S.satin, { bevel: 0.006, rx: 0.18 });
  }

  addMirror(kit, [0.93, 0.2, -0.47], [0.14, 0.08, 0.09], body, [0.82, 0.14, -0.5]);
  addWing(p.spoiler, { z: 1.92, y: 0.405, half: 0.86, chord: 0.34, thick: 0.04, pitch: -0.13, surf: S.black, sweep: 0.03 });
  p.spoiler.mirrored(() => {
    const sp = p.spoiler;
    sp.box([0.87, 0.4, 1.93], [0.022, 0.09, 0.36], S.black, { bevel: 0.006 });
    const post = (za: number, zb: number): readonly [V3, V3, V3, V3] => [[0.55, 0.2, za], [0.55, 0.2, za + 0.15], [0.55, 0.4, zb + 0.13], [0.55, 0.4, zb]];
    const [q0, q1, q2, q3] = post(1.7, 1.84);
    for (const x of [-0.012, 0.012]) {
      const sh = (q: V3): V3 => [q[0] + x, q[1], q[2]];
      sp.quad(sh(q0), sh(q1), sh(q2), sh(q3), S.black, { dir: [x, 0, 0] });
    }
    const ext = (q: V3, r: V3): void => sp.quad([q[0] - 0.012, q[1], q[2]], [q[0] + 0.012, q[1], q[2]], [r[0] + 0.012, r[1], r[2]], [r[0] - 0.012, r[1], r[2]], S.black, { out: [0.55, 0.3, 1.86] });
    ext(q0, q3);
    ext(q1, q2);
  });
  addPlate(b, [0, -0.1, 2.0], true, 0.12, 0.36);
  for (const x of [-0.2, -0.1, 0.1, 0.2]) addExhaust(b, [x, -0.225, 1.99], 0.038);
  addWipers(kit, screen, [-0.12], 0.32, 0.26);
  buildInterior(kit, { floor: -0.36, waist: 0.04, z0: -0.8, z1: 0.5, hw: 0.74, seatZ: 0.02, seatX: 0.34, seatH: 0.44, dashZ: -0.62, trim: surf(0x8b6a44, 0.75) });
  buildBay(kit, { z0: -1.72, z1: -1.02, hw: 0.46, floor: -0.3, top: -0.06, engine: false, accent: 0 });
  buildBay(kit, { z0: 1.06, z1: 1.9, hw: 0.58, floor: -0.2, top: 0.14, engine: true, accent: 0xc9a227 });

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.33, width: 0.3, rim: 0.66, spokes: 5, spokeHub: 0.06, spokeRim: 0.075, dishHub: 0.075, dishRim: 0.05, hubRadius: 0.085, spoke: surf(0xe3e4e2, 0.34, 0.6, 0.3), lip: S.chrome, hub: S.darkSteel }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -0.44,
      y1: 0.44,
      top: (l) => {
        // Pop-up lamp lids: shut-lines only, the lamps stay down.
        l.ctx.strokeStyle = 'rgba(12,12,12,0.92)';
        l.ctx.lineWidth = 3;
        for (const s of [-1, 1]) {
          l.ctx.beginPath();
          const pts: [number, number][] = [[-1.72, 0.555], [-1.5, 0.56], [-1.49, 0.75], [-1.67, 0.74]];
          pts.forEach(([zz, x], i) => (i ? l.ctx.lineTo(l.X(zz), l.Y(x * s)) : l.ctx.moveTo(l.X(zz), l.Y(x * s))));
          l.ctx.closePath();
          l.ctx.stroke();
        }
      },
    },
    hinge: { hood: [0, 0.12, -1.0], trunk: [0, 0.21, 1.02], doorR: [0.88, 0, -0.7] },
    engine: [0, 0.18, 1.45],
    exhausts: [[-0.15, -0.225, 2.02], [0.15, -0.225, 2.02]],
    suspension: { mountX: 0.55, mountY: 0.0, armX: 0.3, armY: -0.3, springRadius: 0.05 },
    chipColors: [color, 0x17181a, 0x9a9da0],
  };
}
