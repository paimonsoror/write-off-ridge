import type { RideModelId } from '../../../shared/contract.ts';
import { lerp } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import { place } from '../../mesh/part-builder.ts';
import { S, surf } from '../../mesh/surfaces.ts';
import type { Surf } from '../../mesh/surfaces.ts';
import type { ClothBrush } from './cloth.ts';
import { eye, HeadShape, mouth } from './heads.ts';
import type { EyeLook } from './heads.ts';
import { chest, onLap, plain, RiderKit } from './rider-kit.ts';
import type { RiderModel } from './rider-kit.ts';
import { egg, made, rope, rounded, stack, turned } from './sewing.ts';
import type { Tailor } from './sewing.ts';
import { BONE, FIST } from './skeleton.ts';
import { WEAVE } from './weaves.ts';

/** Six people who should have taken the bus, and whose faces will not tell you so. */

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
export const DARK = surf(0x15161a, 0.12, 0.1, 0.9);
export const SHOW = { art: true };
/** Wax, more or less. */
export const skin = (color: number, art = false): Surf => made(WEAVE.skin, color, 0.46, { art });
export const leather = (color: number, coat = 0.35): Surf => made(WEAVE.leather, color, 0.45, { coat });
export const rubber = (color: number, coat = 0): Surf => made(WEAVE.rubber, color, coat ? 0.4 : 0.85, { coat });
export const denim = (color: number): Surf => made(WEAVE.twill, color, 0.9);
export const linen = (color: number): Surf => made(WEAVE.linen, color, 0.9);
export const felt = (color: number, art = false): Surf => made(WEAVE.felt, color, 0.94, { art });

export const both = (k: RiderKit, head: HeadShape, look: EyeLook, right: Partial<EyeLook> = {}): RiderModel['eyes'] => [eye(k, 0, head, look), eye(k, 1, head, { ...look, ...right })];

/** Chin strap over the surface of the head, from `top` down each side at the bearings given. */
export function strap(b: Tailor, head: HeadShape, points: readonly (readonly [bearing: number, y: number])[], s: Surf): void {
  // Short steps, or it cuts through the curve of a cheek.
  const fine = points.flatMap(([a, y], i) => {
    const [c, z] = points[i + 1] ?? [a, y];
    return i + 1 < points.length ? [0, 0.5].map((t) => [lerp(a, c, t), lerp(y, z, t)] as const) : [[a, y] as const];
  });
  const side = (dir: number): V3[] => fine.map(([a, y]) => head.at(a * dir, y, 0.003));
  b.tube([...side(-1), ...side(1).reverse().slice(1)], 0.0062, s, 4);
}


/** Streamlined, and leaning back from a wind that only he can feel. */
function racer(): RiderModel {
  const k = new RiderKit();
  const [red, white, black, blue] = [0xe5352b, 0xf3f1ea, 0x1a1b1f, 0x35b3e6];
  const hide = (color: number): Surf => made(WEAVE.leather, color, 0.42, SHOW);
  k.trunk(hide(white));
  k.arms(hide(red), (y) => (y > 1.3 ? 0.07 : 0.055));
  k.legs(hide(red), 0.05);
  k.hands(leather(white), leather(red));
  k.shoes({ upper: leather(white, 0.5), sole: rubber(black), toe: leather(red, 0.5), shaft: { to: 0.34, fit: 1.15, cuff: leather(red) } });
  k.collar(leather(red), 0.128, 1.44, 1.5, 0.026);
  // Speed hump, shoulder cups, and the pucks a knee is dragged on.
  stack(k.on(BONE.torso), [[1.17, 0.03, 0.01, 0.01, 0, 0.14], [1.24, 0.085, 0.03, 0.05, 0, 0.14], [1.34, 0.1, 0.03, 0.085, 0, 0.13], [1.42, 0.085, 0.03, 0.085, 0, 0.11], [1.48, 0.05, 0.02, 0.045, 0, 0.1]], hide(red), 12);
  k.pair(BONE.upperArm, (b) => stack(b, [[1.33, 0.08, 0.085, 0.085, 0.208], [1.39, 0.09, 0.095, 0.095, 0.206], [1.44, 0.078, 0.084, 0.084, 0.2], [1.478, 0.034, 0.04, 0.04, 0.19]], surf(white, 0.35, 0, 0.6), 12));
  k.pair(BONE.shin, (b) => b.box([0.128, 0.49, -0.035], [0.085, 0.11, 0.07], surf(0xffd21f, 0.5), { bevel: 0.02, ry: 0.3 }));

  const head = new HeadShape([
    [1.415, 0.07, 0.07, 0.07, 0, 0], [1.44, 0.128, 0.128, 0.122, 0, 0.002], [1.49, 0.15, 0.152, 0.144, 0, 0.006], [1.56, 0.155, 0.158, 0.15, 0, 0.014], [1.63, 0.15, 0.154, 0.146, 0, 0.026],
    [1.7, 0.136, 0.14, 0.134, 0, 0.044], [1.77, 0.112, 0.116, 0.112, 0, 0.068], [1.83, 0.082, 0.084, 0.084, 0, 0.094], [1.875, 0.045, 0.045, 0.048, 0, 0.115], [1.888, 0.016, 0.016, 0.016, 0, 0.121],
  ]);
  const b = k.on(BONE.head);
  head.build(b, skin(blue));
  mouth(b, head, 1.51, 0.044);
  const eyes = both(k, head, { x: 0.077, y: 1.618, r: 0.072, yaw: 0.2, open: 0.62, slant: 0.24, rim: skin(0x1b6fb0), lid: skin(0x2391c9) });
  // The helmet passed every test, for a head the size of an orange.
  const lid = k.hat([0, 1.862, 0.112], [0.082, 0.08, 0.09]);
  const columns = [-180, -150, -120, -90, -62, -36, -13, 13, 36, 62, 90, 120, 150, 180];
  egg(lid, [0, 1.858, 0.11], [0.082, 0.084, 0.092], (row, j) => (row === 3 && j > 3 && j < 9 ? DARK : j === 6 || (j === 0 || j === 12) ? surf(red, 0.35, 0, 0.6) : surf(white, 0.35, 0, 0.6)), columns, [90, 62, 38, 16, -14, -38]);
  lid.box([0, 1.94, 0.15], [0.014, 0.034, 0.075], surf(red, 0.35, 0, 0.6), { bevel: 0.005, rx: -0.3 });
  strap(b, head, [[62, 1.845], [84, 1.74], [86, 1.6], [66, 1.49], [30, 1.462], [0, 1.456]], denim(white));

  const stripes = (c: ClothBrush): void => {
    for (const side of [-1, 1]) {
      c.rect(side * 0.095 - 0.012, 0.36, side * 0.095 + 0.012, 0.9, hex(white));
      c.rect(side * 0.2 - 0.1, 1.23, side * 0.2 + 0.1, 1.27, hex(white));
      c.rect(side * 0.2 - 0.1, 0.98, side * 0.2 + 0.1, 1.01, hex(white));
    }
    c.rect(-0.2, 0.86, 0.2, 0.95, hex(black));
  };
  return k.finish(eyes, {
   
    isFine: false,
    front: (c) => {
      stripes(c);
      c.poly([[-0.2, 1.42], [0, 1.27], [0.2, 1.42], [0.2, 1.27], [0, 1.12], [-0.2, 1.27]], hex(red));
      c.text('EXCESS', 0, 1.055, 0.055, hex(black), 0.27);
    },
    back: (c) => {
      stripes(c);
      c.text('NO CLAIMS', 0, 1.12, 0.045, hex(black), 0.3);
      c.text('13', 0, 1.33, 0.13, hex(white));
    },
  });
}

