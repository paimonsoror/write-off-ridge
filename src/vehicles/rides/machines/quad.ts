import type { V3 } from '../../mesh/geo.ts';
import { place } from '../../mesh/part-builder.ts';
import { paint, S, surf } from '../../mesh/surfaces.ts';
import { mudguard, shell, turned } from '../shapes.ts';
import { drawScale } from '../instruments.ts';
import { MachineKit, mirrorFoot, mirrorHand } from './machine.ts';
import type { FootPlan, HandPlan, Machine } from './machine.ts';
import { arm, controls, rakeAxis, shock, wheel } from './running-gear.ts';

/** Bullfrog 700: mostly tyres and mudguards, with a bale on the back in case of hunger. */
export function buildQuad(): Machine {
  const kit = new MachineKit('quad');
  const green = paint(kit.spec.paint);
  const cream = surf(0xf2e6c6, 0.45, 0, 0.6);
  const bar = surf(0x1f2124, 0.5, 0.3);
  const c = kit.on('chassis');
  const wheels = [['wheelFL', -0.46, -0.64], ['wheelFR', 0.46, -0.64], ['wheelRL', -0.46, 0.64], ['wheelRR', 0.46, 0.64]] as const;
  for (const [bone, x, z] of wheels) {
    const hub: V3 = [x, 0.31, z];
    wheel(kit.on(bone), hub, { radius: 0.31, width: 0.24, rim: 0.5, kind: 'plain', spokes: 0, rimFinish: cream, hubFinish: green, knobs: 0.03, square: true, segments: 18 });
    const side = Math.sign(x);
    const on = `hub-${bone}`;
    for (const [i, dz] of [[0, -0.12], [1, 0.12]] as const) arm(kit, `arm-${bone}-${i}`, { on: 'chassis', at: [side * 0.13, 0.4, z + dz] }, { on, at: [side * 0.34, 0.3, z] }, 0.018, S.darkSteel, 5);
    shock(kit, `shock-${bone}`, { on: 'chassis', at: [side * 0.19, 0.76, z * 0.94] }, { on, at: [side * 0.31, 0.36, z] }, 0.042, surf(0xffb51f, 0.45), 5);
  }

  // Tub, motor and tank.
  c.box([0, 0.45, 0], [0.26, 0.2, 1.25], S.under, { bevel: 0.03 });
  c.box([0, 0.5, 0.02], [0.36, 0.26, 0.36], S.engine, { bevel: 0.03 });
  c.mirrored(() => {
    turned(c, [0.18, 0.5, 0.04], [0.215, 0.5, 0.04], [[0, 0.1], [0.6, 0.1], [1, 0.07], [1, 0]], S.steel, 12);
    // Footwells.
    c.box([0.29, 0.375, -0.02], [0.22, 0.03, 0.5], S.black, { bevel: 0.008 });
    for (let i = 0; i < 4; i++) c.box([0.29, 0.396, -0.16 + i * 0.09], [0.18, 0.014, 0.025], S.rubber);
    c.box([0.29, 0.47, -0.3], [0.22, 0.2, 0.03], S.black, { bevel: 0.008, rx: -0.4 });
  });
  shell(c, [
    { z: -0.5, pts: [[0, 0.86], [0.1, 0.85], [0.16, 0.78], [0.14, 0.6], [0, 0.6]] },
    { z: -0.3, pts: [[0, 0.93], [0.1, 0.92], [0.17, 0.83], [0.16, 0.58], [0, 0.58]] },
    { z: -0.08, pts: [[0, 0.92], [0.1, 0.91], [0.17, 0.82], [0.17, 0.58], [0, 0.58]] },
    { z: 0.04, pts: [[0, 0.86], [0.09, 0.85], [0.15, 0.79], [0.16, 0.58], [0, 0.58]] },
  ], green);
  turned(c, [0, 0.92, -0.18], [0, 0.955, -0.18], [[0, 0.04], [0.9, 0.04], [1, 0.03], [1, 0]], S.black, 10);
  shell(c, [
    { z: -0.02, pts: [[0, 0.88], [0.09, 0.87], [0.13, 0.83], [0.12, 0.74], [0, 0.74]] },
    { z: 0.2, pts: [[0, 0.875], [0.13, 0.865], [0.165, 0.82], [0.15, 0.73], [0, 0.73]] },
    { z: 0.46, pts: [[0, 0.91], [0.12, 0.9], [0.15, 0.85], [0.14, 0.74], [0, 0.74]] },
  ], S.seat);

  const steer = kit.on('steer');
  turned(steer, [0, 0.62, -0.46], [0, 1.0, -0.33], [[0, 0.02], [1, 0.02]], bar, 7);
  const bars = kit.on('bars');
  const grip: HandPlan = { at: [0.33, 1.09, -0.23], out: [0.95, -0.06, 0.3] };
  bars.mirrored(() => bars.tube([[0, 1.03, -0.33], [0.09, 1.035, -0.33], [0.17, 1.1, -0.31], [0.4, 1.086, -0.208]], 0.0145, bar, 6));
  bars.box([0, 1.055, -0.335], [0.19, 0.07, 0.09], S.black, { bevel: 0.02 });
  controls(bars, { grip: grip.at, out: grip.out });

  // Face: a bull bar, a wide mouth and two bulging eyes.
  const nose = kit.piece({ bone: 'nose', on: 'chassis', zone: 'front', share: 0.75, loose: 9, gone: 22, pivot: [0, 0.8, -0.52], axis: [1, 0.1, 0], sag: 0.3 });
  shell(nose, [
    { z: -0.9, pts: [[0, 0.72], [0.12, 0.71], [0.2, 0.67], [0.16, 0.57], [0, 0.55]] },
    { z: -0.72, pts: [[0, 0.83], [0.16, 0.82], [0.24, 0.74], [0.18, 0.62], [0, 0.6]] },
    { z: -0.46, pts: [[0, 0.88], [0.16, 0.865], [0.22, 0.78], [0.17, 0.66], [0, 0.65]] },
  ], (row, j) => (j === 3 || (row === 0 && j === 2) ? S.black : green));
  nose.mirrored(() => {
    turned(nose, [0.15, 0.79, -0.74], [0.155, 0.775, -0.88], [[0, 0.03], [0.3, 0.066], [0.86, 0.072], [1, 0.062]], cream, 12);
    turned(nose, [0.155, 0.7752, -0.872], [0.1555, 0.774, -0.886], [[0, 0.06], [1, 0.052], [1, 0]], S.headR, 12);
  });
  for (let i = 0; i < 4; i++) nose.box([0, 0.655 - i * 0.024, -0.905], [0.23 - i * 0.02, 0.011, 0.02], S.well);
  const bull = kit.piece({ bone: 'bullbar', on: 'chassis', zone: 'front', share: 0.9, loose: 5, gone: 14, pivot: [0.12, 0.44, -0.72], axis: [0.2, 0, 1], sag: 0.3 });
  bull.mirrored(() => {
    bull.tube([[0, 0.72, -0.965], [0.15, 0.72, -0.955], [0.2, 0.62, -0.945], [0.17, 0.45, -0.9], [0.13, 0.42, -0.7]], 0.018, bar, 6);
    bull.tube([[0.09, 0.72, -0.963], [0.08, 0.5, -0.92], [0, 0.49, -0.925]], 0.013, bar, 5);
  });

  // Four mudguards, each on its own bolts.
  for (const [bone, x, z] of wheels) {
    const side = Math.sign(x);
    const isFront = z < 0;
    const wing = kit.piece({ bone: `wing${bone.slice(5)}`, on: 'chassis', zone: side > 0 ? 'right' : 'left', share: 0.8, loose: 6.5, gone: isFront ? 15 : 17, pivot: [side * 0.2, 0.78, z * 0.9], axis: [0.2, 0, 1], sag: -0.34 * side });
    const swell = isFront ? [28, 158] as const : [18, 150] as const;
    wing.within(place([side * 0.4, 0, 0]), () => mudguard(wing, [z, 0.36], 0.4, 0.185, swell[0], swell[1], green, { steps: 6, lip: 0.045, crown: 0.02, flare: isFront ? 0 : 0.04 }));
    const y = 0.76;
    wing.quad([side * 0.16, y + 0.03, z - 0.2], [side * 0.24, y - 0.02, z - 0.24], [side * 0.24, y - 0.02, z + 0.24], [side * 0.16, y + 0.03, z + 0.2], green, { dir: [0, 1, 0] });
    if (!isFront) wing.box([side * 0.42, 0.64, 0.985], [0.1, 0.05, 0.03], side > 0 ? S.tailR : { ...S.tailR, light: 4 }, { bevel: 0.008 });
    else wing.box([side * 0.5, 0.68, -0.975], [0.06, 0.03, 0.03], side > 0 ? S.amberR : { ...S.amberR, light: 8 }, { bevel: 0.006 });
  }

  const rack = (b: typeof c, z0: number, z1: number, y: number): void => {
    b.mirrored(() => {
      b.tube([[0, y, z0], [0.24, y, z0], [0.29, y, z0 + 0.05], [0.29, y, z1 - 0.05], [0.24, y, z1], [0, y, z1]], 0.0125, bar, 5);
      b.tube([[0.2, y, (z0 + z1) / 2], [0.16, y - 0.12, (z0 + z1) / 2]], 0.011, bar, 5);
      for (const x of [0.07, 0.18]) b.tube([[x, y, z0], [x, y, z1]], 0.009, bar, 4);
    });
  };
  const rackF = kit.piece({ bone: 'rackF', on: 'chassis', zone: 'roof', share: 0.9, loose: 7, gone: 16, pivot: [0, 0.84, -0.5], axis: [1, 0, 0], sag: 0.4 });
  rack(rackF, -0.86, -0.46, 0.935);
  rackF.box([0.13, 0.985, -0.66], [0.2, 0.09, 0.3], surf(0xb23a2e, 0.5), { bevel: 0.012 });
  rackF.box([0.13, 1.036, -0.66], [0.03, 0.016, 0.12], S.steel, { bevel: 0.004 });
  const rackR = kit.piece({ bone: 'rackR', on: 'chassis', zone: 'roof', share: 0.8, loose: 9, gone: 20, pivot: [0, 0.86, 0.5], axis: [1, 0, 0], sag: -0.4 });
  rack(rackR, 0.46, 0.94, 0.965);

  const straw = surf(0xe2bb4f, 0.95);
  const shade = surf(0xc79a35, 0.95);
  const bale = kit.piece({ bone: 'bale', on: 'rackR', zone: 'roof', share: 1, loose: 4, gone: 9, pivot: [0.2, 0.98, 0.7], axis: [0, 0.2, 1], sag: -0.3 });
  bale.box([0, 1.125, 0.7], [0.62, 0.29, 0.38], straw, { bevel: 0.022 });
  for (let i = 0; i < 16; i++) {
    // Stalks sticking out, always the same ones.
    const [u, v, w] = [(i * 0.618) % 1, (i * 0.414) % 1, i % 4];
    const at: V3 = w === 0 ? [u * 0.56 - 0.28, 1.275, 0.54 + v * 0.32] : w === 1 ? [u * 0.56 - 0.28, 1.0 + v * 0.24, 0.892] : w === 2 ? [0.312, 1.0 + v * 0.24, 0.54 + u * 0.32] : [-0.312, 1.0 + v * 0.24, 0.54 + u * 0.32];
    bale.box(at, [0.012, 0.012, 0.1], shade, { rx: u * 3, ry: v * 3 });
  }
  bale.mirrored(() => bale.box([0.16, 1.125, 0.7], [0.016, 0.3, 0.39], surf(0x2f63b5, 0.7)));

  const foot: FootPlan = { at: [0.29, 0.405, -0.05], on: 'chassis', pitch: 0, yaw: 0.12 };
  return kit.finish({
    steering: { pivot: [0, 0.8, -0.4], axis: rakeAxis(0.33) },
    bars: [0, 1.03, -0.33],
    swing: [0, 0.4, 0.2],
    wheels: wheels.map(([bone, x, z], i) => ({ bone, from: [i], hub: [x, 0.31, z] as V3, radius: 0.31, width: 0.24, by: 'free' as const })),
    crank: null,
    seat: {
      hips: [0, 1.0, 0.24], lean: 0.26, tuck: 0.55, tuckShift: [0, 0, 0.05], standShift: [0, 0.24, -0.02], standLean: 0.62, turn: 0,
      hands: [mirrorHand(grip), grip], carry: null, feet: [mirrorFoot(foot), foot],
      knees: [0.62, 0.3], elbows: [0.95, -0.2], hang: 0.17, knee: 0.3, stands: 0.9,
    },
    eye: { at: [0, 1.64, 0.12], pitch: 25, fov: 80 },
    hood: { at: [0, 0.86, -0.8], pitch: 8, fov: 74 },
    outlets: [[0.16, 0.55, 0.96]],
    engine: [0, 0.58, 0.02],
    livery: {
      y0: 0.4, y1: 1.0,
      flank: (b) => {
        b.poly([[-0.5, 0.72], [0.05, 0.72], [0.05, 0.67], [-0.5, 0.67]], '#f2e6c6');
        b.text('700', -0.2, 0.78, 0.075, '#f2e6c6');
      },
      top: (b) => b.poly([[-0.92, -0.05], [-0.1, -0.05], [-0.1, 0.05], [-0.92, 0.05]], '#f2e6c6'),
    },
    chips: [kit.spec.paint, kit.spec.paint, 0x1f2124, 0xe2bb4f, 0xf2e6c6],
    dials: {
      on: 'bars', at: [0, 1.094, -0.322], tilt: 1.0, size: [0.088, 0.088], round: true,
      face: (ctx, w, h) => {
        ctx.fillStyle = '#f4ecd4';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#1c1d1a';
        ctx.lineWidth = w * 0.06;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, w * 0.48, 0, 7);
        ctx.stroke();
        drawScale(ctx, w / 2, h / 2, w * 0.42, -2.3, 2.3, [0, 20, 40, 60, 80, 100, 120, 140], '#1c1d1a', w * 0.075);
        ctx.font = `800 ${h * 0.055}px "DejaVu Sans", sans-serif`;
        ctx.fillText('BULLFROG', w / 2, h * 0.3 + h * 0.07);
      },
      needle: { at: [0.5, 0.5], length: 0.34, from: -2.3, to: 2.3, shows: 'speed', max: 140, color: 0xd22c20 },
      gear: { at: [0.5, 0.2], height: 0.2, color: 0x1c1d1a },
    },
  });
}
