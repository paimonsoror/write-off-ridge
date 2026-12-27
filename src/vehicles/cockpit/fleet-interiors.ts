import type { CarModelId } from '../../shared/contract.ts';
import type { CabinFrame } from '../mesh/cabin.ts';
import type { V3 } from '../mesh/geo.ts';
import { place } from '../mesh/part-builder.ts';
import type { Surf } from '../mesh/surfaces.ts';
import { duck } from '../mesh/clutter.ts';
import { C, circle, CockpitKit, m } from './cockpit-kit.ts';
import type { CockpitData, LiningStyle } from './cockpit-kit.ts';
import { BONE, GRAIN, VALUE } from './cockpit-materials.ts';
import { AMBER, faceAt, GREEN, hang, hGate, lamps, onScreen, RED, rpmOn, speedo, speedOn, tacho, tunnel } from './fittings.ts';
import type { Section } from './fittings.ts';
import { GaugeSheet } from './gauge-sheet.ts';
import type { DialStyle } from './gauge-sheet.ts';
import { SEATS } from './seats.ts';

interface CabStyle {
  model: CarModelId;
  lining: Omit<LiningStyle, 'doorZ' | 'floor'> & { doorZ: number; floor: number };
  /** Dash top, face and underside, and the panel the dials sit in. */
  pad: Surf;
  face: Surf;
  low: Surf;
  binnacle: Surf;
  /** How far the dash top is below the eye, and how far ahead of it the face is. */
  drop: number;
  reach: number;
  dials: DialStyle;
  topKmh: number;
  redline: number;
  idle: number;
  wheel: { radius: number; grip: number; tilt: number; rim: Surf; hub: Surf; lock: number };
  seat: { main: Surf; insert: Surf; height: number; headrest: boolean };
  /** Where the gear lever stands, from the eye. */
  gears: number;
}

/** Handles for whatever a cab adds of its own. */
interface Cab {
  k: CockpitKit;
  section: Section;
  /** Point on the dash face, `y` up from the middle of the dials. */
  on: (x: number, y: number, proud?: number) => { at: V3; tilt: number };
  /** Point on the dash top. */
  top: (x: number, back: number) => V3;
}

/** The common ground of all the big cabs: a dash, two dials, a wheel and somewhere to sit. */
function cab(frame: CabinFrame, o: CabStyle, dress: (c: Cab) => void, charm: (k: CockpitKit) => void): CockpitData {
  const [ex, ey, ez] = SEATS[o.model].eye;
  const k = new CockpitKit(frame, [ex, ey, ez]);
  const { b, sheet } = k;
  k.lining(o.lining);
  const top = ey - o.drop;
  const face = ez - o.reach;
  const wide = frame.cowl[frame.cowl.length - 1]![0];
  const section: Section = () => [[face - 0.09, top + 0.004], [face - 0.025, top], [face, top - 0.022], [face + 0.022, top - 0.15], [face + 0.005, top - 0.19], [face - 0.04, top - 0.36]];
  const xs = [-0.75, -0.5, -0.25, -0.02, 0.22, 0.46, 0.7].map((f) => f * wide);
  k.dash([...xs, ex].sort((p, q) => p - q), section, (row) => (row <= 2 ? o.pad : row === 3 ? o.face : o.low));

  // Dials, in a panel let into the face.
  const y = top - 0.088;
  const lean = faceAt(section, ex, y).tilt - 0.02;
  const r = 0.068;
  const base = faceAt(section, ex, y, 0.012).at;
  k.slab(base, lean, 0, [0.42, 0.165, 0.03], o.binnacle, 0.008);
  k.part(BONE.dash, () => b.box([ex, top + 0.012, face + 0.012], [0.46, 0.03, 0.12], o.pad, { bevel: 0.012 }));
  const kmh = speedo(o.topKmh, o.topKmh > 200 ? 40 : 20, o.topKmh > 200 ? 4 : 2);
  const rev = tacho(Math.ceil(o.redline * 1.25), o.redline);
  const spot = (x: number, up = 0, out = 0.004): V3 => place(base, lean)([x, up, out]);
  for (const x of [-0.094, 0.094]) k.pod(spot(x), lean, 0, r, 0.012, C.black, C.chrome);
  k.dial('big0', BONE.speed, spot(-0.094), lean, 0, r, kmh, o.dials, RED, speedOn(kmh));
  k.dial('big1', BONE.rpm, spot(0.094), lean, 0, r, rev, o.dials, RED, rpmOn(rev, o.idle));
  sheet.digit(VALUE.gear, spot(0.094, -r * 0.66, 0.006), lean, 0, 0.029, AMBER);
  lamps(k, (i) => spot(0, 0.058 - i * 0.0232, 0.003), lean, 0, 0.0175);
  sheet.fracture(spot(-0.094), lean, 0, 0.066, 13);
  sheet.fracture(spot(0.094), lean, 0, 0.066, 57);

  // Glove box, the part of the dash that lets go first.
  const gx = wide * 0.58;
  const g = faceAt(section, gx, y, 0.004);
  const flap: V3 = [gx, y - 0.062, g.at[2]];
  k.part(BONE.flap, () => {
    b.box(g.at, [0.36, 0.124, 0.012], o.face, { bevel: 0.004, rx: g.tilt });
    b.within(place(g.at, g.tilt), () => b.box([0, 0.036, 0.008], [0.07, 0.014, 0.012], C.chrome, { bevel: 0.003 }));
  });

  const wheel = { at: [ex, y - 0.012 - o.wheel.tilt * 0.05, ez - 0.4] as V3, tilt: o.wheel.tilt, lock: o.wheel.lock };
  const w = o.wheel;
  k.rim(circle(w.radius, 32), w.grip, w.rim);
  k.part(BONE.wheel, () => {
    for (const a of [90, 270, 180]) {
      b.within(place([0, 0, 0], 0, 0, (-a * Math.PI) / 180), () => b.box([0, w.radius * 0.55, -0.014], [0.034, w.radius * 0.82, 0.012], w.hub, { bevel: 0.004, rx: 0.08 }));
    }
    b.lathe([[-0.06, 0.05], [-0.02, 0.062], [-0.004, 0.056], [0.002, 0.03], [0.003, 0]], 18, w.hub);
  });
  k.column(wheel.at, wheel.tilt);

  const mirror = onScreen(k, 0.84);
  k.mirror(mirror, 0.2, 0.05);
  const head = frame.header[0]!;
  k.visors([Math.min(0.42, wide * 0.42), head[1] + 0.004, head[2] + 0.03], 0.34, 0.12, o.lining.pillar);
  k.part(BONE.charm, () => charm(k));

  const sx = -ex;
  k.seat(sx, ez - 0.2, o.seat.height, o.seat.main, o.seat.insert, o.seat.headrest);
  const lever: V3 = [ex + 0.4, o.lining.floor + 0.24, ez - 0.36];
  tunnel(k, lever[0], face - 0.02, ez + 0.05, 0.18, lever[1] - 0.02, o.low);
  k.part(BONE.lever, () => {
    const h = Math.max(0.16, y - lever[1] - 0.06);
    b.tube([[0, 0, 0], [-0.01, h * 0.6, 0.02], [-0.01, h, 0.02]], 0.009, C.steel, 6);
    b.within(place([-0.01, h + 0.018, 0.02], -Math.PI / 2), () => b.lathe([[-0.026, 0], [-0.018, 0.018], [0, 0.027], [0.018, 0.019], [0.026, 0]], 12, C.black));
  });

  dress({
    k,
    section,
    on: (x, up, proud = 0.007) => faceAt(section, x, y + up, proud),
    top: (x, back) => [x, top + 0.004, face - 0.03 - back],
  });
  return k.build({ wheel, charm: hang(mirror), flap, visor: [Math.min(0.42, wide * 0.42), head[1] + 0.004, head[2] + 0.03], mirror, lever: { at: lever, pose: hGate(Math.min(3, Math.ceil(o.gears / 2))) }, dashFace: face });
}

