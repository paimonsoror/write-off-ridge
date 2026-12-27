import type { RollerModelId } from '../../shared/roller-catalog.ts';
import { lerp, smoothstep } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { place } from '../mesh/part-builder.ts';
import { S, surf } from '../mesh/surfaces.ts';
import type { Surf } from '../mesh/surfaces.ts';
import { HeadShape, mouth } from '../rides/rider/heads.ts';
import { chest, plain, RiderKit, trunkAt } from '../rides/rider/rider-kit.ts';
import type { RiderModel } from '../rides/rider/rider-kit.ts';
import { both, denim, felt, leather, linen, rubber, skin, strap } from '../rides/rider/riders.ts';
import { egg, made, rope, stack, turned } from '../rides/rider/sewing.ts';
import { BONE, FIST } from '../rides/rider/skeleton.ts';
import { WEAVE } from '../rides/rider/weaves.ts';
import type { Ring } from '../rides/shapes.ts';
import { TAU } from './shell-kit.ts';

/** Three who should have been given a seat. */

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Colin's things, in the order the kit was given them. */
export const COLIN = { mug: 0, coffee: 1, stain: 2, badge: 3 } as const;
/** The mug in the left fist of the standing figure: its middle, and which way is up. */
export const MUG: { at: V3; tall: number; wide: number } = { at: [-FIST[0] + 0.112, FIST[1], FIST[2]], tall: 0.15, wide: 0.066 };

/** A mug is modelled the right way up, and handed over with its handle through the fist. */
const inFist = ([x, y, z]: V3): V3 => [MUG.at[0] - x, MUG.at[1] - z, MUG.at[2] - y];

