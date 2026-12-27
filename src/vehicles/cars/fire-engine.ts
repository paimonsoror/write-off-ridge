import type { Stowed } from '../effects/load.ts';
import { cone, ladder, letters } from '../mesh/clutter.ts';
import { linear } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addRoundLamp, addWipers, buildBody, CarKit } from '../mesh/kit.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

const LOCKER = { z0: -0.8, z1: 1.62, foot: -0.6 };
const FLOOR = -0.62;
const GOLD = surf(0xe8b83a, 0.25, 0.8, 0.3);
const HOSE = surf(0xf0d23a, 0.85);

/** Arrives first, stops last. Three ladders long, and every one of them would rather be elsewhere. */
export function buildFireEngine(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const white = paint(0xf4f1e8);
  const built = buildBody(kit, {
    paint: body,
    step: 0.2,
    shell: {
      zf: -4.14,
      zr: 4.16,
      hw: linear([-4.14, 1.08], [-3.7, 1.14], [4.16, 1.14]),
      bowF: 0.05,
      bowR: 0.005,
      rF: 0.16,
      rR: 0.05,
      bottom: linear([-4.14, -0.92], [-3.6, -0.98], [4.16, -0.98]),
      top: () => 0,
      lines: [
        { id: 'sill', y: () => -0.9, gap: true },
        { id: 'bumper', y: () => LOCKER.foot, gap: true },
        { id: 'low', y: () => -0.34, crisp: true },
        { id: 'high', y: () => -0.12, crisp: true },
      ],
      side: () => 0,
      front: () => 0,
      rear: () => 0,
      edge: 0.02,
      gapWidth: 0.014,
      rowStep: 0.16,
      arches: [
        { z: -2.45, y: -1.13, r: 0.62 },
        { z: 2.45, y: -1.13, r: 0.62 },
      ],
    },
    cabin: {
      zw: -4.02,
      bowW: 0.08,
      zrf: -3.92,
      bowRf: 0.06,
      zrr: 4.1,
      bowRr: 0.005,
      zbl: 4.12,
      bowBl: 0.005,
      ledge: () => 0.012,
      rise: 0.004,
      roofHW: () => 1.09,
      roofY: linear([-3.92, 1.04], [-3.5, 1.1], [-1.32, 1.1], [-1.26, 0.92], [4.1, 0.92]),
      roofCrown: 0.05,
      roofEdge: 0.07,
      bulge: 0.004,
      pillarA: 0.07,
      pillarC: 0.7,
      nodes: [
        { zb: -3.84, zt: -3.74 },
        { zb: -2.86, zt: -2.86 },
        { zb: -2.5, zt: -2.5 },
        { zb: -1.5, zt: -1.5 },
        { zb: LOCKER.z0, zt: LOCKER.z0 },
        { zb: LOCKER.z1, zt: LOCKER.z1 },
      ],
      spans: ['paint', { pane: 2, part: 'door' }, 'paint', { pane: 4, part: 'fixed' }, 'paint', 'open', 'paint'],
      glass: [0.1, 0.84],
      seal: 0.024,
      backlight: 'paint',
      roof: white,
    },
    hole: (c) => c.above('bumper') && c.z > LOCKER.z0 && c.z < LOCKER.z1 && c.x > 0.9,
    skin: (c) => (!c.above('sill') ? S.black : c.above('low') && !c.above('high') ? white : body),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -3.88, z1: -2.8 },
    seams: [-1.38],
    bumperFEnd: -3.5,
    bumperREnd: 3.9,
    hood: null,
    trunk: null,
    hoodBump: () => 0,
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);

  kit.both(() => {
    // Face: chrome mask with quad lamps, and a bumper deep enough to stand on.
    shell.patch(b, { s0: 0, s1: fx(0.98), y0: -0.56, y1: -0.2, off: 0.02, surf: S.chrome, bevel: 0.02 });
    shell.patch(b, { s0: 0, s1: fx(0.4), y0: -0.53, y1: -0.23, off: 0.026, base: 0.01, surf: S.well, bevel: 0.01 });
    for (let i = 0; i < 5; i++) shell.patch(b, { s0: 0, s1: fx(0.39), y0: -0.51 + i * 0.056, y1: -0.48 + i * 0.056, off: 0.038, base: 0.016, surf: S.chrome, bevel: 0.008 });
    addRoundLamp(b, shell.point(fx(0.56), -0.38, 0.022), 0.1, S.headR);
    addRoundLamp(b, shell.point(fx(0.8), -0.38, 0.022), 0.1, S.headR);
    p.bumperF.box([0.54, -0.79, -4.2], [1.08, 0.3, 0.2], S.chrome, { bevel: 0.05 });
    p.bumperF.box([1.09, -0.79, -3.88], [0.1, 0.3, 0.66], S.chrome, { bevel: 0.03 });
    for (let i = 0; i < 4; i++) p.bumperF.box([0.4 + i * 0.17, -0.79, -4.303], [0.075, 0.24, 0.012], surf(0xc81e1e, 0.4), { rz: -0.5 });
    p.bumperR.box([0.56, -0.86, 4.2], [1.12, 0.1, 0.16], S.steel, { bevel: 0.02 });
    for (const a of shell.def.arches) shell.flare(b, a, 0.08, 0.02, S.chrome);
    shell.wells(b, 0.62, S.black);
    shell.undertray(b, 0.62);
    shell.backing(b, 0, z(-3.52), -0.9, -0.62, 0.07);
    shell.backing(b, z(3.92), shell.length, -0.96, -0.62, 0.07);
    b.box([0.45, -1.06, 0], [0.14, 0.2, 7.4], S.under, { bevel: 0.02 });
    b.box([1.02, -1.1, -1.55], [0.22, 0.05, 0.6], S.steel, { bevel: 0.012 });
    b.box([0.74, -1.12, 0.4], [0.5, 0.34, 1.6], S.darkSteel, { bevel: 0.03 });
    // Handles, grab rails, pump panel with its dials.
    shell.patch(p.doorR, { s0: z(-3.0), s1: z(-2.86), y0: -0.09, y1: -0.05, off: 0.024, surf: S.chrome, bevel: 0.008 });
    b.tube([[1.15, -0.5, -1.34], [1.19, -0.46, -1.34], [1.19, 0.6, -1.34], [1.13, 0.64, -1.34]], 0.016, S.chrome, 5);
    b.box([1.135, 0.02, -1.08], [0.035, 1.0, 0.42], S.steel, { bevel: 0.01 });
    for (let i = 0; i < 6; i++) {
      b.within(place([1.152, 0.34 - Math.floor(i / 2) * 0.24, -1.18 + (i % 2) * 0.2], 0, Math.PI / 2), () => {
        b.lathe([[0, 0.075], [0.014, 0.075], [0.014, 0.06]], 14, S.chrome);
        b.lathe([[0.01, 0.06], [0.011, 0]], 14, surf(0xf6f3ea, 0.4));
        b.box([0.012, 0.014, 0.014], [0.008, 0.05, 0.004], surf(0xc81e1e, 0.4), { rz: -0.6 - i });
      });
    }
    b.within(place([1.15, -0.44, -1.08], 0, Math.PI / 2), () => b.lathe([[0, 0.1], [0.07, 0.1], [0.075, 0.085], [0.05, 0.08], [0.05, 0]], 18, (r) => (r < 2 ? GOLD : S.black)));
    // Rear locker shutters stay shut: only painted on, over the axle.
    for (const [z0, z1, y0] of [[1.78, 3.0, -0.4], [3.1, 4.0, -0.56]] as const) {
      b.box([1.128, (y0 + 0.78) / 2, (z0 + z1) / 2], [0.03, 0.78 - y0, z1 - z0], S.steel, { bevel: 0.008 });
      for (let y = y0 + 0.1; y < 0.72; y += 0.1) b.box([1.146, y, (z0 + z1) / 2], [0.008, 0.014, z1 - z0 - 0.06], S.darkSteel);
    }
    // Back: chevrons, tall lamps, a step for whoever hangs on.
    for (let i = 0; i < 6; i++) b.quad([0.03, -0.56 + i * 0.22, 4.168], [0.03, -0.46 + i * 0.22, 4.168], [0.7, -0.16 + i * 0.22 + (i > 4 ? -0.2 : 0), 4.168], [0.7, -0.26 + i * 0.22 + (i > 4 ? -0.1 : 0), 4.168], surf(0xf0d23a, 0.5), { dir: [0, 0, 1] });
    addRoundLamp(b, [0.92, -0.42, 4.17], 0.1, S.tailR, true, S.chrome);
    addRoundLamp(b, [0.92, -0.18, 4.17], 0.1, S.amberR, true, S.chrome);
    b.box([0.92, 0.72, 4.17], [0.24, 0.12, 0.08], S.amberR, { bevel: 0.02 });
    // Rails round the roof the ladders lie in.
    b.tube([[1.0, 0.95, -1.1], [1.0, 1.1, -1.02], [1.0, 1.1, 3.9], [1.0, 0.95, 3.98]], 0.022, S.chrome, 5);
    for (const zz of [0.2, 1.5, 2.8]) b.tube([[1.0, 0.94, zz], [1.0, 1.1, zz]], 0.016, S.chrome, 4);
  });
  b.within(place([0, -0.058, -4.158], 0, Math.PI), () => letters(b, 'WEEEOOO', 0.08, white, 0.2));
  // Turntable for the ladders.
  b.within(place([0, 0.94, 3.2], -Math.PI / 2), () => b.lathe([[0, 0.62], [0.1, 0.6], [0.12, 0.52], [0.12, 0]], 18, (r) => (r ? S.steel : S.darkSteel)));

  // ---------------------------------------------------------------- lockers
  b.isStandIn = true;
  const shelf = surf(0xb9bec3, 0.5, 0.3);
  kit.both(() => {
    const [w0, w1] = [LOCKER.z0, LOCKER.z1];
    b.quad([0.42, FLOOR, w0], [1.1, FLOOR, w0], [1.1, FLOOR, w1], [0.42, FLOOR, w1], shelf, { dir: [0, 1, 0] });
    b.quad([0.42, FLOOR, w0], [0.42, FLOOR, w1], [0.42, 0.86, w1], [0.42, 0.86, w0], S.cabin, { dir: [1, 0, 0] });
    b.quad([0.42, FLOOR, w0], [1.1, FLOOR, w0], [1.08, 0.86, w0], [0.42, 0.86, w0], S.cabin, { dir: [0, 0, 1] });
    b.quad([0.42, FLOOR, w1], [1.1, FLOOR, w1], [1.08, 0.86, w1], [0.42, 0.86, w1], S.cabin, { dir: [0, 0, -1] });
    b.box([0.76, 0.12, 0.41], [0.66, 0.03, 2.36], shelf);
    b.box([0.76, 0.12, 0.41], [0.68, 1.4, 0.03], shelf);
    // Coiled hoses on the bottom, breathing sets above.
    for (const zz of [-0.4, 0.05, 0.8, 1.25]) {
      b.within(place([0.86, FLOOR + 0.22, zz], 0, Math.PI / 2), () => {
        for (const r of [0.19, 0.13]) b.tube(Array.from({ length: 12 }, (_, i): V3 => [Math.cos((i / 12) * Math.PI * 2) * r, Math.sin((i / 12) * Math.PI * 2) * r, 0]), 0.034, HOSE, 5, true);
      });
      b.within(place([0.86, 0.36, zz], -Math.PI / 2), () => b.lathe([[-0.2, 0], [-0.17, 0.09], [0.14, 0.09], [0.2, 0.03], [0.24, 0.03], [0.24, 0]], 9, surf(0x37a0d8, 0.35)));
    }
    // Seats and the inside of the cab.
    for (const zz of [-3.2, -1.75]) {
      b.box([0.55, FLOOR + 0.42, zz], [0.52, 0.14, 0.48], S.seat, { bevel: 0.04 });
      b.box([0.55, FLOOR + 0.84, zz + 0.26], [0.52, 0.78, 0.12], S.seat, { bevel: 0.05, rx: 0.1 });
    }
    b.quad([0, FLOOR, -4.0], [1.1, FLOOR, -4.0], [1.1, FLOOR, -1.32], [0, FLOOR, -1.32], S.cabin, { dir: [0, 1, 0] });
    b.quad([0, FLOOR, -1.32], [1.1, FLOOR, -1.32], [1.08, 1.0, -1.32], [0, 1.0, -1.32], S.cabin, { dir: [0, 0, -1] });
    b.quad([0, FLOOR, -4.02], [1.08, FLOOR, -4.02], [1.08, 0, -4.03], [0, 0, -4.03], S.cabin, { dir: [0, 0, 1] });
  });
  b.box([0, -0.06, -3.82], [2.0, 0.2, 0.28], S.black, { bevel: 0.05 });
  b.isStandIn = false;

  // ---------------------------------------------------------------- what comes off
  const [w0, w1] = [LOCKER.z0 - 0.03, LOCKER.z1 + 0.03];
  const shut = { y: LOCKER.foot + 0.765, z: (w0 + w1) / 2 };
  kit.fixturePair('locker', (f) => {
    // Roller shutter. Deep enough to close against the wall, which leans in a little.
    f.box([1.113, shut.y, shut.z], [0.066, 1.53, w1 - w0], S.steel, { bevel: 0.008 });
    for (let i = 1; i < 15; i++) if (i < 9 || i > 11) f.box([1.148, LOCKER.foot + i * 0.105, shut.z], [0.008, 0.014, w1 - w0 - 0.06], S.darkSteel);
    f.box([1.156, LOCKER.foot + 0.03, shut.z], [0.03, 0.05, w1 - w0 - 0.04], S.chrome, { bevel: 0.01 });
    f.box([1.168, LOCKER.foot + 0.12, shut.z], [0.02, 0.04, 0.3], S.black, { bevel: 0.008 });
  });
  for (const s of [-1, 1]) {
    kit.fixture(s > 0 ? 'locker_r' : 'locker_l', (f) => {
      f.within(place([s * 1.15, LOCKER.foot + 10 * 0.105, shut.z], 0, (s * Math.PI) / 2), () => letters(f, 'CITY OF MISFORTUNE', 0.15, surf(0xc81e1e, 0.4), 0.2));
    });
  }
  const alloy = surf(0xc9ced2, 0.3, 0.7);
  kit.fixture('ladder_a', (f) => {
    ladder(f, [0, 1.2, 3.86], [0, 1.24, -3.3], [1, 0, 0], 1.0, alloy, 0.42, [0.06, 0.13, 0.03]);
    f.box([0, 1.12, 3.2], [0.8, 0.12, 0.5], S.darkSteel, { bevel: 0.03 });
    f.box([0, 1.1, -2.6], [1.1, 0.06, 0.1], S.darkSteel);
  });
  kit.fixture('ladder_b', (f) => ladder(f, [0, 1.36, 3.5], [0, 1.4, -3.72], [1, 0, 0], 0.8, surf(0xf4f1e8, 0.4), 0.42, [0.055, 0.12, 0.03]));
  kit.fixture('ladder_c', (f) => {
    ladder(f, [0, 1.52, 3.1], [0, 1.56, -3.95], [1, 0, 0], 0.6, surf(0xc81e1e, 0.4, 0, 0.4), 0.42, [0.05, 0.11, 0.03]);
    // Basket for one brave person.
    f.lining = S.steel;
    const [x, y0, y1, z0, z1] = [0.42, 1.44, 1.86, -4.46, -3.96];
    const ring = (y: number): V3[] => [[-x, y, z0], [x, y, z0], [x, y, z1], [-x, y, z1], [-x, y, z0]];
    f.grid([ring(y0), ring(y0 + 0.2)], surf(0xf0d23a, 0.5), { out: [0, y0, (z0 + z1) / 2] });
    f.quad([-x, y0, z0], [x, y0, z0], [x, y0, z1], [-x, y0, z1], S.steel, { dir: [0, -1, 0] });
    f.lining = null;
    f.tube(ring(y1).slice(0, 4), 0.018, S.chrome, 5, true);
    for (const q of ring(y1).slice(0, 4)) f.tube([[q[0], y0, q[2]], q], 0.014, S.chrome, 4);
  });
  kit.fixture('lightbar', (f) => {
    f.box([0, 1.17, -3.3], [1.7, 0.06, 0.26], S.black, { bevel: 0.02 });
    f.box([0.56, 1.26, -3.3], [0.54, 0.13, 0.24], S.beaconR, { bevel: 0.03 });
    f.box([-0.56, 1.26, -3.3], [0.54, 0.13, 0.24], S.beaconL, { bevel: 0.03 });
    f.box([0, 1.25, -3.3], [0.5, 0.11, 0.2], S.steel, { bevel: 0.03 });
  });
  kit.fixture('reel', (f) => {
    // Hose reel on the back step.
    f.within(place([0, 0.02, 4.3], 0, Math.PI / 2), () => {
      f.lathe([[-0.34, 0.02], [-0.34, 0.3], [-0.31, 0.3], [-0.31, 0.12]], 20, (r) => (r < 2 ? body : S.darkSteel));
      f.lathe([[0.31, 0.12], [0.31, 0.3], [0.34, 0.3], [0.34, 0.02]], 20, (r) => (r > 0 ? body : S.darkSteel));
      f.lathe([-0.31, -0.24, -0.155, -0.08, 0, 0.08, 0.155, 0.24, 0.31].map((q, i): [number, number] => [q, i % 2 ? 0.245 : 0.21]), 18, HOSE);
    });
    f.tube([[0.2, -0.2, 4.36], [0.26, -0.42, 4.42], [0.3, -0.5, 4.36]], 0.034, HOSE, 6);
    f.within(place([0.31, -0.55, 4.35], Math.PI / 2 - 0.3), () => f.lathe([[-0.05, 0], [-0.05, 0.04], [0.06, 0.03], [0.16, 0.022], [0.16, 0]], 10, GOLD));
  });
  kit.fixture('bell', (f) => {
    f.tube([[0.72, -0.66, -4.3], [0.72, -0.34, -4.3]], 0.018, S.chrome, 5);
    f.tube([[0.72, -0.36, -4.3], [0.72, -0.24, -4.4], [0.72, -0.24, -4.46]], 0.014, S.chrome, 5);
    f.within(place([0.72, -0.26, -4.44], Math.PI / 2), () => {
      f.lathe([[0, 0], [0.01, 0.05], [0.05, 0.08], [0.13, 0.095], [0.18, 0.13]], 20, GOLD);
      f.lathe([[0.02, 0], [0.18, 0.125]], 20, GOLD, true);
    });
  });

  addMirror(kit, [1.36, 0.42, -3.96], [0.18, 0.44, 0.1], S.chrome, [1.08, 0.5, -3.86]);
  addPlate(b, [0, -0.72, 4.17], true, 0, 0.36);
  addPlate(p.bumperF, [0, -0.79, -4.31], false, 0, 0.36);
  addExhaust(b, [0.9, -1.05, 1.5], 0.05);
  addWipers(kit, screen, [-0.6, 0.04], 0.4, 0.32);

  const helmet = new PartBuilder();
  helmet.within(place([0, -0.08, 0], -Math.PI / 2), () => {
    const yellow = surf(0xf4bd1b, 0.3, 0, 0.5);
    helmet.lathe([[0, 0.17], [0.012, 0.165], [0.02, 0.12], [0.1, 0.105], [0.15, 0.06], [0.165, 0]], 12, yellow);
    helmet.lathe([[0, 0.17], [0.01, 0]], 12, S.black, true);
  });
  helmet.box([0, 0.05, 0], [0.02, 0.05, 0.22], surf(0xf4bd1b, 0.3, 0, 0.5), { bevel: 0.008 });
  helmet.box([0, 0.0, 0.115], [0.09, 0.09, 0.02], surf(0xc81e1e, 0.4), { bevel: 0.008, rx: -0.25 });
  const pylon = new PartBuilder();
  pylon.within(place([0, -0.2, 0]), () => cone(pylon, 0.4));
  const stow = (i: number, y: number): Stowed => ({
    gate: i % 2 ? 'locker_r' : 'locker_l',
    at: [i % 2 ? 0.8 : -0.8, y + (i % 3) * 0.12, LOCKER.z0 + 0.2 + ((i * 0.37) % 2.0)],
    turn: i * 1.9,
    out: [i % 2 ? 1 : -1, 0.6, Math.sin(i * 1.7) * 0.6],
  });

  return {
    ...bakeParts(kit),
    loads: [
      { mesh: helmet.build(), half: [0.15, 0.08, 0.15], bounce: 0.45, items: Array.from({ length: 18 }, (_, i) => stow(i, 0.24)) },
      { mesh: pylon.build(), half: [0.12, 0.2, 0.12], bounce: 0.3, items: Array.from({ length: 12 }, (_, i) => stow(i, -0.36)) },
    ],
    wheelSet: [
      { of: 0, dx: 0, dz: 0 },
      { of: 1, dx: 0, dz: 0 },
      ...([2, 3] as const).flatMap((of) => [{ of, dx: 0, dz: 0 }, { of, dx: 0.35, dz: 0 }]),
    ],
    wheel: buildWheel({ radius: 0.52, width: 0.32, rim: 0.58, spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.03, dishRim: 0.08, hubRadius: 0.1, spoke: S.chrome, lip: S.chrome, hub: S.steel, cap: S.chrome, segments: 22 }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -1.0,
      y1: 1.15,
      isLarge: true,
      flank: (l) => {
        l.text('FIRE & REGRET', -3.36, -0.235, 0.13, '#c81e1e', '900', 0.9);
        l.text('LADDER 13', -2.12, -0.235, 0.13, '#c81e1e', '900', 1.1);
        l.text('13', -3.36, -0.5, 0.17, '#e8b83a', '900');
      },
      top: (l) => {
        l.across('13', -2.2, 1.0, '#c81e1e');
      },
    },
    hinge: { hood: [0, 0, -4.1], trunk: [0, 0.9, 4.1], doorR: [1.14, 0, -3.88] },
    engine: [0, -0.4, -3.7],
    exhausts: [[0.9, -1.05, 1.52]],
    suspension: { mountX: 0.58, mountY: -0.7, armX: 0.18, armY: -1.1, springRadius: 0.075 },
    chipColors: [color, 0xf4f1e8, 0xc9ced2],
  };
}
