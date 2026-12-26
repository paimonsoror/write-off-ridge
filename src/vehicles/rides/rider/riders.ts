import type { RideModelId } from '../../../shared/contract.ts';
import { lerp } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import type { PartBuilder } from '../../mesh/part-builder.ts';
import { S, surf } from '../../mesh/surfaces.ts';
import type { Surf } from '../../mesh/surfaces.ts';
import type { ClothBrush } from '../ride-materials.ts';
import { bearings, cloth, egg, face, HEAD, onLap, place, plain, RiderKit, SKIN, stack, turned } from './rider-kit.ts';
import type { RiderModel } from './rider-kit.ts';
import { BONE, FIST } from './skeleton.ts';

/** Six people who should have taken the bus. */

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const DARK = surf(0x15161a, 0.12, 0.1, 0.9);
const LINING = surf(0x1a1b1e, 0.9);
const HELMET: V3 = [0, 1.625, 0.002];

interface ShellLook {
  size: V3;
  /** Half the width of the face opening in degrees, its top and its bottom edge. */
  half: number;
  brow: number;
  chin: number;
  /** Lowest edge at the back. */
  hem: number;
  finish: Surf;
  /** Chin bar in this finish; open-faced without. */
  bar?: Surf;
  visor?: Surf;
}

/** Helmet with its edges on the opening, so they stay sharp. */
function helmet(b: PartBuilder, h: ShellLook): void {
  const columns = bearings(h.half);
  const rows = [90, 72, 54, h.brow + 12, h.brow, (h.brow + h.chin) / 2, h.chin, h.chin - 14, h.hem].filter((r, i, all) => i === 0 || r < all[i - 1]! - 2);
  const isOpen = (row: number, column: number): boolean => rows[row]! <= h.brow + 0.1 && Math.abs((columns[column]! + columns[column + 1]!) / 2) < h.half;
  const jut = (bearing: number, up: number): number => 1 + (h.bar && Math.abs(bearing) < h.half * 1.05 && up < h.chin + 1 ? 0.13 * Math.cos((bearing / h.half) * 1.2) : 0);
  egg(b, HELMET, h.size, (i, j) => (!isOpen(i, j) ? h.finish : rows[i]! <= h.chin + 0.1 ? (h.bar ?? null) : null), columns, rows, jut);
  const smooth = b.smooth;
  b.smooth = smooth + 1;
  // Turned-in edge, so that the shell looks as thick as it is.
  egg(b, HELMET, [h.size[0] * 0.93, h.size[1] * 0.93, h.size[2] * 0.93], (i, j) => (isOpen(i, j) && (rows[i]! > h.chin + 0.1 || !h.bar) ? null : LINING), columns, rows, jut);
  if (h.visor) egg(b, HELMET, [h.size[0] * 1.012, h.size[1] * 1.012, h.size[2] * 1.03], (i, j) => (isOpen(i, j) && rows[i]! > h.chin + 0.1 ? h.visor! : null), columns, rows);
  b.smooth = smooth;
}

const strap = (b: PartBuilder, s: Surf): void => {
  b.mirrored(() => b.tube([[0.1, 1.6, 0.0], [0.085, 1.535, -0.03], [0.03, 1.488, -0.062], [0, 1.483, -0.066]], 0.006, s, 4));
};

/** Two lenses and a strap, up on the brow or down over the eyes. */
function goggles(b: PartBuilder, y: number, z: number, lens: Surf, frame: Surf, band: Surf): void {
  b.box([0, y, z + 0.018], [0.19, 0.07, 0.045], frame, { bevel: 0.016 });
  b.box([0, y + 0.002, z - 0.004], [0.158, 0.047, 0.012], lens, { bevel: 0.005 });
  b.mirrored(() => b.box([0.118, y + 0.006, z + 0.09], [0.012, 0.03, 0.15], band, { ry: 0.32 }));
}

