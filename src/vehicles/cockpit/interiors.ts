import type { VehicleModelId } from '../../shared/contract.ts';
import type { CabinFrame } from '../mesh/cabin.ts';
import { clamp, lerp } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { place } from '../mesh/part-builder.ts';
import type { Surf } from '../mesh/surfaces.ts';
import { C, circle, CockpitKit, m } from './cockpit-kit.ts';
import type { CockpitData, Reading } from './cockpit-kit.ts';
import { BONE, GRAIN, VALUE } from './cockpit-materials.ts';
import { GaugeSheet } from './gauge-sheet.ts';
import type { DialStyle, RGB, Scale } from './gauge-sheet.ts';
import { SEATS } from './seats.ts';

type Section = (x: number) => readonly (readonly [number, number])[];

const ORANGE: RGB = [1, 0.26, 0.02];
const RED: RGB = [1, 0.03, 0.02];
const AMBER: RGB = [1, 0.42, 0.02];
const GREEN: RGB = [0.1, 0.9, 0.2];
const CYAN: RGB = [0.1, 0.75, 1];
const WHITE: RGB = [0.95, 0.95, 0.9];

const sweep = { from: -128, to: 128 } as const;
const speedo = (max: number, step: number, ticks: number): Scale => ({ max, step, ticks, caption: 'km/h', ...sweep });
const tacho = (max: number, red: number): Scale => ({ max: max * 1000, step: 1000, ticks: 4, divide: 1000, redFrom: red * 1000, caption: 'x1000 rpm', ...sweep });
const speedOn = (scale: Scale) => (s: Reading): number => s.speedKmh / scale.max;
/** rpm01 runs from idle to redline. */
const rpmOn = (scale: Scale, idle: number) => (s: Reading): number => lerp(idle, scale.redFrom!, clamp(s.rpm01, 0, 1.05)) / scale.max;
const small = (caption: string): Scale => ({ max: 4, step: 1, ticks: 2, caption, redFrom: 3.4, from: -60, to: 60 });

/** Point on the dash face at a height, a little proud of it, and the way the face leans there. */
function faceAt(section: Section, x: number, y: number, proud = 0.007): { at: V3; tilt: number } {
  const p = section(x);
  // The face starts where the top pad turns down.
  for (let i = p.length - 2; i >= 0; i--) {
    const [a, b] = [p[i]!, p[i + 1]!];
    if (y <= a[1] + 1e-6 && y >= b[1]) {
      const t = (a[1] - y) / (a[1] - b[1] || 1);
      const tilt = Math.atan2(b[0] - a[0], a[1] - b[1]);
      return { at: [x, y + Math.sin(tilt) * proud, lerp(a[0], b[0], t) + Math.cos(tilt) * proud], tilt: -tilt };
    }
  }
  return { at: [x, y, p[p.length - 1]![0]], tilt: 0 };
}

/** Column of warning lamps. */
function lamps(k: CockpitKit, at: (i: number) => V3, tilt: number, turn: number, size: number): void {
  (['handbrake', 'brakeHot', 'engine', 'oil', 'battery', 'hazard'] as const).forEach((icon, i) =>
    k.sheet.lamp(icon, at(i), tilt, turn, size, icon === 'hazard' ? GREEN : icon === 'engine' ? AMBER : RED),
  );
}

/** H-pattern lever travel: odd gears forward, even gears back. */
const hGate = (columns: number) => (gear: number): readonly [number, number] => {
  if (gear === 0) return [0, 0];
  const g = gear < 0 ? columns * 2 : gear;
  const column = Math.ceil(g / 2) - (columns + 1) / 2;
  return [g % 2 ? -0.16 : 0.16, -column * 0.13];
};

// ------------------------------------------------------------------ 80s coupe