/** Twenty-two years in Accounts. Has been asked to run something by somebody, and is still running it. */
function colin(): RiderModel {
  const k = new RiderKit();
  const [teal, white, grey, orange, crimson, ink] = [0x4fbfae, 0xfbf8f0, 0x5d6677, 0xff8a24, 0xd93347, 0x23262f];
  const slacks = made(WEAVE.twill, grey, 0.9);
  const shirt = linen(white);
  const belly = (y: number): number => 1 + 0.16 * smoothstep(0.92, 1.05, y) * (1 - smoothstep(1.08, 1.3, y));
  k.trunk((y) => (y < 0.955 ? slacks : shirt), belly);
  k.arms((y) => (y > 1.21 ? shirt : skin(teal)), (y) => (y > 1.21 ? 0.079 : 0.034));
  k.band(BONE.upperArm, 0.2, 1.195, 1.222, 0.081, linen(0xdfe3e6));
  k.legs((y) => (y < 0.2 ? made(WEAVE.rib, crimson) : slacks), (y) => (y < 0.2 ? 0.036 : 0.052));
  k.band(BONE.shin, 0.095, 0.185, 0.215, 0.058, slacks);
  k.hands(skin(teal), null);
  k.shoes({ upper: made(WEAVE.leather, 0x1d1a1e, 0.2, { coat: 0.9 }), sole: rubber(0x8a5a34) });
  k.collar(shirt, 0.105, 1.43, 1.5, 0.022);

  const front = k.on(BONE.torso);
  const flat = (x: number, y: number, lift: number): V3 => [x, y, -chest(y) * belly(y) * Math.sqrt(1 - (x / 0.235) ** 2) - lift];
  // Belt, and a pocket with every pen he was ever issued.
  turned(k.on(BONE.pelvis), [0, 0.932, 0.004], [0, 0.968, 0.004], [[0, 0.17], [0.1, 0.186], [0.9, 0.186], [1, 0.17]], leather(0x3a2417), 18);
  front.box(flat(0, 0.956, 0.012), [0.05, 0.04, 0.014], surf(0xe6c25a, 0.25, 0.85), { bevel: 0.006 });
  front.box(flat(-0.098, 1.31, 0.006), [0.082, 0.085, 0.012], linen(0xe9ebea), { bevel: 0.004, ry: 0.42 });
  for (const [i, c] of [0x1f49b8, 0xd2352c, 0x17181a].entries()) front.tube([flat(-0.122 + i * 0.022, 1.3, 0.017), flat(-0.124 + i * 0.022, 1.385, 0.012)], 0.0068, plain(c, 0.35), 5);
  // Braces as well as a belt. In Accounts one does not take risks.
  const elastic = made(WEAVE.rib, 0x26407c, 0.8);
  const ribbonOf = (points: readonly V3[], half: number, dir: V3): void => {
    front.grid(points.map(([x, y, z], i) => {
      const [p, q] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const l = Math.hypot(dx, dy) || 1;
      return [-1, 1].map((s): V3 => [x + (s * half * -dy) / l, y + (s * half * dx) / l, z]);
    }), elastic, { dir });
  };
  // On the shirt exactly, which is squarer than an oval.
  const back = (x: number, y: number): V3 => {
    const [, rx, , behind] = trunkAt(y);
    const at = (a: number): readonly [number, number] => {
      const [c, d] = [Math.sin(a), Math.cos(a)];
      const k = (1 + 0.7 * (c * d) ** 2) * belly(y);
      return [c * rx * k, d * behind * k];
    };
    let a = 0;
    while (at(a)[0] < Math.abs(x) && a < 1.4) a += 0.02;
    return [x, y, at(a)[1] + 0.009];
  };
  for (const s of [-1, 1]) {
    ribbonOf([[s * 0.112, 1.468, 0.0], [s * 0.112, 1.462, 0.05], back(s * 0.11, 1.42), back(s * 0.1, 1.37), back(s * 0.075, 1.3), back(s * 0.035, 1.22), back(0, 1.15), back(-s * 0.035, 1.08), back(-s * 0.07, 1.01), back(-s * 0.085, 0.975)], 0.019, [0, 0, 1]);
    ribbonOf([[s * 0.13, 1.45, -0.03], flat(s * 0.142, 1.38, 0.007), flat(s * 0.15, 1.26, 0.007), flat(s * 0.15, 1.1, 0.007), flat(s * 0.135, 0.972, 0.007)], 0.016, [0, 0, -1]);
  }
  // The tie has somewhere to be.
  const silk = (color: number): Surf => made(WEAVE.twill, color, 0.38, { coat: 0.3 });
  turned(k.on(BONE.collar), [0, 1.445, -0.112], [0, 1.395, -0.152], [[0, 0.02], [0.5, 0.031], [1, 0.02], [1, 0]], silk(orange), 8);
  const joints: V3[] = [[0, 1.4, -0.15], [0, 1.3, -0.186], [0, 1.17, -0.202], [0, 1.03, -0.21], [0, 0.88, -0.2]];
  const tie = k.streamer({ joints, limb: BONE.torso, lift: 1.5, flutter: 1.3 });
  const half = [0.02, 0.034, 0.046, 0.057, 0.066];
  for (const [dir, off] of [[-1, 0], [1, 0.006]] as const) {
    for (let i = 0; i < 4; i++) {
      const [p, q] = [joints[i]!, joints[i + 1]!];
      for (const [t0, t1, shade] of [[0, 0.62, orange], [0.62, 1, ink]] as const) {
        const row = (t: number): V3[] => [-1, 1].map((s): V3 => [s * lerp(half[i]!, half[i + 1]!, t), lerp(p[1], q[1], t), lerp(p[2], q[2], t) + off]);
        const [[a, b], [d, c]] = [row(t0), row(t1)] as [[V3, V3], [V3, V3]];
        tie.quad(a, b, c, d, silk(shade), { dir: [0, 0, dir] });
      }
    }
    const [, y, z] = joints[4]!;
    tie.tri([-half[4]!, y, z + off], [half[4]!, y, z + off], [0, y - 0.065, z + off], silk(orange), { dir: [0, 0, dir] });
  }
  // Lanyard, in case anybody wonders who this is.
  const ribbon = made(WEAVE.twill, crimson, 0.7);
  for (const s of [-1, 1]) front.tube([[s * 0.1, 1.462, 0.05], [s * 0.118, 1.462, -0.03], [s * 0.104, 1.4, -0.132], flat(s * 0.066 + 0.02, 1.28, 0.02), flat(0.045, 1.135, 0.026)], 0.0085, ribbon, 4);

  const head = new HeadShape([
    [1.42, 0.06, 0.06, 0.06], [1.443, 0.1, 0.1, 0.096], [1.49, 0.122, 0.12, 0.116], [1.56, 0.13, 0.129, 0.124], [1.65, 0.133, 0.132, 0.127, 0, 0.002],
    [1.74, 0.138, 0.136, 0.131, 0, 0.004], [1.81, 0.138, 0.134, 0.13, 0, 0.005], [1.865, 0.12, 0.116, 0.114, 0, 0.006], [1.905, 0.084, 0.08, 0.08, 0, 0.008], [1.922, 0.03, 0.03, 0.03, 0, 0.008],
  ]);
  const b = k.on(BONE.head);
  head.build(b, skin(teal, true), 24);
  mouth(b, head, 1.548, 0.046);
  // A nose, for scale.
  egg(b, head.front(0, 1.632, 0.012), [0.024, 0.03, 0.034], skin(0x3da593), 9, 6);
  b.mirrored(() => egg(b, head.at(93, 1.665, 0.008), [0.017, 0.036, 0.024], skin(0x45b2a1), 8, 6));
  // What is left on the sides, and what has been asked to cover the top.
  const hair = felt(0x6b4630);
  const fringe = (y: number, lift: number): V3[] => Array.from({ length: 15 }, (_, i) => head.at(100 + (i / 14) * 160, y, lift));
  b.grid([fringe(1.655, 0.002), fringe(1.68, 0.014), fringe(1.75, 0.018), fringe(1.79, 0.013), fringe(1.805, 0.001)], hair, { out: [0, 1.73, 0] });
  for (let i = 0; i < 5; i++) {
    const z = -0.048 + i * 0.027;
    rope(b, [[-0.137, 1.79, z + 0.02], [-0.112, 1.872, z + 0.006], [-0.03, 1.926, z], [0.05, 1.922, z + 0.002], [0.112, 1.876, z + 0.012]], (t) => 0.0088 - 0.0055 * t, hair, 5, 2);
  }
  const eyes = both(k, head, { x: 0.071, y: 1.712, r: 0.07, yaw: 0.14, open: 0.12, slant: -0.12, rim: skin(0x2f8f80), lid: skin(0x3fae9d), pupil: 0.42 }, { open: 0.02 });

  const [glaze, china, coffee] = [surf(0xff5f34, 0.3, 0, 0.6), surf(0xfffdf6, 0.3, 0, 0.6), surf(0x3b1d0c, 0.12, 0, 0.7)];
  const { tall, wide } = MUG;
  const half3: V3 = [wide, wide, tall / 2];
  const mug = k.prop({ limb: BONE.hand, center: MUG.at, half: half3, isPaper: false, isHidden: false });
  mug.within(inFist, () => {
    const h = tall / 2;
    turned(mug, [0, -h, 0], [0, h, 0], [[0, 0], [0, wide * 0.9], [0.05, wide], [0.95, wide], [1, wide * 0.96], [0.98, wide * 0.86], [0.12, wide * 0.84], [0.12, 0]], (i) => (i > 4 ? china : glaze), 18);
    turned(mug, [0, -h * 0.3, 0], [0, h * 0.2, 0], [[0, wide], [0, wide + 0.0022], [1, wide + 0.0022], [1, wide]], china, 18);
    mug.tube([[wide * 0.9, h * 0.55, 0], [wide + 0.032, h * 0.5, 0], [wide + 0.05, h * 0.1, 0], [wide + 0.046, -h * 0.3, 0], [wide * 0.92, -h * 0.55, 0]], 0.0105, glaze, 7);
  });
  // Full. It has been full since Monday.
  const pool = k.prop({ limb: BONE.hand, center: MUG.at, half: half3, isPaper: false, isHidden: false });
  pool.casts = false;
  pool.within(inFist, () => turned(pool, [0, tall * 0.44, 0], [0, tall * 0.485, 0], [[0, wide * 0.86], [0.6, wide * 0.8], [1, wide * 0.4], [1.05, 0]], coffee, 14));
  // The one crash.
  const stain = k.prop({ limb: BONE.torso, center: [0, 1.22, -0.17], half: [0.1, 0.1, 0.02], isPaper: false, isHidden: true });
  stain.casts = false;
  {
    const wet = surf(0x6d3f1c, 0.28, 0, 0.6);
    const spot = (a: number, r: number): V3 => flat(Math.cos(a) * r * 0.95 + 0.012, 1.25 + Math.sin(a) * r * 1.15 - (Math.sin(a) < 0 ? r * 0.35 : 0), 0.0125);
    const edge = [1, 0.62, 1.1, 0.7, 0.95, 0.55, 1.25, 0.66, 1.42, 0.7, 1.15, 0.58, 0.9, 0.66];
    const ring = (s: number): V3[] => Array.from({ length: 15 }, (_, i) => spot((i / 14) * Math.PI * 2, 0.115 * s * edge[i % 14]!));
    stain.grid([ring(0.02), ring(0.5), ring(1)], wet, { dir: [0, 0, -1] });
    for (const [x, y, r] of [[-0.11, 1.17, 0.017], [0.12, 1.15, 0.013], [0.09, 1.38, 0.014], [-0.13, 1.34, 0.011], [0.05, 1.02, 0.016]] as const) stain.fan(Array.from({ length: 9 }, (_, i) => flat(x + Math.cos((i / 9) * 6.283) * r, y + Math.sin((i / 9) * 6.283) * r, 0.0135)), wet, { dir: [0, 0, -1] });
  }
  const badge = k.prop({ limb: BONE.torso, center: [0.045, 1.13, -0.21], half: [0.04, 0.055, 0.004], isPaper: false, isHidden: false });
  const [bx, by, bz] = flat(0.045, 1.07, 0.03);
  badge.box([bx, by + 0.066, bz], [0.02, 0.022, 0.01], S.chrome, { bevel: 0.003 });
  badge.box([bx, by, bz], [0.088, 0.12, 0.007], surf(0xfdfdfb, 0.25, 0, 0.6), { bevel: 0.003 });
  badge.box([bx, by + 0.046, bz - 0.0032], [0.08, 0.018, 0.002], plain(crimson, 0.4));
  // The photograph is a good likeness.
  badge.box([bx, by + 0.003, bz - 0.0032], [0.036, 0.048, 0.002], skin(teal));
  for (const s of [-1, 1]) badge.box([bx + s * 0.009, by + 0.009, bz - 0.0046], [0.011, 0.011, 0.001], plain(0xffffff, 0.4));
  for (const y of [-0.034, -0.045]) badge.box([bx, by + y, bz - 0.0036], [0.056, 0.005, 0.001], plain(0x6a7690));
  return k.finish(eyes, {
    isFine: false,
    front: (c) => {
      for (const side of [-1, 1]) c.glow(side * 0.07, 1.632, 0.05, 0x2b6f86, 0.6);
    },
    back: () => {},
  });
}