/** Screen in the middle of the dash with something to read on it. */
function display({ k, on }: Cab, x: number, w: number, back: string, ink: string, lines: readonly string[]): void {
  const { at, tilt } = on(x, 0.012, 0.014);
  k.slab(at, tilt, -0.12, [w + 0.02, w * 0.5625 + 0.02, 0.026], C.gloss, 0.006);
  k.sheet.paint('screen', (ctx, a) => {
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, 1, a);
    ctx.fillStyle = ink;
    lines.forEach((line, i) => GaugeSheet.write(ctx, line, 0.5, (a * (i + 0.75)) / (lines.length + 0.5), Math.min(0.17, 1.5 / Math.max(6, ...lines.map((l) => l.length)))));
  });
  k.sheet.picture('screen', place(at, tilt, -0.12)([0, 0, 0.001]), tilt, -0.12, w);
}

/** Row of knobs or toggles along the dash. */
function switches({ k, on }: Cab, x0: number, y: number, n: number, pitch: number, cap: Surf): void {
  for (let i = 0; i < n; i++) {
    const { at, tilt } = on(x0 + i * pitch, y);
    k.part(BONE.dash, () => k.knob(at, 0.012, 0.014, tilt, 0, C.black, cap));
    k.sheet.patch(on(x0 + i * pitch, y + 0.024, 0.009).at, tilt, 0, 0.013, 0.006, i % 3 ? GREEN : AMBER);
  }
}

const string = m(0xeee6d2, 0.8);
const DARK: DialStyle = { face: '#15171b', ink: '#f1efe6', red: '#ff4a2a' };
const PALE: DialStyle = { face: '#efe9d8', ink: '#1b1c1f', red: '#cf2a16', font: '900' };

// ------------------------------------------------------------------ the school run