function coupe(frame: CabinFrame): CockpitData {
  const k = new CockpitKit(frame, SEATS['86_coupe'].eye);
  const { b, sheet } = k;
  const maroon = m(0x6e2c29, 0.85, 0, GRAIN.cloth);
  const vinyl = m(0x393b42, 0.8, 0, GRAIN.leather);
  const upper = m(0x303239, 0.84, 0, GRAIN.leather);
  const plastic = m(0x42454d, 0.62);
  k.lining({ pillar: m(0x55534f, 0.8, 0, GRAIN.leather), roof: m(0xb3aa98, 0.95, 0, GRAIN.cloth), card: vinyl, insert: maroon, cap: upper, floorSurf: m(0x2a1a19, 0.95, 0, GRAIN.cloth), floor: -0.44, opener: 'crank', doorZ: -0.6 });

  const section: Section = (x) =>
    x < -0.09
      ? [[-0.6, 0.088], [-0.47, 0.082], [-0.45, 0.066], [-0.435, -0.05], [-0.43, -0.16], [-0.47, -0.27]]
      : x < 0.2
        ? [[-0.6, 0.088], [-0.47, 0.082], [-0.45, 0.066], [-0.42, -0.05], [-0.385, -0.17], [-0.37, -0.29]]
        : [[-0.6, 0.086], [-0.51, 0.08], [-0.5, 0.058], [-0.505, 0.004], [-0.43, -0.006], [-0.42, -0.22]];
  k.dash([-0.4, -0.2, -0.1, -0.08, 0.05, 0.19, 0.21, 0.4, 0.55], section, (row, x) => (row <= 2 ? upper : x > 0.2 && row === 3 ? C.recess : x > -0.09 && x < 0.2 ? plastic : vinyl));

  // Square binnacle.
  const cy = 0.018;
  k.part(BONE.dash, () => {
    b.box([-0.33, 0.112, -0.445], [0.43, 0.028, 0.17], upper, { bevel: 0.009, rx: 0.05 });
    for (const s of [-1, 1]) b.box([-0.33 + s * 0.203, 0.02, -0.435], [0.024, 0.18, 0.13], upper, { bevel: 0.007 });
    b.box([-0.33, cy, -0.425], [0.39, 0.176, 0.02], C.black, { rx: -0.14 });
    b.box([-0.33, -0.078, -0.41], [0.43, 0.022, 0.07], upper, { bevel: 0.006 });
    // Switch blocks on the binnacle's flanks.
    for (const s of [-1, 1]) for (const j of [0, 1, 2]) b.box([-0.33 + s * 0.232, 0.055 - j * 0.034, -0.385], [0.03, 0.026, 0.014], plastic, { bevel: 0.003 });
  });
  const face: DialStyle = { face: '#0c0d10', ink: '#f3efe2', red: '#ff3b1f', ring: '#3a3c42' };
  const kmh = speedo(240, 40, 4);
  const rev = tacho(8, 7);
  const tilt = -0.14;
  k.dial('big0', BONE.speed, [-0.422, cy, -0.4125], tilt, 0, 0.071, kmh, face, ORANGE, speedOn(kmh));
  k.dial('big1', BONE.rpm, [-0.24, cy, -0.4125], tilt, 0, 0.071, rev, face, ORANGE, rpmOn(rev, 900));
  sheet.digit(VALUE.gear, place([-0.24, cy, -0.4125], tilt)([0, -0.047, 0.002]), tilt, 0, 0.029, AMBER);
  lamps(k, (i) => place([-0.331, cy, -0.4125], tilt)([0, 0.044 - i * 0.0205, 0.0015]), tilt, 0, 0.019);
  sheet.fracture([-0.422, cy, -0.4125], tilt, 0, 0.07, 31);
  sheet.fracture([-0.24, cy, -0.4125], tilt, 0, 0.07, 77);

  // Centre stack: vents, radio, heater sliders, a row of rockers.
  const on = (x: number, y: number, p?: number): { at: V3; tilt: number } => faceAt(section, x, y, p);
  for (const x of [-0.01, 0.12]) k.vent(on(x, 0.03).at, 0.115, 0.052, on(x, 0.03).tilt, 0, C.black);
  const radio = on(0.055, -0.04, 0.012);
  k.part(BONE.dash, () => b.box(radio.at, [0.24, 0.056, 0.024], C.gloss, { bevel: 0.004, rx: radio.tilt }));
  sheet.paint('screen', (ctx, a) => {
    ctx.fillStyle = '#1a0b03';
    ctx.fillRect(0, 0, 1, a);
    ctx.fillStyle = '#ff8a22';
    GaugeSheet.write(ctx, '88.6', 0.4, a * 0.42, 0.4);
    GaugeSheet.write(ctx, 'FM', 0.84, a * 0.28, 0.15);
    for (let i = 0; i < 12; i++) ctx.fillRect(0.06 + i * 0.075, a * 0.93 - ((i * 37) % 11) * 0.012, 0.05, ((i * 37) % 11) * 0.012);
  });
  const lcd = on(0.055, -0.04, 0.0255);
  sheet.picture('screen', lcd.at, lcd.tilt, 0, 0.082);
  k.part(BONE.dash, () => {
    for (const x of [-0.035, 0.145]) {
      const o = on(x, -0.04, 0.023);
      k.knob(o.at, 0.013, 0.016, o.tilt);
    }
    for (let i = 0; i < 3; i++) {
      const s = on(0.055, -0.092 - i * 0.016);
      b.box(s.at, [0.17, 0.004, 0.006], C.recess, { rx: s.tilt });
      const nub = on(-0.0 + ((i * 53) % 90) / 1000, -0.092 - i * 0.016, 0.014);
      b.box(nub.at, [0.014, 0.012, 0.012], C.chrome, { bevel: 0.003, rx: nub.tilt });
    }
  });
  for (let i = 0; i < 5; i++) {
    const s = on(-0.035 + i * 0.045, -0.155);
    k.button(s.at, 0.036, 0.024, s.tilt, 0, C.black, i === 1 ? RED : i === 3 ? ORANGE : undefined);
  }
  for (const x of [-0.6, 0.6]) k.vent([x, 0.03, x < 0 ? -0.435 : -0.49], 0.07, 0.05, -0.1, x < 0 ? 0.15 : -0.15);

  // Passenger shelf with somebody's tapes on it, and the glovebox lid underneath.
  k.cargo(() => {
    b.box([0.32, 0.01, -0.468], [0.108, 0.016, 0.066], m(0xd23a2a, 0.5), { bevel: 0.002, ry: 0.25 });
    b.box([0.33, 0.026, -0.466], [0.108, 0.016, 0.066], m(0x2c7fb8, 0.5), { bevel: 0.002, ry: -0.12 });
    b.box([0.47, 0.007, -0.468], [0.12, 0.008, 0.06], m(0xe6dcc0, 0.8), { ry: -0.1 });
  });
  const flap: V3 = [0.41, -0.165, -0.415];
  k.part(BONE.flap, () => {
    b.box([0.41, -0.09, -0.418], [0.34, 0.14, 0.016], vinyl, { bevel: 0.005, rx: 0.045 });
    b.box([0.41, -0.035, -0.406], [0.05, 0.016, 0.012], C.chrome, { bevel: 0.004 });
  });

  // Two slab spokes and a square pad.
  const wheel = { at: [-0.33, 0.02, -0.135] as V3, tilt: 0.38, lock: 1.9 };
  k.rim(circle(0.18, 30), 0.0145, C.soft);
  k.part(BONE.wheel, () => {
    for (const s of [-1, 1]) b.box([s * 0.105, -0.018, -0.012], [0.15, 0.05, 0.018], C.black, { bevel: 0.005, rz: s * -0.12 });
    b.box([0, -0.01, -0.002], [0.17, 0.1, 0.05], C.soft, { bevel: 0.016 });
    b.box([0, -0.01, 0.0245], [0.05, 0.018, 0.004], C.chrome, { bevel: 0.0015 });
    for (const s of [-1, 1]) b.box([s * 0.062, -0.01, 0.024], [0.022, 0.03, 0.006], C.black, { bevel: 0.002 });
  });
  k.column(wheel.at, wheel.tilt);

  const mirror = onScreen(k, 0.86);
  k.mirror(mirror);
  k.visors([0.3, 0.454, -0.045], 0.3, 0.085, m(0xa79e8d, 0.9, 0, GRAIN.cloth));
  // A pair of dice.
  k.part(BONE.charm, () => {
    for (const [x, y, tone, turn] of [[-0.018, -0.085, 0xf2f2ee, 0.4], [0.02, -0.108, 0xf2f2ee, -0.3]] as const) {
      b.tube([[0, 0, 0], [x, y + 0.016, 0]], 0.0012, C.black, 3);
      b.within(place([x, y, 0], 0.2, turn, turn), () => {
        b.box([0, 0, 0], [0.034, 0.034, 0.034], m(tone, 0.85, 0, GRAIN.cloth), { bevel: 0.005 });
        for (const [u, v] of [[-1, -1], [1, 1], [0, 0], [-1, 1], [1, -1]] as const) b.box([u * 0.009, v * 0.009, 0.0172], [0.006, 0.006, 0.001], C.black);
        for (const u of [-1, 1]) for (const s of [-1, 1]) b.box([s * 0.0172, u * 0.008, u * 0.008], [0.001, 0.006, 0.006], C.black);
      });
    }
  });
  k.seat(0.36, -0.02, 0.5, m(0x35363c, 0.85, 0, GRAIN.cloth), maroon);
  const lever: V3 = [0.03, -0.2, -0.16];
  tunnel(k, 0.03, -0.38, 0.4, 0.17, -0.2, vinyl);
  k.part(BONE.lever, () => {
    b.lathe([[0, 0.001], [0.001, 0.0]], 3, C.black);
    b.tube([[0, -0.01, 0], [0, 0.15, 0]], 0.006, C.steel, 6);
    b.box([0, 0.165, 0], [0.034, 0.05, 0.034], C.soft, { bevel: 0.012 });
  });
  return k.build({ wheel, charm: hang(mirror), flap, visor: [0.3, 0.452, -0.045], mirror, lever: { at: lever, pose: hGate(3) }, dashFace: -0.44 });
}

// ------------------------------------------------------------------ 70s wedge