/** Body of somebody who has never been told to stop eating. */
const PEAR: readonly Ring[] = [
  [0.64, 0.07, 0.06, 0.08, 0, 0.02], [0.67, 0.19, 0.16, 0.2, 0, 0.02], [0.73, 0.29, 0.25, 0.3, 0, 0.02], [0.83, 0.365, 0.32, 0.365, 0, 0.015], [0.95, 0.395, 0.355, 0.385, 0, 0.01], [1.08, 0.385, 0.345, 0.37],
  [1.2, 0.35, 0.305, 0.335], [1.31, 0.3, 0.255, 0.285], [1.4, 0.24, 0.2, 0.23], [1.46, 0.17, 0.14, 0.165], [1.49, 0.08, 0.07, 0.08],
];

/** Has a doctorate in going nowhere. Saw this coming, and got in anyway. */
function nibbles(): RiderModel {
  const k = new RiderKit();
  const [gold, cream, brown, pink, rose] = [0xf0a13c, 0xfff3dc, 0x8a4f22, 0xffb0a8, 0xf0868a];
  const fur = (color: number): Surf => made(WEAVE.fur, color, 0.9);
  const [coat, vest, warm] = [fur(gold), fur(cream), fur(0xf9c67c)];
  const onBody = (p: V3): readonly [number, number, number] => [BONE.pelvis, BONE.torso, smoothstep(0.92, 1.2, p[1])];
  const sides = 26;
  stack(k.on(onBody), PEAR, (_, c) => {
    const off = Math.min(c + 0.5, sides - c - 0.5);
    return off < 4.4 ? vest : off < 5.6 ? warm : coat;
  }, sides);
  // Arms and legs begin somewhere inside. A leg that reaches across the middle would be sewn to the other one.
  k.arms((y) => (y > 0.98 ? coat : vest), (y) => (y > 1.2 ? 0.085 : y > 1.0 ? 0.068 : 0.05));
  k.legs((y) => (y > 0.42 ? coat : vest), (y) => 0.048 + 0.044 * smoothstep(0.32, 0.6, y));
  k.pair(BONE.thigh, (b) => egg(b, [0.115, 0.7, 0.0], [0.115, 0.185, 0.155], coat, 14, 10));
  const palm = skin(pink);
  k.pair(BONE.hand, (b) => {
    egg(b, [0.2, 0.815, -0.002], [0.05, 0.056, 0.04], palm, 10, 7);
    for (const [x, len] of [[-0.036, 0.05], [-0.012, 0.064], [0.014, 0.062], [0.037, 0.046]] as const) rope(b, [[0.2 + x * 0.8, 0.79, 0.004], [0.2 + x * 1.1, 0.77 - len * 0.55, -0.006], [0.2 + x * 1.25, 0.772 - len, 0.004]], (t) => 0.0165 - 0.0055 * t, palm, 6, 2);
  });
  k.pair(BONE.thumb, (b) => {
    rope(b, [[0.19, 0.818, -0.03], [0.176, 0.803, -0.055], [0.158, 0.79, -0.056]], () => 0.0165, palm, 7, 2);
    egg(b, [0.158, 0.79, -0.056], [0.019, 0.019, 0.019], palm, 7, 5);
  });
  k.pair(BONE.foot, (b) => {
    egg(b, [0.095, 0.034, -0.055], [0.052, 0.034, 0.125], palm, 11, 7);
    for (const x of [-0.04, -0.013, 0.014, 0.04]) egg(b, [0.095 + x, 0.026, -0.17 + Math.abs(x) * 0.45], [0.0165, 0.018, 0.045], palm, 7, 5);
  });
  k.pair(BONE.foot, (b) => egg(b, [0.095, 0.085, -0.008], [0.05, 0.062, 0.052], vest, 10, 7));
  // A tail, or the beginning of one. It is what everybody behind him gets to see.
  const rear = k.on(BONE.pelvis);
  // One puff, brushed round once, with a bit of a point to it.
  const puff = (theta: number, phi: number): V3 => {
    const r = 0.118 * (1 + 0.1 * Math.sin(phi * 6 + theta * 3.2) * Math.sin(theta));
    const tip = 0.055 * Math.exp(-((theta / 0.45) ** 2));
    return [Math.sin(theta) * Math.cos(phi) * r, 0.83 + Math.sin(theta) * Math.sin(phi) * r + tip * 0.8, 0.392 + Math.cos(theta) * r + tip];
  };
  rear.rolled([0, 0.83, 0.392], [0, 0, 1], 0.1, () => rear.grid(Array.from({ length: 11 }, (_, i) => Array.from({ length: 25 }, (_, j) => puff(0.001 + (i / 10) * 2.5, (j / 24) * TAU))), vest, { out: [0, 0.83, 0.392] }));
  // Formal occasions, and rolling downhill.
  const bow = k.on(BONE.collar);
  bow.mirrored(() => turned(bow, [0.006, 1.405, -0.243], [0.135, 1.412, -0.215], [[0, 0.018], [0.25, 0.032], [0.92, 0.062], [1, 0.048], [1, 0]], felt(0xc92f3f), 10));
  egg(bow, [0, 1.405, -0.252], [0.028, 0.03, 0.022], felt(0x9f2130), 8, 6);

  const head = new HeadShape([
    [1.4, 0.13, 0.12, 0.13], [1.425, 0.22, 0.2, 0.19], [1.47, 0.285, 0.25, 0.225], [1.53, 0.318, 0.272, 0.242], [1.59, 0.314, 0.27, 0.242], [1.655, 0.284, 0.254, 0.23],
    [1.72, 0.238, 0.224, 0.206], [1.78, 0.182, 0.18, 0.168], [1.825, 0.118, 0.12, 0.114], [1.848, 0.045, 0.045, 0.045],
  ]);
  const b = k.on(BONE.head);
  // Cheeks for a week's groceries, in a lighter shade.
  head.build(b, (row, c) => {
    const off = Math.min(c + 0.5, 28 - c - 0.5);
    const y = head.rings[row]![0];
    return y < 1.475 && off < 7 ? vest : y < 1.6 && off < 4.5 ? vest : y < 1.55 && off < 8.5 ? warm : coat;
  }, 28);
  // A dark stripe under each cheek, as worn by the better families.
  b.mirrored(() => {
    const loop = (s: number, lift: number): V3[] => Array.from({ length: 17 }, (_, i) => {
      const [c, d] = [Math.cos((i / 16) * TAU) * s, Math.sin((i / 16) * TAU) * s];
      return head.at(79 + c * 7 + d * 6, 1.53 + d * 0.078, lift);
    });
    b.grid([loop(0.03, 0.006), loop(0.6, 0.006), loop(1, 0.0005)], fur(brown), { out: [0, 1.55, 0] });
  });
  b.mirrored(() => {
    egg(b, [0.054, 1.535, -0.264], [0.082, 0.066, 0.076], vest, 12, 8);
    // Ears that were cute once and have been kept.
    b.within(place([0.186, 1.795, 0.02], 0.12, -0.5, -0.5), () => {
      turned(b, [0, 0.045, 0.02], [0, 0.045, -0.022], [[0, 0], [0.1, 0.07], [0.6, 0.082], [1, 0.07], [0.75, 0.052], [0.45, 0]], (i) => (i > 2 ? skin(rose) : coat), 14);
    });
    for (const [y, tip, drop] of [[1.553, 0.03, 0.03], [1.537, -0.012, 0.012], [1.521, -0.06, -0.002]] as const)
      rope(b, [[0.1, y, -0.312], [0.2, y + tip * 0.7, -0.335 + drop], [0.315, y + tip * 1.5, -0.285 + drop]], (t) => 0.0042 - 0.0028 * t, plain(0x4a3a30, 0.6), 4, 2);
  });
  egg(b, [0, 1.578, -0.338], [0.034, 0.024, 0.022], skin(rose), 10, 6);
  rope(b, [[-0.036, 1.497, -0.316], [-0.016, 1.492, -0.333], [0, 1.497, -0.336], [0.016, 1.492, -0.333], [0.036, 1.497, -0.316]], () => 0.0058, plain(0x5a2a26, 0.7), 5, 2);
  // Fit for purpose, and the purpose is carrots.
  for (const x of [-0.0145, 0.0145]) b.box([x, 1.473, -0.326], [0.026, 0.05, 0.014], surf(0xfffbea, 0.18, 0, 0.8), { bevel: 0.006, rx: -0.06 });
  const eyes = both(k, head, { x: 0.142, y: 1.665, r: 0.093, out: 0.3, yaw: 0.36, pitch: 0.05, open: 0.42, slant: -0.12, rim: skin(0xb5661c), lid: fur(0xe2902c), pupil: 0.5 });

  const hat = k.hat([0, 1.88, 0.01], [0.19, 0.05, 0.19]);
  const [velvet, gilt] = [felt(0x23264a), made(WEAVE.twill, 0xffc93a, 0.5)];
  stack(hat, [[1.8, 0.146, 0.146, 0.138, 0, 0.008], [1.835, 0.132, 0.132, 0.125, 0, 0.008], [1.885, 0.122, 0.122, 0.116, 0, 0.008]], velvet, 16);
  hat.box([0, 1.894, 0.008], [0.34, 0.016, 0.34], velvet, { bevel: 0.005, ry: Math.PI / 4 - 0.2 });
  egg(hat, [0, 1.905, 0.008], [0.017, 0.01, 0.017], gilt, 8, 4);
  rope(hat, [[0, 1.909, 0.008], [-0.09, 1.908, -0.055], [-0.178, 1.9, -0.108], [-0.19, 1.85, -0.116], [-0.188, 1.8, -0.114]], () => 0.0055, gilt, 5, 2);
  turned(hat, [-0.188, 1.81, -0.114], [-0.187, 1.735, -0.113], [[0, 0.007], [0.12, 0.014], [0.2, 0.01], [0.95, 0.021], [1, 0]], gilt, 8);
  strap(b, head, [[86, 1.815], [92, 1.72], [94, 1.6], [84, 1.49], [40, 1.42], [0, 1.41]], denim(0x23264a));
  return k.finish(eyes, { isFine: false, front: () => {}, back: () => {} });
}