function racer(): RiderModel {
  const k = new RiderKit();
  const [red, white, black] = [0xe5352b, 0xf3f1ea, 0x1a1b1f];
  const leather = cloth(white, 0.45);
  k.trunk(leather, (y) => (y > 1.1 && y < 1.4 ? 1.03 : 1));
  k.arms(cloth(red, 0.45));
  k.legs(cloth(black, 0.45));
  k.hands(cloth(black, 0.5), surf(red, 0.45, 0, 0.4), surf(red, 0.4, 0, 0.5));
  k.shoes(surf(white, 0.4, 0, 0.5), S.rubber, { to: 0.34, fit: 1.22, cuff: surf(red, 0.4, 0, 0.4) });
  k.neck(plain(black), surf(black, 0.6));
  // Speed hump, elbow cups, and the pucks a knee is dragged on.
  stack(k.on(BONE.torso), [[1.2, 0.03, 0.01, 0.01, 0, 0.115], [1.26, 0.07, 0.03, 0.045, 0, 0.115], [1.36, 0.082, 0.03, 0.072, 0, 0.105], [1.44, 0.07, 0.03, 0.075, 0, 0.09], [1.5, 0.045, 0.02, 0.04, 0, 0.08]], cloth(red, 0.4), 10);
  k.pair(BONE.forearm, (b) => b.box([0.205, 1.1, 0.045], [0.06, 0.09, 0.03], surf(white, 0.4, 0, 0.4), { bevel: 0.014 }));
  k.pair(BONE.upperArm, (b) => stack(b, [[1.33, 0.066, 0.07, 0.07, 0.206], [1.38, 0.076, 0.08, 0.08, 0.204], [1.43, 0.068, 0.072, 0.072, 0.2], [1.462, 0.03, 0.034, 0.034, 0.192]], surf(white, 0.35, 0, 0.6), 10));
  k.pair(BONE.shin, (b) => {
    b.box([0.155, 0.49, -0.03], [0.028, 0.11, 0.075], surf(0xffd21f, 0.5), { bevel: 0.012, ry: 0.5 });
    b.box([0.095, 0.48, -0.058], [0.09, 0.13, 0.03], surf(white, 0.4, 0, 0.4), { bevel: 0.014 });
  });
  const head = k.on(BONE.head);
  helmet(head, { size: [0.142, 0.158, 0.168], half: 74, brow: 24, chin: -14, hem: -54, finish: cloth(white, 0.3), bar: cloth(red, 0.3), visor: DARK });
  head.box([0, 1.77, 0.09], [0.06, 0.02, 0.1], surf(red, 0.35, 0, 0.6), { bevel: 0.008, rx: -0.42 });
  const stripes = (b: ClothBrush): void => {
    b.rect(-0.03, 1.5, 0.03, 1.85, hex(red));
    b.rect(-0.018, 1.5, 0.018, 1.85, hex(black));
    b.rect(-0.3, 0.42, 0.3, 0.45, hex(red));
    for (const side of [-1, 1]) {
      b.poly([[side * 0.06, 0.95], [side * 0.1, 0.95], [side * 0.14, 0.6], [side * 0.12, 0.6]], hex(white));
      b.rect(side * 0.2 - 0.1, 1.215, side * 0.2 + 0.1, 1.25, hex(white));
      b.rect(side * 0.2 - 0.1, 0.98, side * 0.2 + 0.1, 1.0, hex(white));
    }
  };
  return k.finish({
    gloss: 0.55,
    isFine: false,
    front: (b) => {
      stripes(b);
      b.poly([[-0.17, 1.42], [0, 1.24], [0.17, 1.42], [0.19, 1.3], [0, 1.12], [-0.19, 1.3]], hex(red));
      b.poly([[-0.2, 1.06], [0.2, 1.06], [0.2, 0.86], [-0.2, 0.86]], hex(black));
      b.text('EXCESS', 0, 1.09, 0.05, hex(black), 0.24);
    },
    back: (b) => {
      stripes(b);
      b.poly([[-0.2, 1.05], [0.2, 1.05], [0.2, 0.84], [-0.2, 0.84]], hex(black));
      b.text('NO CLAIMS', 0, 1.17, 0.045, hex(black), 0.28);
      b.text('13', 0, 1.35, 0.15, hex(white));
      b.text('13', 0, 0.93, 0.13, hex(red));
    },
  });
}