function wedge(frame: CabinFrame): CockpitData {
  const k = new CockpitKit(frame, SEATS.v12_wedge.eye);
  const { b, sheet } = k;
  const tan = m(0xa36f3b, 0.7, 0, GRAIN.leather);
  const tanDark = m(0x7c4f29, 0.74, 0, GRAIN.leather);
  const dark = m(0x1d1a18, 0.8, 0, GRAIN.leather);
  k.lining({ pillar: dark, roof: m(0xc7ab80, 0.92, 0, GRAIN.cloth), card: tan, insert: tanDark, cap: dark, floorSurf: m(0x5a3a22, 0.95, 0, GRAIN.cloth), floor: -0.36, opener: 'strap', doorZ: -0.7 });

  // One hard-edged plane falls from the glass; the face tucks back underneath it.
  const section: Section = (x) =>
    x < -0.06
      ? [[-0.82, 0.098], [-0.56, 0.066], [-0.44, 0.05], [-0.425, 0.03], [-0.47, -0.08], [-0.46, -0.24]]
      : [[-0.82, 0.098], [-0.56, 0.058], [-0.45, 0.034], [-0.44, 0.012], [-0.5, -0.09], [-0.48, -0.24]];
  k.dash([-0.5, -0.34, -0.12, -0.07, -0.05, 0.15, 0.4, 0.58], section, (row) => (row <= 1 ? dark : row === 2 ? tan : row === 3 ? tan : tanDark));

  // Wedge-shaped pod with everything in one row.
  const tilt = -0.3;
  k.part(BONE.dash, () => {
    const [x0, x1] = [-0.585, -0.095];
    const top: V3[] = [[x0 + 0.05, 0.062, -0.56], [x1 - 0.05, 0.062, -0.56], [x1, 0.112, -0.375], [x0, 0.112, -0.375]];
    const lip: V3[] = [[x1, 0.098, -0.368], [x0, 0.098, -0.368]];
    b.quad(top[0]!, top[1]!, top[2]!, top[3]!, dark, { dir: [0, 1, 0.1] });
    b.quad(top[3]!, top[2]!, lip[0]!, lip[1]!, tan, { dir: [0, 0, 1] });
    const [f0, f1]: [V3, V3] = [[x0 + 0.012, 0.094, -0.415], [x1 - 0.012, 0.094, -0.415]];
    const [f2, f3]: [V3, V3] = [[x1 - 0.012, -0.052, -0.37], [x0 + 0.012, -0.052, -0.37]];
    b.quad(lip[1]!, lip[0]!, f1, f0, C.black, { dir: [0, -1, 0] });
    b.quad(f0, f1, f2, f3, m(0x26221f, 0.5, 0.2, GRAIN.metal), { dir: [0, 0.2, 1] });
    for (const [x, s] of [[x0, -1], [x1, 1]] as const) {
      b.quad([x, 0.112, -0.375], [x - s * 0.05, 0.062, -0.56], [x - s * 0.02, -0.06, -0.47], [x, -0.06, -0.355], dark, { dir: [s, 0, 0.2] });
      b.quad([x, 0.112, -0.375], [x, -0.06, -0.355], [x - s * 0.013, -0.056, -0.37], [x - s * 0.013, 0.098, -0.4], tan, { dir: [-s, 0, 0.4] });
    }
    b.quad([x0, -0.06, -0.355], [x1, -0.06, -0.355], f2, f3, tan, { dir: [0, 1, 0.3] });
  });
  const face: DialStyle = { face: '#0a0a0b', ink: '#f7f3e6', red: '#ff4a2a', ring: '#8d8d88' };
  const kmh = speedo(320, 40, 4);
  const rev = tacho(10, 8.5);
  const z = (y: number): number => -0.396 - (y - 0.03) * 0.31 + 0.006;
  const big = 0.063;
  const row = 0.024;
  k.dial('big0', BONE.speed, [-0.422, row, z(row)], tilt, 0, big, kmh, face, WHITE, speedOn(kmh));
  k.dial('big1', BONE.rpm, [-0.272, row, z(row)], tilt, 0, big, rev, face, WHITE, rpmOn(rev, 1000));
  for (const [cell, bone, x, y, name] of [['small0', BONE.fuel, -0.53, 0.05, 'FUEL'], ['small1', BONE.heat, -0.53, -0.012, 'WATER'], ['small2', BONE.fuel, -0.163, 0.05, 'OIL'], ['small3', BONE.heat, -0.163, -0.012, 'AMP']] as const) {
    const s = small(name);
    if (x < -0.4) k.dial(cell, bone, [x, y, z(y)], tilt, 0, 0.027, s, face, WHITE, bone === BONE.fuel ? () => 0.72 : (v) => 0.34 + v.brakeHeat01 * 0.1);
    else {
      sheet.drawDial(cell, s, face);
      sheet.disc(cell, [x, y, z(y)], tilt, 0, 0.027);
      const p = place([x, y, z(y)], tilt)([0.004, 0.004, 0.004]);
      sheet.patch(p, tilt, 0, 0.0025, 0.03, WHITE);
    }
  }
  for (const [x, y, r] of [[-0.422, row, big], [-0.272, row, big], [-0.53, 0.05, 0.027], [-0.53, -0.012, 0.027], [-0.163, 0.05, 0.027], [-0.163, -0.012, 0.027]] as const) k.pod([x, y, z(y)], tilt, 0, r, 0.007, C.black, C.chrome);
  lamps(k, (i) => [-0.347, row + 0.056 - i * 0.0215, z(row + 0.056 - i * 0.0215) + 0.002], tilt, 0, 0.0155);
  sheet.digit(VALUE.gear, place([-0.272, row, z(row)], tilt)([0, -big * 0.66, 0.002]), tilt, 0, 0.027, ORANGE);
  sheet.fracture([-0.422, row, z(row)], tilt, 0, 0.06, 41);
  sheet.fracture([-0.272, row, z(row)], tilt, 0, 0.06, 9);

  // The future, as seen from 1974: a tiny green tube in a big bezel.
  const crt: V3 = [0.035, 0.032, -0.4];
  k.slab(crt, -0.2, -0.35, [0.13, 0.085, 0.1], dark, 0.008);
  sheet.paint('screen', (ctx, a) => {
    ctx.fillStyle = '#021006';
    ctx.fillRect(0, 0, 1, a);
    ctx.strokeStyle = ctx.fillStyle = '#4dff7a';
    ctx.lineWidth = 0.008;
    for (let i = 1; i < 8; i++) {
      ctx.globalAlpha = 0.25;
      ctx.strokeRect(i * 0.125, -0.1, 0.0001, 1);
      ctx.strokeRect(-0.1, i * 0.08, 1.2, 0.0001);
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) ctx.lineTo(i / 24, a * (0.55 - 0.22 * Math.sin(i * 0.62) * Math.exp(-i / 22)));
    ctx.stroke();
    GaugeSheet.write(ctx, 'READY', 0.24, a * 0.86, 0.14);
  });
  sheet.picture('screen', place(crt, -0.2, -0.35)([0, 0, 0.003]), -0.2, -0.35, 0.09);

  // High tunnel, open gate, ball-topped lever.
  tunnel(k, 0.03, -0.48, 0.45, 0.2, -0.085, tanDark);
  const lever: V3 = [0.0, -0.082, -0.17];
  k.part(BONE.fixed, () => {
    b.box([0.0, -0.082, -0.17], [0.11, 0.007, 0.13], C.steel, { bevel: 0.002 });
    for (const dx of [-0.032, 0, 0.032]) b.box([dx, -0.0775, -0.17], [0.011, 0.002, 0.1], C.recess);
    b.box([0, -0.0772, -0.17], [0.075, 0.002, 0.012], C.recess);
    // Toggles beside the gate.
    for (let i = 0; i < 4; i++) {
      k.knob([0.095, -0.08, -0.3 + i * 0.045], 0.009, 0.004, -Math.PI / 2, 0, C.chrome, C.chrome);
      b.tube([[0.095, -0.078, -0.3 + i * 0.045], [0.095, -0.055, -0.305 + i * 0.045 + (i % 2) * 0.012]], 0.0035, C.chrome, 5);
    }
  });
  k.part(BONE.lever, () => {
    b.tube([[0, 0, 0], [0, 0.105, 0]], 0.005, C.chrome, 6);
    b.within(place([0, 0.12, 0], -Math.PI / 2), () => b.lathe([[-0.021, 0], [-0.017, 0.012], [0, 0.021], [0.015, 0.0145], [0.021, 0]], 12, C.gloss));
  });

  const flap: V3 = [0.42, -0.082, -0.485];
  k.part(BONE.flap, () => {
    b.box([0.42, -0.036, -0.455], [0.36, 0.092, 0.014], tan, { bevel: 0.004, rx: 0.52 });
    b.box([0.42, 0.0, -0.428], [0.05, 0.012, 0.014], C.chrome, { bevel: 0.003 });
  });
  for (const x of [-0.045, 0.3, 0.5]) k.roundVent([x === -0.045 ? 0.15 : x, 0.026, -0.435], 0.02, -0.25, 0, C.black);

  // Thin rim, three drilled spokes.
  const wheel = { at: [-0.34, -0.005, -0.13] as V3, tilt: 0.26, lock: 1.8 };
  k.rim(circle(0.168, 30), 0.0115, m(0x191613, 0.7, 0, GRAIN.leather));
  k.part(BONE.wheel, () => {
    drilledSpokes(k, [90, 180, 270], 0.03, 0.166, 0.034, 0.02, 4, C.steel);
    b.lathe([[-0.02, 0.044], [0.008, 0.044], [0.014, 0.036], [0.016, 0.02], [0.016, 0]], 18, C.gloss);
    b.lathe([[0.015, 0.022], [0.018, 0.02], [0.018, 0]], 14, m(0xf5b700, 0.4));
  });
  k.column(wheel.at, wheel.tilt);

  const mirror = onScreen(k, 0.8);
  k.mirror(mirror, 0.155, 0.04);
  k.visors([0.27, 0.365, 0.018], 0.26, 0.07, tanDark);
  // Medallion on a cord.
  k.part(BONE.charm, () => {
    b.tube([[0, 0, 0], [0, -0.06, 0]], 0.0014, tanDark, 3);
    b.within(place([0, -0.08, 0], 0, 0.5), () => {
      b.lathe([[-0.003, 0], [-0.003, 0.021], [0.003, 0.021], [0.003, 0.016], [0.0015, 0.014], [0.0015, 0]], 16, m(0xe0b04a, 0.25, 1));
    });
    b.tube([[0, -0.1, 0], [0.004, -0.13, 0]], 0.004, m(0x9c2222, 0.8), 5);
  });
  k.seat(0.36, 0.0, 0.42, tan, tanDark, false);
  return k.build({ wheel, charm: hang(mirror), flap, visor: [0.27, 0.363, 0.018], mirror, lever: { at: lever, pose: hGate(3) }, dashFace: -0.42 });
}