function family(frame: CabinFrame): CockpitData {
  const sand = m(0x9a8f7b, 0.8, 0, GRAIN.leather);
  const slate = m(0x3a4046, 0.8, 0, GRAIN.leather);
  return cab(
    frame,
    {
      model: 'family_suv',
      lining: { pillar: m(0xc9c1ae, 0.85, 0, GRAIN.cloth), roof: m(0xd6cfbd, 0.95, 0, GRAIN.cloth), card: sand, insert: slate, cap: slate, floorSurf: m(0x3b3a37, 0.95, 0, GRAIN.cloth), floor: -0.44, opener: 'switch', doorZ: -0.86 },
      pad: slate, face: sand, low: slate, binnacle: C.black,
      drop: 0.23, reach: 0.67,
      dials: DARK, topKmh: 220, redline: 6.2, idle: 750,
      wheel: { radius: 0.185, grip: 0.015, tilt: 0.38, rim: m(0x2b2a2a, 0.75, 0, GRAIN.leather), hub: slate, lock: 2.4 },
      seat: { main: sand, insert: m(0x7f7462, 0.9, 0, GRAIN.cloth), height: 0.5, headrest: true },
      gears: 6,
    },
    (c) => {
      const { k, top } = c;
      const { b } = k;
      display(c, 0.02, 0.17, '#163a4a', '#e8f6ff', ['ARE WE', 'THERE YET?', 'ASKED: 41']);
      k.vent([0.02, c.on(0, -0.052).at[1], c.on(0, -0.052).at[2]], 0.2, 0.034, c.on(0, -0.05).tilt);
      k.cargo(() => {
        // Juice carton, a dinosaur nobody will miss, and yesterday's banana.
        const juice = top(0.2, 0.07);
        b.box([juice[0], juice[1] + 0.045, juice[2]], [0.045, 0.09, 0.03], m(0xf08a24, 0.5), { bevel: 0.003, ry: 0.3 });
        b.tube([[juice[0], juice[1] + 0.088, juice[2]], [juice[0] + 0.012, juice[1] + 0.13, juice[2] + 0.01]], 0.0025, m(0xf4f4f4, 0.5), 5);
        const dino = top(0.36, 0.06);
        const green = m(0x57b04a, 0.6);
        b.box([dino[0], dino[1] + 0.045, dino[2]], [0.09, 0.05, 0.04], green, { bevel: 0.015, ry: -0.5 });
        b.within(place(dino, 0, -0.5), () => {
          b.tube([[-0.03, 0.05, 0], [-0.065, 0.1, 0], [-0.09, 0.105, 0]], 0.012, green, 6);
          b.tube([[0.04, 0.045, 0], [0.09, 0.02, 0]], 0.008, green, 5);
          for (const x of [-0.028, 0.028]) for (const z of [-0.012, 0.012]) b.box([x, 0.012, z], [0.014, 0.03, 0.012], green);
        });
        const fruit = top(0.52, 0.05);
        b.tube([[fruit[0] - 0.06, fruit[1] + 0.02, fruit[2]], [fruit[0], fruit[1] + 0.012, fruit[2] + 0.02], [fruit[0] + 0.06, fruit[1] + 0.024, fruit[2]]], 0.014, m(0xe8c53a, 0.6), 6);
        b.box([top(-0.12, 0.08)[0], top(-0.12, 0.08)[1] + 0.004, top(-0.12, 0.08)[2]], [0.12, 0.004, 0.16], m(0xf7f4ea, 0.8), { ry: 0.25 });
      });
    },
    ({ b }) => {
      // Laminated drawing of the family, possibly.
      b.tube([[0, 0, 0], [0, -0.05, 0]], 0.0016, string, 4);
      b.box([0, -0.09, 0], [0.075, 0.08, 0.003], m(0xf7f4ea, 0.4));
      for (const [i, h] of [0.05, 0.042, 0.026, 0.022].entries()) {
        b.box([-0.024 + i * 0.016, -0.122 + h / 2, 0.002], [0.006, h, 0.002], m([0xd8443c, 0x3e77c8, 0x57b04a, 0xf08a24][i]!, 0.6));
        b.box([-0.024 + i * 0.016, -0.118 + h, 0.002], [0.011, 0.011, 0.002], m(0xf0c49a, 0.6));
      }
    },
  );
}

// ------------------------------------------------------------------ the work truck

function crew(frame: CabinFrame): CockpitData {
  const slab = m(0x3a3733, 0.75, 0, GRAIN.leather);
  const tan = m(0x8a6a48, 0.8, 0, GRAIN.leather);
  const steel = m(0x6b6f75, 0.5, 0.5, GRAIN.metal);
  return cab(
    frame,
    {
      model: 'crew_cab',
      lining: { pillar: slab, roof: m(0x8f897c, 0.95, 0, GRAIN.cloth), card: slab, insert: tan, cap: slab, floorSurf: m(0x2b2622, 0.95), floor: -0.42, opener: 'switch', doorZ: -1.2 },
      pad: slab, face: steel, low: slab, binnacle: C.black,
      drop: 0.23, reach: 0.68,
      dials: PALE, topKmh: 200, redline: 3.4, idle: 700,
      wheel: { radius: 0.2, grip: 0.016, tilt: 0.42, rim: m(0x26231f, 0.7, 0, GRAIN.leather), hub: slab, lock: 2.6 },
      seat: { main: tan, insert: m(0x6d533a, 0.9, 0, GRAIN.cloth), height: 0.54, headrest: true },
      gears: 6,
    },
    (c) => {
      const { k, top } = c;
      const { b } = k;
      display(c, 0.02, 0.16, '#1c1a16', '#ffb43a', ['LUNCH', 'IN 4 H 12 M']);
      switches(c, -0.05, -0.05, 4, 0.045, C.chrome);
      k.cargo(() => {
        const hat = top(0.3, 0.09);
        const yellow = m(0xf4bd1b, 0.4);
        b.within(place([hat[0], hat[1], hat[2]], -Math.PI / 2, 0, 0), () => {
          b.lathe([[0.002, 0.105], [0.01, 0.1], [0.014, 0.084], [0.05, 0.074], [0.075, 0.045], [0.082, 0]], 14, yellow);
        });
        b.box([hat[0], hat[1] + 0.045, hat[2]], [0.018, 0.084, 0.13], yellow, { bevel: 0.006 });
        const mug = top(0.52, 0.06);
        b.within(place(mug, -Math.PI / 2), () => b.lathe([[0, 0.03], [0.12, 0.034], [0.125, 0.026], [0.13, 0]], 12, (i) => (i ? C.black : C.steel)));
        const plan = top(-0.62, 0.04);
        b.tube([[plan[0] - 0.02, plan[1] + 0.02, plan[2]], [plan[0] + 0.24, plan[1] + 0.02, plan[2] - 0.06]], 0.018, m(0xe9e4d2, 0.8), 8);
      });
    },
    ({ b }) => {
      // Tape measure on a hook.
      b.tube([[0, 0, 0], [0, -0.05, 0]], 0.0016, C.steel, 4);
      b.box([0, -0.078, 0], [0.05, 0.05, 0.026], m(0xf4bd1b, 0.4), { bevel: 0.01 });
      b.box([0.03, -0.11, 0], [0.012, 0.05, 0.003], m(0xf7efc9, 0.5));
    },
  );
}