function crosser(): RiderModel {
  const k = new RiderKit();
  const [lime, violet, white, black] = [0x9be22d, 0x5b2fc0, 0xf5f3ec, 0x1b1b20];
  k.trunk(cloth(violet));
  k.arms(cloth(lime), (y) => (y > 1.0 && y < 1.35 ? 1.12 : 1));
  k.legs(cloth(violet), (y) => (y < 0.9 && y > 0.4 ? 1.1 : 1));
  k.hands(cloth(black), plain(lime), plain(white));
  k.shoes(surf(white, 0.45, 0, 0.3), plain(black), { to: 0.44, fit: 1.3, cuff: plain(violet) }, 1.12);
  k.neck(plain(black), null);
  k.pair(BONE.shin, (b) => {
    b.box([0.095, 0.5, -0.062], [0.105, 0.16, 0.034], surf(lime, 0.5), { bevel: 0.016 });
    for (const y of [0.16, 0.24, 0.32]) b.box([0.16, y, 0.0], [0.012, 0.03, 0.09], surf(violet, 0.5), { bevel: 0.004 });
  });
  k.pair(BONE.forearm, (b) => b.box([0.205, 1.1, 0.05], [0.07, 0.11, 0.03], surf(black, 0.5), { bevel: 0.014 }));
  // Roost guard: a hard shell over the jersey.
  const armour = surf(white, 0.4, 0, 0.5);
  k.layer(1.14, 1.42, 0.02, (y, side) => (side < 3 || side > 12 ? (y > 1.33 ? surf(lime, 0.4, 0, 0.5) : armour) : null));
  k.pair(BONE.upperArm, (b) => stack(b, [[1.33, 0.078, 0.082, 0.082, 0.212], [1.4, 0.082, 0.088, 0.088, 0.206], [1.45, 0.066, 0.07, 0.07, 0.2], [1.48, 0.026, 0.03, 0.03, 0.19]], armour, 9));
  const head = k.on(BONE.head);
  helmet(head, { size: [0.142, 0.155, 0.165], half: 66, brow: 20, chin: -22, hem: -52, finish: cloth(white, 0.35), bar: surf(violet, 0.35, 0, 0.6) });
  egg(head, HEAD, [0.09, 0.12, 0.1], SKIN, 10, 7);
  goggles(head, 1.632, -0.142, surf(0xff7a1a, 0.08, 0.6, 0.9), plain(black), plain(lime));
  // Peak and beak.
  head.box([0, 1.728, -0.155], [0.2, 0.014, 0.18], surf(violet, 0.4, 0, 0.5), { bevel: 0.006, rx: 0.2 });
  head.box([0, 1.51, -0.185], [0.1, 0.06, 0.09], surf(lime, 0.4, 0, 0.5), { bevel: 0.024 });
  // Every record attempt needs a cape. This one is a beach towel.
  const joints: V3[] = [[0, 1.48, 0.1], [0, 1.27, 0.172], [0, 1.05, 0.182], [0, 0.82, 0.186], [0, 0.6, 0.19]];
  const cape = k.streamer({ joints, limb: BONE.torso, lift: 1, flutter: 1 });
  const rows = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const f = t * 4;
    const j = Math.min(3, Math.floor(f));
    const [p, q] = [joints[j]!, joints[j + 1]!];
    const half = lerp(0.13, 0.27, Math.min(1, t * 1.6));
    return [-1, -0.6, -0.2, 0.2, 0.6, 1].map((x): V3 => [x * half, lerp(p[1], q[1], f - j), lerp(p[2], q[2], f - j) + Math.cos(x * 5) * 0.018 * t - Math.max(0, 0.3 - t) * Math.abs(x) * 0.1]);
  });
  const [stripeA, stripeB] = [plain(0xe8323e, 0.95), plain(0xfff6e2, 0.95)];
  cape.lining = null;
  for (const [dir, off] of [[1, 0.004], [-1, -0.004]] as const)
    cape.grid(rows.map((r) => r.map(([x, y, z]): V3 => [x, y, z + off])), (i) => (Math.floor(i / 2) % 2 ? stripeB : stripeA), { dir: [0, 0, dir] });
  turned(k.on(BONE.torso), [0.0, 1.44, -0.075], [0.0, 1.46, -0.12], [[0, 0.03], [0.5, 0.036], [1, 0.012]], stripeA, 7);
  return k.finish({
    gloss: 0.1,
    isFine: false,
    front: (b) => {
      b.rect(-0.03, 1.55, 0.03, 1.85, hex(violet));
      for (const side of [-1, 1]) {
        b.poly([[side * 0.03, 0.9], [side * 0.19, 0.9], [side * 0.19, 0.72], [side * 0.03, 0.62]], hex(lime));
        b.text('SPLAT', side * 0.1, 0.8, 0.035, hex(black), 0.13);
      }
    },
    back: (b) => {
      b.rect(-0.03, 1.55, 0.03, 1.85, hex(violet));
      b.text('45', 0, 1.25, 0.2, hex(white));
    },
  });
}