/** Wider than he is bright. His eyes live at opposite ends, and have not agreed on a size since the last landing. */
function crosser(): RiderModel {
  const k = new RiderKit();
  const [lime, violet, white, black, orange] = [0x9be22d, 0x5b2fc0, 0xf5f3ec, 0x1b1b20, 0xff8a2b];
  const jersey = (color: number): Surf => made(WEAVE.knit, color, 0.85, SHOW);
  k.trunk(jersey(violet));
  k.arms(jersey(lime), (y) => (y > 1.3 ? 0.068 : 0.058));
  k.legs(made(WEAVE.twill, violet, 0.88, SHOW), 0.052);
  k.hands(leather(white, 0.1), made(WEAVE.rib, violet));
  k.shoes({ upper: leather(white), sole: rubber(black), toe: rubber(lime), shaft: { to: 0.37, fit: 1.3, cuff: rubber(lime) }, big: 1.06 });
  k.collar(made(WEAVE.rib, black), 0.13, 1.43, 1.49);
  k.pair(BONE.shin, (b) => {
    b.box([0.095, 0.5, -0.05], [0.11, 0.15, 0.05], surf(lime, 0.5), { bevel: 0.02 });
    for (const y of [0.18, 0.27]) b.box([0.163, y, 0.0], [0.014, 0.034, 0.1], surf(violet, 0.5), { bevel: 0.005 });
  });
  // Roost guard: a hard shell over the jersey.
  const armour = surf(white, 0.4, 0, 0.5);
  k.layer(1.13, 1.42, 0.016, (y, side) => (side < 3 || side > 12 ? (y > 1.34 ? surf(lime, 0.4, 0, 0.5) : armour) : null));

  const head = new HeadShape([
    [1.455, 0.12, 0.08, 0.08], [1.467, 0.2, 0.126, 0.12], [1.5, 0.25, 0.158, 0.146], [1.56, 0.274, 0.172, 0.156], [1.62, 0.272, 0.17, 0.154],
    [1.675, 0.246, 0.154, 0.14], [1.71, 0.198, 0.126, 0.116], [1.728, 0.13, 0.086, 0.08], [1.734, 0.05, 0.034, 0.034],
  ], 0.45);
  const b = k.on(BONE.head);
  head.build(b, skin(orange, true), 26);
  mouth(b, head, 1.528, 0.084, { r: 0.009 });
  // One tooth has stayed with him through everything.
  b.box(head.front(0.036, 1.51, 0.002), [0.034, 0.034, 0.012], surf(0xfff8e4, 0.2, 0, 0.8), { bevel: 0.007, ry: -0.1 });
  const look: EyeLook = { x: 0.178, y: 1.63, r: 0.088, yaw: 0.3, open: 0.92, rim: skin(0xc2500f), lid: skin(0xf0701a), pupil: 0.38 };
  const eyes = both(k, head, look, { r: 0.06, y: 1.62, open: 0.7, pupil: 0.52 });
  const hat = k.hat([0, 1.765, 0.0], [0.09, 0.07, 0.12]);
  const shell = surf(white, 0.35, 0, 0.5);
  egg(hat, [0, 1.722, 0.012], [0.088, 0.1, 0.098], (i, j) => (i === 3 && (j < 2 || j > 9) ? DARK : j === 0 || j === 11 || j === 5 || j === 6 ? surf(violet, 0.4, 0, 0.5) : shell), 12, [90, 64, 40, 18, -4]);
  hat.box([0, 1.806, -0.105], [0.13, 0.014, 0.13], surf(violet, 0.4, 0, 0.5), { bevel: 0.006, rx: 0.34 });
  strap(b, head, [[78, 1.722], [88, 1.66], [88, 1.56], [80, 1.49], [40, 1.472], [0, 1.47]], denim(lime));

  // Every record attempt needs a cape. This one is a beach towel.
  const joints: V3[] = [[0, 1.46, 0.125], [0, 1.27, 0.19], [0, 1.05, 0.2], [0, 0.82, 0.204], [0, 0.6, 0.208]];
  const cape = k.streamer({ joints, limb: BONE.torso, lift: 1, flutter: 1 });
  const rows = Array.from({ length: 13 }, (_, i) => {
    const f = i / 3;
    const j = Math.min(3, Math.floor(f));
    const [p, q] = [joints[j]!, joints[j + 1]!];
    const t = i / 12;
    const half = lerp(0.13, 0.27, Math.min(1, t * 1.6));
    return [-1, -0.6, -0.2, 0.2, 0.6, 1].map((x): V3 => [x * half, lerp(p[1], q[1], f - j), lerp(p[2], q[2], f - j) + Math.cos(x * 5) * 0.018 * t - Math.max(0, 0.3 - t) * Math.abs(x) * 0.1]);
  });
  const [stripeA, stripeB] = [made(WEAVE.terry, 0xe8323e, 0.96), made(WEAVE.terry, 0xfff6e2, 0.96)];
  for (const [dir, off] of [[1, 0.004], [-1, -0.004]] as const)
    cape.grid(rows.map((r) => r.map(([x, y, z]): V3 => [x, y, z + off])), (i) => (Math.floor(i / 2) % 2 ? stripeB : stripeA), { dir: [0, 0, dir] });
  turned(k.on(BONE.collar), [0, 1.415, -chest(1.42) - 0.012], [0, 1.42, -chest(1.42) - 0.062], [[0, 0.03], [0.5, 0.036], [1, 0.012], [1, 0]], stripeA, 9);
  return k.finish(eyes, {
   
    isFine: false,
    front: (c) => {
      c.text('45', 0, 1.235, 0.13, hex(violet));
      for (const side of [-1, 1]) c.poly([[side * 0.04, 0.9], [side * 0.15, 0.9], [side * 0.15, 0.78], [side * 0.04, 0.7]], hex(lime));
      // Sticking plaster.
      const [x, y] = [-0.052, 1.625];
      c.poly([[x - 0.05, y - 0.03], [x - 0.036, y - 0.052], [x + 0.05, y + 0.03], [x + 0.036, y + 0.052]], '#ffe3bd');
      c.poly([[x - 0.05, y + 0.03], [x - 0.036, y + 0.052], [x + 0.05, y - 0.03], [x + 0.036, y - 0.052]], '#ffe3bd');
      c.glow(x, y, 0.016, 0xd99a5e, 1);
    },
    back: (c) => c.text('45', 0, 1.25, 0.2, hex(white)),
  });
}