// ------------------------------------------------------------------ Dolores

function bigRig(frame: CabinFrame): CockpitData {
  const wine = m(0x6e2630, 0.65, 0, GRAIN.leather);
  const wood = m(0x7d4a24, 0.35);
  const cream = m(0xe6d9bd, 0.8, 0, GRAIN.leather);
  return cab(
    frame,
    {
      model: 'semi',
      lining: { pillar: wine, roof: m(0xd8c8a4, 0.9, 0, GRAIN.leather), card: wine, insert: cream, cap: wine, floorSurf: m(0x2a1c1c, 0.9), floor: -0.72, opener: 'crank', doorZ: -1.24 },
      pad: wine, face: wood, low: m(0x2a1518, 0.8, 0, GRAIN.leather), binnacle: C.chrome,
      drop: 0.34, reach: 0.62,
      dials: PALE, topKmh: 180, redline: 2.1, idle: 550,
      wheel: { radius: 0.235, grip: 0.0145, tilt: 0.78, rim: m(0x5a3218, 0.3), hub: C.chrome, lock: 3 },
      seat: { main: wine, insert: cream, height: 0.62, headrest: true },
      gears: 8,
    },
    (c) => {
      const { k, top, on } = c;
      const { b } = k;
      display(c, 0.0, 0.14, '#0d1a10', '#7dff9a', ['CH 19', 'QUACK QUACK']);
      switches(c, -0.12, -0.056, 7, 0.042, C.chrome);
      // Two chrome-ringed gauges for things best not looked at.
      for (const x of [0.17, 0.27]) {
        const { at, tilt } = on(x, 0.01);
        k.part(BONE.dash, () => k.roundVent(at, 0.036, tilt, 0, C.chrome));
      }
      k.cargo(() => {
        [[-0.12, 0.09, 0.4], [0.1, 0.1, -0.3], [0.3, 0.08, 0.2], [0.52, 0.09, -0.5]].forEach(([x, h, turn], i) => {
          const p = top(x!, 0.02 + (i % 2) * 0.015);
          b.within(place(p, 0, turn! + (i % 2 ? 0 : Math.PI)), () => duck(b, h!));
        });
      });
      k.part(BONE.fixed, () => {
        // Chain for the air horn.
        const h = frame.header[0]!;
        b.tube([[-0.25, h[1] + 0.02, h[2] + 0.12], [-0.25, h[1] - 0.12, h[2] + 0.13]], 0.004, C.chrome, 5);
        b.box([-0.25, h[1] - 0.14, h[2] + 0.13], [0.05, 0.02, 0.02], C.chrome, { bevel: 0.006 });
      });
    },
    ({ b }) => {
      b.tube([[0, 0, 0], [0, -0.05, 0]], 0.0016, string, 4);
      for (const [x, z, a] of [[-0.028, 0, 0.2], [0.03, 0.01, -0.2]] as const) {
        b.box([x, -0.082, z], [0.052, 0.052, 0.052], m(0xf3f0e6, 0.95, 0, GRAIN.cloth), { bevel: 0.008, rz: a });
        for (const s of [-0.012, 0.012]) b.box([x + s, -0.082 + s, z + 0.0265], [0.01, 0.01, 0.002], C.black, { rz: a });
      }
    },
  );
}

// ------------------------------------------------------------------ the bus