function farmer(): RiderModel {
  const k = new RiderKit();
  const [denim, red, green, tweed] = [0x3f5f8f, 0xb8322b, 0x3c6b3a, 0x8a6b45];
  k.trunk((y) => cloth(y < 1.08 ? denim : red), (y) => (y > 0.98 && y < 1.26 ? 1.14 : 1.04));
  k.arms((y) => (y > 1.06 ? cloth(red) : SKIN), (y) => (y > 1.38 ? 1 : 1.13));
  k.pair(BONE.forearm, (b) => turned(b, [0.2, 1.045, 0.005], [0.2, 1.085, 0.005], [[0, 0.045], [0, 0.062], [1, 0.064], [1, 0.045]], cloth(red), 10));
  k.legs(cloth(denim), (y) => (y > 0.4 ? 1.12 : 1));
  k.hands(plain(0xd9b26a), plain(0xc79a50));
  k.shoes(surf(green, 0.35, 0, 0.3), plain(0xd8c9a0), { to: 0.44, fit: 1.36, cuff: surf(0x2c5230, 0.4, 0, 0.3) }, 1.15);
  k.neck(SKIN, plain(red));
  // Dungarees: bib, straps and brass.
  k.layer(1.02, 1.33, 0.026, (y, side) => (side < 2 || side > 13 ? cloth(denim) : y < 1.13 ? cloth(denim) : null));
  const straps = k.on(BONE.torso);
  straps.mirrored(() => {
    straps.tube([[0.07, 1.31, -0.152], [0.085, 1.43, -0.105], [0.09, 1.475, 0.01], [0.075, 1.42, 0.115], [0.04, 1.26, 0.145], [0.0, 1.13, 0.15]], 0.0145, plain(0x35517c), 5);
    turned(straps, [0.07, 1.305, -0.16], [0.07, 1.305, -0.172], [[0, 0.016], [1, 0.016], [1, 0]], surf(0xd8a83c, 0.3, 0.8), 8);
  });
  straps.box([0, 1.24, -0.162], [0.11, 0.075, 0.012], cloth(0x4a6da2), { bevel: 0.004 });
  const head = k.on(BONE.head);
  helmet(head, { size: [0.14, 0.15, 0.155], half: 78, brow: 26, chin: -30, hem: -34, finish: surf(0x2e6b3d, 0.4, 0, 0.6) });
  const white = plain(0xf1ece0, 0.95);
  face(head, { brow: white, worry: 0.1, moustache: { finish: white, droop: 0.03, width: 0.085 } });
  strap(head, plain(0x2a2320));
  // Mutton chops, and a straw that never falls out.
  head.mirrored(() => head.box([0.083, 1.565, -0.045], [0.022, 0.08, 0.05], white, { bevel: 0.01 }));
  head.tube([[-0.018, 1.538, -0.1], [-0.07, 1.53, -0.19], [-0.1, 1.545, -0.245]], 0.0045, plain(0xe3c25a), 4);
  // The flat cap goes on top, because the helmet is new and the cap is not.
  const cap = k.prop({ limb: BONE.head, center: [0, 1.755, -0.02], half: [0.15, 0.04, 0.17], isPaper: false, isHidden: false });
  const wool = plain(tweed, 0.98);
  stack(cap, [[1.696, 0.132, 0.15, 0.146], [1.73, 0.16, 0.19, 0.158], [1.762, 0.152, 0.185, 0.142, 0, -0.005], [1.79, 0.1, 0.12, 0.08, 0, -0.03]], (i, c) => (i === 0 ? plain(0x6f5436) : (c + i) % 4 === 0 ? plain(0x9c7d54, 0.98) : wool), 14);
  cap.box([0, 1.7, -0.185], [0.17, 0.016, 0.085], plain(0x6f5436), { bevel: 0.007, rx: 0.22 });
  egg(cap, [0, 1.794, -0.03], [0.014, 0.01, 0.014], plain(0x6f5436), 7, 4);
  const plaid = (b: ClothBrush): void => {
    const shirt = (x0: number, x1: number, y0: number, y1: number): void => {
      for (let y = y0; y < y1; y += 0.062) b.rect(x0, y, x1, y + 0.024, 'rgba(40,10,14,0.55)');
      for (let x = Math.ceil(x0 / 0.062) * 0.062; x < x1; x += 0.062) b.rect(x, y0, x + 0.024, y1, 'rgba(40,10,14,0.55)');
      for (let y = y0 + 0.041; y < y1; y += 0.062) b.rect(x0, y, x1, y + 0.006, 'rgba(255,226,150,0.8)');
      for (let x = Math.ceil(x0 / 0.062) * 0.062 + 0.041; x < x1; x += 0.062) b.rect(x, y0, x + 0.006, y1, 'rgba(255,226,150,0.8)');
    };
    shirt(-0.3, -0.152, 1.04, 1.5);
    shirt(0.152, 0.3, 1.04, 1.5);
    shirt(-0.152, 0.152, 1.34, 1.5);
  };
  return k.finish({
    gloss: 0,
    isFine: true,
    front: plaid,
    back: (b) => {
      plaid(b);
      b.rect(-0.152, 1.1, 0.152, 1.36, hex(red));
      for (let y = 1.1; y < 1.36; y += 0.062) b.rect(-0.152, y, 0.152, y + 0.024, 'rgba(40,10,14,0.55)');
      for (let x = -0.124; x < 0.15; x += 0.062) b.rect(x, 1.1, x + 0.024, 1.36, 'rgba(40,10,14,0.55)');
    },
  });
}

/** Tray and cups are modelled the right way up and handed to a fist whose palm faces the sky. */
const onPalm = (rise: number) => (p: V3): V3 => [-FIST[0] + p[1] + rise, FIST[1] + p[0], FIST[2] - p[2]];

