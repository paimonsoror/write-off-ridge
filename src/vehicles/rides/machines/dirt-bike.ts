import type { V3 } from '../../mesh/geo.ts';
import { paint, S, surf } from '../../mesh/surfaces.ts';
import { plate, shell, turned } from '../shapes.ts';
import { MachineKit, mirrorFoot, mirrorHand } from './machine.ts';
import type { FootPlan, HandPlan, Machine } from './machine.ts';
import { chain, controls, fork, onFork, rakeAxis, shock, sprocket, wheel } from './running-gear.ts';
import type { ForkLook } from './running-gear.ts';

/** Mudskipper 450: a wasp waist on stilts. */
export function buildDirtBike(): Machine {
  const kit = new MachineKit('dirt_bike');
  const lime = paint(kit.spec.paint);
  const violet = surf(0x5b2fc0, 0.42, 0, 0.7);
  const white = surf(0xf5f3ec, 0.45, 0, 0.6);
  const [F, R]: [V3, V3] = [[0, 0.34, -0.74], [0, 0.34, 0.74]];
  const c = kit.on('chassis');

  const legs: ForkLook = { axle: F, rake: 0.46, half: 0.092, joint: 0.72, top: 1.14, upper: 0.03, lower: 0.021, upperFinish: surf(0xd9a441, 0.35, 0.7), lowerFinish: S.steel, lead: 0.035 };
  fork(kit, legs);
  const slider = kit.on('slider');
  // Guards for the bright part of the forks.
  slider.mirrored(() => {
    const [a, b] = [onFork(legs, 0.36, 0.092), onFork(legs, 0.72, 0.092)];
    slider.tube([[a[0], a[1], a[2] - 0.034], [b[0], b[1], b[2] - 0.034]], 0.03, lime, 5);
  });
  const look = { width: 0.1, kind: 'wire', spokes: 16, rimFinish: surf(0x23242a, 0.4, 0.5), hubFinish: violet, knobs: 0.024 } as const;
  wheel(kit.on('wheelF'), F, { ...look, radius: 0.34, rim: 0.76, disc: 0.13, discSides: [-1] });
  wheel(kit.on('wheelR'), R, { ...look, radius: 0.34, width: 0.13, rim: 0.68, disc: 0.11, discSides: [1] });
  sprocket(kit.on('wheelR'), -0.075, R, 0.1, S.steel);

  const bars = kit.on('bars');
  const top = onFork(legs, 1.13);
  const grip: HandPlan = { at: [0.33, 1.235, -0.33], out: [0.97, -0.05, 0.22] };
  bars.mirrored(() => bars.tube([[0, 1.18, top[2]], [0.085, 1.185, top[2]], [0.17, 1.245, top[2] + 0.02], [0.4, 1.232, -0.314]], 0.0135, violet, 6));
  bars.box([0, 1.235, top[2] + 0.006], [0.2, 0.05, 0.052], lime, { bevel: 0.02 });
  controls(bars, { grip: grip.at, out: grip.out });
  bars.mirrored(() => {
    // Hand guards.
    const rows: V3[][] = [0, 0.35, 0.7, 1].map((t) => [0.045, 0.012, -0.035].map((y): V3 => [0.21 + t * 0.2, 1.245 + y * (1 - t * 0.35), -0.47 + t * t * 0.13 + Math.abs(y) * 0.2]));
    bars.lining = S.under;
    bars.grid(rows, lime, { dir: [0.2, 0, -1] });
    bars.lining = null;
  });

  // Frame and motor.
  const blue = surf(0x2b2d33, 0.45, 0.5);
  c.tube([[0, 1.04, -0.42], [0, 0.72, -0.34], [0, 0.44, -0.2]], 0.032, blue, 6);
  c.mirrored(() => {
    c.tube([[0, 1.02, -0.4], [0.07, 0.86, -0.1], [0.085, 0.7, 0.16], [0.075, 0.5, 0.2]], 0.024, blue, 5);
    c.tube([[0, 0.46, -0.21], [0.075, 0.4, -0.12], [0.08, 0.4, 0.14], [0.075, 0.52, 0.2]], 0.019, blue, 5);
    c.tube([[0.07, 0.78, 0.12], [0.06, 0.96, 0.44], [0.045, 0.99, 0.66]], 0.013, blue, 5);
    turned(c, [0.075, 0.52, -0.02], [0.115, 0.52, -0.02], [[0, 0.1], [0.6, 0.095], [1, 0.07], [1, 0]], surf(0xb9bec2, 0.4, 0.8), 12);
    // Wide pegs with teeth.
    c.box([0.145, 0.425, 0.17], [0.11, 0.022, 0.05], S.steel, { bevel: 0.004 });
    c.box([0.075, 0.44, 0.17], [0.05, 0.03, 0.04], S.darkSteel);
  });
  c.box([0, 0.52, -0.02], [0.17, 0.22, 0.28], S.engine, { bevel: 0.03 });
  for (let i = 0; i < 4; i++) c.box([0, 0.665 + i * 0.03, -0.09 - i * 0.012], [0.15, 0.014, 0.16], S.steel, { rx: 0.35 });
  c.box([0, 0.8, -0.14], [0.13, 0.06, 0.14], violet, { bevel: 0.012, rx: 0.35 });
  c.tube([[0.03, 0.72, -0.17], [0.06, 0.6, -0.27], [0.1, 0.5, -0.19], [0.13, 0.62, 0.02], [0.115, 0.78, 0.22]], 0.02, surf(0xc9a060, 0.35, 0.8), 7);

  const swing = kit.on('swing');
  swing.mirrored(() => {
    swing.tube([[0.07, 0.5, 0.2], [0.095, 0.46, 0.42], [0.095, 0.34, 0.74]], 0.028, surf(0xaab0b4, 0.4, 0.8), 4);
    swing.box([0.095, 0.34, 0.75], [0.03, 0.07, 0.1], violet, { bevel: 0.01 });
  });
  swing.box([0, 0.485, 0.3], [0.15, 0.045, 0.07], S.steel, { bevel: 0.01 });
  turned(swing, [-0.12, 0.34, 0.74], [0.12, 0.34, 0.74], [[0, 0], [0, 0.016], [1, 0.016], [1, 0]], S.steel, 6);
  shock(kit, 'shock', { on: 'chassis', at: [0, 0.86, 0.14] }, { on: 'swing', at: [0, 0.49, 0.32] }, 0.04, lime, 7);
  chain(kit, -0.075, [0, 0.49, 0.1], R, 0.035, 0.095);

  // Tank and seat run in one line from the headstock to the mudguard.
  shell(c, [
    { z: -0.36, pts: [[0, 1.09], [0.07, 1.08], [0.1, 1.02], [0.08, 0.9], [0, 0.88]] },
    { z: -0.2, pts: [[0, 1.12], [0.085, 1.1], [0.125, 1.02], [0.09, 0.88], [0, 0.86]] },
    { z: 0.0, pts: [[0, 1.07], [0.075, 1.06], [0.095, 1.0], [0.075, 0.88], [0, 0.86]] },
  ], lime);
  shell(c, [
    { z: -0.1, pts: [[0, 1.115], [0.06, 1.105], [0.085, 1.07], [0.08, 1.0], [0, 1.0]] },
    { z: 0.1, pts: [[0, 1.055], [0.085, 1.045], [0.105, 1.01], [0.09, 0.95], [0, 0.95]] },
    { z: 0.36, pts: [[0, 1.06], [0.09, 1.05], [0.11, 1.015], [0.09, 0.96], [0, 0.96]] },
    { z: 0.58, pts: [[0, 1.1], [0.07, 1.09], [0.085, 1.06], [0.07, 1.0], [0, 1.0]] },
  ], (_, j) => (j === 0 ? violet : S.seat));

  for (const side of [1, -1]) {
    const zone = side > 0 ? 'right' : 'left';
    const shroud = kit.piece({ bone: side > 0 ? 'shroudR' : 'shroudL', on: 'chassis', zone, share: 0.85, loose: 6, gone: 15, pivot: [0.12 * side, 1.02, -0.1], axis: [0.2, 1, 0.1], sag: -0.5 * side });
    shroud.lining = S.under;
    shroud.grid([[-0.52, 0.98, 0.74, 0.2], [-0.4, 1.03, 0.72, 0.19], [-0.22, 1.04, 0.78, 0.155], [-0.02, 1.0, 0.86, 0.11]].map(([z, y1, y0, x]): V3[] => [[x! * 0.9 * side, y1!, z!], [x! * 1.08 * side, y1! * 0.6 + y0! * 0.4, z! - 0.02], [x! * 0.82 * side, y0!, z! + 0.03]]), lime, { dir: [side, 0, -0.2] });
    shroud.lining = null;
    const number = kit.piece({ bone: side > 0 ? 'numberR' : 'numberL', on: 'chassis', zone, share: 0.8, loose: 7, gone: 16, pivot: [0.1 * side, 0.98, 0.3], axis: [0, 0.2, 1], sag: 0.45 * side });
    plate(number, [[0.12, 0.93], [0.3, 0.99], [0.56, 1.0], [0.52, 0.86], [0.38, 0.74], [0.2, 0.76]], 0.108 * side, 0.118 * side, white, S.under);
  }
  const can = kit.piece({ bone: 'exhaust', on: 'chassis', zone: 'right', share: 0.7, loose: 9, gone: 19, pivot: [0.11, 0.8, 0.24], axis: [1, 0.3, 0], sag: 0.35 });
  turned(can, [0.115, 0.78, 0.22], [0.125, 0.92, 0.72], [[0, 0.021], [0.16, 0.025], [0.22, 0.045], [0.94, 0.045], [1, 0.03], [1, 0.02], [0.95, 0]], (i) => (i === 2 ? S.steel : S.darkSteel), 9);

  // High mudguards, the front one turning with the bars.
  const guard = kit.piece({ bone: 'guardF', on: 'steer', zone: 'front', share: 0.7, loose: 6, gone: 14, pivot: [0, 0.86, -0.52], axis: [1, 0.2, 0], sag: 0.4 });
  guard.lining = S.under;
  guard.grid([[-0.96, 0.8, 0.035], [-0.9, 0.835, 0.065], [-0.74, 0.875, 0.082], [-0.56, 0.875, 0.085], [-0.42, 0.835, 0.07], [-0.3, 0.77, 0.06]].map(([z, y, half]) => [-1, -0.55, 0, 0.55, 1].map((k): V3 => [k * half!, y! + 0.012 - Math.abs(k) ** 3 * 0.035, z!])), lime, { dir: [0, 1, 0] });
  guard.lining = null;
  const board = kit.piece({ bone: 'board', on: 'steer', zone: 'front', share: 0.9, loose: 3.5, gone: 9, pivot: [0, 1.14, -0.5], axis: [1, 0, 0.3], sag: -0.4 });
  board.within((p) => [p[0], p[1], p[2] - (p[1] - 1) * -0.42], () => plateFront(board, [[-0.07, 1.17], [0.07, 1.17], [0.105, 1.09], [0.085, 0.93], [0, 0.89], [-0.085, 0.93], [-0.105, 1.09]], -0.56, white));
  const rear = kit.piece({ bone: 'guardR', on: 'chassis', zone: 'rear', share: 0.8, loose: 6, gone: 14, pivot: [0, 1.02, 0.54], axis: [1, 0, 0.2], sag: 0.36 });
  rear.lining = S.under;
  rear.grid([[0.5, 1.035, 0.08], [0.68, 1.075, 0.085], [0.86, 1.105, 0.07], [0.96, 1.1, 0.045]].map(([z, y, half]) => [-1, -0.55, 0, 0.55, 1].map((k): V3 => [k * half!, y! - Math.abs(k) ** 3 * 0.05, z!])), lime, { dir: [0, 1, 0] });
  rear.lining = null;
  rear.box([0, 1.055, 0.9], [0.07, 0.03, 0.02], S.tailR, { bevel: 0.005 });

  const foot: FootPlan = { at: [0.15, 0.44, 0.17], on: 'chassis', pitch: 0.05, yaw: 0.2 };
  return kit.finish({
    steering: { pivot: onFork(legs, 1.04), axis: rakeAxis(legs.rake) },
    bars: [0, 1.17, top[2]],
    swing: [0, 0.5, 0.2],
    wheels: [
      { bone: 'wheelF', from: [0, 1], hub: F, radius: 0.34, width: 0.1, by: 'fork' },
      { bone: 'wheelR', from: [2, 3], hub: R, radius: 0.34, width: 0.13, by: 'swing' },
    ],
    crank: null,
    seat: {
      hips: [0, 1.2, 0.2], lean: 0.5, tuck: 0.72, tuckShift: [0, 0.0, 0.06], standShift: [0, 0.2, 0.05], standLean: 0.9, turn: 0,
      hands: [mirrorHand(grip), grip], carry: null, feet: [mirrorFoot(foot), foot],
      knees: [0.3, 0.12], elbows: [1.1, 0.35], hang: -0.07, knee: 0.5, stands: 1,
    },
    eye: { at: [0, 1.76, 0], pitch: 26, fov: 80 },
    hood: { at: [0, 1.06, -0.66], pitch: 11, fov: 76 },
    outlets: [[0.125, 0.94, 0.76]],
    engine: [0, 0.66, -0.08],
    livery: {
      y0: 0.4, y1: 1.2,
      flank: (b) => {
        b.poly([[-0.6, 1.02], [-0.1, 0.98], [-0.05, 0.9], [-0.55, 0.92]], '#5b2fc0');
        b.poly([[-0.55, 0.84], [-0.2, 0.86], [-0.2, 0.8], [-0.5, 0.76]], '#f5f3ec');
      },
      top: (b) => b.poly([[-1, -0.035], [1, -0.035], [1, 0.035], [-1, 0.035]], '#5b2fc0'),
    },
    chips: [kit.spec.paint, kit.spec.paint, 0x5b2fc0, 0xf5f3ec, 0x5c4630],
    dials: {
      on: 'bars', at: [0, 1.263, top[2] + 0.012], tilt: 1.05, size: [0.1, 0.044],
      face: (ctx, w, h) => {
        ctx.fillStyle = '#b9c7a0';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#15171a';
        ctx.lineWidth = h * 0.12;
        ctx.strokeRect(0, 0, w, h);
        ctx.fillStyle = '#2a3226';
        ctx.font = `800 ${h * 0.2}px "DejaVu Sans", sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText('km/h', w * 0.94, h * 0.42);
      },
      digits: { at: [0.32, 0.48], height: 0.72, shows: 'speed', color: 0x141a12 },
      gear: { at: [0.84, 0.32], height: 0.42, color: 0x141a12 },
    },
  });

  function plateFront(b: typeof c, outline: readonly (readonly [number, number])[], z: number, s: typeof white): void {
    b.fan(outline.map(([x, y]): V3 => [x, y, z]), s, { dir: [0, 0, -1] });
    b.fan(outline.map(([x, y]): V3 => [x, y, z + 0.012]), S.under, { dir: [0, 0, 1] });
    outline.forEach(([x, y], i) => {
      const [u, v] = outline[(i + 1) % outline.length]!;
      b.quad([x, y, z], [u, v, z], [u, v, z + 0.012], [x, y, z + 0.012], s, { out: [0, 1.03, z] });
    });
    // 45, in case anybody asks.
    const ink = surf(0x1a1b20, 0.5);
    for (const [x, y, w, h] of [[-0.052, 1.09, 0.014, 0.06], [-0.034, 1.062, 0.05, 0.013], [-0.018, 1.06, 0.014, 0.12], [0.035, 1.113, 0.05, 0.013], [0.017, 1.09, 0.014, 0.05], [0.035, 1.066, 0.05, 0.013], [0.053, 1.037, 0.014, 0.056], [0.034, 1.007, 0.05, 0.013]] as const) b.box([-x, y, z - 0.002], [w, h, 0.004], ink);
  }
}