function bus(frame: CabinFrame, paint: number): CockpitData {
  const grey = m(0x565b60, 0.7, 0, GRAIN.metal);
  const body = m(paint, 0.4);
  const green = m(0x3f6b4c, 0.75, 0, GRAIN.leather);
  return cab(
    frame,
    {
      model: 'school_bus',
      lining: { pillar: m(0xc9c5b2, 0.6, 0, GRAIN.metal), roof: m(0xdedac8, 0.7, 0, GRAIN.metal), card: grey, insert: m(0x43474b, 0.8), cap: grey, floorSurf: m(0x1f2123, 0.9), floor: -0.6, opener: 'crank', doorZ: -2.62 },
      pad: C.soft, face: grey, low: C.black, binnacle: C.black,
      drop: 0.27, reach: 0.62,
      dials: DARK, topKmh: 160, redline: 2.6, idle: 650,
      wheel: { radius: 0.235, grip: 0.0125, tilt: 0.86, rim: m(0x1b1b1d, 0.5), hub: C.black, lock: 3 },
      seat: { main: green, insert: green, height: 0.6, headrest: false },
      gears: 5,
    },
    (c) => {
      const { k, top } = c;
      const { b } = k;
      display(c, 0.04, 0.15, '#241205', '#ff9b2a', ['NOW ABOARD', '0', 'SIT DOWN']);
      switches(c, -0.12, -0.054, 8, 0.04, m(0xd8281f, 0.4));
      k.cargo(() => {
        // Register, whistle, and an apple from someone who wants something.
        const list = top(0.26, 0.06);
        b.box([list[0], list[1] + 0.006, list[2]], [0.15, 0.008, 0.11], m(0x7a5236, 0.7), { ry: -0.2 });
        b.box([list[0], list[1] + 0.012, list[2]], [0.135, 0.004, 0.1], m(0xf7f4ea, 0.8), { ry: -0.2 });
        const apple = top(0.46, 0.05);
        b.within(place([apple[0], apple[1], apple[2]], -Math.PI / 2), () => {
          b.lathe([[0, 0.016], [0.014, 0.034], [0.036, 0.042], [0.058, 0.034], [0.066, 0.014], [0.058, 0]], 12, m(0xc8201a, 0.25));
          b.tube([[0, 0, 0.058], [0.005, 0, 0.078]], 0.003, m(0x5a3a1c, 0.8), 4);
        });
      });
      k.part(BONE.fixed, () => {
        // Handle that works the folding door.
        b.tube([[-0.08, -0.58, -2.9], [-0.08, -0.12, -2.84], [0.04, -0.1, -2.8]], 0.012, C.chrome, 6);
        b.box([0.06, -0.1, -2.79], [0.06, 0.035, 0.035], C.black, { bevel: 0.01 });
        // The big mirror for watching the back row.
        const h = frame.header[0]!;
        b.box([-0.1, h[1] - 0.02, h[2] + 0.08], [0.7, 0.12, 0.02], C.mirror, { rx: 0.25 });
        b.box([-0.1, h[1] - 0.02, h[2] + 0.07], [0.73, 0.145, 0.016], body, { rx: 0.25, bevel: 0.006 });
      });
    },
    ({ b }) => {
      const red = m(0xd8281f, 0.4);
      b.tube([[0, 0, 0], [0.004, -0.06, 0]], 0.0018, red, 4);
      b.within(place([0, -0.08, 0], 0, Math.PI / 2), () => b.lathe([[-0.013, 0], [-0.013, 0.019], [0.013, 0.019], [0.013, 0]], 12, C.chrome));
      b.box([0.026, -0.067, 0], [0.034, 0.012, 0.02], C.chrome, { bevel: 0.003 });
    },
  );
}

// ------------------------------------------------------------------ Dunroamin