/** Shaped like something he grew. Has seen worse than this, probably on a Tuesday. */
function farmer(): RiderModel {
  const k = new RiderKit();
  const [indigo, cream, green, tweed, squash] = [0x3f69a6, 0xf1e3c6, 0x3c7d3a, 0x8a6b45, 0xf6c22c];
  // Knitted by an aunt, for a cousin with longer arms.
  const [wool, jeans] = [made(WEAVE.rib, cream, 0.96), denim(indigo)];
  k.trunk((y) => (y < 1.08 ? jeans : wool), (y) => (y > 0.98 && y < 1.26 ? 1.1 : 1.03));
  k.arms(wool, (y) => (y > 1.3 ? 0.074 : 0.068));
  k.legs(jeans, 0.056);
  k.hands(skin(squash), wool);
  k.shoes({ upper: rubber(green, 0.45), sole: rubber(0xd8c9a0), shaft: { to: 0.37, fit: 1.42, cuff: rubber(0x2c5c30, 0.45) }, big: 1.1 });
  k.collar(wool, 0.132, 1.412, 1.488, 0.042);
  // Dungarees: bib, straps and brass.
  k.layer(1.02, 1.33, 0.024, (y, side) => (side < 2 || side > 13 || y < 1.13 ? jeans : null));
  const straps = k.on(BONE.torso);
  straps.mirrored(() => {
    straps.tube([[0.075, 1.3, -0.176], [0.09, 1.41, -0.135], [0.092, 1.462, 0.0], [0.08, 1.41, 0.135], [0.04, 1.26, 0.166], [0.0, 1.13, 0.17]], 0.0155, denim(0x31548a), 6);
    turned(straps, [0.075, 1.295, -0.178], [0.075, 1.295, -0.194], [[0, 0.02], [1, 0.02], [1, 0]], surf(0xf0bd45, 0.3, 0.8), 8);
  });
  straps.box([0, 1.23, -0.182], [0.12, 0.08, 0.012], denim(0x5a86c4), { bevel: 0.004 });

  const head = new HeadShape([
    [1.45, 0.11, 0.1, 0.1], [1.465, 0.166, 0.152, 0.142], [1.5, 0.198, 0.182, 0.166], [1.545, 0.205, 0.188, 0.17], [1.59, 0.19, 0.174, 0.16], [1.64, 0.158, 0.146, 0.138],
    [1.69, 0.132, 0.124, 0.122], [1.75, 0.118, 0.112, 0.112], [1.81, 0.1, 0.094, 0.096], [1.845, 0.06, 0.056, 0.058],
  ]);
  const b = k.on(BONE.head);
  head.build(b, skin(squash, true), 24);
  mouth(b, head, 1.545, 0.062, { tilt: -0.004 });
  // The straw has never fallen out. Nobody has asked.
  rope(b, [head.front(0.035, 1.542, 0.002), head.front(0.075, 1.53, 0.09), head.front(0.1, 1.55, 0.155)], () => 0.0055, plain(0xffe48a), 5, 3);
  const eyes = both(k, head, { x: 0.061, y: 1.65, r: 0.06, yaw: 0.08, open: 0.06, slant: -0.16, rim: skin(0xcf8a16), lid: skin(0xe5a51c), pupil: 0.5, brow: felt(0xfbf6e8) });
  // A flat cap is not a helmet. He has been told.
  const cap = k.hat([0, 1.795, -0.02], [0.165, 0.045, 0.19]);
  const [cloth, band] = [felt(tweed), felt(0x6f5436)];
  const light = felt(0x9c7d52);
  stack(cap, rounded([[1.752, 0.126, 0.122, 0.122], [1.782, 0.168, 0.19, 0.168], [1.818, 0.164, 0.186, 0.152, 0, -0.004], [1.85, 0.11, 0.125, 0.09, 0, -0.026], [1.858, 0.03, 0.03, 0.03, 0, -0.026]], 1), (i, c) => (i === 0 ? band : c % 6 < 3 ? light : cloth), 24);
  cap.box([0, 1.757, -0.178], [0.17, 0.018, 0.1], band, { bevel: 0.008, rx: 0.26 });
  egg(cap, [0, 1.86, -0.026], [0.018, 0.012, 0.018], band, 7, 4);

  return k.finish(eyes, {
    isFine: false,
    front: (c) => {
      for (const side of [-1, 1]) c.glow(side * 0.125, 1.565, 0.05, 0xee6028, 0.75);
    },
    back: () => {},
  });
}