function waiter(): RiderModel {
  const k = new RiderKit();
  const [white, black, cream] = [0xfaf7ef, 0x1d1c20, 0xf3e3c8];
  k.trunk((y) => cloth(y < 1.04 ? black : white));
  k.arms(cloth(white), (y) => (y > 1.38 ? 1 : y > 0.9 ? 1.14 : 1.05));
  k.legs(cloth(black));
  k.hands(plain(white), plain(white));
  k.shoes(surf(black, 0.2, 0, 0.7), plain(0x3a2b22), null);
  k.neck(SKIN, plain(white));
  k.layer(1.0, 1.44, 0.014, (y, side) => (y > 1.26 && (side < (y > 1.36 ? 2 : 1) || side > (y > 1.36 ? 13 : 14)) ? null : cloth(black)));
  const chest = k.on(BONE.torso);
  chest.mirrored(() => turned(chest, [0.004, 1.452, -0.078], [0.062, 1.456, -0.07], [[0, 0.008], [0.9, 0.026], [1, 0.02], [1, 0]], plain(0xc8322f), 7));
  for (const y of [1.12, 1.2, 1.28]) egg(chest, [0, y, -0.138 + (y - 1.2) * -0.03], [0.009, 0.009, 0.006], surf(0xd9b04a, 0.3, 0.8), 7, 4);
  // Apron to the knee.
  const apron = k.on(onLap);
  const rows = [1.02, 0.96, 0.9, 0.82, 0.74, 0.66, 0.6].map((y, i) => [-1, -0.72, -0.4, 0, 0.4, 0.72, 1].map((x): V3 => [x * (0.158 + i * 0.006), y, -Math.sqrt(1 - x * x * 0.86) * (0.124 + i * 0.004) - 0.004]));
  for (const [dir, off] of [[-1, 0], [1, 0.006]] as const) apron.grid(rows.map((r) => r.map(([x, y, z]): V3 => [x, y, z + off])), plain(white, 0.95), { dir: [0, 0, dir] });
  const head = k.on(BONE.head);
  helmet(head, { size: [0.14, 0.152, 0.155], half: 90, brow: 22, chin: -8, hem: -14, finish: cloth(cream, 0.3) });
  const ink = plain(0x1c1512, 0.8);
  face(head, { brow: ink, worry: -0.12, moustache: { finish: ink, droop: -0.018, width: 0.092 }, gape: 0.15 });
  strap(head, plain(0x5a3a26));
  goggles(head, 1.71, -0.145, surf(0x9fd7dc, 0.1, 0.5, 0.9), surf(0xb98a4a, 0.3, 0.8), plain(0x5a3a26));

  const steel = surf(0xdfe4e8, 0.2, 0.9);
  const china = surf(0xfdfbf6, 0.2, 0, 0.7);
  const coffee = plain(0x3a1f10, 0.3);
  const tray = k.prop({ limb: BONE.hand, center: onPalm(0.05)([0, 0, 0]), half: [0.014, 0.2, 0.2], isPaper: false, isHidden: false });
  tray.within(onPalm(0.046), () => turned(tray, [0, 0, 0], [0, 0.016, 0], [[0, 0], [0, 0.17], [1, 0.2], [1.15, 0.196], [0.4, 0.168], [0.4, 0]], steel, 18));
  const cup = (x: number, z: number): void => {
    const xf = onPalm(0.06);
    const b = k.prop({ limb: BONE.hand, center: xf([x, 0.035, z]), half: [0.036, 0.036, 0.036], isPaper: false, isHidden: false });
    b.within((p) => xf([p[0] + x, p[1], p[2] + z]), () => {
      turned(b, [0, 0, 0], [0, 0.008, 0], [[0, 0], [0, 0.036], [1, 0.05], [1, 0]], china, 10);
      turned(b, [0, 0.008, 0], [0, 0.062, 0], [[0, 0.018], [0.4, 0.034], [1, 0.037], [0.86, 0.031], [0.86, 0]], (i) => (i < 3 ? china : coffee), 10);
      b.tube([[0.034, 0.05, 0], [0.056, 0.046, 0], [0.052, 0.026, 0], [0.03, 0.022, 0]], 0.0055, china, 5);
    });
  };
  cup(-0.1, 0.03);
  cup(0.03, -0.11);
  const pot = k.prop({ limb: BONE.hand, center: onPalm(0.06)([0.05, 0.085, 0.05]), half: [0.09, 0.055, 0.055], isPaper: false, isHidden: false });
  pot.within((p) => onPalm(0.06)([p[0] + 0.05, p[1], p[2] + 0.05]), () => {
    turned(pot, [0, 0, 0], [0, 0.19, 0], [[0, 0], [0, 0.056], [0.42, 0.038], [0.46, 0.044], [0.5, 0.038], [0.86, 0.054], [0.9, 0.05], [1, 0.012], [1.06, 0.014], [1.12, 0]], steel, 8);
    pot.tube([[0.045, 0.15, 0], [0.095, 0.145, 0], [0.09, 0.06, 0]], 0.009, plain(0x1f1b1a), 5);
    pot.tri([-0.045, 0.165, 0.018], [-0.045, 0.165, -0.018], [-0.085, 0.172, 0], steel, { dir: [0, 1, 0] });
    pot.tri([-0.045, 0.125, 0], [-0.045, 0.165, 0.018], [-0.085, 0.172, 0], steel, { dir: [0, 0, 1] });
    pot.tri([-0.045, 0.125, 0], [-0.045, 0.165, -0.018], [-0.085, 0.172, 0], steel, { dir: [0, 0, -1] });
  });
  return k.finish({
    gloss: 0.05,
    isFine: false,
    front: (b) => {
      b.rect(-0.035, 1.6, -0.012, 1.85, '#e5835a');
      b.rect(0.012, 1.6, 0.035, 1.85, '#e5835a');
    },
    back: (b) => {
      b.rect(-0.035, 1.55, -0.012, 1.85, '#e5835a');
      b.rect(0.012, 1.55, 0.035, 1.85, '#e5835a');
    },
  });
}