// ------------------------------------------------------------------ muscle car

function muscle(frame: CabinFrame): CockpitData {
  const k = new CockpitKit(frame, SEATS.muscle_gt.eye);
  const { b, sheet } = k;
  const pad = m(0x17171a, 0.8, 0, GRAIN.leather);
  const wood = m(0x8a4c22, 0.32, 0, GRAIN.wood);
  const cream = m(0xd8cdb8, 0.6, 0, GRAIN.leather);
  const red = m(0x8c1d18, 0.62, 0, GRAIN.leather);
  k.lining({ pillar: m(0x26262a, 0.8, 0, GRAIN.leather), roof: m(0x9f9788, 0.95, 0, GRAIN.cloth), card: red, insert: cream, cap: pad, floorSurf: m(0x331413, 0.95, 0, GRAIN.cloth), floor: -0.45, opener: 'crank', doorZ: -0.45 });

  const section: Section = () => [[-0.5, 0.142], [-0.37, 0.135], [-0.335, 0.112], [-0.342, 0.096], [-0.335, -0.028], [-0.355, -0.06], [-0.36, -0.2]];
  k.dash([-0.58, -0.36, -0.13, 0.03, 0.2, 0.42, 0.6], section, (row) => (row === 4 ? wood : row === 3 ? C.chrome : row === 5 ? C.chrome : pad));

  const y = 0.034;
  const face: DialStyle = { face: '#101215', ink: '#f4f1e4', red: '#ff3a26', ring: '#c9ccd0', font: '900' };
  const kmh = speedo(280, 40, 4);
  const rev = tacho(7, 5.8);
  const r = 0.076;
  const tilt = -0.16;
  k.dial('big0', BONE.speed, [-0.458, y, -0.318], tilt, 0, r, kmh, face, RED, speedOn(kmh));
  k.dial('big1', BONE.rpm, [-0.262, y, -0.318], tilt, 0, r, rev, face, RED, rpmOn(rev, 700));
  for (const x of [-0.458, -0.262]) {
    k.pod([x, y, -0.318], tilt, 0, r, 0.034, pad, C.chrome);
    sheet.fracture([x, y, -0.318], tilt, 0, r * 0.97, x < -0.4 ? 5 : 23);
  }
  sheet.digit(VALUE.gear, place([-0.262, y, -0.318], tilt)([0, -r * 0.66, 0.002]), tilt, 0, 0.029, AMBER);
  lamps(k, (i) => [-0.36, y + 0.056 - i * 0.0225, -0.327], -0.06, 0, 0.0165);

  // Three helper gauges turned toward the driver, then a chrome-fronted radio.
  for (const [i, cell, bone, name] of [[0, 'small0', BONE.fuel, 'FUEL'], [1, 'small1', BONE.heat, 'TEMP'], [2, 'small2', BONE.fuel, 'OIL']] as const) {
    const at: V3 = [-0.065 + i * 0.083, y + 0.018, -0.316];
    const s = small(name);
    if (i < 2) k.dial(cell, bone, at, -0.12, -0.3, 0.031, s, face, RED, i === 0 ? () => 0.6 : (v) => 0.36 + v.rpm01 * 0.12);
    else {
      sheet.drawDial(cell, s, face);
      sheet.disc(cell, at, -0.12, -0.3, 0.031);
      sheet.patch(place(at, -0.12, -0.3)([-0.003, 0.008, 0.004]), -0.12, -0.3, 0.003, 0.03, RED);
    }
    k.pod(at, -0.12, -0.3, 0.031, 0.016, pad, C.chrome);
  }
  const radio = faceAt(section, 0.06, -0.1, 0.012);
  k.part(BONE.dash, () => {
    b.box(radio.at, [0.21, 0.052, 0.03], C.chrome, { bevel: 0.005 });
    for (const s of [-1, 1]) k.knob([radio.at[0] + s * 0.083, radio.at[1], radio.at[2] + 0.014], 0.014, 0.02, 0, 0, C.chrome, C.black);
    for (let i = 0; i < 5; i++) b.box([radio.at[0] - 0.048 + i * 0.024, radio.at[1] - 0.014, radio.at[2] + 0.017], [0.019, 0.012, 0.012], C.black, { bevel: 0.002 });
  });
  sheet.paint('screen', (ctx, a) => {
    ctx.fillStyle = '#d9c78e';
    ctx.fillRect(0, 0, 1, a);
    ctx.fillStyle = '#3a2a14';
    ctx.fillRect(0.04, a * 0.46, 0.92, 0.012);
    for (let i = 0; i < 19; i++) ctx.fillRect(0.06 + i * 0.048, a * (i % 3 ? 0.4 : 0.3), 0.008, a * (i % 3 ? 0.12 : 0.3));
    ['54', '70', '90', '120', '160'].forEach((t, i) => GaugeSheet.write(ctx, t, 0.1 + i * 0.2, a * 0.77, 0.15));
    ctx.fillStyle = '#c22a1a';
    ctx.fillRect(0.6, a * 0.1, 0.016, a * 0.8);
  });
  sheet.picture('screen', [radio.at[0], radio.at[1] + 0.008, radio.at[2] + 0.0155], 0, 0, 0.044);
  for (const x of [-0.625, 0.625]) k.roundVent([x, 0.05, -0.325], 0.027, -0.1, 0, C.chrome);

  const flap: V3 = [0.4, -0.024, -0.324];
  k.part(BONE.flap, () => {
    b.box([0.4, 0.035, -0.327], [0.32, 0.112, 0.014], wood, { bevel: 0.003, rx: 0.055 });
    b.box([0.4, 0.078, -0.315], [0.044, 0.014, 0.012], C.chrome, { bevel: 0.004 });
    b.box([0.4, -0.0, -0.3175], [0.14, 0.012, 0.004], C.chrome, { bevel: 0.0015 });
  });

  const wheel = { at: [-0.36, 0.062, -0.02] as V3, tilt: 0.36, lock: 2.1 };
  k.rim(circle(0.19, 32), 0.0125, m(0xa05a28, 0.25, 0, GRAIN.wood));
  k.part(BONE.wheel, () => {
    drilledSpokes(k, [90, 180, 270], 0.03, 0.188, 0.04, 0.026, 3, C.chrome);
    b.lathe([[-0.03, 0.05], [0.004, 0.05], [0.012, 0.042], [0.014, 0.0]], 20, C.chrome);
    b.lathe([[0.013, 0.034], [0.018, 0.032], [0.019, 0.0]], 16, C.gloss);
    b.box([0, 0, 0.0195], [0.034, 0.008, 0.002], C.chrome);
    b.box([0, 0, 0.0195], [0.008, 0.034, 0.002], C.chrome);
  });
  k.column(wheel.at, wheel.tilt, C.chrome);

  tunnel(k, 0.02, -0.33, 0.55, 0.18, -0.185, pad, wood);
  const lever: V3 = [0.02, -0.19, -0.035];
  k.part(BONE.lever, () => {
    b.tube([[-0.018, 0, 0], [-0.018, 0.15, 0]], 0.006, C.chrome, 6);
    b.tube([[0.018, 0, 0], [0.018, 0.15, 0]], 0.006, C.chrome, 6);
    b.tube([[-0.058, 0.165, 0], [0.058, 0.165, 0]], 0.0125, C.gloss, 8);
    for (const s of [-1, 1]) b.box([s * 0.06, 0.165, 0], [0.007, 0.028, 0.028], C.chrome, { bevel: 0.006 });
  });

  const mirror = onScreen(k, 0.86);
  k.mirror(mirror, 0.175, 0.046, C.chrome);
  k.visors([0.32, 0.472, 0.085], 0.32, 0.07, m(0x8f8778, 0.9, 0, GRAIN.cloth));
  // Lucky horseshoe.
  k.part(BONE.charm, () => {
    b.tube([[0, 0, 0], [0, -0.055, 0]], 0.0012, red, 3);
    const shoe = Array.from({ length: 11 }, (_, i): V3 => {
      const a = -2.35 + (i / 10) * 4.7;
      return [Math.sin(a) * 0.024, -0.082 + Math.cos(a) * 0.028, 0];
    });
    b.tube(shoe, 0.0048, C.steel, 5);
  });
  k.seat(0.38, 0.1, 0.48, red, cream);
  return k.build({ wheel, charm: hang(mirror), flap, visor: [0.32, 0.464, 0.09], mirror, lever: { at: lever, pose: (g) => [g < 0 ? -0.22 : g === 0 ? -0.1 : 0.04 + g * 0.035, 0] }, dashFace: -0.33 });
}