/** Tray and cups are modelled the right way up and handed to a fist whose palm faces the sky. */
const onPalm = (rise: number) => (p: V3): V3 => [-FIST[0] + p[1] + rise, FIST[1] + p[0], FIST[2] - p[2]];

/** Tall, green and faintly sour. Twenty years of service, and he has never once dropped the tray first. */
function waiter(): RiderModel {
  const k = new RiderKit();
  const [white, black, pickle, wine] = [0xfaf7ef, 0x26242b, 0x8cc63f, 0xd0342c];
  k.trunk((y) => (y < 0.95 ? denim(black) : linen(white)));
  k.arms(linen(white), (y) => (y > 1.3 ? 0.068 : 0.06));
  k.legs(denim(black), 0.046);
  k.hands(made(WEAVE.knit, white), linen(white));
  k.shoes({ upper: made(WEAVE.leather, black, 0.2, { coat: 0.9 }), sole: leather(0x8a5230), big: 0.94 });
  k.collar(linen(white), 0.106, 1.44, 1.52, 0.02);
  k.layer(0.95, 1.42, 0.014, (y, side) => (y > 1.28 && (side < 1 || side > 14) ? null : felt(black)));
  const front = k.on(BONE.torso);
  // The bow tie is the only part of him that enjoys this.
  const bow = k.on(BONE.collar);
  bow.mirrored(() => turned(bow, [0.004, 1.44, -0.145], [0.098, 1.446, -0.13], [[0, 0.012], [0.25, 0.022], [0.92, 0.046], [1, 0.036], [1, 0]], felt(wine), 10));
  egg(bow, [0, 1.44, -0.152], [0.02, 0.022, 0.016], felt(0xa8241f), 8, 6);
  for (const y of [1.06, 1.15, 1.24]) egg(front, [0, y, -chest(y) - 0.016], [0.013, 0.013, 0.008], surf(0xf0bd45, 0.3, 0.8), 7, 4);
  // Apron to the knee.
  const apron = k.on(onLap);
  const rows = [1.0, 0.94, 0.88, 0.82, 0.74, 0.66, 0.6].map((y, i) => [-1, -0.72, -0.4, 0, 0.4, 0.72, 1].map((x): V3 => [x * (0.186 + i * 0.002), y, -Math.sqrt(1 - x * x * 0.86) * (0.152 + i * 0.001) - 0.004]));
  for (const [dir, off] of [[-1, 0], [1, 0.006]] as const) apron.grid(rows.map((r) => r.map(([x, y, z]): V3 => [x, y, z + off])), linen(white), { dir: [0, 0, dir] });

  const head = new HeadShape([
    [1.42, 0.06, 0.06, 0.06], [1.445, 0.104, 0.104, 0.1], [1.5, 0.117, 0.117, 0.112, 0.001], [1.6, 0.121, 0.121, 0.116, 0.003, 0.002], [1.7, 0.122, 0.122, 0.117, 0.004, 0.003],
    [1.79, 0.118, 0.118, 0.113, 0.001, 0.004], [1.86, 0.106, 0.106, 0.102, -0.006, 0.006], [1.91, 0.082, 0.082, 0.08, -0.013, 0.008], [1.94, 0.048, 0.048, 0.048, -0.018, 0.01], [1.95, 0.016, 0.016, 0.016, -0.02, 0.01],
  ]);
  const b = k.on(BONE.head);
  head.build(b, skin(pickle));
  mouth(b, head, 1.572, 0.034);
  const wart = skin(0x74ad2f);
  for (const [a, y, r] of [[78, 1.6, 0.017], [104, 1.74, 0.02], [58, 1.86, 0.014], [-84, 1.66, 0.02], [-70, 1.52, 0.014], [-100, 1.83, 0.017], [150, 1.62, 0.02], [-140, 1.72, 0.022], [176, 1.84, 0.018], [-164, 1.55, 0.015]] as const) egg(b, head.at(a, y), [r, r, r], wart, 7, [90, 45, 0, -45]);
  // Waxed that morning. It will outlast the moped.
  const ink = plain(0x1c1512, 0.35);
  b.mirrored(() => rope(b, [[0.004, 1.612, head.front(0, 1.612)[2] - 0.008], [0.05, 1.606, head.front(0.05, 1.606)[2] - 0.012], [0.1, 1.602, -0.1], [0.146, 1.618, -0.092], [0.158, 1.646, -0.09], [0.142, 1.656, -0.092]], (t) => 0.0125 - 0.0095 * t, ink, 8, 2));
  // What is left of the hair.
  rope(b, [[-0.018, 1.945, 0.01], [-0.02, 1.985, 0.0], [0.004, 2.0, -0.028], [0.022, 1.98, -0.036], [0.01, 1.968, -0.026]], (t) => 0.0078 - 0.005 * t, ink, 5, 2);
  const eyes = both(k, head, { x: 0.06, y: 1.745, r: 0.06, yaw: 0.12, open: 0.1, slant: -0.05, rim: skin(0x4f8a1f), lid: skin(0x6da82c), pupil: 0.44 });

  const steel = surf(0xdfe4e8, 0.2, 0.9);
  const china = surf(0xfdfbf6, 0.2, 0, 0.7);
  const coffee = plain(0x3a1f10, 0.3);
  const tray = k.prop({ limb: BONE.hand, center: onPalm(0.05)([0, 0, 0]), half: [0.014, 0.2, 0.2], isPaper: false, isHidden: false });
  tray.within(onPalm(0.05), () => turned(tray, [0, 0, 0], [0, 0.016, 0], [[0, 0], [0, 0.17], [1, 0.2], [1.15, 0.196], [0.4, 0.168], [0.4, 0]], steel, 24));
  const cup = (x: number, z: number): void => {
    const xf = onPalm(0.064);
    const c = k.prop({ limb: BONE.hand, center: xf([x, 0.035, z]), half: [0.036, 0.036, 0.036], isPaper: false, isHidden: false });
    c.within((p) => xf([p[0] + x, p[1], p[2] + z]), () => {
      turned(c, [0, 0, 0], [0, 0.008, 0], [[0, 0], [0, 0.036], [1, 0.05], [1, 0]], china, 10);
      turned(c, [0, 0.008, 0], [0, 0.062, 0], [[0, 0.018], [0.4, 0.034], [1, 0.037], [0.86, 0.031], [0.86, 0]], (i) => (i < 3 ? china : coffee), 10);
      c.tube([[0.034, 0.05, 0], [0.056, 0.046, 0], [0.052, 0.026, 0], [0.03, 0.022, 0]], 0.0055, china, 5);
    });
  };
  cup(-0.1, 0.03);
  cup(0.03, -0.11);
  const pot = k.prop({ limb: BONE.hand, center: onPalm(0.064)([0.05, 0.085, 0.05]), half: [0.09, 0.055, 0.055], isPaper: false, isHidden: false });
  pot.within((p) => onPalm(0.064)([p[0] + 0.05, p[1], p[2] + 0.05]), () => {
    turned(pot, [0, 0, 0], [0, 0.19, 0], [[0, 0], [0, 0.056], [0.42, 0.038], [0.46, 0.044], [0.5, 0.038], [0.86, 0.054], [0.9, 0.05], [1, 0.012], [1.06, 0.014], [1.12, 0]], steel, 8);
    pot.tube([[0.045, 0.15, 0], [0.095, 0.145, 0], [0.09, 0.06, 0]], 0.009, plain(0x1f1b1a), 5);
    pot.tri([-0.045, 0.165, 0.018], [-0.045, 0.165, -0.018], [-0.085, 0.172, 0], steel, { dir: [0, 1, 0] });
    pot.tri([-0.045, 0.125, 0], [-0.045, 0.165, 0.018], [-0.085, 0.172, 0], steel, { dir: [0, 0, 1] });
    pot.tri([-0.045, 0.125, 0], [-0.045, 0.165, -0.018], [-0.085, 0.172, 0], steel, { dir: [0, 0, -1] });
  });
  return k.finish(eyes, { isFine: false, front: () => {}, back: () => {} });
}