/** Came to change a tyre. Has been part of it since Tuesday. */
function walt(): RiderModel {
  const k = new RiderKit();
  const [pink, blue, navy, red, tan, yellow] = [0xf58a9c, 0x2f79e0, 0x1f4fa6, 0xe23b2e, 0xc98a45, 0xffc928];
  const cloth = made(WEAVE.twill, blue, 0.9, { art: true });
  const dark = denim(navy);
  k.trunk(cloth, (y) => 1.02 + 0.2 * smoothstep(0.86, 0.98, y) * (1 - smoothstep(1.1, 1.36, y)));
  k.arms(cloth, (y) => (y > 1.3 ? 0.077 : 0.07));
  k.legs(cloth, (y) => (y > 0.75 ? 0.075 : 0.064));
  k.hands(skin(pink), dark);
  k.shoes({ upper: leather(tan), sole: rubber(0x2a2320), toe: leather(0xdba35c, 0.6), shaft: { to: 0.27, fit: 1.36, cuff: dark }, big: 1.18 });
  k.collar(cloth, 0.125, 1.42, 1.495, 0.034);
  // The part of him that holds the hub together. One patch, sewn on by himself.
  const seat = k.on(BONE.pelvis);
  seat.mirrored(() => egg(seat, [0.088, 0.9, 0.085], [0.135, 0.15, 0.145], cloth, 14, 9));
  const patch = Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c): V3 => {
    const [x, y] = [0.03 + (c / 4) * 0.12, 0.84 + (r / 4) * 0.12];
    const [dx, dy] = [(x - 0.088) / 0.135, (y - 0.9) / 0.15];
    return [x, y, 0.085 + 0.145 * Math.sqrt(Math.max(0.05, 1 - dx * dx - dy * dy)) + 0.005];
  }));
  seat.grid(patch, (i, j) => made(WEAVE.felt, (i + j) % 2 ? red : yellow, 0.95), { dir: [0, 0, 1] });
  // Zip, and a chest pocket with his name on in case of confusion.
  const front = k.on(BONE.torso);
  const z = (y: number): number => -chest(y) * 1.12;
  front.tube([[0, 1.42, z(1.42) + 0.012], [0, 1.3, z(1.3) - 0.004], [0, 1.16, -0.186], [0, 1.04, -0.186]], 0.0065, S.steel, 4);
  front.box([0.095, 1.33, -0.158], [0.1, 0.052, 0.012], plain(0xfffaf0, 0.8), { bevel: 0.004, ry: -0.42 });
  front.box([0.095, 1.33, -0.162], [0.088, 0.04, 0.01], plain(red, 0.8), { bevel: 0.002, ry: -0.42 });
  // A rag for his hands, and, by the look of it, everything else.
  const joints: V3[] = [[-0.12, 1.0, 0.17], [-0.12, 0.93, 0.225], [-0.12, 0.84, 0.25], [-0.12, 0.75, 0.255], [-0.12, 0.66, 0.255]];
  const rag = k.streamer({ joints, limb: BONE.pelvis, lift: 1, flutter: 1 });
  const rows = Array.from({ length: 9 }, (_, i) => {
    const f = Math.min(3.999, i / 2);
    const [p, q] = [joints[Math.floor(f)]!, joints[Math.floor(f) + 1]!];
    const t = f - Math.floor(f);
    const w = 0.03 + 0.055 * smoothstep(0, 3, f);
    return [-1, -0.33, 0.33, 1].map((x): V3 => [p[0] + x * w, lerp(p[1], q[1], t) - (i === 8 ? Math.abs(x) * 0.03 : 0), lerp(p[2], q[2], t) + Math.cos(x * 4 + i) * 0.008]);
  });
  for (const [dir, off] of [[1, 0.003], [-1, -0.003]] as const) rag.grid(rows.map((r) => r.map(([x, y, d]): V3 => [x, y, d + off])), (i, j) => made(WEAVE.terry, (i >> 1) % 2 === j % 2 ? red : 0xf6e9da, 0.96), { dir: [0, 0, dir] });

  const head = new HeadShape([
    [1.42, 0.08, 0.08, 0.08], [1.44, 0.142, 0.14, 0.13], [1.48, 0.18, 0.174, 0.158], [1.54, 0.192, 0.184, 0.166], [1.6, 0.184, 0.176, 0.162], [1.67, 0.162, 0.158, 0.15],
    [1.74, 0.146, 0.144, 0.138], [1.8, 0.126, 0.125, 0.12], [1.845, 0.09, 0.09, 0.086], [1.864, 0.036, 0.036, 0.036],
  ]);
  const b = k.on(BONE.head);
  head.build(b, skin(pink, true), 24);
  mouth(b, head, 1.53, 0.066, { r: 0.0088 });
  egg(b, head.front(0, 1.606, 0.012), [0.04, 0.035, 0.042], skin(0xec6f85), 10, 7);
  b.mirrored(() => egg(b, head.at(92, 1.62, 0.006), [0.019, 0.042, 0.029], skin(0xef7c8f), 8, 6));
  // For marking things that need marking. He does not know where it is.
  b.tube([head.at(66, 1.692, 0.016), head.at(118, 1.678, 0.026)], 0.0072, plain(yellow, 0.5), 6);
  b.tube([head.at(62.5, 1.693, 0.0155), head.at(66, 1.692, 0.016)], 0.0045, plain(0xf0d2a0), 5);
  const eyes = both(k, head, { x: 0.074, y: 1.69, r: 0.074, yaw: 0.12, open: 0.3, slant: 0.02, rim: skin(0xb9485f), lid: skin(0xe06a80), pupil: 0.4, brow: felt(0x5b2f22) }, { pupil: 0.46 });
  // Backwards, for speed.
  const cap = k.hat([0, 1.83, 0.02], [0.15, 0.05, 0.19]);
  const twill = made(WEAVE.twill, red, 0.88);
  stack(cap, [[1.762, 0.144, 0.142, 0.138], [1.785, 0.149, 0.147, 0.143], [1.83, 0.137, 0.134, 0.132], [1.868, 0.102, 0.1, 0.1], [1.888, 0.045, 0.045, 0.045]], (i, c) => (i > 0 && c % 6 === 0 ? made(WEAVE.twill, 0xb92a20, 0.9) : twill), 24);
  cap.box([0, 1.768, 0.175], [0.19, 0.013, 0.13], twill, { bevel: 0.006, rx: 0.2 });
  egg(cap, [0, 1.889, 0], [0.017, 0.011, 0.017], twill, 7, 4);
  // One spanner. It does not fit anything on this.
  const steel = surf(0xccd3d9, 0.22, 0.9);
  const spanner = k.prop({ limb: BONE.pelvis, center: [0.13, 1.0, 0.225], half: [0.04, 0.15, 0.015], isPaper: false, isHidden: false });
  spanner.within(place([0.13, 1.0, 0.215], 0.12, 0, -0.16), () => {
    spanner.box([0, 0, 0], [0.026, 0.2, 0.013], steel, { bevel: 0.004 });
    for (const s of [-1, 1]) spanner.box([s * 0.02, 0.122, 0], [0.018, 0.05, 0.015], steel, { bevel: 0.004, rz: s * 0.25 });
    spanner.box([0, 0.097, 0], [0.05, 0.022, 0.015], steel, { bevel: 0.004 });
    turned(spanner, [0, -0.115, -0.0075], [0, -0.115, 0.0075], [[0, 0.016], [0, 0.03], [1, 0.03], [1, 0.016], [0, 0.016]], steel, 10);
  });
  return k.finish(eyes, {
    isFine: false,
    front: (c) => {
      // Two days without a razor, and one without a cloth.
      for (const side of [-1, 1]) c.glow(side * 0.075, 1.49, 0.085, 0x8a4a5c, 0.55);
      c.glow(-0.11, 1.58, 0.028, 0x2a2024, 0.75);
      for (const [x, y, r] of [[-0.07, 1.2, 0.05], [0.12, 1.12, 0.035], [0.1, 0.62, 0.05], [-0.11, 0.74, 0.04]] as const) c.glow(x, y, r, 0x14243c, 0.6);
      c.text('WALT', 0.108, 1.33, 0.026, hex(0xffffff), 0.08);
    },
    back: (c) => {
      c.text('BIG SPARE', 0, 1.29, 0.062, '#fff6dc', 0.34);
      c.glow(0.06, 1.1, 0.06, 0x14243c, 0.5);
    },
  });
}

const BUILD: Record<RollerModelId, () => RiderModel> = { hamster_wheel: colin, hamster_ball: nibbles, giant_tire: walt };
const built = new Map<RollerModelId, RiderModel>();

export function passengerOf(id: RollerModelId): RiderModel {
  let r = built.get(id);
  if (!r) built.set(id, (r = BUILD[id]()));
  return r;
}