// ------------------------------------------------------------------ hypercar

function hyper(frame: CabinFrame): CockpitData {
  const k = new CockpitKit(frame, SEATS.hyper_halo.eye, '800 70px "Arial Narrow", "DejaVu Sans Condensed", Arial, sans-serif');
  const { b, sheet } = k;
  const pale = m(0xc9ced4, 0.62, 0, GRAIN.leather);
  const slate = m(0x24272c, 0.85, 0, GRAIN.cloth);
  const carbon = m(0x15171b, 0.32, 0.15, GRAIN.carbon);
  const blue = m(0x1f8fff, 0.4);
  k.lining({ pillar: carbon, roof: slate, card: pale, insert: slate, cap: slate, floorSurf: C.black, floor: -0.37, opener: 'switch', doorZ: -0.72 });

  // A wing spanning the cabin, hollow beneath.
  const section: Section = (x) => {
    const dip = 0.012 * Math.cos(clamp(x / 0.6, -1, 1) * Math.PI);
    return [[-0.9, 0.098], [-0.64, 0.07 - dip], [-0.5, 0.052 - dip], [-0.46, 0.03 - dip], [-0.485, 0.008 - dip], [-0.62, -0.03], [-0.6, -0.24]];
  };
  k.dash([-0.52, -0.3, -0.1, 0, 0.1, 0.3, 0.5], section, (row) => (row <= 1 ? slate : row <= 3 ? pale : row === 4 ? blue : carbon));

  // Display on the column, floating in front of the wing.
  const at: V3 = [-0.3, 0.036, -0.38];
  const tilt = -0.22;
  k.part(BONE.dash, () => {
    b.box([at[0], at[1], at[2] - 0.012], [0.29, 0.128, 0.018], C.gloss, { bevel: 0.006, rx: tilt });
    b.box([at[0], at[1] - 0.05, at[2] - 0.05], [0.08, 0.05, 0.09], carbon, { bevel: 0.01 });
  });
  sheet.paint('wide', (ctx, a) => {
    const g = ctx.createLinearGradient(0, 0, 0, a);
    g.addColorStop(0, '#04070c');
    g.addColorStop(1, '#0a1420');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1, a);
    ctx.fillStyle = '#7fc4ff';
    GaugeSheet.write(ctx, 'km/h', 0.675, a * 0.86, 0.05);
    GaugeSheet.write(ctx, 'GEAR', 0.19, a * 0.86, 0.045);
    ctx.fillStyle = '#4a6176';
    ['0', '2', '4', '6', '8', '9'].forEach((t, i) => GaugeSheet.write(ctx, t, 0.055 + i * 0.178, a * 0.245, 0.04));
    ctx.strokeStyle = '#1f8fff';
    ctx.lineWidth = 0.006;
    ctx.beginPath();
    ctx.moveTo(0.325, a * 0.34);
    ctx.lineTo(0.325, a * 0.93);
    ctx.stroke();
  });
  const on = (x: number, y: number, z: number): V3 => place(at, tilt)([x, y, z]);
  sheet.picture('wide', on(0, 0, -0.0015), tilt, 0, 0.276, [1.1, 1.1, 1.1]);
  sheet.bar(VALUE.rpmBar, on(0, 0.053, 0.001), tilt, 0, 0.262, 0.015, CYAN);
  sheet.digit(VALUE.gear, on(-0.086, -0.004, 0.001), tilt, 0, 0.062, WHITE);
  [VALUE.hundreds, VALUE.tens, VALUE.ones].forEach((v, i) => sheet.digit(v, on(0.008 + i * 0.04, -0.004, 0.001), tilt, 0, 0.06, WHITE));
  lamps(k, (i) => on(-0.118 + i * 0.0475, -0.079, 0), tilt, 0, 0.02);
  k.part(BONE.dash, () => b.box(on(0, -0.079, -0.008), [0.29, 0.026, 0.01], C.gloss, { bevel: 0.003, rx: tilt }));
  sheet.fracture(on(0, 0, 0), tilt, 0, 0.062, 17);

  // Centre blade: a touch panel, and a guarded start button.
  const blade: V3 = [0.03, -0.012, -0.4];
  k.slab(blade, -0.5, -0.18, [0.19, 0.118, 0.018], C.gloss, 0.006);
  k.part(BONE.dash, () => {
    b.box([0.03, -0.13, -0.36], [0.15, 0.16, 0.05], carbon, { bevel: 0.012, rx: -0.5 });
    k.knob([0.03, -0.095, -0.315], 0.019, 0.01, -0.6, 0, C.steel, m(0xd0201a, 0.3));
  });
  sheet.paint('screen', (ctx, a) => {
    ctx.fillStyle = '#060b12';
    ctx.fillRect(0, 0, 1, a);
    ctx.fillStyle = '#12263a';
    for (let i = 0; i < 9; i++) ctx.fillRect(0.05 + i * 0.07, a * 0.8 - (0.1 + ((i * 29) % 17) * 0.015), 0.05, 0.1 + ((i * 29) % 17) * 0.015);
    ctx.strokeStyle = '#36d0ff';
    ctx.lineWidth = 0.016;
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) ctx.lineTo(0.05 + i * 0.03, a * (0.7 - 0.5 * (i / 20) ** 0.6));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0.83, a * 0.42, 0.12, 0, 7);
    ctx.stroke();
    ctx.fillStyle = '#cfeaff';
    GaugeSheet.write(ctx, 'AERO', 0.83, a * 0.42, 0.085);
    GaugeSheet.write(ctx, 'TORQUE', 0.2, a * 0.92, 0.085);
  });
  const touch = place(blade, -0.5, -0.18)([0, 0.002, 0.001]);
  sheet.picture('screen', touch, -0.5, -0.18, 0.176);

  const flap: V3 = [0.36, -0.045, -0.55];
  k.part(BONE.flap, () => {
    b.box([0.36, -0.006, -0.515], [0.3, 0.075, 0.01], carbon, { bevel: 0.003, rx: 0.65 });
    b.box([0.36, 0.019, -0.492], [0.12, 0.006, 0.008], blue, { bevel: 0.002 });
  });
  for (const x of [-0.56, 0.2, 0.52]) k.vent([x, 0.015, -0.452], 0.09, 0.016, 0.15, 0, carbon, 1);

  // Open-topped yoke: two grips, a hub, a lower bar.
  const wheel = { at: [-0.3, -0.02, -0.165] as V3, tilt: 0.24, lock: 1.45 };
  k.part(BONE.wheel, () => {
    const half: V3[] = [[0.098, 0.112, 0.008], [0.138, 0.112, 0.004], [0.166, 0.092, 0], [0.174, 0.05, 0], [0.17, -0.02, 0], [0.156, -0.075, 0], [0.12, -0.103, 0]];
    for (const s of [-1, 1]) {
      const p = half.map((q): V3 => [q[0] * s, q[1], q[2]]);
      b.tube(p.slice(0, 3), 0.0155, carbon, 8);
      b.tube(p.slice(2, 5), 0.0175, slate, 8);
      b.tube(p.slice(4), 0.0155, carbon, 8);
      b.tube([[s * 0.171, 0.075, 0], [s * 0.1735, 0.055, 0]], 0.0184, blue, 8);
      b.box([s * 0.105, 0.0, -0.004], [0.12, 0.03, 0.014], carbon, { bevel: 0.004 });
      for (const [i, tone] of [[0, 0xd0201a], [1, 0xf2b01e], [2, 0x2aa84a]] as const) k.knob([s * (0.062 + i * 0.024), 0.0, 0.006], 0.0075, 0.005, 0, 0, C.black, m(s > 0 ? tone : 0xc9ced4, 0.4));
    }
    b.tube([[-0.12, -0.103, 0], [0.12, -0.103, 0]], 0.0145, carbon, 8);
    b.box([0, -0.035, -0.004], [0.11, 0.13, 0.03], carbon, { bevel: 0.012 });
    b.box([0, -0.03, 0.013], [0.05, 0.05, 0.004], blue, { bevel: 0.002, rz: Math.PI / 4 });
    b.box([0, -0.03, 0.0145], [0.034, 0.034, 0.004], C.gloss, { bevel: 0.002, rz: Math.PI / 4 });
  });
  k.column(wheel.at, wheel.tilt, carbon);

  const mirror = onScreen(k, 0.8);
  k.mirror(mirror, 0.16, 0.032, carbon);
  k.visors([0.24, 0.385, 0.0], 0.2, 0.07, slate);
  // Pre-flight streamer that nobody removed.
  k.part(BONE.charm, () => {
    const tag = m(0xe0261c, 0.7, 0, GRAIN.cloth);
    b.tube([[0, 0, 0], [0, -0.03, 0]], 0.0014, C.steel, 4);
    b.box([0, -0.085, 0], [0.026, 0.11, 0.0024], tag);
    b.box([0, -0.05, 0], [0.027, 0.008, 0.003], m(0xf4f4f4, 0.6));
    b.box([0, -0.125, 0], [0.027, 0.008, 0.003], m(0xf4f4f4, 0.6));
  });
  k.seat(0.33, -0.02, 0.44, pale, slate, false);
  const lever: V3 = [0.03, -0.12, -0.24];
  k.part(BONE.lever, () => b.box([0, 0.012, 0], [0.03, 0.02, 0.05], C.steel, { bevel: 0.006 }));
  return k.build({ wheel, charm: hang(mirror), flap, visor: [0.24, 0.385, 0.0], mirror, lever: { at: lever, pose: (g) => [g < 0 ? 0.3 : 0, 0] }, dashFace: -0.47 });
}

