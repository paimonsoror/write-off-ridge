import type { V3 } from '../../mesh/geo.ts';
import { paint, S, surf } from '../../mesh/surfaces.ts';
import { egg, mudguard, shell, turned } from '../shapes.ts';
import { drawScale } from '../instruments.ts';
import { MachineKit, mirrorFoot, mirrorHand } from './machine.ts';
import type { FootPlan, HandPlan, Machine } from './machine.ts';
import { controls, mirrors, onFork, rakeAxis, shock, wheel } from './running-gear.ts';
import type { ForkLook } from './running-gear.ts';

/** Biscotto 125: curves, cream trim, and a box of pastries. */
export function buildMoped(): Machine {
  const kit = new MachineKit('moped');
  const peach = paint(kit.spec.paint);
  const cream = surf(0xfff5e4, 0.4, 0, 0.7);
  const tan = surf(0x8a5230, 0.7);
  const [F, R]: [V3, V3] = [[0, 0.24, -0.63], [0, 0.24, 0.63]];
  const c = kit.on('chassis');

  // One-sided front suspension, with its spring on show.
  const legs: ForkLook = { axle: F, rake: 0.36, half: 0.06, joint: 0.4, top: 0.9, upper: 0.02, lower: 0.016, upperFinish: S.steel, lowerFinish: S.steel, lead: 0.04 };
  const steer = kit.on('steer');
  const slider = kit.on('slider');
  turned(steer, onFork(legs, 0.42), onFork(legs, 0.92), [[0, 0.024], [1, 0.024]], cream, 8);
  steer.tube([onFork(legs, 0.5), [0.055, 0.44, onFork(legs, 0.46)[2]], [0.082, 0.34, -0.53]], 0.02, cream, 6);
  slider.tube([[0.082, 0.3, -0.545], [0.082, 0.24, -0.63]], 0.022, S.steel, 6);
  turned(slider, [0.02, 0.24, -0.63], [0.1, 0.24, -0.63], [[0, 0.012], [1, 0.02], [1, 0]], S.chrome, 8);
  shock(kit, 'shockF', { on: 'steer', at: [0.084, 0.47, -0.52] }, { on: 'slider', at: [0.084, 0.255, -0.62] }, 0.022, S.chrome, 5);
  const look = { radius: 0.24, width: 0.1, rim: 0.6, kind: 'plain', spokes: 0, rimFinish: cream, hubFinish: S.chrome, wall: surf(0xf5efdf, 0.7) } as const;
  wheel(kit.on('wheelF'), F, look);
  wheel(kit.on('wheelR'), R, look);
  const swing = kit.on('swing');
  swing.box([-0.09, 0.27, 0.46], [0.06, 0.13, 0.42], S.engine, { bevel: 0.03 });
  turned(swing, [-0.1, 0.24, 0.63], [0.08, 0.24, 0.63], [[0, 0], [0, 0.03], [0.4, 0.014], [1, 0.014], [1, 0]], S.steel, 7);
  shock(kit, 'shockR', { on: 'chassis', at: [-0.1, 0.56, 0.62] }, { on: 'swing', at: [-0.1, 0.32, 0.64] }, 0.028, S.chrome, 5);

  // Headset: the bars, the lamp and the clock are all one lump.
  const bars = kit.on('bars');
  const at = onFork(legs, 0.95);
  const grip: HandPlan = { at: [0.27, 0.985, -0.29], out: [0.97, 0.02, 0.24] };
  shell(bars, [
    { z: -0.48, pts: [[0, 1.0], [0.05, 0.99], [0.075, 0.945], [0.05, 0.9], [0, 0.89]] },
    { z: -0.4, pts: [[0, 1.03], [0.09, 1.015], [0.11, 0.955], [0.075, 0.885], [0, 0.88]] },
    { z: -0.28, pts: [[0, 1.02], [0.08, 1.005], [0.095, 0.955], [0.065, 0.9], [0, 0.895]] },
  ], peach);
  turned(bars, [0, 0.945, -0.46], [0, 0.942, -0.525], [[0, 0.058], [0.6, 0.066], [1, 0.062], [1, 0.05]], S.chrome, 14);
  turned(bars, [0, 0.9425, -0.512], [0, 0.942, -0.53], [[0, 0.056], [0.6, 0.05], [1, 0.02], [1, 0]], S.headR, 14);
  bars.mirrored(() => bars.tube([[0.07, 0.965, -0.35], [0.16, 0.985, -0.325], [0.345, 0.986, -0.272]], 0.018, peach, 7));
  controls(bars, { grip: grip.at, out: grip.out, gripFinish: surf(0x6b3b22, 0.7), radius: 0.019 });

  const guard = kit.piece({ bone: 'guardF', on: 'slider', zone: 'front', share: 0.8, loose: 6, gone: 14, pivot: [0, 0.5, -0.56], axis: [1, 0.2, 0], sag: 0.35 });
  mudguard(guard, [-0.63, 0.25], 0.275, 0.09, 18, 172, peach, { steps: 9, lip: 0.075, crown: 0.022 });
  guard.tube([[0, 0.5, -0.76], [0, 0.55, -0.69], [0, 0.56, -0.6]], 0.008, S.chrome, 5);

  // Leg shield: one sheet, rolled at the edges.
  const shield = kit.piece({ bone: 'shield', on: 'chassis', zone: 'front', share: 0.55, loose: 12, gone: 26, pivot: [0, 0.32, -0.32], axis: [1, 0, 0.1], sag: 0.2 });
  shield.lining = cream;
  const rows = [[0.93, -0.5, 0.1], [0.89, -0.505, 0.17], [0.76, -0.485, 0.215], [0.6, -0.455, 0.225], [0.44, -0.42, 0.215], [0.31, -0.37, 0.19], [0.27, -0.3, 0.185]] as const;
  shield.grid(rows.map(([y, z, half]) => [-1, -0.86, -0.5, 0, 0.5, 0.86, 1].map((k): V3 => [k * half, y, z + 0.02 + k * k * 0.085])), peach, { dir: [0, 0.1, -1] });
  shield.lining = null;
  shield.mirrored(() => shield.tube(rows.map(([y, z, half]): V3 => [half, y, z + 0.105]), 0.009, S.chrome, 5));
  shield.box([0, 0.72, -0.492], [0.05, 0.26, 0.025], cream, { bevel: 0.01, rx: -0.14 });
  shield.box([0, 0.79, -0.508], [0.08, 0.022, 0.012], S.chrome, { bevel: 0.004 });
  c.box([0, 0.275, -0.12], [0.36, 0.05, 0.46], peach, { bevel: 0.016 });
  for (const x of [-0.12, -0.06, 0, 0.06, 0.12]) c.box([x, 0.303, -0.12], [0.022, 0.012, 0.42], S.rubber);
  c.box([0, 0.24, 0.02], [0.2, 0.08, 0.7], S.under, { bevel: 0.02 });
  c.box([0, 0.5, -0.4], [0.07, 0.6, 0.06], cream, { bevel: 0.015, rx: 0.12 });

  // Bodywork swells over the engine like a bee.
  shell(c, [
    { z: 0.06, pts: [[0, 0.68], [0.08, 0.675], [0.13, 0.62], [0.12, 0.36], [0, 0.34]] },
    { z: 0.2, pts: [[0, 0.7], [0.11, 0.69], [0.175, 0.6], [0.16, 0.36], [0, 0.34]] },
    { z: 0.44, pts: [[0, 0.7], [0.12, 0.69], [0.19, 0.58], [0.15, 0.4], [0, 0.4]] },
    { z: 0.68, pts: [[0, 0.68], [0.1, 0.67], [0.16, 0.57], [0.12, 0.42], [0, 0.42]] },
    { z: 0.83, pts: [[0, 0.6], [0.05, 0.595], [0.08, 0.53], [0.055, 0.45], [0, 0.45]] },
  ], peach);
  for (const side of [1, -1]) {
    const cowl = kit.piece({ bone: side > 0 ? 'cowlR' : 'cowlL', on: 'chassis', zone: side > 0 ? 'right' : 'left', share: 0.85, loose: 6, gone: 15, pivot: [0.16 * side, 0.64, 0.4], axis: [0, 0.1, 1], sag: 0.3 * side });
    egg(cowl, [0.13 * side, 0.475, 0.46], [0.135, 0.17, 0.3], peach, side > 0 ? [0, 22, 45, 68, 90, 112, 135, 158, 180] : [180, 202, 225, 248, 270, 292, 315, 338, 360], [82, 60, 40, 20, 0, -20, -40, -60, -80]);
    cowl.box([0.262 * side, 0.5, 0.46], [0.012, 0.018, 0.34], S.chrome, { bevel: 0.004 });
    for (let i = 0; i < 4; i++) cowl.box([0.254 * side, 0.45, 0.36 + i * 0.05], [0.012, 0.06, 0.014], S.well, { rx: 0.3 });
  }
  shell(c, [
    { z: 0.03, pts: [[0, 0.755], [0.08, 0.745], [0.105, 0.715], [0.09, 0.67], [0, 0.67]] },
    { z: 0.2, pts: [[0, 0.775], [0.12, 0.765], [0.145, 0.725], [0.12, 0.68], [0, 0.68]] },
    { z: 0.44, pts: [[0, 0.795], [0.115, 0.785], [0.14, 0.745], [0.11, 0.69], [0, 0.69]] },
    { z: 0.58, pts: [[0, 0.785], [0.08, 0.775], [0.1, 0.735], [0.08, 0.68], [0, 0.68]] },
  ], (_, j) => (j === 2 ? cream : tan));
  c.box([0, 0.56, 0.845], [0.11, 0.05, 0.03], S.tailR, { bevel: 0.01 });
  c.box([0, 0.46, 0.83], [0.15, 0.1, 0.01], S.plate, { rx: 0.2 });
  turned(c, [0.13, 0.25, 0.3], [0.15, 0.27, 0.8], [[0, 0.02], [0.3, 0.022], [0.36, 0.042], [0.92, 0.042], [1, 0.02], [1, 0]], S.chrome, 9);

  const box = kit.piece({ bone: 'pastries', on: 'chassis', zone: 'rear', share: 1, loose: 4, gone: 10, pivot: [0, 0.79, 0.58], axis: [1, 0, 0.2], sag: 0.4 });
  box.mirrored(() => box.tube([[0.08, 0.7, 0.56], [0.09, 0.795, 0.62], [0.09, 0.795, 0.86]], 0.009, S.chrome, 5));
  box.box([0, 0.935, 0.74], [0.34, 0.27, 0.27], cream, { bevel: 0.03 });
  box.box([0, 1.03, 0.74], [0.348, 0.016, 0.278], peach, { bevel: 0.005 });
  // A croissant on the lid: five rolls in a curve.
  for (let i = -2; i <= 2; i++) egg(box, [i * 0.043, 1.088 - Math.abs(i) * 0.004, 0.72 + i * i * 0.014], [0.03, 0.036 - Math.abs(i) * 0.008, 0.042 - Math.abs(i) * 0.009], surf(i % 2 ? 0xc67a2c : 0xdd9a44, 0.5), 7, 5);
  mirrors(kit, 'bars', [0.12, 1.0, -0.33], [0.27, 1.14, -0.36], [0.085, 0.075, 0.03], S.chrome, 6);

  const foot: FootPlan = { at: [0.12, 0.312, -0.17], on: 'chassis', pitch: 0, yaw: 0.1 };
  return kit.finish({
    steering: { pivot: onFork(legs, 0.8), axis: rakeAxis(legs.rake) },
    bars: [0, 0.94, at[2]],
    swing: [0, 0.3, 0.26],
    wheels: [
      { bone: 'wheelF', from: [0, 1], hub: F, radius: 0.24, width: 0.1, by: 'fork' },
      { bone: 'wheelR', from: [2, 3], hub: R, radius: 0.24, width: 0.1, by: 'swing' },
    ],
    crank: null,
    seat: {
      hips: [0, 0.895, 0.24], lean: 0.06, tuck: 0.34, tuckShift: [0, 0, 0.03], standShift: [0, 0.22, -0.02], standLean: 0.35, turn: 0,
      hands: [mirrorHand(grip), grip],
      carry: { at: [-0.4, 1.5, 0.02], palm: [0, 1, 0], fingers: [-0.5, 0, 0.85], isLevel: true },
      feet: [mirrorFoot(foot), foot], knees: [0.2, 0.4], elbows: [0.6, -0.6], hang: -0.03, knee: 0.2, stands: 0.55,
    },
    eye: { at: [0, 1.56, 0.17], pitch: 24, fov: 78 },
    hood: { at: [0, 0.74, -0.57], pitch: 11, fov: 78 },
    outlets: [[0.15, 0.27, 0.83]],
    engine: [-0.05, 0.42, 0.5],
    livery: {
      y0: 0.25, y1: 1.05,
      flank: (b) => {
        b.poly([[0.12, 0.665], [0.84, 0.62], [0.84, 0.605], [0.12, 0.64]], '#fff5e4');
        b.text('Biscotto', 0.44, 0.545, 0.062, '#fff5e4', 'italic 700');
      },
      top: (b) => {
        for (const x of [-0.03, 0.03]) b.poly([[-0.95, x - 0.008], [-0.3, x - 0.008], [-0.3, x + 0.008], [-0.95, x + 0.008]], '#e5835a');
      },
    },
    chips: [kit.spec.paint, kit.spec.paint, 0xfff5e4, 0xd9dde0, 0x8a5230],
    dials: {
      on: 'bars', at: [0, 1.034, -0.345], tilt: 1.12, size: [0.105, 0.105], round: true,
      face: (ctx, w, h) => {
        ctx.fillStyle = '#c9ced2';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff8ea';
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, w * 0.45, 0, 7);
        ctx.fill();
        drawScale(ctx, w / 2, h / 2, w * 0.42, -2.2, 2.2, [0, 20, 40, 60, 80, 100, 120], '#5a3722', w * 0.08);
        ctx.font = `italic 700 ${h * 0.09}px Georgia, "DejaVu Serif", serif`;
        ctx.fillStyle = '#d06a3f';
        ctx.fillText('Biscotto', w / 2, h * 0.34);
      },
      needle: { at: [0.5, 0.5], length: 0.34, from: -2.2, to: 2.2, shows: 'speed', max: 120, color: 0xd2452a },
      lamp: { at: [0.5, 0.22], radius: 0.035 },
    },
  });
}