/** A head for thinking inside. Has not slept since the reorganisation. */
function commuter(): RiderModel {
  const k = new RiderKit();
  const [navy, white, red, tan, coral] = [0x2b3a68, 0xf8f6f0, 0xd8262f, 0xa9622f, 0xff7f73];
  const suit = felt(navy, true);
  const shirt = made(WEAVE.linen, white, 0.9, SHOW);
  k.trunk((y) => (y < 1.0 ? suit : shirt));
  k.arms(suit, (y) => (y > 1.3 ? 0.07 : 0.062));
  k.legs(suit, 0.05);
  k.hands(skin(coral), linen(white));
  k.shoes({ upper: made(WEAVE.leather, 0x4a2514, 0.2, { coat: 0.9 }), sole: rubber(0x120d0b) });
  k.collar(linen(white), 0.12, 1.43, 1.495, 0.022);
  // Jacket, open at the front, and bought for somebody wider.
  k.layer(0.9, 1.45, 0.022, (y, side) => (y > 1.16 && (side < 1 || side > 14) ? null : suit));
  const front = k.on(BONE.torso);
  front.mirrored(() => {
    front.quad([0.03, 1.16, -0.178], [0.016, 1.4, -0.152], [0.088, 1.425, -0.136], [0.1, 1.3, -0.168], felt(0x3d4f87), { dir: [0, 0, -1] });
    for (const y of [1.04, 1.12]) egg(front, [0.032, y, -chest(y) - 0.022], [0.011, 0.011, 0.007], surf(0xe0b24c, 0.3, 0.7), 6, 4);
  });
  const silk = (color: number): Surf => made(WEAVE.twill, color, 0.38, { coat: 0.3 });
  // The tie, which believes it is going faster than he is.
  turned(k.on(BONE.collar), [0, 1.442, -0.118], [0, 1.395, -0.158], [[0, 0.018], [0.5, 0.028], [1, 0.018], [1, 0]], silk(red), 8);
  const joints: V3[] = [[0, 1.4, -0.155], [0, 1.3, -0.186], [0, 1.17, -0.196], [0, 1.03, -0.194], [0, 0.88, -0.19]];
  const tie = k.streamer({ joints, limb: BONE.torso, lift: 1.5, flutter: 1.3 });
  const outline = joints.map(([, y, z], i): V3 => [[0.018, 0.03, 0.041, 0.052, 0.06][i]!, y, z]);
  for (const [dir, off] of [[-1, 0], [1, 0.006]] as const) {
    for (let i = 0; i < 4; i++) {
      const [p, q] = [outline[i]!, outline[i + 1]!];
      const m: V3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      for (const [r, t, shade] of [[p, m, red], [m, q, 0xf4c33a]] as const)
        tie.quad([-r[0], r[1], r[2] + off], [r[0], r[1], r[2] + off], [t[0], t[1], t[2] + off], [-t[0], t[1], t[2] + off], silk(shade), { dir: [0, 0, dir] });
    }
    const end = outline[4]!;
    tie.tri([-end[0], end[1], end[2] + off], [end[0], end[1], end[2] + off], [0, end[1] - 0.06, end[2] + off], silk(red), { dir: [0, 0, dir] });
  }

  const head = new HeadShape([
    [1.435, 0.12, 0.112, 0.11], [1.446, 0.15, 0.14, 0.138], [1.47, 0.164, 0.154, 0.15], [1.61, 0.168, 0.157, 0.153], [1.74, 0.166, 0.155, 0.151], [1.768, 0.152, 0.142, 0.138], [1.78, 0.122, 0.114, 0.11],
  ], 1.05);
  const b = k.on(BONE.head);
  head.build(b, skin(coral, true), 28);
  mouth(b, head, 1.505, 0.042, { wave: 0.004 });
  const eyes = both(k, head, { x: 0.08, y: 1.632, r: 0.079, out: 0.32, yaw: 0.06, open: 0.95, slant: -0.3, rim: skin(0xa8487a), lid: skin(0xe35f63), pupil: 0.36 }, { pupil: 0.42 });
  // One cycling helmet, child's, 48 to 52 cm.
  const hat = k.hat([0, 1.812, 0.004], [0.1, 0.05, 0.12]);
  const [shell, gap] = [surf(0xf4f6f6, 0.35, 0, 0.6), surf(0x23262b, 0.9)];
  egg(hat, [0, 1.772, 0.004], [0.1, 0.09, 0.122], (i, j) => (i > 0 && i < 4 && j % 2 === 1 ? gap : shell), [-180, -150, -120, -90, -64, -38, -13, 13, 38, 64, 90, 120, 150, 180], [90, 68, 48, 28, 6]);
  hat.box([0, 1.786, -0.125], [0.12, 0.022, 0.036], surf(0x35c6d6, 0.4, 0, 0.5), { bevel: 0.009 });
  strap(b, head, [[88, 1.775], [88, 1.6], [84, 1.48], [50, 1.452], [0, 1.45]], denim(0x35c6d6));

  const [fx, fy, fz] = FIST;
  const box: V3 = [-fx, fy - 0.205, fz];
  const bag = k.prop({ limb: BONE.hand, center: box, half: [0.055, 0.19, 0.21], isPaper: false, isHidden: false });
  bag.box(box, [0.105, 0.29, 0.42], leather(tan), { bevel: 0.018 });
  bag.box([box[0], box[1] + 0.05, box[2]], [0.112, 0.012, 0.424], leather(0x5c3216), { bevel: 0.003 });
  for (const z of [-0.12, 0.12]) bag.box([box[0] - 0.055, box[1] + 0.06, box[2] + z], [0.012, 0.045, 0.036], surf(0xe0b24c, 0.25, 0.9), { bevel: 0.004 });
  bag.tube([[box[0], fy - 0.06, fz - 0.082], [box[0], fy - 0.008, fz - 0.073], [box[0], fy, fz - 0.052], [box[0], fy, fz + 0.052], [box[0], fy - 0.008, fz + 0.073], [box[0], fy - 0.06, fz + 0.082]], 0.011, leather(0x5c3216), 7);
  papers(k, box, 6);
  const stripes = (c: ClothBrush): void => {
    for (let x = -0.287; x < 0.3; x += 0.034) c.rect(x, 0.05, x + 0.0055, 1.45, 'rgba(206,218,255,0.8)');
    // A clean shirt, and shadows where the sleep should be.
    c.rect(-0.036, 1.17, 0.036, 1.45, hex(white));
    for (const side of [-1, 1]) c.glow(side * 0.084, 1.557, 0.075, 0x963c82, 0.6);
  };
  return k.finish(eyes, { isFine: true, front: stripes, back: (c) => { for (let x = -0.287; x < 0.3; x += 0.034) c.rect(x, 0.05, x + 0.0055, 1.45, 'rgba(206,218,255,0.8)'); } });
}