// ------------------------------------------------------------------ desert truck

function truck(frame: CabinFrame): CockpitData {
  const k = new CockpitKit(frame, SEATS.baja_hauler.eye);
  const { b, sheet } = k;
  const orange = m(0xe8590f, 0.45, 0, GRAIN.metal);
  const graphite = m(0x34373c, 0.62, 0.1, GRAIN.metal);
  const plate = m(0x1f2124, 0.55, 0.2, GRAIN.metal);
  const cage = m(0xd9dce0, 0.35, 0.2);
  const yellow = m(0xf2c118, 0.6);
  const suede = m(0x1b1b1e, 0.95, 0, GRAIN.cloth);
  k.lining({ pillar: graphite, roof: m(0x4a4d52, 0.9, 0, GRAIN.cloth), card: graphite, insert: orange, cap: plate, floorSurf: m(0x55585c, 0.5, 0.6, GRAIN.metal), floor: -0.4, opener: 'strap', doorZ: -0.72 });

  const section: Section = () => [[-0.74, 0.186], [-0.6, 0.176], [-0.54, 0.168], [-0.525, 0.15], [-0.5, 0.01], [-0.52, -0.02], [-0.54, -0.2]];
  k.dash([-0.6, -0.38, -0.15, 0, 0.18, 0.4, 0.62], section, (row) => (row <= 1 ? plate : row === 2 ? plate : row === 3 ? orange : graphite));

  const tilt = -0.18;
  const y = 0.078;
  k.part(BONE.dash, () => {
    b.box([-0.38, y, -0.5], [0.42, 0.172, 0.016], plate, { bevel: 0.004, rx: tilt });
    for (const x of [-0.58, -0.38, -0.18]) for (const s of [-1, 1]) b.box([x, y + s * 0.077, -0.4905 - s * 0.014], [0.011, 0.011, 0.005], C.steel, { bevel: 0.002, rx: tilt });
  });
  const face: DialStyle = { face: '#e9e6da', ink: '#17181a', red: '#e02a12', font: '900' };
  const kmh = speedo(240, 40, 4);
  const rev = tacho(8, 6.5);
  const r = 0.07;
  for (const x of [-0.476, -0.288]) k.pod([x, y, -0.486], tilt, 0, r, 0.016, C.black, C.steel);
  k.dial('big0', BONE.speed, [-0.476, y, -0.486], tilt, 0, r, kmh, face, RED, speedOn(kmh));
  k.dial('big1', BONE.rpm, [-0.288, y, -0.486], tilt, 0, r, rev, face, RED, rpmOn(rev, 750));
  sheet.digit(VALUE.gear, place([-0.288, y, -0.486], tilt)([0, -r * 0.66, 0.002]), tilt, 0, 0.029, ORANGE);
  lamps(k, (i) => [-0.382, y + 0.058 - i * 0.0235, -0.4895 - (0.058 - i * 0.0235) * 0.18], tilt, 0, 0.0175);
  sheet.fracture([-0.476, y, -0.486], tilt, 0, 0.068, 13);
  sheet.fracture([-0.288, y, -0.486], tilt, 0, 0.068, 57);

  // Switch panel: two rows of guarded toggles, each with a tell-tale.
  k.part(BONE.dash, () => b.box([0.03, 0.082, -0.507], [0.3, 0.13, 0.014], C.gloss, { bevel: 0.003, rx: tilt }));
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 5; i++) {
      const p = place([0.03, 0.082, -0.4995], tilt)([-0.112 + i * 0.056, 0.022 - j * 0.058, 0]);
      const isOn = (i * 3 + j * 2) % 5 < 3;
      k.part(BONE.dash, () => {
        k.knob(p, 0.0105, 0.004, tilt, 0, C.steel, C.steel);
        b.tube([p, [p[0], p[1] + (isOn ? 0.012 : -0.012), p[2] + 0.024]], 0.0042, i === 4 ? m(0xd0201a, 0.4) : C.chrome, 5);
      });
      sheet.patch([p[0], p[1] + 0.024, p[2] - 0.0035], tilt, 0, 0.013, 0.007, isOn ? (j ? GREEN : AMBER) : [0.05, 0.04, 0.03]);
    }
  }
  // Navigation screen on a bracket above it.
  const nav: V3 = [0.03, 0.222, -0.56];
  k.slab(nav, -0.12, -0.25, [0.158, 0.1, 0.022], C.black, 0.006);
  k.part(BONE.dash, () => {
    b.tube([[0.03, 0.16, -0.59], [0.03, 0.2, -0.575]], 0.01, C.steel, 6);
  });
  sheet.paint('screen', (ctx, a) => {
    ctx.fillStyle = '#c9b487';
    ctx.fillRect(0, 0, 1, a);
    ctx.strokeStyle = '#a58e60';
    ctx.lineWidth = 0.008;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      for (let j = 0; j <= 16; j++) ctx.lineTo(j / 16, a * (0.1 + i * 0.17 + 0.07 * Math.sin(j * 0.6 + i * 1.3)));
      ctx.stroke();
    }
    ctx.strokeStyle = '#c42a12';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    for (let j = 0; j <= 14; j++) ctx.lineTo(0.5 + 0.13 * Math.sin(j * 0.55), a * (1 - j / 14));
    ctx.stroke();
    ctx.fillStyle = '#1b3a8a';
    ctx.beginPath();
    ctx.moveTo(0.55, a * 0.62);
    ctx.lineTo(0.61, a * 0.8);
    ctx.lineTo(0.49, a * 0.8);
    ctx.fill();
    ctx.fillStyle = '#26210f';
    GaugeSheet.write(ctx, 'N', 0.92, a * 0.16, 0.13);
  });
  sheet.picture('screen', place(nav, -0.12, -0.25)([0, 0, 0.001]), -0.12, -0.25, 0.14);

  const flap: V3 = [0.42, 0.02, -0.492];
  k.part(BONE.flap, () => {
    b.box([0.42, 0.08, -0.502], [0.34, 0.12, 0.012], orange, { bevel: 0.003, rx: tilt });
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box([0.42 + sx * 0.155, 0.08 + sy * 0.048, -0.4945 - sy * 0.0088], [0.012, 0.012, 0.005], C.steel, { bevel: 0.002, rx: tilt });
  });

  // Roll cage and a grab bar for whoever is brave enough to ride along.
  k.part(BONE.fixed, () => {
    b.mirrored(() => {
      b.tube([[0.685, -0.4, -0.6], [0.68, 0.1, -0.645], [0.628, 0.5, -0.27], [0.615, 0.545, -0.15], [0.61, 0.555, 0.3]], 0.0155, cage, 8);
      b.tube([[0.68, 0.06, -0.63], [0.69, 0.02, -0.2], [0.69, 0.02, 0.3]], 0.017, cage, 7);
      b.box([0.683, 0.09, -0.62], [0.06, 0.05, 0.05], suede, { bevel: 0.01 });
    });
    b.tube([[-0.615, 0.54, -0.15], [0, 0.552, -0.15], [0.615, 0.54, -0.15]], 0.0155, cage, 8);
  });
  k.part(BONE.dash, () => {
    b.tube([[0.24, 0.13, -0.51], [0.25, 0.135, -0.445], [0.3, 0.136, -0.43], [0.54, 0.136, -0.43], [0.59, 0.135, -0.445], [0.6, 0.13, -0.51]], 0.013, yellow, 8);
  });
  // Fire bottle strapped to the tunnel.
  tunnel(k, 0.03, -0.5, 0.4, 0.2, -0.17, graphite);
  k.part(BONE.fixed, () => {
    b.within(place([0.2, -0.1, -0.34], 0.5, -0.3), () => {
      b.lathe([[-0.09, 0], [-0.08, 0.034], [0.09, 0.036], [0.115, 0.016], [0.13, 0.014], [0.13, 0]], 12, m(0xcf1f18, 0.35));
    });
  });

  // Deep-dish suede wheel with a straight-ahead stripe.
  const wheel = { at: [-0.38, 0.072, -0.265] as V3, tilt: 0.36, lock: 2.2 };
  k.rim(circle(0.185, 32), 0.0155, (i) => (i === 0 || i === 31 ? yellow : suede));
  k.part(BONE.wheel, () => {
    drilledSpokes(k, [90, 180, 270], 0.03, 0.183, 0.042, 0.03, 3, plate, -0.045);
    b.lathe([[-0.075, 0.05], [-0.05, 0.052], [-0.042, 0.044], [-0.04, 0]], 18, plate);
    b.lathe([[-0.041, 0.026], [-0.03, 0.024], [-0.028, 0]], 14, m(0xd0201a, 0.35));
  });
  k.column(wheel.at, wheel.tilt);

  const lever: V3 = [0.0, -0.17, -0.24];
  k.part(BONE.lever, () => {
    b.tube([[0, 0, 0], [-0.012, 0.13, 0.012], [-0.012, 0.21, 0.012]], 0.008, C.steel, 6);
    b.within(place([-0.012, 0.228, 0.012], -Math.PI / 2), () => b.lathe([[-0.024, 0], [-0.018, 0.016], [0, 0.024], [0.017, 0.017], [0.024, 0]], 12, m(0xf4f1e6, 0.3)));
  });

  const mirror = onScreen(k, 0.8);
  k.mirror(mirror, 0.2, 0.045);
  k.visors([0.32, 0.53, -0.285], 0.3, 0.06, plate);
  // Radio handset on its curly cord.
  k.part(BONE.charm, () => {
    const coil = Array.from({ length: 34 }, (_, i): V3 => [Math.cos(i * 1.25) * 0.007, -i * 0.0027, Math.sin(i * 1.25) * 0.007]);
    b.tube(coil, 0.0022, C.rubber, 3);
    b.box([0, -0.125, 0], [0.044, 0.068, 0.024], C.black, { bevel: 0.007 });
    for (let i = 0; i < 4; i++) b.box([0, -0.108 - i * 0.009, 0.0125], [0.028, 0.0035, 0.002], C.steel);
    b.box([0.024, -0.128, 0], [0.008, 0.03, 0.014], m(0xd0201a, 0.5), { bevel: 0.002 });
  });
  k.seat(0.4, -0.08, 0.52, suede, orange);
  k.part(BONE.fixed, () => {
    for (const s of [-1, 1]) b.box([0.4 + s * 0.075, 0.02, 0.048], [0.05, 0.42, 0.012], m(0xc41e18, 0.7, 0, GRAIN.cloth), { rx: 0.2 });
  });
  return k.build({ wheel, charm: hang(mirror), flap, visor: [0.32, 0.53, -0.285], mirror, lever: { at: lever, pose: hGate(3) }, dashFace: -0.51 });
}