function camper(frame: CabinFrame): CockpitData {
  const mustard = m(0xb8862f, 0.8, 0, GRAIN.leather);
  const walnut = m(0x6b4425, 0.4);
  const oat = m(0xcdbd98, 0.9, 0, GRAIN.cloth);
  return cab(
    frame,
    {
      model: 'motorhome',
      lining: { pillar: oat, roof: m(0xe0d6bd, 0.95, 0, GRAIN.cloth), card: walnut, insert: mustard, cap: walnut, floorSurf: m(0xa4572a, 1, 0, GRAIN.cloth), floor: -0.64, opener: 'crank', doorZ: -1.86 },
      pad: m(0x4a3524, 0.75, 0, GRAIN.leather), face: walnut, low: m(0x2f2119, 0.85, 0, GRAIN.leather), binnacle: C.black,
      drop: 0.3, reach: 0.64,
      dials: PALE, topKmh: 160, redline: 4.2, idle: 700,
      wheel: { radius: 0.225, grip: 0.013, tilt: 0.8, rim: m(0x2c211a, 0.5), hub: walnut, lock: 3 },
      seat: { main: mustard, insert: oat, height: 0.62, headrest: true },
      gears: 5,
    },
    (c) => {
      const { k, top } = c;
      const { b } = k;
      display(c, 0.02, 0.17, '#1d3323', '#e9ffd8', ['IN 400 M', 'LOSE A WALL']);
      switches(c, -0.08, -0.054, 5, 0.044, C.chrome);
      k.cargo(() => {
        // The gnome has seen every motorway cafe in the land.
        const gnome = top(0.3, 0.1);
        b.within(place(gnome, -Math.PI / 2), () => {
          b.lathe([[0, 0.034], [0.03, 0.04], [0.07, 0.03], [0.075, 0]], 12, m(0x3a6fb0, 0.6));
          b.lathe([[0.068, 0.02], [0.085, 0.028], [0.105, 0.024], [0.11, 0]], 12, m(0xf0b890, 0.6));
          b.lathe([[0.1, 0.031], [0.13, 0.021], [0.185, 0]], 12, m(0xd0342c, 0.55));
        });
        b.box([gnome[0], gnome[1] + 0.068, gnome[2] + 0.026], [0.04, 0.046, 0.016], m(0xf4f1e6, 0.9), { bevel: 0.007 });
        b.box([gnome[0], gnome[1] + 0.092, gnome[2] + 0.029], [0.011, 0.011, 0.012], m(0xe88a70, 0.6), { bevel: 0.004 });
        // Map, folded by someone who was angry at the time.
        const map = top(0.54, 0.08);
        for (let i = 0; i < 5; i++) b.box([map[0] - 0.08 + i * 0.045, map[1] + 0.014, map[2]], [0.05, 0.003, 0.13], m(i % 2 ? 0xd9e6c4 : 0xf2eeda, 0.85), { rz: i % 2 ? 0.45 : -0.45, ry: 0.12 });
        const mug = top(-0.16, 0.07);
        b.within(place(mug, -Math.PI / 2), () => b.lathe([[0, 0.032], [0.085, 0.034], [0.085, 0.028], [0.06, 0]], 14, (i) => (i > 1 ? m(0x3c2415, 0.3) : m(0xf6efe0, 0.35))));
        b.tube([[mug[0] + 0.033, mug[1] + 0.07, mug[2]], [mug[0] + 0.058, mug[1] + 0.056, mug[2]], [mug[0] + 0.055, mug[1] + 0.026, mug[2]], [mug[0] + 0.032, mug[1] + 0.018, mug[2]]], 0.005, m(0xf6efe0, 0.35), 6);
      });
    },
    ({ b }) => {
      // Smells of forest, and of whatever is under the bed.
      b.tube([[0, 0, 0], [0, -0.05, 0]], 0.0014, string, 4);
      for (const [y, w] of [[-0.062, 0.03], [-0.08, 0.05], [-0.1, 0.07]] as const) b.box([0, y, 0], [w, 0.022, 0.004], m(0x2f8f46, 0.7), { bevel: 0.0015 });
      b.box([0, -0.12, 0], [0.014, 0.022, 0.004], m(0x7a4a24, 0.8));
    },
  );
}

// ------------------------------------------------------------------ the front end of prom night

function chauffeur(frame: CabinFrame): CockpitData {
  const night = m(0x1c1d22, 0.7, 0, GRAIN.leather);
  const ivory = m(0xe0d3b8, 0.7, 0, GRAIN.leather);
  const burr = m(0x5a2f1a, 0.22);
  const gold = m(0xe0b04a, 0.25, 0.9);
  return cab(
    frame,
    {
      model: 'stretch_limo',
      lining: { pillar: ivory, roof: m(0xe9e0cc, 0.95, 0, GRAIN.cloth), card: night, insert: ivory, cap: burr, floorSurf: m(0x3b1220, 1, 0, GRAIN.cloth), floor: -0.36, opener: 'switch', doorZ: -2.26 },
      pad: night, face: burr, low: night, binnacle: C.black,
      drop: 0.2, reach: 0.62,
      dials: PALE, topKmh: 220, redline: 5.6, idle: 600,
      wheel: { radius: 0.19, grip: 0.012, tilt: 0.38, rim: ivory, hub: burr, lock: 2.6 },
      seat: { main: night, insert: ivory, height: 0.5, headrest: true },
      gears: 6,
    },
    (c) => {
      const { k, top, on } = c;
      const { b } = k;
      display(c, 0.02, 0.16, '#1c0f1e', '#ff8fd0', ['PARTITION UP', 'I SAW NOTHING']);
      switches(c, -0.05, -0.05, 4, 0.045, gold);
      const clock = on(0.2, 0.01);
      k.part(BONE.dash, () => k.roundVent(clock.at, 0.032, clock.tilt, 0, gold));
      k.cargo(() => {
        // Cap, corsage, and the bill for the carpet.
        const cap = top(0.4, 0.09);
        b.within(place(cap, -Math.PI / 2), () => b.lathe([[0.008, 0.07], [0.035, 0.074], [0.05, 0.098], [0.062, 0.092], [0.068, 0]], 16, (i) => (i === 0 ? C.gloss : night)));
        b.box([cap[0], cap[1] + 0.012, cap[2] + 0.078], [0.12, 0.006, 0.05], C.gloss, { bevel: 0.002, rx: 0.2 });
        b.box([cap[0], cap[1] + 0.036, cap[2] + 0.078], [0.022, 0.018, 0.006], gold, { bevel: 0.003 });
        const posy = top(0.62, 0.05);
        for (let i = 0; i < 5; i++) b.box([posy[0] + Math.cos(i * 1.26) * 0.02, posy[1] + 0.022, posy[2] + Math.sin(i * 1.26) * 0.02], [0.026, 0.022, 0.026], m(i % 2 ? 0xff7fb6 : 0xffd0e2, 0.7), { bevel: 0.008, ry: i });
        b.box([posy[0], posy[1] + 0.006, posy[2]], [0.08, 0.008, 0.03], m(0x3f8f4c, 0.8), { bevel: 0.003, ry: 0.4 });
        const bill = top(0.03, 0.06);
        b.box([bill[0], bill[1] + 0.003, bill[2]], [0.08, 0.003, 0.15], m(0xf8f5ea, 0.85), { ry: -0.3 });
      });
    },
    ({ b }) => {
      // The big one is in the back. This is the demonstration model.
      b.tube([[0, 0, 0], [0, -0.055, 0]], 0.0014, C.chrome, 4);
      const rows = 7;
      const round = 12;
      const ball = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: round + 1 }, (_, i): V3 => {
        const [a, t] = [(j / rows) * Math.PI, (i / round) * Math.PI * 2];
        return [Math.sin(a) * Math.cos(t) * 0.032, -0.087 + Math.cos(a) * 0.032, Math.sin(a) * Math.sin(t) * 0.032];
      }));
      b.grid(ball, (i, j) => ((i * 5 + j * 3) % 7 < 2 ? m(0xc8b4ff, 0.1, 1) : C.mirror), { out: [0, -0.087, 0] });
    },
  );
}

