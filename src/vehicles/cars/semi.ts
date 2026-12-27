import { beam, duck } from '../mesh/clutter.ts';
import { curve, lerp, linear, steps } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addMirror, addPlate, addWipers, buildBody, buildInterior, CarKit } from '../mesh/kit.ts';
import { place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

/** Second drive axle and twin tyres, measured from the wheel that physics has. */
const BOGIE = 0.55;
const TWIN = 0.35;

/** Long-nose highway tractor: the whole bonnet, wings and lamps included, is one piece that can leave. */
export function buildSemi(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const cream = paint(0xf3e7c9);
  const amber = surf(0xffa51f, 0.3, 0, 0.6);
  const built = buildBody(kit, {
    paint: body,
    step: 0.12,
    shell: {
      zf: -1.5,
      zr: 0.12,
      hw: linear([-1.5, 0.98], [-1.2, 1.01], [0.12, 1.01]),
      bowF: 0.02,
      bowR: 0.01,
      rF: 0.07,
      rR: 0.06,
      bottom: () => -0.92,
      top: () => 0.24,
      lines: [
        { id: 'sill', y: () => -0.86, gap: true },
        { id: 'band', y: () => -0.3, crisp: true },
        { id: 'crease', y: () => 0.02, crisp: true },
      ],
      side: (y) => (y < -0.3 ? 0.012 : 0),
      front: () => 0,
      rear: () => 0,
      edge: 0.03,
      gapWidth: 0.014,
      rowStep: 0.14,
      arches: [],
    },
    cabin: {
      zw: -1.42,
      bowW: 0.09,
      zrf: -1.25,
      bowRf: 0.05,
      zrr: 0.05,
      bowRr: 0.005,
      zbl: 0.06,
      bowBl: 0.005,
      ledge: () => 0.02,
      rise: 0.004,
      // The sleeper stands up behind the cab.
      roofHW: curve([-1.2, 0.86], [-0.5, 0.9], [-0.22, 0.95], [0.1, 0.95]),
      roofY: curve([-1.25, 0.95], [-0.9, 0.99], [-0.44, 1.0], [-0.2, 1.24], [0.1, 1.27]),
      roofCrown: 0.03,
      roofEdge: 0.07,
      bulge: 0.008,
      pillarA: 0.07,
      pillarC: 0.2,
      nodes: [
        { zb: -1.2, zt: -1.1 },
        { zb: -0.52, zt: -0.52 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'paint'],
      glass: [0.1, 0.86],
      seal: 0.022,
      backlight: 'paint',
    },
    skin: (c) => (!c.above('sill') ? S.black : c.above('band') && !c.above('crease') ? cream : body),
    sillLine: 'sill',
    bumperLineF: 'sill',
    bumperLineR: 'sill',
    door: { z0: -1.28, z1: -0.46 },
    // The body has no bumpers of its own; both hang on the chassis.
    bumperFEnd: -1.5,
    bumperREnd: 0.12,
    seams: [-0.34],
    hood: null,
    trunk: null,
    hoodBump: () => 0,
    tailBump: () => 0,
  });
  const { screen } = built;
  const p = kit.parts;
  const b = p.body;

  // ---------------------------------------------------------------- bonnet
  const { hood } = p;
  const z0 = -2.98;
  const z1 = -1.505;
  const hoodW = linear([z0, 0.5], [z1, 0.82]);
  const hoodY = linear([z0, 0.0], [z1, 0.16]);
  const wheel: V3 = [0, -1.3, -2.1];
  kit.both(() => {
    hood.casts = true;
    hood.lining = S.under;
    const rings = [z0, ...steps(z0, z1, 0.125).slice(1, -1), z1].map((z) => {
      const [w, y] = [hoodW(z), hoodY(z)];
      return ([[0, 0.035], [0.13, 0.034], [0.15, 0.018], [0.55 * w, 0.014], [0.84 * w, 0], [0.95 * w, -0.04], [w, -0.12], [w, -0.2], [w, -0.26], [w, -0.45], [w * 1.01, -0.68]] as const).map(([x, dy]): V3 => [x, y + dy, z]);
    });
    hood.grid(rings, (i, j) => (j < 1 ? cream : j === 7 ? S.chrome : j === 9 && i % 2 === 1 && i > 4 && i < 9 ? S.well : body), { out: [0, -0.4, -2.2] });
    // Nose: chrome surround, upright bars, and the lamps out on the wings.
    hood.lining = null;
    hood.casts = false;
    const face = z0 - 0.045;
    hood.box([0.265, 0.0, z0 - 0.02], [0.53, 0.07, 0.09], S.chrome, { bevel: 0.025 });
    hood.box([0.5, -0.46, z0 - 0.02], [0.075, 0.96, 0.09], S.chrome, { bevel: 0.025 });
    hood.quad([0, -0.96, z0 - 0.005], [0.48, -0.96, z0 - 0.005], [0.48, 0, z0 - 0.005], [0, 0, z0 - 0.005], S.well, { dir: [0, 0, -1] });
    for (const x of [0.042, 0.125, 0.208, 0.291, 0.374]) hood.box([x, -0.47, face + 0.02], [0.034, 0.92, 0.03], S.chrome, { bevel: 0.01 });
    hood.casts = true;
    // Wings: one sweep over the wheel, from the bumper to the step.
    const lip = (t: number, r: number, x: number): V3 => {
      const [y, z] = [wheel[1] + r * Math.sin(t), wheel[2] - r * Math.cos(t)];
      return [x, Math.max(y, -1.24), Math.max(z, -2.93)];
    };
    const inner = (z: number): number => hoodW(Math.min(z1, Math.max(z0, z))) * 0.98;
    const wing = steps(-0.12, Math.PI + 0.08, 0.21).map((t) => {
      const zi = wheel[2] - 0.8 * Math.cos(t);
      return [lip(t, 0.86, inner(zi)), lip(t, 0.85, 0.94), lip(t, 0.82, 1.03), lip(t, 0.76, 1.09), lip(t, 0.68, 1.1), lip(t, 0.62, 1.09), lip(t, 0.62, 0.56)];
    });
    hood.grid(wing, (_i, j) => (j === 4 ? S.chrome : j >= 5 ? S.well : body), { out: [0.82, -1.3, -2.1] });
    // Under-lining of the wing faces the wheel.
    hood.grid(wing.map((r) => [r[5]!, r[6]!]), S.well, { in: [0.8, -1.3, -2.1] });
    hood.fan(wing[0]!.slice(0, 6), body, { dir: [0, -0.4, -1] });
    hood.casts = false;
    hood.box([0.79, -0.62, -2.93], [0.44, 0.27, 0.2], S.chrome, { bevel: 0.05 });
    hood.box([0.9, -0.62, -3.032], [0.17, 0.17, 0.02], S.headR, { bevel: 0.007 });
    hood.box([0.69, -0.62, -3.032], [0.17, 0.17, 0.02], S.headR, { bevel: 0.007 });
    hood.box([1.03, -0.62, -2.9], [0.03, 0.16, 0.12], S.amberR, { bevel: 0.008 });
    // Air cleaner cans hang on the cowl.
    hood.within(place([0.98, -0.26, -1.68], Math.PI / 2), () => {
      hood.lathe([[-0.36, 0], [-0.34, 0.1], [-0.3, 0.125], [0.2, 0.125], [0.22, 0.1], [0.32, 0.075], [0.33, 0]], 20, (i) => (i === 2 ? S.chrome : S.steel));
    });
  });
  hood.within(place([0, 0.03, -2.84]), () => duck(hood, 0.15));

  // ---------------------------------------------------------------- bumper
  kit.both(() => {
    p.bumperF.box([0.4, -1.2, -3.03], [0.8, 0.42, 0.12], S.chrome, { bevel: 0.035 });
    p.bumperF.box([0.95, -1.2, -2.985], [0.36, 0.42, 0.11], S.chrome, { bevel: 0.035, ry: -0.27 });
    for (const x of [0.36, 0.55]) p.bumperF.box([x, -1.2, -3.095], [0.13, 0.1, 0.014], S.auxR, { bevel: 0.005 });
    p.bumperF.box([0.16, -1.31, -3.092], [0.12, 0.05, 0.012], S.well);
    for (const x of [0.12, 0.3, 0.48, 0.66]) p.bumperF.box([x, -1.02, -3.09], [0.05, 0.028, 0.014], amber, { bevel: 0.004 });
  });
  addPlate(p.bumperF, [0, -1.2, -3.1], false, 0, 0.36);

  // ---------------------------------------------------------------- chassis
  b.casts = true;
  kit.both(() => {
    b.box([0.4, -0.82, 0.05], [0.1, 0.24, 5.9], S.under, { bevel: 0.015 });
    b.casts = false;
    // Engine bay between the rails.
    b.box([0.25, -0.52, -2.2], [0.5, 0.5, 1.0], surf(0xb23a2a, 0.5, 0.2, 0.3), { bevel: 0.05 });
    b.box([0.19, -0.23, -2.2], [0.3, 0.12, 0.92], S.steel, { bevel: 0.03 });
    b.tube([[0.5, -0.4, -2.6], [0.62, -0.38, -2.2], [0.5, -0.4, -1.8]], 0.055, S.chrome, 7);
    b.box([0.22, -0.45, -2.86], [0.44, 0.8, 0.07], S.darkSteel, { bevel: 0.01 });
    b.quad([0, -0.92, -1.52], [0.82, -0.92, -1.52], [0.82, 0.12, -1.52], [0, 0.12, -1.52], S.under, { dir: [0, 0, -1] });
    // Batteries and air tanks behind the cab, then the bogie.
    b.box([0.72, -0.98, 0.55], [0.5, 0.42, 0.62], surf(0x2b2d31, 0.5, 0.4), { bevel: 0.03 });
    b.box([0.72, -0.76, 0.55], [0.52, 0.03, 0.64], S.steel, { bevel: 0.008 });
    for (const z of [2.1 - BOGIE, 2.1 + BOGIE]) b.tube([[0, -1.3, z], [0.6, -1.3, z]], 0.09, S.darkSteel, 7);
    b.box([0.42, -1.12, 2.1], [0.09, 0.16, 1.3], S.darkSteel, { bevel: 0.03 });
    b.tube([[0.4, -1.02, -2.94], [0.4, -1.15, -2.94]], 0.05, S.under, 5);
  });
  b.box([0, -0.695, 0.72], [0.9, 0.02, 0.86], S.steel, { bevel: 0.005 });
  for (const z of [1.15, 2.95]) b.box([0, -0.82, z], [0.8, 0.18, 0.08], S.under);
  // Fifth wheel, tipped back as they rest.
  b.box([0, -0.66, 1.75], [0.62, 0.09, 0.34], S.darkSteel, { bevel: 0.02 });
  b.within(place([0, -0.612, 1.75], 0.04), () => {
    b.within(place([0, 0, 0], -Math.PI / 2), () => b.lathe([[-0.02, 0.46], [0.012, 0.46], [0.012, 0.09]], 18, S.darkSteel));
    b.box([0, 0.012, 0.32], [0.13, 0.012, 0.34], S.well);
  });
  for (const [x, c] of [[-0.12, 0xd8281f], [0, 0x2458c8], [0.12, 0x1a1b1d]] as const) {
    b.tube([[x, -0.1, 0.13], [x, -0.52, 0.42], [x * 1.4, -0.5, 0.75], [x, -0.62, 1.05]], 0.016, surf(c, 0.6), 5);
  }
  b.casts = false;

  // ---------------------------------------------------------------- cab trim
  kit.both(() => {
    b.box([0.99, -0.98, -0.9], [0.24, 0.05, 0.62], S.chrome, { bevel: 0.012 });
    p.doorR.box([1.018, -0.08, -0.56], [0.02, 0.045, 0.14], S.chrome, { bevel: 0.007 });
    b.tube([[1.03, -0.7, -0.39], [1.07, -0.6, -0.39], [1.07, 0.5, -0.39], [1.03, 0.6, -0.39]], 0.017, S.chrome, 6);
    // Sleeper: a curtained porthole and a locker.
    b.box([0.985, 0.62, -0.12], [0.03, 0.34, 0.26], S.black, { bevel: 0.012, rz: 0.06 });
    b.box([1.0, 0.62, -0.12], [0.012, 0.28, 0.2], surf(0xd9c8a0, 0.8), { bevel: 0.004, rz: 0.06 });
    b.box([1.012, -0.58, -0.11], [0.012, 0.34, 0.32], cream, { bevel: 0.004 });
    for (const x of [0, 0.24, 0.48]) b.box([x, 1.03, -1.12], [x === 0 ? 0.06 : 0.12, 0.05, 0.1], amber, { bevel: 0.018 });
  });
  addMirror(kit, [1.24, 0.52, -1.36], [0.17, 0.5, 0.08], S.chrome, [1.0, 0.3, -1.34]);
  kit.both(() => p.mirrorR.tube([[0.98, 0.86, -1.26], [1.14, 0.8, -1.34], [1.24, 0.74, -1.36]], 0.014, S.chrome, 5));
  addWipers(kit, screen, [-0.5, 0.08], 0.3, 0.3);

  // ---------------------------------------------------------------- tail
  kit.both(() => {
    const r = p.bumperR;
    r.box([0.5, -0.78, 3.03], [1.0, 0.13, 0.09], S.chrome, { bevel: 0.02 });
    r.box([0.62, -0.78, 3.082], [0.3, 0.08, 0.02], S.tailR, { bevel: 0.008 });
    r.box([0.86, -0.78, 3.082], [0.12, 0.08, 0.02], S.amberR, { bevel: 0.008 });
    r.box([0.4, -0.78, 3.082], [0.1, 0.08, 0.02], S.reverse, { bevel: 0.008 });
    r.box([0.79, -1.19, 3.05], [0.6, 0.68, 0.016], S.rubber, { bevel: 0.004 });
    r.box([0.79, -1.42, 3.06], [0.56, 0.12, 0.012], S.chrome, { bevel: 0.004 });
  });

  // ---------------------------------------------------------------- what falls off
  kit.fixturePair('stack', (f) => {
    const [x, z] = [1.045, 0.165];
    f.within(place([x, 0, z], -Math.PI / 2), () => {
      f.lathe([[-1.0, 0], [-0.98, 0.055], [-0.36, 0.055], [-0.34, 0.09], [0.86, 0.09], [0.88, 0.056], [1.42, 0.056]], 18, (i) => (i === 3 || i === 2 || i === 4 ? S.steel : S.chrome));
    });
    f.tube([[x, 1.4, z], [x, 1.54, z + 0.01], [x + 0.03, 1.64, z + 0.07]], 0.056, S.chrome, 10);
    f.tube([[x, 1.6, z + 0.03], [x + 0.032, 1.645, z + 0.074]], 0.046, S.well, 8);
    for (const y of [-0.1, 0.62]) f.box([x - 0.045, y, z], [0.13, 0.05, 0.05], S.steel);
  });
  kit.fixturePair('tank', (f) => {
    f.within(place([0.79, -1.22, -0.68]), () => {
      f.lathe([[-0.56, 0], [-0.56, 0.2], [-0.53, 0.28], [0.53, 0.28], [0.56, 0.2], [0.56, 0]], 24, S.chrome);
      for (const z of [-0.3, 0.3]) f.lathe([[z - 0.03, 0.288], [z + 0.03, 0.288]], 24, S.black);
    });
    f.within(place([0.86, -0.99, -1.05], -Math.PI / 2, 0, -0.35), () => f.lathe([[0, 0.05], [0.05, 0.05], [0.05, 0]], 14, S.steel));
  });
  kit.fixture('visor', (f) => {
    f.mirrored(() => {
      const at = (x: number, k: number): V3 => [x, lerp(1.0, 0.82, k), lerp(-1.2, -1.63, k) + 0.12 * (x / 0.92) ** 2];
      const xs = [0, 0.3, 0.6, 0.92];
      f.lining = S.black;
      f.grid(xs.map((x) => [at(x, 0), at(x, 0.5), at(x, 0.94), at(x, 1)]), (_i, j) => (j === 2 ? S.chrome : body), { dir: [0, 1, -0.4] });
      f.lining = null;
      beam(f, at(0.92, 0), at(0.92, 1), 0.02, 0.05, S.chrome);
    });
  });
  kit.fixture('deflector', (f) => {
    const zs = steps(-1.04, 0.06, 0.16);
    const top = curve([-1.04, 1.08], [-0.7, 1.4], [-0.3, 1.72], [0.06, 1.83]);
    f.lining = S.black;
    f.mirrored(() => {
      f.grid(zs.map((z) => {
        const y = top(z);
        const w = lerp(0.58, 0.9, (z + 1.04) / 1.1);
        const foot = z < -0.44 ? 1.02 : 1.2;
        return ([[0, y + 0.03], [w * 0.5, y + 0.02], [w * 0.86, y - 0.02], [w * 0.97, y - 0.09], [w, y - 0.2], [w, Math.min(foot, y - 0.21)]] as const).map(([x, yy]): V3 => [x, Math.max(1.0, yy), z]);
      }), (i, j) => (j < 1 ? cream : i > 0 && j === 3 ? cream : body), { out: [0, 0.9, -0.2] });
      f.quad([0, 1.0, -1.05], [0.58, 1.0, -1.05], [0.58, 1.06, -1.04], [0, 1.11, -1.04], body, { dir: [0, 0, -1] });
    });
    f.lining = null;
  });

  buildInterior(kit, { floor: -0.78, waist: 0.24, z0: -1.4, z1: 0.0, hw: 0.94, seatZ: -0.86, seatX: 0.5, seatH: 0.85, dashZ: -1.2, trim: surf(0x7d2a2f, 0.7) });

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.5, width: 0.32, rim: 0.56, spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.03, dishRim: 0.06, hubRadius: 0.09, spoke: S.chrome, lip: S.chrome, hub: S.chrome, cap: S.chrome, segments: 20 }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -1.35,
      y1: 1.35,
      flank: (l) => {
        l.poly([[-3, -0.17], [-1.5, -0.1], [-1.5, -0.2], [-3, -0.24]], '#f3e7c9');
        l.poly([[-3, -0.27], [-1.5, -0.24], [-1.5, -0.28], [-3, -0.3]], '#f0a81e');
        l.poly([[-1.5, 0.05], [0.12, 0.05], [0.12, 0.085], [-1.5, 0.085]], '#f0a81e');
        l.text('BIG DOLORES', -0.89, -0.14, 0.13, '#7a2f8f', '900 italic', 0.74);
        l.text('SHE BRAKES', -0.89, -0.5, 0.1, '#f3e7c9', '900', 0.6);
        l.text('WHEN SHE LIKES', -0.89, -0.64, 0.075, '#f0a81e', '900', 0.62);
      },
    },
    hinge: { hood: [0, 0.16, -1.5], trunk: [0, 0, 3], doorR: [1.0, 0, -1.28] },
    engine: [0, -0.1, -2.2],
    exhausts: [[-1.075, 1.66, 0.24], [1.075, 1.66, 0.24]],
    wheelSet: [
      { of: 0, dx: 0, dz: 0 },
      { of: 1, dx: 0, dz: 0 },
      ...([2, 3] as const).flatMap((of) => [-BOGIE, BOGIE].flatMap((dz) => [{ of, dx: 0, dz }, { of, dx: TWIN, dz }])),
    ],
    suspension: { mountX: 0.42, mountY: -0.85, armX: 0.1, armY: -1.25, springRadius: 0.075 },
    chipColors: [color, 0xf3e7c9, 0xe6e9ec],
  };
}