// ------------------------------------------------------------------ delivery van

function van(frame: CabinFrame, paint: number): CockpitData {
  const k = new CockpitKit(frame, SEATS.micro_van.eye);
  const { b, sheet } = k;
  const body = m(paint, 0.4, 0, GRAIN.smooth);
  const cream = m(0xefe6cf, 0.5);
  const brown = m(0x7a5236, 0.75, 0, GRAIN.leather);
  const card = m(0xb39a78, 0.8, 0, GRAIN.leather);
  k.lining({ pillar: body, roof: m(0xe4dcc8, 0.95, 0, GRAIN.cloth), card, insert: brown, cap: body, floorSurf: m(0x3b332b, 0.9), floor: -0.62, opener: 'crank', doorZ: -1.2 });

  // Painted steel dash; the passenger side is one long parcel tray.
  const section: Section = (x) =>
    x < -0.06
      ? [[-1.3, -0.006], [-1.14, -0.006], [-1.1, -0.012], [-1.085, -0.03], [-1.08, -0.12], [-1.1, -0.3]]
      : [[-1.31, -0.045], [-1.1, -0.045], [-1.095, 0.004], [-1.078, 0.004], [-1.072, -0.1], [-1.09, -0.3]];
  k.dash([-0.4, -0.2, -0.07, -0.05, 0.2, 0.4], section, (row, x) => (x > -0.06 && row <= 1 ? brown : row <= 3 ? body : row === 4 ? body : C.black));

  // One hooded housing with both dials, standing on the dash like a kettle.
  const y = 0.182;
  const tilt = -0.42;
  k.part(BONE.dash, () => {
    b.within(place([-0.29, y - 0.004, -1.075], tilt), () => {
      const outline = (r: number, z: number): V3[] => Array.from({ length: 25 }, (_, i): V3 => {
        const a = (i / 24) * Math.PI * 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        return [Math.sign(c) * Math.abs(c) ** 0.5 * (0.115 + r), Math.sign(s) * Math.abs(s) ** 0.75 * (0.06 + r), z];
      });
      b.grid([outline(0.004, -0.11), outline(0.03, -0.05), outline(0.034, 0.02), outline(0.03, 0.03), outline(0.024, 0.026)], cream, { out: [0, 0, -0.03] });
      b.fan(outline(0.024, -0.004).slice(0, 24), C.black, { dir: [0, 0, 1] });
      b.grid([outline(0.024, 0.026), outline(0.024, -0.004)], C.black, { in: [0, 0, 0.01] });
    });
    b.box([-0.29, 0.05, -1.13], [0.13, 0.14, 0.08], cream, { bevel: 0.02 });
  });
  const face: DialStyle = { face: '#f3ecd8', ink: '#23364a', red: '#cf3a22', ring: '#23364a' };
  const kmh = speedo(180, 20, 2);
  const rev = tacho(9, 7.5);
  const on = (x: number, dy = 0, dz = 0): V3 => place([-0.29, y - 0.004, -1.075], tilt)([x, dy, dz]);
  k.dial('big0', BONE.speed, on(-0.05), tilt, 0, 0.074, kmh, face, [0.75, 0.05, 0.02], speedOn(kmh));
  k.dial('big1', BONE.rpm, on(0.078, 0.013), tilt, 0, 0.05, rev, face, [0.75, 0.05, 0.02], rpmOn(rev, 900));
  sheet.digit(VALUE.gear, on(0.078, -0.022, 0.002), tilt, 0, 0.026, AMBER);
  lamps(k, (i) => on(0.024 + i * 0.0168, -0.053, 0.002), tilt, 0, 0.0155);
  sheet.fracture(on(-0.05), tilt, 0, 0.072, 63);
  sheet.fracture(on(0.078, 0.013), tilt, 0, 0.048, 19);

  // Deliveries, roughly wedged in.
  const kraft = m(0xb98a55, 0.85, 0, GRAIN.cloth);
  const string = m(0xeee6d2, 0.8);
  k.cargo(() => {
    const parcel = (at: V3, size: V3, ry: number, s: Surf): void => {
      b.box(at, size, s, { bevel: 0.004, ry });
      b.box(at, [size[0] * 1.012, size[1] * 1.012, 0.006], string, { ry });
      b.box(at, [0.006, size[1] * 1.012, size[2] * 1.012], string, { ry });
    };
    parcel([0.11, 0.015, -1.215], [0.17, 0.12, 0.13], 0.16, kraft);
    parcel([0.33, -0.005, -1.2], [0.15, 0.08, 0.12], -0.22, m(0x9fc3bd, 0.7));
    parcel([0.32, 0.062, -1.205], [0.1, 0.055, 0.08], 0.3, m(0xd96a4a, 0.7));
    // Paper cup.
    b.within(place([0.47, -0.045, -1.17], -Math.PI / 2), () => {
      b.lathe([[0, 0.021], [0.082, 0.028]], 12, m(0xf4efe2, 0.7));
      b.lathe([[0.03, 0.0245], [0.031, 0.0262], [0.064, 0.0288], [0.065, 0.027]], 12, brown);
      b.lathe([[0.082, 0.0305], [0.09, 0.0295], [0.093, 0.02], [0.093, 0]], 12, C.black);
    });
    // Clipboard by the driver's elbow, and three fat switches.
    b.box([-0.5, 0.003, -1.17], [0.12, 0.006, 0.16], brown, { ry: 0.2 });
    b.box([-0.5, 0.0075, -1.165], [0.105, 0.003, 0.135], m(0xf7f4ea, 0.8), { ry: 0.2 });
    b.box([-0.487, 0.012, -1.235], [0.05, 0.009, 0.016], C.chrome, { bevel: 0.003, ry: 0.2 });
  });
  k.part(BONE.dash, () => {
    for (let i = 0; i < 3; i++) k.knob([-0.13 + i * 0.045, -0.065, -1.07], 0.014, 0.018, 0, 0, C.black, cream);
  });
  // The tray's drop-down front is what lets go.
  const flap: V3 = [0.28, -0.165, -1.07];
  k.part(BONE.flap, () => {
    b.box([0.28, -0.105, -1.066], [0.36, 0.12, 0.01], body, { bevel: 0.003 });
    b.box([0.28, -0.062, -1.059], [0.06, 0.012, 0.01], C.chrome, { bevel: 0.003 });
    b.box([0.28, -0.125, -1.0605], [0.3, 0.005, 0.003], cream);
  });

  // Bus wheel: big, thin, nearly flat.
  const wheel = { at: [-0.29, 0.008, -0.835] as V3, tilt: 0.86, lock: 2.4 };
  k.rim(circle(0.205, 34), 0.0105, m(0xe9dfc6, 0.3));
  k.part(BONE.wheel, () => {
    for (const s of [-1, 1]) b.tube([[0, 0, -0.02], [s * 0.1, -0.012, -0.006], [s * 0.2, -0.004, 0]], 0.008, m(0xe9dfc6, 0.3), 7);
    b.tube(circle(0.1, 20, -0.002), 0.004, C.chrome, 5, true);
    b.lathe([[-0.05, 0.03], [-0.012, 0.042], [0.0, 0.036], [0.006, 0.02], [0.007, 0]], 18, m(0xe9dfc6, 0.3));
    b.lathe([[0.004, 0.02], [0.01, 0.018], [0.011, 0]], 14, body);
  });
  k.column(wheel.at, wheel.tilt, cream);

  const mirror = onScreen(k, 0.86);
  k.mirror(mirror, 0.19, 0.055, C.chrome);
  k.visors([0.29, 0.688, -0.915], 0.3, 0.13, m(0xcfc4ab, 0.9, 0, GRAIN.cloth));
  // Cloth charm with a bell under it.
  k.part(BONE.charm, () => {
    const cloth = m(0xc2452f, 0.8, 0, GRAIN.cloth);
    b.tube([[0, 0, 0], [0, -0.045, 0]], 0.0016, string, 4);
    b.box([0, -0.078, 0], [0.034, 0.05, 0.008], cloth, { bevel: 0.003 });
    b.box([0, -0.05, 0], [0.024, 0.01, 0.008], cloth, { bevel: 0.002 });
    b.box([0, -0.08, 0], [0.012, 0.03, 0.0095], m(0xf0d489, 0.5));
    b.within(place([0, -0.113, 0], Math.PI / 2), () => b.lathe([[-0.01, 0], [-0.006, 0.0085], [0.002, 0.0105], [0.009, 0.006], [0.01, 0]], 10, m(0xe8bd4a, 0.25, 1)));
  });
  k.seat(0.3, -0.74, 0.5, brown, card);
  tunnel(k, 0, -1.08, -0.3, 0.16, -0.4, C.black);
  const lever: V3 = [-0.05, -0.12, -1.02];
  k.part(BONE.lever, () => {
    b.tube([[0, 0, 0], [0.0, 0.05, 0.05], [0, 0.13, 0.07]], 0.007, C.chrome, 6);
    b.within(place([0, 0.145, 0.073], -Math.PI / 2), () => b.lathe([[-0.02, 0], [-0.015, 0.013], [0, 0.019], [0.014, 0.014], [0.019, 0]], 12, cream));
  });
  return k.build({ wheel, charm: hang(mirror), flap, visor: [0.29, 0.688, -0.915], mirror, lever: { at: lever, pose: hGate(3) }, dashFace: -1.09 });
}