/** Loose sheets, tucked away in whatever is about to burst. */
function papers(k: RiderKit, from: V3, count: number): void {
  const sheet = plain(0xfbfaf4, 0.9);
  const line = plain(0x6a7690, 0.9);
  for (let i = 0; i < count; i++) {
    const b = k.prop({ limb: BONE.hand, center: from, half: [0.075, 0.004, 0.105], isPaper: true, isHidden: true });
    b.within(place(from), () => {
      const curl = (x: number): number => 0.56 * x * x * (i % 2 ? 1 : -1);
      for (const dir of [1, -1]) {
        const lift = dir * 0.0012;
        b.grid([-0.075, 0, 0.075].map((x) => [-0.105, 0.105].map((z): V3 => [x, curl(x) + lift, z])), sheet, { dir: [0, dir, 0] });
        for (let r = 0; r < 4; r++) {
          const [x0, x1, z0, z1] = [-0.055, 0.05 - (r % 3) * 0.02, -0.07 + r * 0.04, -0.058 + r * 0.04];
          const on = (x: number, z: number): V3 => [x, curl(x) + lift + dir * 0.0014, z];
          b.quad(on(x0, z0), on(x1, z0), on(x1, z1), on(x0, z1), line, { dir: [0, dir, 0] });
        }
      }
    });
  }
}

