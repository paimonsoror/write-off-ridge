import type { V3 } from '../../mesh/geo.ts';
import { paint, S, surf } from '../../mesh/surfaces.ts';
import { mudguard, shell, turned } from '../shapes.ts';
import { MachineKit, mirrorHand } from './machine.ts';
import type { FootPlan, HandPlan, Machine } from './machine.ts';
import { controls, fork, onFork, rakeAxis, wheel } from './running-gear.ts';
import type { ForkLook } from './running-gear.ts';

/** Last Mile E1: a plank, a pole and a tariff. */
export function buildKickScooter(): Machine {
  const kit = new MachineKit('kick_scooter');
  const cyan = paint(kit.spec.paint);
  const dark = surf(0x23262b, 0.5, 0.2);
  const [F, R]: [V3, V3] = [[0, 0.13, -0.47], [0, 0.13, 0.47]];
  const c = kit.on('chassis');

  const legs: ForkLook = { axle: F, rake: 0.2, half: 0.046, joint: 0.2, top: 0.33, upper: 0.016, lower: 0.012, upperFinish: dark, lowerFinish: S.steel };
  fork(kit, legs);
  const look = { radius: 0.13, width: 0.055, rim: 0.62, kind: 'cast', spokes: 5, rimFinish: dark, hubFinish: cyan, segments: 18 } as const;
  wheel(kit.on('wheelF'), F, { ...look, disc: 0.05, discSides: [-1] });
  wheel(kit.on('wheelR'), R, look);
  const swing = kit.on('swing');
  swing.mirrored(() => swing.tube([[0.045, 0.15, 0.28], [0.045, 0.13, 0.47]], 0.014, dark, 4));
  turned(swing, [-0.055, 0.13, 0.47], [0.055, 0.13, 0.47], [[0, 0], [0, 0.012], [1, 0.012], [1, 0]], S.steel, 6);

  // Deck, with grip tape and a battery nobody has charged.
  shell(c, [
    { z: -0.36, pts: [[0, 0.215], [0.045, 0.213], [0.055, 0.2], [0.045, 0.165], [0, 0.16]] },
    { z: -0.26, pts: [[0, 0.178], [0.085, 0.176], [0.095, 0.16], [0.08, 0.12], [0, 0.115]] },
    { z: 0.24, pts: [[0, 0.178], [0.085, 0.176], [0.095, 0.16], [0.08, 0.12], [0, 0.115]] },
    { z: 0.36, pts: [[0, 0.178], [0.06, 0.176], [0.068, 0.165], [0.055, 0.14], [0, 0.135]] },
  ], (_, j) => (j === 0 ? S.rubber : j === 3 ? S.under : cyan));
  turned(c, [0, 0.19, -0.3], onFork(legs, 0.36), [[0, 0.03], [0.6, 0.026], [1, 0.034], [1, 0]], cyan, 8);
  turned(c, onFork(legs, 0.27), onFork(legs, 0.4), [[0, 0.028], [1, 0.028]], dark, 10);

  // The pole folds, in theory.
  const steer = kit.on('steer');
  const pole = (y: number): V3 => onFork(legs, y);
  turned(steer, pole(0.39), pole(1.11), [[0, 0.03], [0.09, 0.03], [0.1, 0.021], [0.86, 0.021], [0.87, 0.016], [1, 0.016]], (i) => (i === 0 ? dark : i < 3 ? cyan : S.steel), 9);
  steer.box([0, 0.44, pole(0.44)[2] + 0.035], [0.02, 0.09, 0.02], surf(0xe2352b, 0.5), { bevel: 0.005, rx: 0.25 });
  steer.box([0, 0.94, pole(0.94)[2] - 0.034], [0.044, 0.05, 0.036], S.headR, { bevel: 0.01 });

  const sign = kit.piece({ bone: 'tariff', on: 'steer', zone: 'front', share: 0.9, loose: 3, gone: 8, pivot: [0, 0.8, pole(0.8)[2]], axis: [0.2, 0, 1], sag: 0.5 });
  const [, sy, sz] = pole(0.68);
  sign.within((p) => [p[0], p[1] + sy, p[2] + sz - 0.03 + p[1] * 0.2], () => {
    sign.box([0, 0, 0], [0.15, 0.25, 0.012], surf(0xffffff, 0.5), { bevel: 0.004 });
    sign.box([0, 0.085, -0.008], [0.13, 0.05, 0.004], surf(kit.spec.paint, 0.5));
    // Not a code that leads anywhere.
    const code = ['1110111', '1010101', '1110011', '0001010', '1101101', '0101011', '1110101'];
    code.forEach((row, j) => [...row].forEach((bit, i) => bit === '1' && sign.box([0.048 - i * 0.016, 0.04 - j * 0.016, -0.008], [0.016, 0.016, 0.004], surf(0x15171b, 0.6))));
    sign.box([0, 0, 0.012], [0.045, 0.24, 0.014], dark);
  });

  const bars = kit.on('bars');
  const [, by, bz] = pole(1.11);
  const grip: HandPlan = { at: [0.2, by + 0.012, bz + 0.035], out: [0.98, 0, 0.17] };
  bars.mirrored(() => bars.tube([[0, by, bz], [0.08, by + 0.012, bz + 0.014], [0.265, by + 0.012, bz + 0.046]], 0.0135, dark, 7));
  controls(bars, { grip: grip.at, out: grip.out, length: 0.115, gripFinish: surf(0x2f3338, 0.8) });
  bars.box([0, by + 0.028, bz + 0.004], [0.12, 0.034, 0.085], dark, { bevel: 0.01, rx: 0.5 });
  const bell = [0.105, by + 0.034, bz - 0.006] as const;
  turned(bars, [bell[0], bell[1] - 0.012, bell[2]], [bell[0], bell[1] + 0.022, bell[2]], [[0, 0.024], [0.5, 0.022], [1, 0.008], [1, 0]], S.chrome, 9);

  const guard = kit.piece({ bone: 'guardR', on: 'swing', zone: 'rear', share: 0.8, loose: 4, gone: 10, pivot: [0, 0.27, 0.34], axis: [1, 0, 0.2], sag: -0.4 });
  mudguard(guard, [0.47, 0.13], 0.15, 0.036, 62, 158, cyan, { steps: 5, lip: 0.02 });
  guard.box([0, 0.2, 0.615], [0.045, 0.03, 0.016], S.tailR, { bevel: 0.005, rx: -0.5 });
  const guardF = kit.piece({ bone: 'guardF', on: 'slider', zone: 'front', share: 0.8, loose: 4, gone: 10, pivot: [0, 0.28, -0.43], axis: [1, 0, 0.2], sag: 0.4 });
  mudguard(guardF, [-0.47, 0.13], 0.148, 0.034, 50, 128, cyan, { steps: 4, lip: 0.018 });

  const left: FootPlan = { at: [-0.03, 0.18, -0.16], on: 'chassis', pitch: 0, yaw: 0.35 };
  const right: FootPlan = { at: [0.03, 0.18, 0.13], on: 'chassis', pitch: 0, yaw: 0.75 };
  return kit.finish({
    steering: { pivot: onFork(legs, 0.3), axis: rakeAxis(legs.rake) },
    bars: [0, by, bz],
    swing: [0, 0.16, 0.26],
    wheels: [
      { bone: 'wheelF', from: [0, 1], hub: F, radius: 0.13, width: 0.055, by: 'fork' },
      { bone: 'wheelR', from: [2, 3], hub: R, radius: 0.13, width: 0.055, by: 'swing' },
    ],
    crank: null,
    seat: {
      hips: [0, 1.085, 0.13], lean: 0.12, tuck: 0.55, tuckShift: [0, -0.16, 0.12], standShift: [0, 0.03, 0.02], standLean: 0.3, turn: -0.4,
      hands: [mirrorHand(grip), grip],
      carry: { at: [-0.42, 0.98, 0.14], palm: [1, 0, 0], fingers: [0, -1, 0], isLevel: true },
      feet: [left, right], knees: [0.32, 0.1], elbows: [0.7, -0.5], hang: -0.09, knee: 0.2, stands: 1,
    },
    eye: { at: [0, 1.74, 0.08], pitch: 27, fov: 80 },
    hood: { at: [0, 0.4, -0.55], pitch: 8, fov: 78 },
    outlets: [],
    engine: [0, 0.2, 0.05],
    livery: {
      y0: 0.1, y1: 0.5,
      flank: (b) => b.text('LAST MILE', 0, 0.147, 0.036, '#ffffff'),
    },
    chips: [kit.spec.paint, kit.spec.paint, 0x23262b, 0xffffff, 0xa8adb2],
    dials: {
      on: 'bars', at: [0, by + 0.0475, bz + 0.0145], tilt: 1.07, size: [0.106, 0.07],
      face: (ctx, w, h) => {
        ctx.fillStyle = '#071318';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#35c6d6';
        ctx.fillRect(0, 0, w, h * 0.2);
        ctx.fillStyle = '#071318';
        ctx.font = `900 ${h * 0.14}px "Arial Black", "DejaVu Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('YOU OWE', w / 2, h * 0.155);
        ctx.fillStyle = '#35c6d6';
        ctx.font = `900 ${h * 0.12}px "DejaVu Sans", sans-serif`;
        ctx.fillText('AND COUNTING', w / 2, h * 0.94);
      },
      digits: { at: [0.46, 0.52], height: 0.46, shows: 'fare', color: 0xf4ffff },
    },
  });
}
