import { lerp } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import { paint, S, surf } from '../../mesh/surfaces.ts';
import { mudguard, plate, shell, turned } from '../shapes.ts';
import { MachineKit, mirrorFoot, mirrorHand } from './machine.ts';
import type { FootPlan, HandPlan, Machine } from './machine.ts';
import { chain, controls, fork, mirrors, onFork, rakeAxis, shock, sprocket, wheel } from './running-gear.ts';
import type { ForkLook } from './running-gear.ts';

/** Switchblade 900: all edges, folded up tight. */
export function buildSportBike(): Machine {
  const kit = new MachineKit('sport_bike');
  const red = paint(kit.spec.paint);
  const smoke = surf(0x1d2a33, 0.08, 0.2, 0.9);
  const gold = surf(0xd9a441, 0.3, 0.8);
  const [F, R]: [V3, V3] = [[0, 0.31, -0.71], [0, 0.31, 0.71]];
  const c = kit.on('chassis');

  const legs: ForkLook = { axle: F, rake: 0.42, half: 0.088, joint: 0.5, top: 0.9, upper: 0.029, lower: 0.021, upperFinish: gold, lowerFinish: S.darkSteel, lead: 0.03 };
  fork(kit, legs);
  const front = { radius: 0.31, width: 0.125, rim: 0.68, kind: 'cast', spokes: 5, rimFinish: surf(0x1b1c20, 0.35, 0.4, 0.4), hubFinish: gold, disc: 0.16, discSides: [-1, 1], wall: surf(0xd8322a, 0.6) } as const;
  wheel(kit.on('wheelF'), F, front);
  wheel(kit.on('wheelR'), R, { ...front, width: 0.18, disc: 0.12, discSides: [1] });
  sprocket(kit.on('wheelR'), -0.1, R, 0.1, gold);
  for (const x of [-0.112, 0.112]) kit.on('slider').box([x, 0.375, -0.585], [0.03, 0.1, 0.05], gold, { bevel: 0.008, rx: -0.5 });

  // Clip-ons below the top clamp.
  const bars = kit.on('bars');
  const grip: HandPlan = { at: [0.27, 0.875, -0.4], out: [0.93, -0.16, 0.33] };
  const clamp = onFork(legs, 0.88);
  bars.mirrored(() => bars.tube([[0.088, clamp[1], clamp[2]], [0.14, 0.895, -0.448], [0.345, 0.862, -0.372]], 0.0135, S.darkSteel, 6));
  controls(bars, { grip: grip.at, out: grip.out });
  bars.box([0, 0.9, clamp[2] + 0.004], [0.23, 0.028, 0.075], S.satin, { bevel: 0.008, rx: 0.42 });

  // Frame, engine and plumbing.
  const alloy = surf(0x9ba1a6, 0.42, 0.75);
  c.mirrored(() => {
    c.tube([[0.045, 0.84, -0.4], [0.13, 0.7, -0.16], [0.13, 0.5, 0.14], [0.11, 0.36, 0.26]], 0.034, alloy, 4);
    c.tube([[0.1, 0.62, 0.12], [0.075, 0.76, 0.42], [0.05, 0.82, 0.72]], 0.014, S.darkSteel, 5);
    turned(c, [0.13, 0.42, -0.06], [0.185, 0.42, -0.06], [[0, 0.1], [0.6, 0.1], [1, 0.075], [1, 0]], alloy, 12);
    // Pegs with their hangers.
    plate(c, [[0.2, 0.46], [0.36, 0.52], [0.38, 0.5], [0.33, 0.33], [0.28, 0.33]], 0.115, 0.128, S.satin);
    turned(c, [0.125, 0.365, 0.3], [0.21, 0.365, 0.3], [[0, 0.014], [1, 0.012], [1, 0]], S.steel, 6);
  });
  c.box([0, 0.44, -0.06], [0.27, 0.26, 0.34], S.engine, { bevel: 0.03 });
  c.box([0, 0.6, -0.17], [0.24, 0.2, 0.2], S.engine, { bevel: 0.02, rx: 0.4 });
  c.box([0, 0.52, -0.37], [0.3, 0.27, 0.03], S.well, { rx: 0.14 });
  for (const x of [-0.085, -0.03, 0.03, 0.085]) c.tube([[x, 0.56, -0.3], [x * 0.9, 0.4, -0.335], [x * 0.6, 0.24, -0.22], [0.03, 0.225, 0.05]], 0.02, gold, 6);
  c.tube([[0.03, 0.225, 0.05], [0.08, 0.235, 0.22], [0.155, 0.32, 0.36]], 0.03, gold, 7);

  const swing = kit.on('swing');
  swing.mirrored(() => {
    swing.tube([[0.09, 0.4, 0.24], [0.122, 0.37, 0.46], [0.122, 0.31, 0.71]], 0.034, alloy, 4);
    swing.box([0.122, 0.31, 0.72], [0.04, 0.075, 0.1], alloy, { bevel: 0.012 });
  });
  swing.box([0, 0.39, 0.33], [0.2, 0.05, 0.09], alloy, { bevel: 0.01 });
  turned(swing, [-0.15, 0.31, 0.71], [0.15, 0.31, 0.71], [[0, 0], [0, 0.018], [1, 0.018], [1, 0]], S.steel, 6);
  mudguard(swing, [0.71, 0.31], 0.335, 0.085, 82, 160, S.black, { steps: 4, lip: 0.02 });
  shock(kit, 'shock', { on: 'chassis', at: [0, 0.68, 0.17] }, { on: 'swing', at: [0, 0.4, 0.38] }, 0.036, surf(0xffd21f, 0.45));
  chain(kit, -0.1, [0, 0.4, 0.13], R, 0.04, 0.095);

  // Tank and seat.
  shell(c, [
    { z: -0.38, pts: [[0, 0.88], [0.08, 0.865], [0.115, 0.82], [0.1, 0.74], [0, 0.73]] },
    { z: -0.27, pts: [[0, 0.965], [0.1, 0.945], [0.175, 0.86], [0.13, 0.72], [0, 0.71]] },
    { z: -0.08, pts: [[0, 0.96], [0.1, 0.94], [0.178, 0.85], [0.12, 0.71], [0, 0.7]] },
    { z: 0.05, pts: [[0, 0.88], [0.08, 0.865], [0.115, 0.79], [0.1, 0.7], [0, 0.69]] },
    { z: 0.11, pts: [[0, 0.81], [0.065, 0.8], [0.095, 0.755], [0.09, 0.68], [0, 0.68]] },
  ], red);
  turned(c, [0, 0.955, -0.16], [0, 0.972, -0.158], [[0, 0.045], [0.7, 0.045], [1, 0.034], [1, 0]], S.steel, 12);
  shell(c, [
    { z: 0.08, pts: [[0, 0.79], [0.08, 0.785], [0.105, 0.75], [0.09, 0.7], [0, 0.7]] },
    { z: 0.24, pts: [[0, 0.795], [0.115, 0.79], [0.135, 0.76], [0.1, 0.71], [0, 0.71]] },
    { z: 0.42, pts: [[0, 0.83], [0.1, 0.825], [0.12, 0.79], [0.09, 0.74], [0, 0.74]] },
  ], S.seat);

  // The tail points at whoever has just been overtaken.
  const tail = kit.piece({ bone: 'tail', on: 'chassis', zone: 'rear', share: 0.8, loose: 7, gone: 17, pivot: [0, 0.78, 0.44], axis: [1, 0, 0.2], sag: 0.34 });
  shell(tail, [
    { z: 0.36, pts: [[0, 0.885], [0.085, 0.875], [0.125, 0.82], [0.095, 0.75], [0, 0.75]] },
    { z: 0.56, pts: [[0, 0.93], [0.085, 0.92], [0.13, 0.865], [0.08, 0.79], [0, 0.79]] },
    { z: 0.78, pts: [[0, 0.965], [0.055, 0.955], [0.085, 0.915], [0.05, 0.86], [0, 0.855]] },
    { z: 0.9, pts: [[0, 0.985], [0.022, 0.98], [0.034, 0.955], [0.02, 0.93], [0, 0.928]] },
  ], (row, j) => (j === 0 && row === 0 ? S.seat : j < 3 ? red : S.black));
  tail.mirrored(() => tail.box([0.047, 0.905, 0.835], [0.05, 0.022, 0.07], S.tailR, { bevel: 0.006, ry: -0.42, rx: -0.2 }));

  // Upper fairing with its two narrow eyes.
  const nose = kit.piece({ bone: 'nose', on: 'chassis', zone: 'front', share: 0.75, loose: 9, gone: 22, pivot: [0, 0.86, -0.46], axis: [1, 0.15, 0], sag: -0.3 });
  shell(nose, [
    { z: -0.92, pts: [[0, 0.8], [0.035, 0.795], [0.06, 0.765], [0.04, 0.74], [0, 0.735]] },
    { z: -0.82, pts: [[0, 0.88], [0.09, 0.87], [0.15, 0.8], [0.105, 0.73], [0, 0.715]] },
    { z: -0.66, pts: [[0, 0.95], [0.13, 0.93], [0.215, 0.83], [0.16, 0.715], [0, 0.71]] },
    { z: -0.48, pts: [[0, 0.95], [0.16, 0.93], [0.235, 0.83], [0.2, 0.71], [0, 0.71]] },
  ], (row, j) => (j === 3 ? S.black : row === 2 && j === 0 ? S.black : red));
  nose.mirrored(() => {
    nose.quad([0.03, 0.79, -0.925], [0.135, 0.845, -0.822], [0.158, 0.812, -0.815], [0.062, 0.765, -0.91], S.headR, { dir: [0.4, 0.2, -1] });
    nose.quad([0.02, 0.797, -0.922], [0.128, 0.858, -0.822], [0.135, 0.845, -0.824], [0.03, 0.79, -0.927], S.black, { dir: [0.4, 0.2, -1] });
    nose.box([0.0, 0.752, -0.905], [0.05, 0.02, 0.05], S.well);
  });
  const screen = kit.piece({ bone: 'screen', on: 'nose', zone: 'front', share: 0.8, loose: 5, gone: 11, pivot: [0, 0.9, -0.8], axis: [1, 0, 0], sag: -0.45 });
  screen.lining = smoke;
  screen.grid([[-0.8, 0.885, 0.085], [-0.7, 0.975, 0.115], [-0.6, 1.035, 0.115], [-0.53, 1.055, 0.085]].map(([z, y, half]) => [-1, -0.62, 0, 0.62, 1].map((k): V3 => [k * half!, y! - Math.abs(k) ** 2.2 * 0.055, z! + Math.abs(k) ** 2 * 0.1])), smoke, { dir: [0, 0.6, -1] });
  screen.lining = null;

  // Side panels are two flat planes meeting in a blade.
  for (const side of [1, -1]) {
    const panel = kit.piece({ bone: side > 0 ? 'fairingR' : 'fairingL', on: 'chassis', zone: side > 0 ? 'right' : 'left', share: 0.85, loose: 6, gone: 15, pivot: [0.2 * side, 0.79, -0.4], axis: [0.15, 0, 1], sag: 0.3 * side });
    panel.lining = S.under;
    const columns = [[-0.6, 0.8, 0.6, 0.21, 0.24, 0.19], [-0.44, 0.8, 0.42, 0.22, 0.268, 0.165], [-0.24, 0.77, 0.26, 0.21, 0.27, 0.125], [0, 0.66, 0.215, 0.19, 0.24, 0.11], [0.17, 0.52, 0.25, 0.165, 0.19, 0.115]] as const;
    panel.grid(columns.map(([z, y1, y0, top, mid, low]) => [[top, y1], [mid, lerp(y1, y0, 0.36)], [lerp(mid, low, 0.5), lerp(y1, y0, 0.7)], [low, y0]].map(([x, y]): V3 => [x! * side, y!, z + (y1 - y!) * 0.14])), red, { dir: [side, 0, 0] });
    panel.lining = null;
    for (let i = 0; i < 3; i++) panel.box([0.255 * side, 0.6 - i * 0.052, -0.21 + i * 0.045], [0.022, 0.018, 0.15], S.well, { rx: -0.16, ry: 0.1 * side });
  }

  const guard = kit.piece({ bone: 'guardF', on: 'slider', zone: 'wheels', share: 0.7, loose: 5, gone: 12, pivot: [0, 0.6, -0.62], axis: [1, 0.3, 0.3], sag: 0.35 });
  mudguard(guard, [-0.71, 0.31], 0.328, 0.072, 52, 148, red, { steps: 6, lip: 0.05 });

  const can = kit.piece({ bone: 'exhaust', on: 'chassis', zone: 'right', share: 0.7, loose: 8, gone: 18, pivot: [0.15, 0.32, 0.34], axis: [1, 0, 0.3], sag: 0.3 });
  turned(can, [0.15, 0.315, 0.35], [0.205, 0.56, 0.88], [[0, 0.03], [0.14, 0.034], [0.3, 0.058], [0.9, 0.058], [1, 0.044], [1, 0.032], [0.9, 0.03], [0.9, 0]], (i) => (i < 2 ? gold : i < 4 ? S.carbon : i < 5 ? S.steel : S.well), 10);

  // New licence, borrowed bike.
  const ell = kit.piece({ bone: 'ell-plate', on: 'tail', zone: 'rear', share: 1, loose: 2, gone: 7, pivot: [0, 0.855, 0.83], axis: [1, 0, 0], sag: -0.5 });
  ell.box([0, 0.76, 0.845], [0.19, 0.19, 0.008], surf(0xfbfaf6, 0.5), { bevel: 0.003, rx: -0.15 });
  const ink = surf(0xd61f26, 0.5);
  ell.within((p) => [p[0], p[1] + 0.76, p[2] + 0.852 - p[1] * 0.15], () => {
    ell.box([-0.03, 0.005, 0], [0.034, 0.13, 0.004], ink);
    ell.box([0.014, -0.043, 0], [0.09, 0.034, 0.004], ink);
  });
  mirrors(kit, 'nose', [0.17, 0.9, -0.64], [0.315, 1.0, -0.6], [0.11, 0.055, 0.03], red);

  const foot: FootPlan = { at: [0.185, 0.378, 0.29], on: 'chassis', pitch: 0.5, yaw: 0.16 };
  return kit.finish({
    steering: { pivot: onFork(legs, 0.84), axis: rakeAxis(legs.rake) },
    bars: [0, 0.89, clamp[2]],
    swing: [0, 0.4, 0.24],
    wheels: [
      { bone: 'wheelF', from: [0, 1], hub: F, radius: 0.31, width: 0.125, by: 'fork' },
      { bone: 'wheelR', from: [2, 3], hub: R, radius: 0.31, width: 0.18, by: 'swing' },
    ],
    crank: null,
    seat: {
      hips: [0, 0.905, 0.25], lean: 0.82, tuck: 1.2, tuckShift: [0, -0.015, 0.04], standShift: [0, 0.16, 0.02], standLean: 0.95, turn: 0,
      hands: [mirrorHand(grip), grip], carry: null, feet: [mirrorFoot(foot), foot],
      knees: [0.42, 0.1], elbows: [0.75, -0.35], hang: 0.2, knee: 0.9, stands: 0.75,
    },
    eye: { at: [0, 1.4, -0.06], pitch: 25, fov: 80 },
    hood: { at: [0, 1.07, -0.58], pitch: 14, fov: 76 },
    outlets: [[0.21, 0.58, 0.92]],
    engine: [0, 0.55, -0.12],
    livery: {
      y0: 0.2, y1: 1.02,
      flank: (b) => {
        b.poly([[-0.62, 0.62], [-0.3, 0.72], [0.2, 0.55], [0.2, 0.5], [-0.3, 0.6], [-0.56, 0.5]], '#f6f3ea');
        b.poly([[-0.5, 0.42], [-0.24, 0.52], [0.2, 0.42], [0.2, 0.2], [-0.5, 0.2]], '#17181c');
        b.text('900', -0.25, 0.37, 0.12, '#f6f3ea');
        b.poly([[0.34, 0.83], [0.92, 0.95], [0.92, 0.91], [0.34, 0.77]], '#f6f3ea');
        b.poly([[-0.4, 0.87], [0.1, 0.78], [0.1, 0.74], [-0.4, 0.81]], '#17181c');
        b.poly([[-0.92, 0.78], [-0.46, 0.8], [-0.46, 0.74], [-0.86, 0.74]], '#17181c');
      },
      top: (b) => {
        b.poly([[-0.95, -0.03], [0.12, -0.035], [0.12, 0.035], [-0.95, 0.03]], '#f6f3ea');
        b.poly([[0.36, -0.05], [0.95, -0.012], [0.95, 0.012], [0.36, 0.05]], '#f6f3ea');
      },
    },
    chips: [kit.spec.paint, kit.spec.paint, 0x1a1b1f, 0xf4f2ec, 0x8d9196],
    dials: {
      on: 'nose', at: [0, 0.985, -0.545], tilt: 0.95, size: [0.17, 0.1],
      face: (ctx, w, h) => {
        ctx.fillStyle = '#0b0e12';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#28323c';
        ctx.fillRect(w * 0.05, h * 0.1, w * 0.9, h * 0.2);
        ctx.fillStyle = '#8fa2b0';
        ctx.font = `700 ${h * 0.1}px "DejaVu Sans", sans-serif`;
        ctx.textAlign = 'left';
        for (let i = 0; i <= 8; i++) ctx.fillText(String(i * 2), w * (0.05 + i * 0.108), h * 0.43);
        ctx.fillText('km/h', w * 0.7, h * 0.92);
        ctx.fillStyle = '#e5352b';
        ctx.fillRect(w * 0.05, h * 0.52, w * 0.9, h * 0.012);
      },
      digits: { at: [0.42, 0.24], height: 0.44, shows: 'speed', color: 0xf5fbff },
      gear: { at: [0.88, 0.3], height: 0.4, color: 0xffd21f },
      bar: { box: [0.05, 0.7, 0.9, 0.2], shows: 'rpm', color: 0x4fe07a },
      lamp: { at: [0.07, 0.12], radius: 0.05 },
    },
  });
}

