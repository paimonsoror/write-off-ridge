import { curve, linear, smoothstep } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addWing, buildBay, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** Modern mid-engined hypercar: teardrop canopy slung between tall fenders, big side intakes. */
export function buildHyper(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const crease = curve([-2.24, -0.2], [-1.35, 0.0], [-0.6, -0.08], [0.1, -0.09], [0.8, 0.02], [1.35, 0.08], [2.22, 0.07]);
  const scoopEnd = 0.66;
  const built = buildBody(kit, {
    paint: body,
    shell: {
      zf: -2.24,
      zr: 2.2,
      hw: curve([-2.24, 0.78], [-1.35, 0.965], [-0.55, 0.91], [0.1, 0.915], [0.7, 0.965], [1.35, 0.992], [2.2, 0.9]),
      bowF: 0.34,
      bowR: 0.1,
      rF: 0.2,
      rR: 0.15,
      bottom: curve([-2.24, -0.4], [-1.8, -0.425], [-0.8, -0.445], [0.8, -0.445], [1.8, -0.39], [2.2, -0.28]),
      top: curve([-2.24, -0.165], [-1.85, 0.0], [-1.35, 0.158], [-0.95, 0.125], [-0.45, 0.07], [0.15, 0.1], [0.75, 0.185], [1.35, 0.245], [1.8, 0.232], [2.2, 0.185]),
      lines: [
        { id: 'sill', y: linear([-2.24, -0.35], [-1.6, -0.36], [1.6, -0.34], [2.2, -0.23]), gap: true },
        { id: 'bumper', y: linear([-2.24, -0.235], [-1.6, -0.13], [-0.9, -0.24], [0.8, -0.24], [1.6, -0.08], [2.2, -0.08]), gap: true },
        { id: 'crease', y: crease, crisp: true },
      ],
      side: (y, z) => {
        const c = crease(z);
        const base = y > c ? (y - c) * 0.45 : ((c - y) / 0.4) ** 1.5 * 0.07;
        // Door skin sinks toward a vertical-edged intake ahead of the rear wheel.
        const into = smoothstep(-0.35, scoopEnd - 0.03, z) * (z < scoopEnd ? 1 : 0);
        const band = smoothstep(-0.36, -0.27, y) * smoothstep(0.12, 0.03, y - c + 0.06);
        return base + 0.14 * into * into * band;
      },
      front: linear([-0.4, 0.03], [-0.235, 0], [-0.165, 0.06]),
      rear: linear([-0.28, 0.17], [-0.08, 0.03], [0.1, 0], [0.18, 0.01]),
      edge: 0.028,
      gapWidth: 0.008,
      arches: [
        { z: -1.35, y: -0.28, r: 0.385 },
        { z: 1.35, y: -0.28, r: 0.39 },
      ],
    },
    cabin: {
      zw: -1.12,
      bowW: 0.36,
      zrf: -0.08,
      bowRf: 0.12,
      zrr: 0.4,
      bowRr: 0.08,
      zbl: 1.5,
      bowBl: 0.08,
      ledge: curve([-0.75, 0.1], [0.1, 0.15], [0.8, 0.33], [1.42, 0.54]),
      rise: 0.004,
      roofHW: curve([0, 0.46], [0.2, 0.46], [0.36, 0.42]),
      roofY: curve([0, 0.4], [0.2, 0.412], [0.4, 0.4]),
      roofCrown: 0.03,
      roofEdge: 0.05,
      bulge: 0.022,
      pillarA: 0.035,
      pillarC: 0.07,
      nodes: [
        { zb: -0.62, zt: 0.1 },
        { zb: 0.22, zt: 0.21 },
        { zb: 0.3, zt: 0.23 },
        { zb: 0.86, zt: 0.29 },
      ],
      spans: ['black', { pane: 2, part: 'door' }, 'black', { pane: 4, part: 'fixed' }, 'paint'],
      glass: [0.02, 0.95],
      seal: 0.014,
      roof: S.carbon,
      pillar: S.carbon,
    },
    skin: (c) => {
      if (!c.above('sill')) return S.carbon;
      if (c.z > scoopEnd - 0.03 && c.z < scoopEnd + 0.004 && c.y > -0.36 && c.y < 0.08) return S.well;
      return body;
    },
    cuts: [{ id: 'scoop-a', z: scoopEnd - 0.012 }, { id: 'scoop-b', z: scoopEnd + 0.002 }],
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -0.72, z1: 0.26 },
    bumperFEnd: -1.79,
    bumperREnd: 1.79,
    hood: { x: 0.44, z: -1.7 },
    trunk: { x: 0.55, z: 2.0 },
    hoodBump: (u, z, v) =>
      (-0.115 * smoothstep(-2.0, -1.4, z) * smoothstep(-0.7, -1.05, z) * smoothstep(0.74, 0.48, u) + 0.05 * (1 - u * u) * smoothstep(-1.7, -1.1, z)) * smoothstep(0, 0.12, v),
    tailBump: (u, z, v) => (-0.05 * smoothstep(0.9, 0.55, u) + 0.05 * smoothstep(0.5, 0, u) * smoothstep(2.0, 1.5, z)) * smoothstep(0, 0.25, v),
    cowl: S.carbon,
  });
  const { shell } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const rx = (v: number): number => shell.sAtRearX(v);

  kit.both(() => {
    // Front intakes and splitter.
    shell.patch(p.bumperF, { s0: 0, s1: fx(0.34), y0: -0.35, y1: -0.265, off: 0.004, surf: S.well, bevel: 0.004 });
    shell.patch(p.bumperF, { s0: fx(0.42), s1: z(-1.93), y0: (t) => -0.35 + t * 0.02, y1: (t) => -0.262 + t * 0.055, off: 0.012, surf: S.well, bevel: 0.004, step: 0.04 });
    for (const y of [-0.325, -0.295]) shell.patch(p.bumperF, { s0: fx(0.42), s1: z(-1.98), y0: y, y1: y + 0.01, off: 0.02, base: 0, surf: S.carbon, bevel: 0.003, step: 0.04 });
    shell.patch(p.bumperF, { s0: 0, s1: z(-1.8), y0: -0.425, y1: -0.4, off: 0.045, base: -0.1, surf: S.carbon, bevel: 0.006, step: 0.04 });

    // Blade headlamps wrap from the nose up over the fender.
    const s0 = fx(0.46);
    const s1 = z(-1.62);
    shell.patch(b, { s0, s1, y0: (t) => -0.198 + t * 0.1, y1: (t) => -0.182 + t * 0.175, off: 0.004, surf: S.satin, bevel: 0.003, step: 0.035 });
    shell.patch(b, { s0: s0 + 0.03, s1: s1 - 0.05, y0: (t) => -0.186 + t * 0.108, y1: (t) => -0.178 + t * 0.12, off: 0.012, base: 0.002, surf: S.headR, bevel: 0.002, step: 0.035 });
    shell.patch(b, { s0: s0 + 0.17, s1: s1 - 0.05, y0: (t) => -0.142 + t * 0.085, y1: (t) => -0.13 + t * 0.105, off: 0.012, base: 0.002, surf: S.headR, bevel: 0.002, step: 0.035 });
    shell.patch(b, { s0: s1 - 0.045, s1: s1 - 0.012, y0: -0.085, y1: -0.015, off: 0.011, base: 0.002, surf: S.amberR, bevel: 0.003 });

    // Fender louvres over the front wheels.
    for (let i = 0; i < 4; i++) {
      const zz = -1.2 + i * 0.07;
      const x = 0.74;
      b.box([x, kit.top(x, zz, 'body') + 0.004, zz], [0.2, 0.01, 0.032], S.well, { bevel: 0.002, rx: 0.12, rz: -0.03 });
    }

    // Tail: single light blade, carbon panel, diffuser.
    shell.patch(b, { s0: z(1.86), s1: shell.length, y0: 0.085, y1: 0.128, off: 0.006, surf: S.satin, bevel: 0.004, step: 0.05 });
    shell.patch(b, { s0: z(1.9), s1: shell.length, y0: 0.096, y1: 0.117, off: 0.014, base: 0.004, surf: S.tailR, bevel: 0.004, step: 0.05 });
    shell.patch(b, { s0: rx(0.8), s1: shell.length, y0: -0.065, y1: 0.07, off: 0.004, surf: S.well, bevel: 0.006 });
    for (let i = 0; i < 4; i++) shell.patch(b, { s0: rx(0.78), s1: shell.length, y0: -0.05 + i * 0.03, y1: -0.04 + i * 0.03, off: 0.012, base: 0, surf: S.carbon, bevel: 0.003 });
    shell.patch(b, { s0: rx(0.72), s1: rx(0.62), y0: -0.045, y1: -0.005, off: 0.018, base: 0.004, surf: S.amberR, bevel: 0.004 });
    shell.patch(b, { s0: rx(0.6), s1: rx(0.54), y0: -0.045, y1: -0.005, off: 0.018, base: 0.004, surf: S.reverse, bevel: 0.004 });
    shell.patch(p.bumperR, { s0: rx(0.72), s1: shell.length, y0: -0.27, y1: -0.13, off: 0.006, surf: S.carbon, bevel: 0.006 });
    for (const x of [0.14, 0.34, 0.54]) p.bumperR.box([x, -0.265, 1.99], [0.014, 0.11, 0.42], S.carbon, { bevel: 0.004, rx: -0.12 });

    // Carbon skirt, handle slot, arch lips.
    shell.patch(b, { s0: z(-0.93), s1: z(0.93), y0: -0.445, y1: -0.415, off: 0.05, base: -0.04, surf: S.carbon, bevel: 0.008 });
    shell.patch(p.doorR, { s0: z(0.06), s1: z(0.18), y0: 0.0, y1: 0.018, off: 0.003, surf: S.well, bevel: 0.002 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.022, 0.006, body);
    shell.wells(b, 0.63, body);
    shell.undertray(b, 0.63, S.carbon);
    shell.backing(b, 0, z(-1.79), -0.38, -0.24, 0.08);
    shell.backing(b, z(1.79), shell.length, -0.26, -0.1, 0.08);
  });

  // Spine fin from the roof down the engine cover.
  const fin: [number, number][] = [[0.42, 0.44], [0.8, 0.4], [1.3, 0.34], [1.72, 0.3], [1.86, 0.19]];
  for (const side of [-1, 1]) {
    for (let i = 0; i + 1 < fin.length; i++) {
      const [z0, y0] = fin[i]!;
      const [z1, y1] = fin[i + 1]!;
      const x = 0.006 * side;
      b.quad([x, 0.1, z0], [x, 0.1, z1], [0, y1, z1], [0, y0, z0], S.carbon, { dir: [side, 0, 0] });
    }
  }
  addMirror(kit, [0.93, 0.19, -0.5], [0.13, 0.06, 0.1], S.carbon, [0.82, 0.1, -0.5]);
  addWing(p.spoiler, { z: 2.06, y: 0.42, half: 0.88, chord: 0.32, thick: 0.034, pitch: -0.16, surf: S.carbon, sweep: 0.05, dihedral: -0.02 });
  p.spoiler.mirrored(() => {
    const sp = p.spoiler;
    sp.box([0.885, 0.375, 2.1], [0.016, 0.14, 0.32], body, { bevel: 0.005 });
    // Swan-neck stays.
    const path: V3[] = [[0.4, 0.17, 1.8], [0.4, 0.36, 1.86], [0.4, 0.455, 1.96], [0.4, 0.43, 2.06]];
    for (let i = 0; i + 1 < path.length; i++) {
      const [a, c] = [path[i]!, path[i + 1]!];
      const w = i === 0 ? 0.07 : 0.035;
      for (const s of [-1, 1]) sp.quad([a[0] + s * 0.007, a[1], a[2] - w], [c[0] + s * 0.007, c[1], c[2] - 0.035], [c[0] + s * 0.007, c[1], c[2] + 0.035], [a[0] + s * 0.007, a[1], a[2] + w], S.carbon, { dir: [s, 0, 0] });
      sp.quad([a[0] - 0.007, a[1], a[2] - w], [a[0] + 0.007, a[1], a[2] - w], [c[0] + 0.007, c[1], c[2] - 0.035], [c[0] - 0.007, c[1], c[2] - 0.035], S.carbon, { dir: [0, 0, -1] });
      sp.quad([a[0] - 0.007, a[1], a[2] + w], [a[0] + 0.007, a[1], a[2] + w], [c[0] + 0.007, c[1], c[2] + 0.035], [c[0] - 0.007, c[1], c[2] + 0.035], S.carbon, { dir: [0, 0, 1] });
    }
  });
  addPlate(p.bumperR, [0, -0.17, 2.165], true, 0.35, 0.34);
  addExhaust(b, [-0.12, 0.0, 2.21], 0.055, 0.16, S.steel);
  addExhaust(b, [0.12, 0.0, 2.21], 0.055, 0.16, S.steel);
  buildInterior(kit, { floor: -0.37, waist: 0.02, z0: -0.78, z1: 0.42, hw: 0.72, seatZ: -0.02, seatX: 0.3, seatH: 0.46, dashZ: -0.62, trim: surf(0xd8dde2, 0.65) });
  buildBay(kit, { z0: -1.62, z1: -1.16, hw: 0.4, floor: -0.28, top: -0.08, engine: false, accent: 0 });
  buildBay(kit, { z0: 0.55, z1: 1.95, hw: 0.5, floor: -0.24, top: 0.09, engine: true, accent: 0x1f8fff });

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.35, width: 0.32, rim: 0.74, spokes: 7, spokeHub: 0.014, spokeRim: 0.016, dishHub: 0.06, dishRim: 0.018, hubRadius: 0.055, twin: true, spoke: surf(0x2a2d31, 0.32, 0.7, 0.4), lip: surf(0x2a2d31, 0.32, 0.7, 0.4), hub: surf(color, 0.3, 0.3, 0.6) }),
    strut: buildStrut(0xf2c21a),
    livery: {
      y0: -0.47,
      y1: 0.47,
      top: (l) => {
        // Thin contrast coachlines down the bonnet valley.
        for (const s of [-1, 1]) l.poly([[-2.3, 0.07 * s], [-1.0, 0.2 * s], [-1.0, 0.225 * s], [-2.3, 0.085 * s]], '#eef4fb');
      },
      flank: (l) => l.text('RS-1', 1.86, 0.02, 0.085, '#eef4fb', '900 italic'),
    },
    hinge: { hood: [0, 0.05, -1.12], trunk: [0, 0.2, 1.5], doorR: [0.88, 0, -0.72] },
    engine: [0, 0.16, 1.5],
    exhausts: [[-0.085, 0.0, 2.24], [0.085, 0.0, 2.24]],
    suspension: { mountX: 0.56, mountY: 0.02, armX: 0.3, armY: -0.3, springRadius: 0.05 },
    chipColors: [color, 0x15171a, 0xeef4fb],
  };
}