// ------------------------------------------------------------------ Ladder 13

function engineCrew(frame: CabinFrame, paint: number): CockpitData {
  const red = m(paint, 0.4);
  const slate = m(0x33363b, 0.75, 0, GRAIN.leather);
  const plate = m(0xa4a9ae, 0.4, 0.7, GRAIN.metal);
  const yellow = m(0xf4bd1b, 0.4);
  return cab(
    frame,
    {
      model: 'fire_engine',
      lining: { pillar: slate, roof: m(0xb9bcbf, 0.85, 0, GRAIN.cloth), card: red, insert: slate, cap: slate, floorSurf: plate, floor: -0.6, opener: 'crank', doorZ: -3.84 },
      pad: slate, face: red, low: C.black, binnacle: C.black,
      drop: 0.3, reach: 0.62,
      dials: DARK, topKmh: 180, redline: 2.4, idle: 600,
      wheel: { radius: 0.222, grip: 0.0145, tilt: 0.78, rim: m(0x1b1b1d, 0.5), hub: C.black, lock: 3 },
      seat: { main: slate, insert: m(0x26282c, 0.9, 0, GRAIN.cloth), height: 0.64, headrest: true },
      gears: 6,
    },
    (c) => {
      const { k, top } = c;
      const { b } = k;
      display(c, 0.02, 0.18, '#2a0808', '#ffd23a', ['FIRE AT:', 'OUR OWN', 'STATION']);
      switches(c, -0.14, -0.056, 8, 0.042, m(0xf4f1e8, 0.4));
      k.cargo(() => {
        const hat = top(0.32, 0.1);
        b.within(place(hat, -Math.PI / 2), () => b.lathe([[0.004, 0.115], [0.012, 0.11], [0.018, 0.085], [0.06, 0.074], [0.09, 0.044], [0.098, 0]], 16, yellow));
        b.box([hat[0], hat[1] + 0.05, hat[2] + 0.075], [0.05, 0.055, 0.008], red, { bevel: 0.003, rx: -0.25 });
        b.box([hat[0], hat[1] + 0.055, hat[2]], [0.014, 0.096, 0.13], yellow, { bevel: 0.005 });
        // Spotted dog, plastic, thoroughly unimpressed.
        const dog = top(0.56, 0.07);
        const coat = m(0xf6f4ee, 0.5);
        b.within(place(dog, 0, -0.5), () => {
          b.box([0, 0.036, -0.012], [0.04, 0.07, 0.05], coat, { bevel: 0.014, rx: -0.25 });
          b.box([0, 0.088, 0.004], [0.038, 0.036, 0.04], coat, { bevel: 0.012 });
          b.box([0, 0.08, 0.03], [0.02, 0.018, 0.024], coat, { bevel: 0.007 });
          b.box([0, 0.087, 0.043], [0.009, 0.008, 0.006], C.black, { bevel: 0.002 });
          for (const s of [-1, 1]) {
            b.box([s * 0.022, 0.09, -0.002], [0.008, 0.03, 0.018], C.black, { bevel: 0.003 });
            b.box([s * 0.01, 0.096, 0.0245], [0.006, 0.007, 0.003], C.black);
            b.box([s * 0.013, 0.02, 0.022], [0.012, 0.04, 0.014], coat, { bevel: 0.005 });
          }
          for (const [x, y, z] of [[0.0205, 0.04, -0.01], [-0.0205, 0.052, -0.02], [0.0205, 0.06, -0.026], [-0.0205, 0.028, 0]] as const) b.box([x, y, z], [0.002, 0.012, 0.012], C.black, { rx: 0.7 });
        });
      });
      k.part(BONE.fixed, () => {
        // Cord for the siren.
        const h = frame.header[0]!;
        b.tube([[-0.22, h[1] + 0.02, h[2] + 0.12], [-0.22, h[1] - 0.14, h[2] + 0.13]], 0.004, red, 5);
        b.within(place([-0.22, h[1] - 0.165, h[2] + 0.13], -Math.PI / 2), () => b.lathe([[-0.03, 0], [-0.02, 0.016], [0.02, 0.012], [0.03, 0]], 10, red));
      });
    },
    ({ b }) => {
      // In case of fire.
      b.tube([[0, 0, 0], [0, -0.045, 0]], 0.0016, C.chrome, 4);
      b.within(place([0, -0.12, 0], -Math.PI / 2), () => b.lathe([[0, 0], [0, 0.018], [0.05, 0.018], [0.058, 0.008], [0.068, 0.008], [0.068, 0]], 12, (i) => (i > 2 ? C.black : red)));
      b.tube([[0.004, -0.056, 0], [0.026, -0.064, 0], [0.024, -0.1, 0]], 0.003, C.black, 5);
      b.box([0, -0.092, 0.0185], [0.018, 0.02, 0.002], m(0xf6f4ee, 0.6));
    },
  );
}

