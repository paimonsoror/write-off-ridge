import type { V3 } from '../../mesh/geo.ts';
import { paint, S, surf } from '../../mesh/surfaces.ts';
import { egg, mudguard, shell, turned } from '../shapes.ts';
import { drawScale } from '../instruments.ts';
import { place } from '../../mesh/part-builder.ts';
import { MachineKit, mirrorHand } from './machine.ts';
import type { FootPlan, HandPlan, Machine } from './machine.ts';
import { arm, controls, fork, onFork, rakeAxis, shock, wheel } from './running-gear.ts';
import type { ForkLook } from './running-gear.ts';

/** Trundle: a sensible tricycle with somebody's lawnmower on the back. */
export function buildTricycle(): Machine {
  const kit = new MachineKit('tricycle');
  const red = paint(kit.spec.paint);
  const cream = surf(0xf6ecd6, 0.45, 0, 0.6);
  const cane = surf(0xc08a4a, 0.85);
  const [F, L, R]: [V3, V3, V3] = [[0, 0.27, -0.54], [-0.34, 0.27, 0.54], [0.34, 0.27, 0.54]];
  const c = kit.on('chassis');

  const legs: ForkLook = { axle: F, rake: 0.3, half: 0.056, joint: 0.44, top: 0.72, upper: 0.018, lower: 0.0135, upperFinish: red, lowerFinish: S.chrome, lead: 0.03 };
  fork(kit, legs);
  const look = { radius: 0.27, width: 0.062, rim: 0.82, kind: 'wire', spokes: 14, rimFinish: S.chrome, hubFinish: S.chrome, wall: cream, segments: 24 } as const;
  wheel(kit.on('wheelF'), F, look);
  wheel(kit.on('wheelRL'), L, look);
  wheel(kit.on('wheelRR'), R, look);
  arm(kit, 'axle', { on: 'hub-wheelRL', at: L }, { on: 'hub-wheelRR', at: R }, 0.017, S.darkSteel);
  for (const [bone, x] of [['wheelRL', -0.22], ['wheelRR', 0.22]] as const) shock(kit, `spring-${bone}`, { on: 'chassis', at: [x, 0.49, 0.54] }, { on: `hub-${bone}`, at: [x, 0.285, 0.54] }, 0.034, S.chrome, 5);

  // One long swan-necked tube, and the deck it carries.
  const head = onFork(legs, 0.7);
  c.tube([[0, 0.72, head[2]], [0, 0.56, -0.33], [0, 0.37, -0.2], [0, 0.32, -0.04], [0, 0.4, 0.14], [0, 0.5, 0.3]], 0.028, red, 8);
  turned(c, onFork(legs, 0.6), onFork(legs, 0.76), [[0, 0.03], [1, 0.03]], cream, 10);
  c.tube([[0, 0.34, 0.06], [0, 0.6, 0.16], [0, 0.79, 0.225]], 0.018, S.chrome, 7);
  c.mirrored(() => c.tube([[0, 0.36, 0.1], [0.16, 0.47, 0.32], [0.24, 0.5, 0.7]], 0.017, red, 6));
  c.box([0, 0.505, 0.54], [0.54, 0.022, 0.44], cane, { bevel: 0.006 });
  // Saddle with springs.
  shell(c, [
    { z: 0.0, pts: [[0, 0.845], [0.022, 0.842], [0.032, 0.825], [0.024, 0.8], [0, 0.8]] },
    { z: 0.14, pts: [[0, 0.845], [0.04, 0.84], [0.055, 0.815], [0.045, 0.785], [0, 0.785]] },
    { z: 0.27, pts: [[0, 0.86], [0.1, 0.855], [0.128, 0.825], [0.11, 0.785], [0, 0.785]] },
    { z: 0.35, pts: [[0, 0.855], [0.09, 0.85], [0.11, 0.825], [0.09, 0.79], [0, 0.79]] },
  ], surf(0x4a2a18, 0.6));
  c.mirrored(() => turned(c, [0.06, 0.72, 0.29], [0.065, 0.79, 0.29], [[0, 0.022], [0.2, 0.026], [0.25, 0.018], [0.5, 0.026], [0.55, 0.018], [0.8, 0.026], [1, 0.022]], S.chrome, 7));

  // Pedals, which are now for show.
  const axis: V3 = [0, 0.32, -0.08];
  const crank = kit.on('crank');
  turned(crank, [0.05, 0.32, -0.08], [0.058, 0.32, -0.08], [[0, 0.03], [0, 0.085], [1, 0.085], [1, 0.03]], S.chrome, 16);
  turned(crank, [-0.075, 0.32, -0.08], [0.075, 0.32, -0.08], [[0, 0.013], [1, 0.013]], S.chrome, 6);
  crank.box([0.076, 0.32, -0.15], [0.014, 0.024, 0.15], S.chrome, { bevel: 0.004 });
  crank.box([-0.076, 0.32, -0.01], [0.014, 0.024, 0.15], S.chrome, { bevel: 0.004 });
  const right: FootPlan = { at: [0.135, 0.335, -0.22], on: 'pedalR', pitch: 0.12, yaw: 0.05 };
  const left: FootPlan = { at: [-0.135, 0.335, 0.06], on: 'pedalL', pitch: 0.12, yaw: 0.05 };
  for (const f of [left, right]) {
    const b = kit.on(f.on);
    b.box([f.at[0], 0.32, f.at[2]], [0.095, 0.022, 0.07], S.rubber, { bevel: 0.005 });
  }

  const bars = kit.on('bars');
  const steer = kit.on('steer');
  const stem = onFork(legs, 0.93);
  turned(steer, onFork(legs, 0.74), stem, [[0, 0.015], [1, 0.015]], S.chrome, 7);
  const grip: HandPlan = { at: [0.27, 1.06, -0.13], out: [0.62, -0.1, 0.78] };
  bars.mirrored(() => bars.tube([[0, 0.93, stem[2]], [0.07, 0.94, stem[2] - 0.01], [0.17, 1.03, stem[2] - 0.02], [0.24, 1.066, -0.2], [0.32, 1.054, -0.068]], 0.0125, S.chrome, 7));
  controls(bars, { grip: grip.at, out: grip.out, gripFinish: surf(0x8a4a22, 0.75), length: 0.12 });
  // Streamers would be silly. The horn is a safety feature.
  egg(bars, [-0.155, 1.085, -0.33], [0.034, 0.034, 0.042], surf(0x16171a, 0.7), 9, 6);
  turned(bars, [-0.155, 1.085, -0.36], [-0.155, 1.09, -0.52], [[0, 0.014], [0.55, 0.016], [0.8, 0.028], [1, 0.055], [1, 0.05], [0.8, 0.02]], surf(0xe0b24c, 0.22, 0.9), 11);
  turned(bars, [0.125, 1.02, -0.3], [0.125, 1.06, -0.3], [[0, 0.034], [0.5, 0.032], [1, 0.012], [1, 0]], S.chrome, 11);
  bars.box([0, 0.975, stem[2] + 0.004], [0.1, 0.05, 0.05], S.black, { bevel: 0.012, rx: 0.45 });

  const basket = kit.piece({ bone: 'basket', on: 'steer', zone: 'front', share: 0.85, loose: 6, gone: 14, pivot: [0, 0.68, -0.42], axis: [1, 0, 0.25], sag: 0.45 });
  const wall = (y: number, k: number): V3[] => [[-0.15 * k, y, -0.47], [0.15 * k, y, -0.47], [0.16 * k, y, -0.47 - 0.23 * k], [-0.16 * k, y, -0.47 - 0.23 * k]];
  const [low, top] = [wall(0.67, 0.86), wall(0.86, 1)];
  basket.lining = surf(0x8a5f2e, 0.9);
  for (let i = 0; i < 4; i++) basket.quad(low[i]!, low[(i + 1) % 4]!, top[(i + 1) % 4]!, top[i]!, cane, { out: [0, 0.76, -0.58] });
  basket.fan(low, cane, { dir: [0, -1, 0] });
  basket.lining = null;
  for (const y of [0.735, 0.8, 0.866]) basket.tube(wall(y, y > 0.85 ? 1.02 : 0.93 + (y - 0.735)), y > 0.85 ? 0.0125 : 0.006, surf(0x9b6a34, 0.85), 5, true);
  basket.mirrored(() => basket.tube([[0.035, 0.74, -0.33], [0.06, 0.7, -0.42], [0.06, 0.662, -0.5], [0.05, 0.66, -0.66]], 0.009, S.chrome, 5));
  // Forms, in triplicate.
  for (let i = 0; i < 3; i++) basket.box([-0.02 + i * 0.012, 0.84 + i * 0.022, -0.585], [0.2, 0.018, 0.15], surf(i === 1 ? 0xf7e3a0 : 0xfbfaf4, 0.9), { ry: 0.12 - i * 0.15, rx: 0.06 });
  basket.box([0.02, 0.76, -0.716], [0.13, 0.075, 0.008], surf(0xfbfaf4, 0.7), { bevel: 0.003, rx: -0.09 });
  basket.box([0.02, 0.762, -0.7215], [0.09, 0.02, 0.004], surf(0xd2352c, 0.6), { rx: -0.09 });

  const guard = kit.piece({ bone: 'guardF', on: 'slider', zone: 'front', share: 0.8, loose: 5, gone: 12, pivot: [0, 0.54, -0.48], axis: [1, 0, 0.2], sag: 0.35 });
  mudguard(guard, [-0.54, 0.27], 0.288, 0.04, 62, 186, red, { steps: 7, lip: 0.02 });
  for (const [bone, x, zone] of [['guardL', -0.34, 'left'], ['guardR', 0.34, 'right']] as const) {
    const b = kit.piece({ bone, on: `hub-wheel${bone === 'guardL' ? 'RL' : 'RR'}`, zone, share: 0.8, loose: 5, gone: 12, pivot: [x * 0.85, 0.54, 0.54], axis: [0.2, 0, 1], sag: -0.4 * Math.sign(x) });
    b.within(place([x, 0, 0]), () => mudguard(b, [0.54, 0.27], 0.288, 0.042, 42, 164, red, { steps: 6, lip: 0.02 }));
  }
  c.mirrored(() => c.box([0.2, 0.47, 0.765], [0.05, 0.04, 0.02], S.tailR, { bevel: 0.006 }));

  // Two-stroke, pull-start, no paperwork.
  const mower = kit.piece({ bone: 'mower', on: 'chassis', zone: 'rear', share: 0.7, loose: 9, gone: 20, pivot: [0, 0.52, 0.7], axis: [1, 0, 0.2], sag: 0.35 });
  mower.box([0, 0.585, 0.54], [0.26, 0.13, 0.27], S.engine, { bevel: 0.02 });
  for (let i = 0; i < 5; i++) mower.box([-0.03, 0.665 + i * 0.022, 0.51], [0.17, 0.012, 0.17], S.steel, { bevel: 0.003 });
  turned(mower, [0.03, 0.65, 0.57], [0.03, 0.8, 0.57], [[0, 0.1], [0.55, 0.105], [0.8, 0.09], [1, 0.045], [1, 0]], surf(0x3b8f3e, 0.4, 0, 0.6), 14);
  turned(mower, [0.03, 0.8, 0.57], [0.03, 0.83, 0.57], [[0, 0.04], [1, 0.034], [1, 0]], S.black, 10);
  mower.tube([[-0.12, 0.6, 0.6], [-0.2, 0.62, 0.62], [-0.22, 0.66, 0.68], [-0.22, 0.72, 0.8]], 0.02, S.darkSteel, 7);
  mower.box([-0.215, 0.62, 0.6], [0.07, 0.07, 0.14], S.steel, { bevel: 0.014 });
  mower.box([0.145, 0.68, 0.46], [0.07, 0.11, 0.12], surf(0xd8322a, 0.4, 0, 0.5), { bevel: 0.02 });
  turned(mower, [0.145, 0.735, 0.46], [0.145, 0.765, 0.46], [[0, 0.022], [1, 0.022], [1, 0]], S.black, 8);
  mower.tube([[0.1, 0.73, 0.65], [0.13, 0.75, 0.72]], 0.004, S.black, 4);
  mower.box([0.13, 0.752, 0.725], [0.07, 0.022, 0.022], S.black, { bevel: 0.006 });

  // Visible from space.
  const flag = kit.piece({ bone: 'flag', on: 'chassis', zone: 'rear', share: 0.9, loose: 3, gone: 9, pivot: [-0.24, 0.52, 0.74], axis: [1, 0, 0.4], sag: 0.35 });
  flag.tube([[-0.24, 0.5, 0.74], [-0.24, 1.2, 0.77], [-0.24, 1.66, 0.84]], 0.0065, S.steel, 5);
  const orange = surf(0xff6a13, 0.8);
  for (const dir of [1, -1]) flag.tri([-0.24 + dir * 0.002, 1.655, 0.84], [-0.24 + dir * 0.002, 1.47, 0.81], [-0.24 + dir * 0.002, 1.55, 1.08], orange, { dir: [dir, 0, 0] });

  return kit.finish({
    steering: { pivot: onFork(legs, 0.68), axis: rakeAxis(legs.rake) },
    bars: [0, 0.93, stem[2]],
    swing: [0, 0.4, 0.2],
    wheels: [
      { bone: 'wheelF', from: [0, 1], hub: F, radius: 0.27, width: 0.062, by: 'fork' },
      { bone: 'wheelRL', from: [2], hub: L, radius: 0.27, width: 0.062, by: 'free' },
      { bone: 'wheelRR', from: [3], hub: R, radius: 0.27, width: 0.062, by: 'free' },
    ],
    crank: axis,
    seat: {
      hips: [0, 0.965, 0.25], lean: 0.1, tuck: 0.4, tuckShift: [0, 0, 0.0], standShift: [0, 0.16, -0.06], standLean: 0.4, turn: 0,
      hands: [mirrorHand(grip), grip],
      carry: { at: [-0.1, 1.2, -0.11], palm: [0.1, 0.55, 0.85], fingers: [1, 0.12, -0.05], isLevel: false },
      feet: [left, right], knees: [0.22, 0.35], elbows: [0.75, -0.5], hang: 0.13, knee: 0.15, stands: 0.8,
    },
    eye: { at: [0, 1.62, 0.2], pitch: 26, fov: 80 },
    hood: { at: [0, 1.12, -0.44], pitch: 13, fov: 76 },
    outlets: [[-0.22, 0.74, 0.84]],
    engine: [0, 0.66, 0.54],
    livery: { y0: 0.2, y1: 1.0, flank: () => {} },
    chips: [kit.spec.paint, kit.spec.paint, 0xc08a4a, 0xfbfaf4, 0x5b5f64],
    dials: {
      on: 'bars', at: [0, 0.998, stem[2] + 0.018], tilt: 1.12, size: [0.084, 0.084], round: true,
      face: (ctx, w, h) => {
        ctx.fillStyle = '#fffaf0';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#d92f3c';
        ctx.lineWidth = w * 0.08;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, w * 0.47, 0, 7);
        ctx.stroke();
        drawScale(ctx, w / 2, h / 2, w * 0.4, -2.1, 2.1, ['OK', 'HM', 'NO', '!!'], '#2a2320', w * 0.105);
      },
      needle: { at: [0.5, 0.5], length: 0.32, from: -2.1, to: 2.1, shows: 'speed', max: 95, color: 0x1f49b8 },
    },
  });
}