// ------------------------------------------------------------------ shared bits

/** Where a mirror sticks to the windscreen: `v` runs from the bottom edge to the top. */
function onScreen(k: CockpitKit, v: number): V3 {
  const [a, b] = [k.frame.cowl[0]!, k.frame.header[0]!];
  return [0, lerp(a[1], b[1], v), lerp(a[2], b[2], v) + 0.01];
}

const hang = (mirror: V3): V3 => [mirror[0], mirror[1] - 0.055, mirror[2] + 0.055];

/** Centre tunnel from the dash back between the seats. */
function tunnel(k: CockpitKit, x: number, z0: number, z1: number, w: number, top: number, s: Surf, inlay: Surf = s): void {
  const { b } = k;
  k.part(BONE.fixed, () => {
    b.box([x, top - 0.15, (z0 + z1) / 2], [w, 0.3, z1 - z0], s, { bevel: 0.016 });
    if (inlay !== s) b.box([x, top + 0.001, (z0 + z1) / 2], [w * 0.72, 0.006, z1 - z0 - 0.05], inlay, { bevel: 0.002 });
  });
}

/** Flat metal spokes with holes in them. Angles are clockwise from the top of the wheel. */
function drilledSpokes(k: CockpitKit, angles: readonly number[], r0: number, r1: number, w0: number, w1: number, holes: number, s: Surf, dish = -0.012): void {
  const { b } = k;
  for (const deg of angles) {
    b.within(place([0, 0, 0], 0, 0, (-deg * Math.PI) / 180), () => {
      const z = (r: number): number => lerp(dish, 0, clamp((r - r0) / (r1 - r0), 0, 1));
      const w = (r: number): number => lerp(w0, w1, (r - r0) / (r1 - r0)) / 2;
      // Outer strips stay solid; the middle is a ladder of rungs with daylight between.
      const n = holes * 2 + 1;
      for (let i = 0; i < n; i++) {
        const [a, c] = [lerp(r0, r1, i / n), lerp(r0, r1, (i + 1) / n)];
        for (const side of [-1, 1]) {
          const strip = (r: number, f: number): V3 => [side * w(r) * f, r, z(r)];
          b.quad(strip(a, 0.5), strip(a, 1), strip(c, 1), strip(c, 0.5), s, { dir: [0, 0, 1] });
          b.quad(strip(a, 1), [side * w(a), a, z(a) - 0.005], [side * w(c), c, z(c) - 0.005], strip(c, 1), s, { dir: [side, 0, 0] });
        }
        if (i % 2 === 0) b.quad([-w(a) * 0.5, a, z(a)], [w(a) * 0.5, a, z(a)], [w(c) * 0.5, c, z(c)], [-w(c) * 0.5, c, z(c)], s, { dir: [0, 0, 1] });
      }
    });
  }
}

const cache = new Map<VehicleModelId, CockpitData>();

/** Plain arrays plus one small canvas, kept like the bodywork so a second visit costs nothing. */
export function cockpitFor(modelId: VehicleModelId, frame: CabinFrame, paint: number): CockpitData {
  let data = cache.get(modelId);
  if (!data) {
    const build: Record<VehicleModelId, () => CockpitData> = {
      '86_coupe': () => coupe(frame),
      v12_wedge: () => wedge(frame),
      muscle_gt: () => muscle(frame),
      hyper_halo: () => hyper(frame),
      baja_hauler: () => truck(frame),
      micro_van: () => van(frame, paint),
    };
    data = build[modelId]();
    cache.set(modelId, data);
  }
  return data;
}
