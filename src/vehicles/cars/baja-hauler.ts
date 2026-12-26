import { curve, linear, smoothstep } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addRoundLamp, addWipers, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** Prerunner: short cab, open bed with cage and spare, arches cut high for travel. */
export function buildBaja(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const tube = surf(0x22252a, 0.42, 0.3, 0.4);
  const crease = curve([-2.3, -0.06], [-1.5, -0.03], [0, -0.05], [2.42, -0.03]);
  const built = buildBody(kit, {
    paint: body,
    shell: {
      zf: -2.28,
      zr: 2.42,
      hw: curve([-2.28, 0.8], [-1.5, 0.925], [-0.7, 0.9], [0.7, 0.9], [1.5, 0.925], [2.42, 0.87]),
      bowF: 0.1,
      bowR: 0.02,
      rF: 0.14,
      rR: 0.07,
      bottom: curve([-2.28, -0.3], [-2.0, -0.36], [-0.85, -0.47], [0.85, -0.47], [2.0, -0.34], [2.42, -0.26]),
      top: curve([-2.28, 0.07], [-1.5, 0.135], [-0.8, 0.145], [0.6, 0.145], [1.5, 0.15], [2.42, 0.14]),
      lines: [
        { id: 'sill', y: linear([-2.0, -0.31], [-0.8, -0.38], [0.8, -0.38], [2.0, -0.31], [2.42, -0.24]), gap: true },
        { id: 'bumper', y: linear([-2.0, -0.165], [-0.8, -0.22], [0.8, -0.22], [2.0, -0.17]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        return y > c ? (y - c) * 0.26 : ((c - y) / 0.4) ** 1.6 * 0.05;
      },
      front: linear([-0.36, 0.1], [-0.16, 0.02], [-0.05, 0], [0.07, 0.03]),
      rear: linear([-0.3, 0.03], [0.14, 0]),
      edge: 0.035,
      gapWidth: 0.011,
      arches: [
        { z: -1.525, y: -0.64, r: 0.575 },
        { z: 1.525, y: -0.64, r: 0.575 },
      ],
    },
    cabin: {
      zw: -0.86,
      bowW: 0.1,
      zrf: -0.32,
      bowRf: 0.04,
      zrr: 0.5,
      bowRr: 0.02,
      zbl: 0.64,
      bowBl: 0.02,
      ledge: linear([-0.8, 0.06], [0.6, 0.06]),
      rise: 0.006,
      roofHW: linear([-0.3, 0.665], [0.5, 0.665]),
      roofY: curve([-0.3, 0.555], [0.1, 0.572], [0.5, 0.56]),
      roofCrown: 0.028,
      roofEdge: 0.055,
      bulge: 0.012,
      pillarA: 0.05,
      pillarC: 0.12,
      nodes: [
        { zb: -0.64, zt: -0.2 },
        { zb: 0.36, zt: 0.32 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'paint'],
      glass: [0.03, 0.92],
      seal: 0.02,
    },
    skin: (c) => (c.above('sill') ? body : S.black),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -0.72, z1: 0.4 },
    bumperFEnd: -2.1,
    bumperREnd: 2.13,
    hood: { x: 0.6, z: -2.06 },
    trunk: null,
    tailgateX: 0.7,
    openTail: true,
    hoodBump: (u, _z, v) => (0.045 * (1 - u * u) + 0.035 * smoothstep(0.55, 0.4, u)) * smoothstep(0, 0.25, v),
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);
  const up = { dir: [0, 1, 0] as V3 };

  const bedX = 0.77;
  const bedY = -0.2;
  const bedZ0 = 0.66;
  const bedZ1 = 2.36;
  kit.both(() => {
    // Nose: black grille panel with stacked slats and square-ish lamps.
    shell.patch(b, { s0: 0, s1: fx(0.73), y0: -0.142, y1: 0.028, off: 0.006, surf: S.satin, bevel: 0.006 });
    for (let i = 0; i < 4; i++) shell.patch(b, { s0: 0, s1: fx(0.42), y0: -0.125 + i * 0.037, y1: -0.107 + i * 0.037, off: 0.024, base: 0.004, surf: S.black, bevel: 0.005 });
    shell.patch(b, { s0: fx(0.47), s1: fx(0.7), y0: -0.125, y1: 0.012, off: 0.02, base: 0.004, surf: S.chrome, bevel: 0.008 });
    shell.patch(b, { s0: fx(0.485), s1: fx(0.685), y0: -0.112, y1: -0.001, off: 0.026, base: 0.016, surf: S.headR, bevel: 0.01 });
    shell.patch(b, { s0: fx(0.75), s1: z(-2.12), y0: -0.12, y1: 0.0, off: 0.012, surf: S.amberR, bevel: 0.006, step: 0.03 });

    // Bull bar and skid plate.
    const f = p.bumperF;
    const bar: V3[] = [[0, -0.16, -2.44], [0.5, -0.16, -2.42], [0.72, -0.17, -2.3], [0.78, -0.19, -2.12]];
    f.tube(bar, 0.038, tube, 8);
    f.tube([[0, -0.36, -2.36], [0.42, -0.36, -2.34], [0.6, -0.34, -2.22]], 0.034, tube, 8);
    f.tube([[0.32, -0.36, -2.35], [0.34, -0.15, -2.43], [0.33, 0.05, -2.41], [0.28, 0.09, -2.38], [0, 0.09, -2.39]], 0.03, tube, 7);
    f.tube([[0.5, -0.16, -2.42], [0.56, -0.02, -2.38], [0.62, -0.12, -2.35]], 0.024, tube, 6);
    f.quad([0, -0.38, -2.34], [0.36, -0.38, -2.32], [0.34, -0.6, -1.95], [0, -0.6, -1.95], S.steel, { dir: [0, -0.4, -1] });
    f.quad([0, -0.375, -2.33], [0.36, -0.375, -2.31], [0.34, -0.595, -1.94], [0, -0.595, -1.94], S.under, { dir: [0, 0.4, 1] });
    addRoundLamp(f, [0.17, -0.02, -2.46], 0.07, S.auxR, false, S.black);

    // Tail: tall lamps, tube bumper.
    shell.patch(b, { s0: rx(0.85), s1: rx(0.735), y0: -0.13, y1: 0.1, off: 0.016, surf: S.tailR, bevel: 0.01, rows: 2 });
    shell.patch(b, { s0: rx(0.84), s1: rx(0.745), y0: -0.155, y1: -0.135, off: 0.014, surf: S.reverse, bevel: 0.004 });
    p.bumperR.tube([[0, -0.27, 2.5], [0.62, -0.27, 2.48], [0.78, -0.27, 2.36], [0.8, -0.27, 2.16]], 0.036, tube, 8);
    p.bumperR.tube([[0.4, -0.27, 2.49], [0.36, -0.42, 2.2]], 0.026, tube, 6);
    shell.patch(p.trunk, { s0: rx(0.12), s1: shell.length, y0: 0.045, y1: 0.09, off: 0.012, surf: S.black, bevel: 0.006 });

    // Wide bolt-on flares.
    for (const a of shell.def.arches) shell.flare(b, a, 0.085, 0.075, S.black, 0.7);
    shell.wells(b, 0.55, S.black);
    shell.undertray(b, 0.55);
    shell.backing(b, 0, z(-2.13), -0.32, -0.17, 0.06);
    shell.backing(b, z(2.13), shell.length, -0.28, -0.17, 0.06);
    // Rock slider and door hardware.
    b.tube([[0.8, -0.5, -0.9], [0.93, -0.52, -0.78], [0.93, -0.52, 0.78], [0.8, -0.5, 0.9]], 0.032, tube, 7);
    shell.patch(p.doorR, { s0: z(0.18), s1: z(0.33), y0: 0.03, y1: 0.065, off: 0.022, surf: S.black, bevel: 0.007 });

    // Frame rails and diff show under the body.
    b.box([0.36, -0.55, 0], [0.09, 0.13, 4.2], S.under, { bevel: 0.012 });

    // Bed: rails, liner, floor and wheel boxes.
    const zs = shell.columns.filter((c) => c.z >= bedZ0 - 0.04 && c.x > 0.5).map((c) => c.s);
    const rail = [...new Set(zs)].map((s) => {
      const o = shell.topPoint(s);
      const zz = Math.min(o[2], bedZ1);
      return [o, [Math.min(bedX, o[0]), o[1], zz] as V3, [Math.min(bedX, o[0]), bedY, zz] as V3];
    });
    for (let i = 0; i + 1 < rail.length; i++) {
      const [q, r] = [rail[i]!, rail[i + 1]!];
      b.quad(q[0]!, q[1]!, r[1]!, r[0]!, S.black, up);
      b.quad(q[1]!, q[2]!, r[2]!, r[1]!, S.under, { dir: [-1, 0, 0] });
    }
    // Rail across the tailgate and its inner face.
    const gate = [...new Set(shell.columns.filter((c) => c.z > bedZ1 && c.x <= bedX + 0.02).map((c) => c.s))].map((s) => shell.topPoint(s));
    for (let i = 0; i + 1 < gate.length; i++) {
      const [q, r] = [gate[i]!, gate[i + 1]!];
      const inner = (v: V3): V3 => [Math.min(v[0], bedX), v[1], bedZ1];
      p.trunk.quad(q, r, inner(r), inner(q), S.black, up);
      p.trunk.quad(inner(q), inner(r), [inner(r)[0], bedY, bedZ1], [inner(q)[0], bedY, bedZ1], S.under, { dir: [0, 0, -1] });
    }
    b.quad([0, bedY, bedZ0], [bedX, bedY, bedZ0], [bedX, bedY, bedZ1], [0, bedY, bedZ1], S.under, up);
    b.quad([0, bedY, bedZ0 - 0.01], [0.82, bedY, bedZ0 - 0.01], [0.82, 0.16, bedZ0 - 0.01], [0, 0.16, bedZ0 - 0.01], S.under, { dir: [0, 0, 1] });
    b.box([0.67, -0.06, 1.525], [0.26, 0.22, 1.24], S.under, { bevel: 0.04 });

    // Cage: hoop behind the cab, stays to the bed corners, cross brace.
    b.casts = true;
    const r = 0.028;
    b.tube([[0.68, bedY, 0.82], [0.68, 0.38, 0.8], [0.6, 0.6, 0.79], [0, 0.63, 0.79]], r, tube, 7);
    b.tube([[0.64, 0.5, 0.8], [0.7, 0.14, 2.2]], r, tube, 7);
    b.tube([[0.66, 0.36, 1.32], [0, 0.36, 1.32]], r * 0.8, tube, 6);
    // Whole row of roof lamps on a bar.
    b.tube([[0, 0.645, -0.2], [0.58, 0.635, -0.2], [0.62, 0.57, -0.12]], 0.018, tube, 6);
    for (const x of [0.13, 0.39]) addRoundLamp(b, [x, 0.665, -0.245], 0.068, S.auxR, false, S.black);
    b.casts = false;
    b.box([0.92, -0.44, 2.13], [0.2, 0.26, 0.015], S.rubber, { bevel: 0.003 });
    b.box([0.92, -0.5, -0.94], [0.2, 0.2, 0.015], S.rubber, { bevel: 0.003 });
  });
  b.tube([[-0.66, 0.38, 0.8], [0.66, bedY + 0.05, 0.84]], 0.02, tube, 6);

  // Spare wheel strapped down at an angle.
  b.within(place([0, 0.12, 1.72], 0.42), () => {
    b.within(place([0, 0, 0], Math.PI / 2), () => {
      const R = 0.46;
      b.lathe([[-0.16, 0.26], [-0.17, 0.36], [-0.15, R - 0.03], [-0.12, R], [0.12, R], [0.15, R - 0.03], [0.17, 0.36], [0.16, 0.26]], 24, (i) => (i === 3 ? S.tyre : S.tyreWall));
      b.lathe([[-0.16, 0.262], [-0.08, 0.24], [-0.06, 0.14], [-0.1, 0.1], [-0.1, 0]].reverse() as [number, number][], 24, surf(0xd9dcdf, 0.35, 0.7));
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        b.box([Math.cos(a) * (R - 0.004), Math.sin(a) * (R - 0.004), 0], [0.03, 0.075, 0.2], S.tyre, { bevel: 0.006, rz: a });
      }
    });
  });
  b.tube([[-0.5, -0.02, 1.5], [0, 0.36, 1.66], [0.5, -0.02, 1.5]], 0.014, surf(0xe8c21d, 0.7), 4);
  b.box([-0.5, -0.06, 1.0], [0.3, 0.26, 0.22], surf(0xc62a20, 0.55, 0, 0.3), { bevel: 0.03 });
  b.box([0.48, -0.07, 1.02], [0.34, 0.24, 0.24], S.steel, { bevel: 0.02 });

  addMirror(kit, [0.97, 0.27, -0.56], [0.13, 0.17, 0.07], S.black, [0.84, 0.18, -0.6]);
  addPlate(p.trunk, [0, -0.06, 2.43], true, 0, 0.4);
  addExhaust(b, [0.6, -0.36, 2.12], 0.05);
  addWipers(kit, screen, [-0.45, 0.06], 0.22, 0.22);
  buildInterior(kit, { floor: -0.4, waist: 0.1, z0: -0.82, z1: 0.58, hw: 0.8, seatZ: 0.02, seatX: 0.38, seatH: 0.6, dashZ: -0.56, trim: surf(0x33363c, 0.8) });
  buildBay(kit, { z0: -2.06, z1: -0.92, hw: 0.56, floor: -0.32, top: 0.05, engine: true, accent: 0xf2a01e });
  // Skid along the belly.
  b.quad([-0.34, -0.6, -1.95], [0.34, -0.6, -1.95], [0.34, -0.6, -0.9], [-0.34, -0.6, -0.9], S.steel, { dir: [0, -1, 0] });

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.47, width: 0.34, rim: 0.56, spokes: 8, spokeHub: 0.028, spokeRim: 0.04, dishHub: 0.07, dishRim: 0.05, hubRadius: 0.08, knobs: true, bolts: true, segments: 26, spoke: surf(0x2c2f34, 0.4, 0.6, 0.2), lip: surf(0xc3c7cb, 0.3, 0.85), hub: surf(0xc62a20, 0.4, 0.2, 0.4) }),
    strut: buildStrut(0xffcf24),
    livery: {
      y0: -0.72,
      y1: 0.72,
      flank: (l) => {
        l.poly([[-0.62, -0.5], [-0.2, -0.5], [0.34, 0.112], [-0.08, 0.112]], '#1b1d21');
        l.poly([[-0.14, -0.5], [0.0, -0.5], [0.54, 0.112], [0.4, 0.112]], '#ffffff');
        l.poly([[0.06, -0.5], [0.12, -0.5], [0.66, 0.112], [0.6, 0.112]], '#1b1d21');
        l.poly([[0.76, 0.1], [2.5, 0.1], [2.5, 0.02], [0.7, 0.02]], '#1b1d21');
        l.text('27', -0.08, -0.13, 0.3, '#ffffff', '900 italic');
        l.text('DUNE', 1.92, 0.06, 0.062, '#ffffff', '900 italic');
      },
      top: (l) => {
        l.poly([[-2.4, 0.0], [-0.8, 0.0], [-0.8, 0.5], [-1.4, 0.5]], '#1b1d21');
        l.poly([[-2.4, 0.0], [-0.8, 0.0], [-0.8, -0.5], [-1.4, -0.5]], '#1b1d21');
        l.poly([[-0.32, 0.3], [0.5, 0.3], [0.5, -0.3], [-0.32, -0.3]], '#ffffff');
        l.text('27', 0.09, 0, 0.46, '#1b1d21', '900 italic');
      },
    },
    hinge: { hood: [0, 0.16, -0.86], trunk: [0, -0.17, 2.42], doorR: [0.88, 0, -0.72] },
    engine: [0, 0.14, -1.5],
    exhausts: [[0.6, -0.36, 2.14]],
    suspension: { mountX: 0.52, mountY: -0.02, armX: 0.3, armY: -0.54, springRadius: 0.07 },
    chipColors: [color, 0x1b1d21, 0xffffff],
  };
}