// ------------------------------------------------------------------ Brain Freeze

function parlour(frame: CabinFrame, paint: number): CockpitData {
  const pink = m(paint, 0.45);
  const mint = m(0x8fd6c0, 0.5);
  const cream = m(0xf4ead4, 0.75, 0, GRAIN.leather);
  const waffle = m(0xd19a4b, 0.75);
  return cab(
    frame,
    {
      model: 'ice_cream_truck',
      lining: { pillar: cream, roof: m(0xf6f0e2, 0.9, 0, GRAIN.cloth), card: mint, insert: cream, cap: pink, floorSurf: m(0x5a4a50, 0.9), floor: -0.52, opener: 'crank', doorZ: -1.64 },
      pad: pink, face: mint, low: cream, binnacle: C.chrome,
      drop: 0.25, reach: 0.6,
      dials: PALE, topKmh: 140, redline: 5, idle: 800,
      wheel: { radius: 0.205, grip: 0.0115, tilt: 0.62, rim: m(0xf7f1e4, 0.3), hub: pink, lock: 2.8 },
      seat: { main: m(0xc83a5c, 0.6, 0, GRAIN.leather), insert: cream, height: 0.54, headrest: false },
      gears: 5,
    },
    (c) => {
      const { k, top } = c;
      const { b } = k;
      display(c, 0.03, 0.16, '#3a1230', '#a8ffe4', ['SOLD: 0', 'DROPPED: 212']);
      switches(c, -0.07, -0.052, 5, 0.042, m(0xe23a5a, 0.35));
      k.cargo(() => {
        // One for the road, face down.
        const splat = top(0.28, 0.09);
        const scoop = m(0xf59ac0, 0.35);
        b.within(place(splat, -Math.PI / 2), () => {
          b.lathe([[0.001, 0.075], [0.007, 0.06], [0.012, 0.045], [0.034, 0.041], [0.055, 0.024], [0.06, 0]], 16, scoop);
          b.within(place([0.006, 0, 0.045], 0.12, 0.1), () => b.lathe([[0, 0], [0.002, 0.033], [0.012, 0.031], [0.046, 0.021], [0.08, 0.011], [0.115, 0]], 14, (i) => (i % 2 ? waffle : m(0xb87f34, 0.8))));
        });
        for (const [x, z, r] of [[0.075, 0.03, 0.014], [-0.06, 0.055, 0.011], [0.03, 0.082, 0.009]] as const) b.within(place([splat[0] + x, splat[1], splat[2] + z], -Math.PI / 2), () => b.lathe([[0.001, r], [0.005, r * 0.6], [0.006, 0]], 10, scoop));
        // Napkins, two jars of sprinkles.
        const box = top(0.52, 0.06);
        b.box([box[0], box[1] + 0.035, box[2]], [0.09, 0.07, 0.07], C.chrome, { bevel: 0.006, ry: -0.2 });
        b.box([box[0] - 0.007, box[1] + 0.045, box[2] + 0.036], [0.05, 0.04, 0.008], m(0xfbf8ee, 0.9), { ry: -0.2 });
        for (const [x, tint] of [[-0.17, 0x57b8e8], [-0.1, 0xf2c53a]] as const) {
          const jar = top(x, 0.06);
          b.within(place(jar, -Math.PI / 2), () => b.lathe([[0, 0.024], [0.055, 0.026], [0.056, 0.028], [0.072, 0.028], [0.074, 0]], 12, (i) => (i > 1 ? C.chrome : m(tint, 0.25))));
        }
      });
    },
    ({ b }) => {
      // Lolly, bitten.
      b.tube([[0, 0, 0], [0, -0.05, 0]], 0.0014, string, 4);
      b.box([0, -0.094, 0], [0.036, 0.034, 0.012], m(0x6fd0b0, 0.35), { bevel: 0.005 });
      b.box([-0.007, -0.068, 0], [0.022, 0.024, 0.012], m(0xf0608c, 0.35), { bevel: 0.005 });
      b.box([0, -0.125, 0], [0.01, 0.032, 0.004], m(0xd9b27a, 0.8), { bevel: 0.0015 });
    },
  );
}

export const FLEET_INTERIORS: Partial<Record<CarModelId, (frame: CabinFrame, paint: number) => CockpitData>> = {
  family_suv: family,
  crew_cab: crew,
  semi: bigRig,
  school_bus: bus,
  motorhome: camper,
  stretch_limo: chauffeur,
  fire_engine: engineCrew,
  ice_cream_truck: parlour,
};