/** A large, clear, well-lit mind, narrowing toward the mouth. One eyelid is always asking a question. */
function adjuster(): RiderModel {
  const k = new RiderKit();
  const [shirt, brown, brownish, vest, tape, lilac] = [0xdfe9ee, 0x7a4a2a, 0x7b6a5e, 0xffc21a, 0xf4f7f5, 0xb79cf0];
  const slacks = made(WEAVE.cord, brownish, 0.92);
  k.trunk((y) => (y < 0.95 ? slacks : linen(shirt)));
  k.arms((y) => (y > 1.2 ? linen(shirt) : skin(lilac)), (y) => (y > 1.2 ? 0.074 : 0.032));
  k.band(BONE.upperArm, 0.2, 1.18, 1.215, 0.076, linen(0xc3d2da));
  k.legs(slacks, 0.05);
  k.hands(skin(lilac), null);
  k.shoes({ upper: leather(brown), sole: rubber(0x241710) });
  // Bicycle clips. Safety first.
  k.band(BONE.shin, 0.095, 0.17, 0.2, 0.062, plain(0xff7a1a));
  k.collar(linen(shirt), 0.098, 1.43, 1.5, 0.022);
  // Wristwatch, for noting the exact time of the incident.
  turned(k.on(BONE.forearm + 1), [0.2, 0.9, 0.004], [0.2, 0.926, 0.004], [[0, 0.03], [0, 0.038], [1, 0.038], [1, 0.03]], leather(0x2a1a10), 10);
  k.on(BONE.forearm + 1).box([0.242, 0.913, 0.004], [0.014, 0.046, 0.046], surf(0xf0e2a8, 0.3, 0.5), { bevel: 0.006 });
  k.layer(0.97, 1.42, 0.02, (y, side) => (side < 1 || side > 14 ? null : (y > 1.24 && y < 1.34) || (y > 1.02 && y < 1.1) ? surf(tape, 0.25, 0.1, 0.5) : made(WEAVE.twill, vest, 0.7, SHOW)));
  const front = k.on(BONE.torso);
  k.on(BONE.collar).box([0, 1.418, -0.13], [0.05, 0.042, 0.034], made(WEAVE.knit, brown), { bevel: 0.014, rx: 0.4 });
  const z = (y: number): number => -chest(y) - 0.012;
  front.quad([-0.018, 1.4, z(1.4) - 0.01], [0.018, 1.4, z(1.4) - 0.01], [0.036, 1.12, z(1.12)], [-0.036, 1.12, z(1.12)], made(WEAVE.knit, brown), { dir: [0, 0, -1] });
  front.tri([-0.036, 1.12, z(1.12)], [0.036, 1.12, z(1.12)], [0, 1.07, z(1.07)], made(WEAVE.knit, brown), { dir: [0, 0, -1] });
  front.box([-0.105, 1.36, -0.155], [0.08, 0.055, 0.01], plain(0xf7f5ee), { bevel: 0.003, ry: 0.4 });
  front.tube([[0.09, 1.36, -0.162], [0.092, 1.26, -0.178]], 0.0075, plain(0x1f49b8), 5);

  const head = new HeadShape([
    [1.42, 0.06, 0.06, 0.06], [1.44, 0.094, 0.094, 0.09], [1.5, 0.108, 0.108, 0.104], [1.56, 0.124, 0.122, 0.118], [1.61, 0.152, 0.148, 0.144], [1.66, 0.183, 0.176, 0.172],
    [1.72, 0.202, 0.194, 0.189], [1.78, 0.2, 0.192, 0.187], [1.83, 0.176, 0.169, 0.165], [1.87, 0.134, 0.129, 0.126], [1.893, 0.08, 0.077, 0.076], [1.9, 0.03, 0.03, 0.03],
  ]);
  const b = k.on(BONE.head);
  head.build(b, skin(lilac), 24);
  mouth(b, head, 1.545, 0.034, { tilt: 0.003 });
  const rim = surf(0x2c2342, 0.25, 0, 0.8);
  const eyes = both(k, head, { x: 0.084, y: 1.712, r: 0.072, yaw: 0.16, open: 0.02, slant: 0.1, rim, lid: skin(0x9478d6) }, { open: 0.72, slant: -0.1 });
  // Spectacles, near enough.
  rope(b, [head.front(-0.016, 1.716, 0.018), head.front(0, 1.724, 0.022), head.front(0.016, 1.716, 0.018)], () => 0.007, rim, 6, 2);
  b.mirrored(() => rope(b, [head.at(52, 1.72, 0.012), head.at(74, 1.726, 0.006), head.at(98, 1.72, 0.004)], () => 0.0055, rim, 5, 2));
  const hat = k.hat([0, 1.93, 0], [0.11, 0.055, 0.13]);
  const hard = surf(0xf7f6f0, 0.4, 0, 0.6);
  egg(hat, [0, 1.89, 0.004], [0.086, 0.09, 0.098], hard, 14, [90, 64, 40, 18, 0]);
  stack(hat, [[1.884, 0.094, 0.135, 0.1], [1.893, 0.097, 0.14, 0.103], [1.9, 0.086, 0.1, 0.09]], hard, 14);
  hat.tube([-62, -30, 0, 30, 62].map((d): V3 => [0, 1.89 + Math.cos((d * Math.PI) / 180) * 0.092, 0.004 + Math.sin((d * Math.PI) / 180) * 0.1]), 0.011, surf(0xd2352c, 0.4, 0, 0.6), 5);
  strap(b, head, [[96, 1.86], [102, 1.72], [98, 1.58], [70, 1.47], [30, 1.452], [0, 1.45]], denim(0xd2352c));

  const [fx, fy, fz] = FIST;
  const center: V3 = [-fx + 0.049, fy - 0.075, fz];
  const board = k.prop({ limb: BONE.hand, center, half: [0.012, 0.12, 0.165], isPaper: false, isHidden: false });
  board.box(center, [0.01, 0.235, 0.325], plain(0x8a5a2e, 0.6), { bevel: 0.004 });
  const sheet: V3 = [center[0] + 0.0085, center[1], center[2] + 0.012];
  board.box(sheet, [0.004, 0.205, 0.275], plain(0xfcfbf5, 0.9));
  // The rest frame is the page on its side: z runs down it.
  for (let r = 0; r < 7; r++) board.box([sheet[0] + 0.003, sheet[1] + (r % 3) * 0.008, sheet[2] - 0.085 + r * 0.032], [0.001, 0.16 - (r % 3) * 0.02, 0.007], plain(r === 6 ? 0xd2352c : 0x5f6b86, 0.9));
  board.box([center[0] + 0.014, center[1], center[2] - 0.15], [0.02, 0.1, 0.03], S.chrome, { bevel: 0.005 });
  papers(k, center, 4);
  return k.finish(eyes, {
   
    isFine: false,
    front: () => {},
    back: (c) => {
      c.text('LOSS', 0, 1.385, 0.06, '#20242c');
      c.text('ADJUSTER', 0, 1.175, 0.058, '#20242c', 0.31);
    },
  });
}

const BUILD: Record<RideModelId, () => RiderModel> = {
  sport_bike: racer,
  dirt_bike: crosser,
  quad: farmer,
  moped: waiter,
  kick_scooter: commuter,
  tricycle: adjuster,
};

const built = new Map<RideModelId, RiderModel>();

export function riderFor(id: RideModelId): RiderModel {
  let r = built.get(id);
  if (!r) built.set(id, (r = BUILD[id]()));
  return r;
}