function commuter(): RiderModel {
  const k = new RiderKit();
  const [navy, white, red, tan] = [0x26304e, 0xf8f6f0, 0xd8262f, 0x9a5a2b];
  const suit = cloth(navy);
  k.trunk((y) => (y < 1.06 ? suit : cloth(white)));
  k.arms(suit, (y) => (y > 1.38 ? 1.05 : 1.14));
  k.legs(suit, (y) => (y < 0.5 ? 1.14 : 1.05));
  k.hands(SKIN, plain(white));
  k.shoes(surf(0x3a1d12, 0.2, 0, 0.7), plain(0x120d0b), null);
  k.neck(SKIN, plain(white));
  // Jacket, open at the front, with its skirt over the hips.
  k.layer(1.0, 1.468, 0.02, (y, side) => (y > 1.2 && (side < 1 || side > 14) ? null : suit));
  const jacket = k.on(BONE.pelvis);
  stack(jacket, [[1.03, 0.168, 0.124, 0.138], [0.96, 0.182, 0.13, 0.16], [0.86, 0.196, 0.13, 0.17]], (_, side) => (side < 1 || side > 14 || side === 7 || side === 8 ? null : suit), 16, 0.6);
  const chest = k.on(BONE.torso);
  chest.mirrored(() => {
    chest.quad([0.03, 1.2, -0.152], [0.02, 1.42, -0.112], [0.075, 1.44, -0.1], [0.085, 1.33, -0.144], plain(0x313d61), { dir: [0, 0, -1] });
    for (const y of [1.08, 1.16]) egg(chest, [0.028, y, -0.137], [0.008, 0.008, 0.005], surf(0xc9a24a, 0.3, 0.7), 6, 4);
  });
  // The tie, which believes it is going faster than he is.
  turned(chest, [0, 1.45, -0.082], [0, 1.415, -0.108], [[0, 0.013], [0.5, 0.02], [1, 0.013], [1, 0]], plain(red), 6);
  const joints: V3[] = [[0, 1.42, -0.12], [0, 1.31, -0.174], [0, 1.17, -0.184], [0, 1.03, -0.182], [0, 0.88, -0.18]];
  const tie = k.streamer({ joints, limb: BONE.torso, lift: 1.5, flutter: 1.3 });
  const outline = joints.map(([, y, z], i): [number, number, number] => [[0.015, 0.025, 0.034, 0.043, 0.05][i]!, y, z]);
  for (const [dir, off] of [[-1, 0], [1, 0.006]] as const) {
    for (let i = 0; i < 4; i++) {
      const [p, q] = [outline[i]!, outline[i + 1]!];
      const half = (a: number, b: number): number => (a + b) / 2;
      const m: [number, number, number] = [half(p[0], q[0]), half(p[1], q[1]), half(p[2], q[2])];
      for (const [r, t, shade] of [[p, m, red], [m, q, 0xf4c33a]] as const)
        tie.quad([-r[0], r[1], r[2] + off], [r[0], r[1], r[2] + off], [t[0], t[1], t[2] + off], [-t[0], t[1], t[2] + off], plain(shade), { dir: [0, 0, dir] });
    }
    const end = outline[4]!;
    tie.tri([-end[0], end[1], end[2] + off], [end[0], end[1], end[2] + off], [0, end[1] - 0.055, end[2] + off], plain(red), { dir: [0, 0, dir] });
  }
  const head = k.on(BONE.head);
  const shell = surf(0xf4f6f6, 0.35, 0, 0.6);
  // Cycling helmet: ribs with the vents between them.
  const columns = [-180, -150, -120, -90, -64, -38, -13, 13, 38, 64, 90, 120, 150, 180];
  egg(head, [0, 1.64, 0.004], [0.13, 0.13, 0.155], (i, j) => (i > 0 && i < 4 && j % 2 === 1 ? LINING : shell), columns, [90, 70, 52, 34, 16, 4], (_, up) => (up > 60 ? 0.98 : 1.02));
  egg(head, [0, 1.64, 0.004], [0.121, 0.11, 0.145], LINING, columns, [40, 20, 4, 0]);
  head.box([0, 1.655, -0.158], [0.15, 0.03, 0.04], surf(0x35c6d6, 0.4, 0, 0.5), { bevel: 0.012 });
  face(head, { brow: plain(0x3a2416), worry: 0.32, hasGlasses: true, gape: 1 });
  strap(head, plain(0x22252b));
  head.mirrored(() => head.box([0.088, 1.6, 0.03], [0.016, 0.07, 0.06], plain(0x3a2416), { bevel: 0.006 }));

  const [fx, fy, fz] = FIST;
  const box: V3 = [-fx, fy - 0.205, fz];
  const bag = k.prop({ limb: BONE.hand, center: box, half: [0.055, 0.19, 0.21], isPaper: false, isHidden: false });
  const leather = surf(tan, 0.45, 0, 0.3);
  bag.box(box, [0.105, 0.29, 0.42], leather, { bevel: 0.018 });
  bag.box([box[0], box[1] + 0.05, box[2]], [0.112, 0.012, 0.424], plain(0x5c3216), { bevel: 0.003 });
  for (const z of [-0.12, 0.12]) bag.box([box[0] - 0.055, box[1] + 0.06, box[2] + z], [0.012, 0.045, 0.036], surf(0xe0b24c, 0.25, 0.9), { bevel: 0.004 });
  bag.tube([[box[0], fy - 0.06, fz - 0.075], [box[0], fy - 0.008, fz - 0.066], [box[0], fy, fz - 0.045], [box[0], fy, fz + 0.045], [box[0], fy - 0.008, fz + 0.066], [box[0], fy - 0.06, fz + 0.075]], 0.011, plain(0x5c3216), 6);
  papers(k, box, 6);
  const stripes = (b: ClothBrush): void => {
    for (let x = -0.294; x < 0.3; x += 0.028) {
      if (Math.abs(x) < 0.17 || Math.abs(x) > 0.14) b.rect(x, 0.05, x + 0.0045, 1.46, 'rgba(214,224,255,0.75)');
    }
  };
  return k.finish({ gloss: 0, isFine: true, front: stripes, back: stripes });
}

