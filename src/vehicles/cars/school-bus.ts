import { football, letters } from '../mesh/clutter.ts';
import { curve, linear, steps } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { addExhaust, addMirror, addPlate, addRoundLamp, addWipers, buildBay, buildBody, CarKit } from '../mesh/kit.ts';
import type { CabinSpan } from '../mesh/cabin.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { buildStrut, buildWheel } from '../mesh/wheel.ts';
import type { Stowed } from '../effects/load.ts';
import { bakeParts } from './blueprint.ts';
import type { CarBlueprint } from './blueprint.ts';

const WINDOW = 0.6;
const POST = 0.075;
const FIRST = -1.78;
/** Three panes a side, three windows in each. */
const PANES = [4, 4, 4, 6, 6, 6, 8, 8, 8] as const;

/** Nine windows long, with a back wall that is one big emergency door. */
export function buildBus(color: number): CarBlueprint {
  const kit = new CarKit();
  const body = paint(color);
  const white = paint(0xf1efe6);
  const nodes = [{ zb: -2.98, zt: -2.72 }, { zb: -2.0, zt: -2.0 }];
  const spans: CabinSpan[] = ['paint', { pane: 2, part: 'door' }];
  PANES.forEach((pane, i) => {
    const z = FIRST + i * (WINDOW + POST);
    nodes.push({ zb: z, zt: z }, { zb: z + WINDOW, zt: z + WINDOW });
    spans.push('paint', { pane, part: 'fixed' });
  });
  spans.push('paint');
  const built = buildBody(kit, {
    paint: body,
    step: 0.2,
    shell: {
      zf: -4.55,
      zr: 4.54,
      hw: curve([-4.55, 0.93], [-4.0, 1.05], [-3.3, 1.12], [4.54, 1.12]),
      bowF: 0.1,
      bowR: 0.02,
      rF: 0.22,
      rR: 0.08,
      bottom: curve([-4.55, -0.86], [-4.0, -0.95], [-2.6, -0.98], [4.54, -0.98]),
      top: curve([-4.55, 0.0], [-3.7, 0.12], [-3.1, 0.16], [4.54, 0.16]),
      lines: [
        { id: 'sill', y: () => -0.92, gap: true },
        { id: 'bumper', y: linear([-4.2, -0.52], [-3.9, -0.56], [4.54, -0.56]), gap: true },
        { id: 'rail', y: () => -0.1, crisp: true },
      ],
      side: (y) => (y > -0.1 ? (y + 0.1) * 0.06 : 0),
      front: linear([-0.9, 0.03], [-0.5, 0], [0.05, 0.04]),
      rear: () => 0,
      edge: 0.05,
      gapWidth: 0.015,
      rowStep: 0.16,
      arches: [
        { z: -3.3, y: -1.12, r: 0.57 },
        { z: 2.1, y: -1.12, r: 0.57 },
      ],
    },
    cabin: {
      zw: -3.2,
      bowW: 0.12,
      zrf: -2.86,
      bowRf: 0.08,
      zrr: 4.4,
      bowRr: 0.02,
      zbl: 4.46,
      bowBl: 0.015,
      ledge: () => 0.02,
      rise: 0.005,
      roofHW: () => 1.06,
      roofY: () => 0.95,
      roofCrown: 0.1,
      roofEdge: 0.17,
      bulge: 0.012,
      pillarA: 0.06,
      pillarC: 0.3,
      nodes,
      spans,
      glass: [0.06, 0.8],
      seal: 0.02,
      roof: white,
    },
    skin: (c) => (c.above('sill') ? body : S.black),
    sillLine: 'sill',
    bumperLineF: 'bumper',
    bumperLineR: 'bumper',
    door: { z0: -2.7, z1: -1.9 },
    bumperFEnd: -4.0,
    bumperREnd: 4.36,
    hood: { x: 0.72, z: -4.3 },
    trunk: null,
    tailgateX: 0.98,
    gateHasWindow: true,
    hoodBump: (u, _z, v) => 0.13 * (1 - u ** 4) * Math.min(1, v * 3.5),
    tailBump: () => 0,
  });
  const { shell, screen } = built;
  const p = kit.parts;
  const b = p.body;
  const z = (v: number): number => shell.sAtZ(v);
  const fx = (v: number): number => shell.sAtFrontX(v);
  const red = surf(0xd3201c, 0.35, 0, 0.6);

  kit.both(() => {
    // Black grille, round lamps, and a girder for a bumper.
    shell.patch(b, { s0: 0, s1: fx(0.5), y0: -0.48, y1: -0.06, off: 0.02, surf: S.black, bevel: 0.016 });
    for (let i = 0; i < 5; i++) shell.patch(b, { s0: 0, s1: fx(0.46), y0: -0.45 + i * 0.076, y1: -0.415 + i * 0.076, off: 0.034, base: 0.014, surf: S.steel, bevel: 0.008 });
    addRoundLamp(b, [0.68, -0.27, -4.49], 0.125, S.headR);
    shell.patch(b, { s0: fx(0.6), s1: fx(0.76), y0: -0.49, y1: -0.43, off: 0.018, surf: S.amberR, bevel: 0.008 });
    p.bumperF.box([0.5, -0.8, -4.56], [1.0, 0.24, 0.1], S.black, { bevel: 0.03 });
    p.bumperF.box([1.0, -0.8, -4.42], [0.36, 0.24, 0.09], S.black, { bevel: 0.03, ry: -0.85 });
    p.bumperR.box([0.56, -0.8, 4.55], [1.12, 0.26, 0.1], S.black, { bevel: 0.03 });

    for (const a of shell.def.arches) shell.flare(b, a, 0.07, 0.02, S.black);
    shell.wells(b, 0.6, S.black);
    shell.undertray(b, 0.6);
    shell.backing(b, 0, z(-4.02), -0.86, -0.55, 0.07);
    shell.backing(b, z(4.38), shell.length, -0.96, -0.55, 0.07);
    // Rub rails.
    for (const y of [-0.5, -0.24, 0.02]) {
      shell.patch(b, { s0: z(-1.86), s1: z(4.42), y0: y, y1: y + 0.06, off: 0.016, surf: S.black, bevel: 0.007, step: 0.35 });
      shell.patch(p.doorR, { s0: z(-2.66), s1: z(-1.94), y0: y, y1: y + 0.06, off: 0.016, surf: S.black, bevel: 0.007, step: 0.35 });
    }
    b.box([0.5, -1.02, 0], [0.12, 0.2, 7.6], S.under, { bevel: 0.02 });
    b.box([0.84, -1.12, 0.2], [0.5, 0.3, 1.5], S.darkSteel, { bevel: 0.03 });
    b.box([0.92, -1.2, 2.86], [0.38, 0.5, 0.016], S.rubber);

    // Back wall: tall lamps, and the frame of the emergency door.
    for (const [y, lamp] of [[-0.3, S.tailR], [-0.02, S.amberR]] as const) addRoundLamp(p.trunk, [0.78, y, 4.55], 0.1, lamp, true, S.black);
    p.trunk.box([0.4, -0.2, 4.545], [0.035, 0.66, 0.02], S.black);
    addRoundLamp(p.trunk, [0.84, 0.98, 4.44], 0.09, S.amberR, true, S.black);
    addRoundLamp(p.trunk, [0.58, 1.0, 4.44], 0.09, S.tailR, true, S.black);
    // Warning lamps over the windscreen.
    b.box([0.42, 1.04, -2.84], [0.84, 0.2, 0.12], body, { bevel: 0.03 });
    addRoundLamp(b, [0.76, 1.04, -2.905], 0.085, S.amberR, false, S.black);
    addRoundLamp(b, [0.55, 1.05, -2.905], 0.085, { ...red, light: S.auxR.light }, false, S.black);
  });
  b.within(place([0, 1.04, -2.905], 0, Math.PI), () => letters(b, 'SCHOOL', 0.12, S.black));
  p.trunk.within(place([0, 1.0, 4.47]), () => letters(p.trunk, 'SCHOOL', 0.12, S.black));
  p.trunk.within(place([0, 0.0, 4.552]), () => letters(p.trunk, 'PULL', 0.1, S.black));
  p.trunk.box([0, -0.18, 4.56], [0.42, 0.04, 0.035], red, { bevel: 0.01 });
  // The right-hand door folds, so it is glass all the way down.
  for (const [z0, z1] of [[-2.64, -2.32], [-2.28, -1.96]] as const) shell.patch(p.doorR, { s0: z(z0), s1: z(z1), y0: -0.84, y1: 0.1, off: 0.02, surf: surf(0x141a1f, 0.12, 0.1, 0.5), side: S.black, bevel: 0.02, step: 0.3 });

  kit.fixture('stop_arm', (f) => {
    f.within(place([-1.19, -0.2, -1.36], 0, -Math.PI / 2), () => {
      const ring = (r: number): V3[] => steps(0, 1, 1 / 8).slice(0, -1).map((t): V3 => [Math.cos(t * Math.PI * 2 + Math.PI / 8) * r, Math.sin(t * Math.PI * 2 + Math.PI / 8) * r, 0]);
      const out = (pts: V3[], d: number): V3[] => pts.map(([x, y]) => [x, y, d]);
      f.fan(out(ring(0.27), 0.012), S.plate, { dir: [0, 0, 1] });
      f.fan(out(ring(0.245), 0.016), red, { dir: [0, 0, 1] });
      f.fan(out(ring(0.27), -0.012), red, { dir: [0, 0, -1] });
      const [a, c] = [out(ring(0.27), 0.012), out(ring(0.27), -0.012)];
      for (let i = 0; i < 8; i++) f.quad(a[i]!, a[(i + 1) % 8]!, c[(i + 1) % 8]!, c[i]!, S.plate, { out: [0, 0, 0] });
      f.within(place([0, 0, 0.02]), () => letters(f, 'STOP', 0.13, S.plate, 0.2));
      f.box([-0.3, 0, -0.01], [0.16, 0.12, 0.04], S.black, { bevel: 0.01 });
    });
  });
  kit.fixture('hatch', (f) => {
    f.box([0, 1.155, -0.3], [0.86, 0.09, 0.86], S.plate, { bevel: 0.03 });
    f.box([0, 1.2, -0.3], [0.5, 0.02, 0.5], surf(0x9aa3a8, 0.4), { bevel: 0.008 });
    f.box([0, 1.215, 0.04], [0.2, 0.02, 0.04], red);
  });
  kit.fixture('lunch', (f) => {
    // Somebody's lunch box and one shoe, up here for reasons nobody has explained.
    f.box([0.42, 1.17, 0.5], [0.32, 0.18, 0.22], surf(0x37a0d8, 0.4, 0, 0.4), { bevel: 0.04, ry: 0.4 });
    f.within(place([0.42, 1.26, 0.5], 0, 0.4), () => f.tube([[-0.08, 0, 0], [-0.06, 0.05, 0], [0.06, 0.05, 0], [0.08, 0, 0]], 0.012, S.black, 5));
    f.box([0.05, 1.18, 0.8], [0.11, 0.06, 0.29], surf(0xd8443c, 0.6), { bevel: 0.02, ry: -0.5 });
    f.box([0.025, 1.225, 0.85], [0.1, 0.08, 0.13], surf(0xd8443c, 0.6), { bevel: 0.025, ry: -0.5 });
  });

  addMirror(kit, [1.3, 0.35, -3.36], [0.19, 0.36, 0.09], S.black, [1.02, 0.14, -3.3]);
  kit.both(() => {
    // Round mirrors on the nose, for finding small people.
    p.mirrorR.tube([[0.92, -0.02, -4.1], [0.98, 0.3, -4.3], [0.96, 0.42, -4.4]], 0.014, S.black, 5);
    p.mirrorR.within(place([0.96, 0.44, -4.42]), () => p.mirrorR.lathe([[-0.05, 0], [-0.03, 0.09], [0.02, 0.11], [0.03, 0.1], [0.03, 0]], 18, (i) => (i > 2 ? S.chrome : S.black)));
  });
  addPlate(p.bumperF, [0, -0.8, -4.62], false, 0, 0.4);
  addPlate(p.trunk, [0, -0.42, 4.556], true, 0, 0.4);
  addExhaust(b, [0.5, -1.06, 4.55], 0.05);
  addWipers(kit, screen, [-0.62, 0.02], 0.34, 0.3);

  // Inside: green benches all the way back.
  const floor = -0.62;
  const green = surf(0x3f6b4c, 0.75);
  b.isStandIn = true;
  kit.both(() => {
    b.quad([0, floor, -3.1], [1.08, floor, -3.1], [1.08, floor, 4.4], [0, floor, 4.4], S.cabin, { dir: [0, 1, 0] });
    b.quad([1.085, floor, -3.0], [1.085, 0.2, -3.0], [1.085, 0.2, 4.4], [1.085, floor, 4.4], surf(0xb9b49a, 0.8), { dir: [-1, 0, 0] });
    b.quad([0, floor, -3.1], [1.0, floor, -3.1], [1.0, 0.14, -3.12], [0, 0.14, -3.12], S.cabin, { dir: [0, 0, 1] });
    for (const zz of steps(-1.45, 3.9, 0.76)) {
      b.box([0.68, floor + 0.36, zz - 0.02], [0.74, 0.13, 0.4], green, { bevel: 0.04 });
      b.box([0.68, floor + 0.72, zz + 0.2], [0.74, 0.68, 0.1], green, { bevel: 0.04, rx: 0.12 });
    }
  });
  b.box([-0.55, 0.02, -2.9], [0.9, 0.26, 0.3], S.black, { bevel: 0.05 });
  b.box([-0.55, floor + 0.34, -2.2], [0.5, 0.14, 0.46], S.seat, { bevel: 0.04 });
  b.box([-0.55, floor + 0.76, -1.96], [0.5, 0.8, 0.12], S.seat, { bevel: 0.05, rx: 0.14 });
  b.isStandIn = false;
  buildBay(kit, { z0: -4.3, z1: -3.26, hw: 0.64, floor: -0.62, top: 0.02, engine: true, accent: 0xd8a01a });

  const ball = new PartBuilder();
  football(ball, 0.17);
  const items: Stowed[] = Array.from({ length: 22 }, (_, i): Stowed => ({
    gate: 'trunk',
    at: [((i * 0.37) % 1.5) - 0.75, floor + 0.18 + Math.floor(i / 8) * 0.34, 4.25 - ((i * 0.53) % 1.3)],
    turn: i * 2.4,
    out: [Math.sin(i * 2.1) * 0.5, 0.5, 1],
  }));

  return {
    ...bakeParts(kit),
    wheel: buildWheel({ radius: 0.48, width: 0.3, rim: 0.56, spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.03, dishRim: 0.07, hubRadius: 0.09, spoke: surf(0x1b1c1e, 0.5, 0.3), lip: surf(0x1b1c1e, 0.5, 0.3), hub: S.steel, cap: S.steel, segments: 22 }),
    strut: buildStrut(0x3a3d42),
    livery: {
      y0: -1.0,
      y1: 1.18,
      isLarge: true,
      flank: (l) => {
        l.text('DETENTION 66', 1.2, -0.11, 0.17, '#17181a', '900', 1.9);
        l.text('UNIFIED SCHOOL OF HARD KNOCKS', 1.2, 0.9, 0.12, '#17181a', '900', 3.6);
        l.text('66', -3.72, -0.22, 0.24, '#17181a', '900');
      },
      top: (l) => {
        l.across('66', 2.4, 1.5, '#17181a');
        l.across('HOW’S MY FALLING?', 3.6, 0.21, '#d3201c', 1.9);
      },
    },
    hinge: { hood: [0, 0.2, -3.2], trunk: [1.0, 0, 4.5], doorR: [1.12, 0, -2.7] },
    gateSwings: true,
    engine: [0, -0.1, -3.8],
    exhausts: [[0.5, -1.06, 4.57]],
    loads: [{ mesh: ball.build(), half: [0.17, 0.17, 0.17], bounce: 0.72, items }],
    wheelSet: [
      { of: 0, dx: 0, dz: 0 },
      { of: 1, dx: 0, dz: 0 },
      ...([2, 3] as const).flatMap((of) => [{ of, dx: 0, dz: 0 }, { of, dx: 0.33, dz: 0 }]),
    ],
    suspension: { mountX: 0.55, mountY: -0.7, armX: 0.15, armY: -1.08, springRadius: 0.07 },
    chipColors: [color, 0x17181a, 0xf1efe6],
  };
}