/** Loose sheets, tucked away in whatever is about to burst. */
function papers(k: RiderKit, from: V3, count: number): void {
  const sheet = plain(0xfbfaf4, 0.9);
  const line = plain(0x6a7690, 0.9);
  for (let i = 0; i < count; i++) {
    const b = k.prop({ limb: BONE.hand, center: from, half: [0.075, 0.004, 0.105], isPaper: true, isHidden: true });
    b.within(place(from), () => {
      const curl = (x: number, z: number): V3 => [x, 0.16 * x * x * (i % 2 ? 1 : -1) * 10 * 0.35, z];
      for (const dir of [1, -1]) {
        const lift = dir * 0.0012;
        const at = (x: number, z: number): V3 => [curl(x, z)[0], curl(x, z)[1] + lift, z];
        b.grid([-0.075, 0, 0.075].map((x) => [-0.105, 0.105].map((z) => at(x, z))), sheet, { dir: [0, dir, 0] });
        for (let r = 0; r < 4; r++) b.quad(...([[-0.055, -0.07 + r * 0.04], [0.05 - (r % 3) * 0.02, -0.07 + r * 0.04], [0.05 - (r % 3) * 0.02, -0.058 + r * 0.04], [-0.055, -0.058 + r * 0.04]].map(([x, z]): V3 => [x!, at(x!, z!)[1] + dir * 0.0014, z!]) as [V3, V3, V3, V3]), line, { dir: [0, dir, 0] });
      }
    });
  }
}

function adjuster(): RiderModel {
  const k = new RiderKit();
  const [shirt, brown, grey, vest, tape] = [0xdfe9ee, 0x6b4327, 0x5f6168, 0xffc21a, 0xeef2f0];
  k.trunk((y) => cloth(y < 1.05 ? grey : shirt), (y) => (y > 1.0 && y < 1.24 ? 1.08 : 1));
  k.arms((y) => (y > 1.2 ? cloth(shirt) : SKIN), (y) => (y > 1.38 ? 1.04 : y > 1.2 ? 1.26 : 1));
  k.legs(cloth(grey), (y) => (y < 0.5 && y > 0.2 ? 1.18 : 1.04));
  k.hands(SKIN, null);
  k.shoes(surf(brown, 0.45, 0, 0.3), plain(0x241710), null);
  k.pair(BONE.shin, (b) => {
    turned(b, [0.095, 0.17, 0], [0.095, 0.19, 0], [[0, 0.046], [0, 0.058], [1, 0.058], [1, 0.046]], plain(0xff7a1a), 10);
    turned(b, [0.095, 0.11, 0], [0.095, 0.17, 0], [[0, 0.044], [1, 0.046]], plain(0xe9e3d2), 10);
  });
  k.neck(SKIN, plain(shirt));
  // Wristwatch, for noting the exact time of the incident.
  turned(k.on(BONE.forearm + 1), [0.2, 0.885, 0.005], [0.2, 0.91, 0.005], [[0, 0.034], [0, 0.041], [1, 0.041], [1, 0.034]], plain(0x2a1a10), 10);
  k.on(BONE.forearm + 1).box([0.245, 0.898, 0.005], [0.012, 0.034, 0.034], surf(0xe6d9a8, 0.2, 0.7), { bevel: 0.005 });
  k.layer(1.02, 1.44, 0.024, (y, side) => (side < 1 || side > 14 ? null : y > 1.22 && y < 1.28 ? plain(tape, 0.4) : y > 1.08 && y < 1.12 ? plain(tape, 0.4) : cloth(vest)));
  const chest = k.on(BONE.torso);
  chest.box([0, 1.43, -0.098], [0.04, 0.034, 0.03], plain(brown), { bevel: 0.008, rx: 0.3 });
  chest.quad([-0.014, 1.415, -0.114], [0.014, 1.415, -0.114], [0.028, 1.16, -0.145], [-0.028, 1.16, -0.145], plain(brown), { dir: [0, 0, -1] });
  chest.tri([-0.028, 1.16, -0.145], [0.028, 1.16, -0.145], [0, 1.12, -0.142], plain(brown), { dir: [0, 0, -1] });
  chest.box([-0.095, 1.3, -0.15], [0.07, 0.05, 0.008], plain(0xf7f5ee), { bevel: 0.003, ry: 0.35 });
  const head = k.on(BONE.head);
  // Hard hat with a brim, ridge and headlamp clip.
  const hat = cloth(0xf7f6f0, 0.4);
  egg(head, [0, 1.665, 0.002], [0.138, 0.128, 0.158], hat, 16, [90, 66, 44, 22, 2, -4]);
  head.within(place([0, 1.665, -0.022]), () => stack(head, [[-0.012, 0.148, 0.19, 0.145], [0.004, 0.152, 0.196, 0.148], [0.012, 0.136, 0.15, 0.13]], hat, 16));
  for (const x of [-0.034, 0, 0.034]) head.tube([-60, -30, 0, 30, 60].map((d): V3 => [x, 1.665 + Math.cos((d * Math.PI) / 180) * 0.13, 0.002 + Math.sin((d * Math.PI) / 180) * 0.158]), 0.0085, hat, 5);
  const ginger = plain(0x7a4a26, 0.95);
  face(head, { brow: ginger, worry: -0.26, moustache: { finish: ginger, droop: 0.012, width: 0.068 }, hasGlasses: true, gape: 0.05 });
  strap(head, plain(0x30333a));
  head.mirrored(() => head.box([0.09, 1.6, 0.04], [0.016, 0.08, 0.05], ginger, { bevel: 0.006 }));
  // Spare pen, ready behind the ear.
  head.tube([[0.104, 1.612, 0.05], [0.108, 1.628, -0.11]], 0.006, plain(0x1f49b8), 6);

  const [fx, fy, fz] = FIST;
  const center: V3 = [-fx + 0.035, fy - 0.075, fz];
  const board = k.prop({ limb: BONE.hand, center, half: [0.012, 0.12, 0.165], isPaper: false, isHidden: false });
  board.box(center, [0.01, 0.235, 0.325], plain(0x8a5a2e, 0.6), { bevel: 0.004 });
  const sheet: V3 = [center[0] + 0.0085, center[1], center[2] + 0.012];
  board.box(sheet, [0.004, 0.205, 0.275], plain(0xfcfbf5, 0.9));
  // The rest frame is the page on its side: z runs down it.
  for (let r = 0; r < 7; r++) board.box([sheet[0] + 0.003, sheet[1] + (r % 3) * 0.008, sheet[2] - 0.085 + r * 0.032], [0.001, 0.16 - (r % 3) * 0.02, 0.007], plain(r === 6 ? 0xd2352c : 0x5f6b86, 0.9));
  board.box([center[0] + 0.014, center[1], center[2] - 0.15], [0.02, 0.1, 0.03], S.chrome, { bevel: 0.005 });
  papers(k, center, 4);
  return k.finish({
    gloss: 0.1,
    isFine: false,
    front: (b) => {
      b.text('CLAIMS', 0, 1.712, 0.034, '#d2352c', 0.15);
    },
    back: (b) => {
      b.text('LOSS', 0, 1.365, 0.055, '#20242c');
      b.text('ADJUSTER', 0, 1.17, 0.05, '#20242c', 0.27);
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
