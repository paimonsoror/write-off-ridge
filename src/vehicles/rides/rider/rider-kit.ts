import { smoothstep } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import { PartBuilder, place } from '../../mesh/part-builder.ts';
import { S, surf } from '../../mesh/surfaces.ts';
import type { Surf } from '../../mesh/surfaces.ts';
import type { Cloth } from '../ride-materials.ts';
import { egg, stack, turned } from '../shapes.ts';
import type { Ring } from '../shapes.ts';
import { joinParts } from '../skin.ts';
import type { SkinData, SkinPart, Weigh } from '../skin.ts';
import { BONE, FIST, PROP_LIMIT, TAIL_LINKS } from './skeleton.ts';

export interface PropPlan {
  /** Limb it is held by until it is dropped. */
  limb: number;
  /** Middle of it on the standing figure, and half its size. */
  center: V3;
  half: V3;
  /** Paper flutters down; the rest falls. */
  isPaper: boolean;
  /** Out of sight until it flies out of something. */
  isHidden: boolean;
}

export interface TailPlan {
  /** Joints of the cloth on the standing figure, from where it is tied to its free end. */
  joints: readonly V3[];
  limb: number;
  /** How readily it streams out behind, and how much it flutters. */
  lift: number;
  flutter: number;
}

export interface RiderModel {
  skin: SkinData;
  props: readonly PropPlan[];
  tail: TailPlan | null;
  cloth: Cloth;
}

/** Cloth and leather that takes the art; `cloth` without it is a plain colour. */
export const cloth = (color: number, rough = 0.88): Surf => surf(color, rough, 0, 1);
export const plain = (color: number, rough = 0.85): Surf => surf(color, rough);
export const SKIN = surf(0xdf9f74, 0.62);

const TRUNK: readonly Ring[] = [
  [0.845, 0.07, 0.06, 0.075],
  [0.87, 0.125, 0.085, 0.115],
  [0.93, 0.158, 0.104, 0.138],
  [1.0, 0.158, 0.106, 0.128],
  [1.06, 0.146, 0.104, 0.108],
  [1.14, 0.15, 0.112, 0.106],
  [1.24, 0.168, 0.126, 0.116],
  [1.34, 0.182, 0.122, 0.122],
  [1.405, 0.18, 0.102, 0.112],
  [1.442, 0.148, 0.08, 0.092],
  [1.47, 0.092, 0.064, 0.07],
  [1.49, 0.058, 0.056, 0.058],
];
const ARM: readonly Ring[] = [
  [1.462, 0.026, 0.03, 0.03, 0.188],
  [1.448, 0.046, 0.05, 0.05, 0.193],
  [1.41, 0.062, 0.066, 0.066, 0.199],
  [1.34, 0.06, 0.063, 0.063, 0.202],
  [1.25, 0.052, 0.055, 0.055, 0.2],
  [1.18, 0.048, 0.05, 0.05, 0.2],
  [1.13, 0.046, 0.046, 0.05, 0.2],
  [1.08, 0.047, 0.048, 0.048, 0.2],
  [1.0, 0.045, 0.047, 0.045, 0.2],
  [0.92, 0.037, 0.039, 0.037, 0.2],
  [0.865, 0.033, 0.034, 0.034, 0.2],
];
const LEG: readonly Ring[] = [
  [0.975, 0.05, 0.06, 0.06, 0.092],
  [0.94, 0.086, 0.092, 0.1, 0.094],
  [0.86, 0.089, 0.095, 0.1, 0.095],
  [0.74, 0.079, 0.086, 0.084, 0.095],
  [0.62, 0.067, 0.072, 0.066, 0.095],
  [0.55, 0.062, 0.066, 0.058, 0.095],
  [0.5, 0.061, 0.064, 0.056, 0.095],
  [0.44, 0.058, 0.056, 0.06, 0.095],
  [0.34, 0.055, 0.05, 0.064, 0.095],
  [0.22, 0.044, 0.042, 0.048, 0.095],
  [0.11, 0.038, 0.038, 0.04, 0.095],
];

const swell = (rings: readonly Ring[], by: (y: number) => number): Ring[] => rings.map(([y, x, f, k, cx, cz]) => [y, x * by(y), f * by(y), k * by(y), cx, cz] as Ring);

const rightOf = (p: V3): number => (p[0] > 0 ? 1 : 0);
const onTrunk: Weigh = (p) => [BONE.pelvis, BONE.torso, smoothstep(0.99, 1.13, p[1])];
const onArm: Weigh = (p) => [BONE.upperArm + rightOf(p), BONE.forearm + rightOf(p), 1 - smoothstep(1.06, 1.18, p[1])];
const onLeg: Weigh = (p) => [BONE.thigh + rightOf(p), BONE.shin + rightOf(p), 1 - smoothstep(0.44, 0.58, p[1])];
/** Skirts and aprons lie across the lap. */
export const onLap: Weigh = (p) => (p[1] > 0.85 ? [BONE.pelvis, BONE.thigh + rightOf(p), 1 - smoothstep(0.87, 0.99, p[1])] : [BONE.thigh, BONE.thigh + 1, smoothstep(-0.09, 0.09, p[0])]);

type Paint = Surf | ((y: number) => Surf);
const at = (p: Paint, y: number): Surf => (typeof p === 'function' ? p(y) : p);

/** Dresses one body in different clothes. Right-hand pieces are mirrored on to left-hand bones. */
export class RiderKit {
  private readonly parts: SkinPart[] = [];
  private readonly builders: { b: PartBuilder; bone: number | Weigh }[] = [];
  private readonly props: PropPlan[] = [];
  private tail: TailPlan | null = null;

  /** A builder whose faces follow a limb, or a rule. */
  on(bone: number | Weigh): PartBuilder {
    const b = new PartBuilder();
    this.builders.push({ b, bone });
    return b;
  }

  /** Something on both arms or legs: give the left limb's bone and model the right one. */
  pair(leftBone: number, fn: (b: PartBuilder) => void): void {
    const b = this.on((p) => [leftBone + rightOf(p), leftBone + rightOf(p), 0]);
    b.mirrored(() => fn(b));
  }

  trunk(paint: Paint, fit: (y: number) => number = () => 1): void {
    const b = this.on(onTrunk);
    stack(b, swell(TRUNK, fit), (i) => at(paint, (TRUNK[i]![0] + TRUNK[Math.min(TRUNK.length - 1, i + 1)]![0]) / 2), 16, 0.6);
  }

  /** Extra layer over the trunk between two heights: waistcoats, vests, bibs. `side` picks columns of 16 from the front, clockwise. */
  layer(from: number, to: number, puff: number, s: (y: number, side: number) => Surf | null): void {
    const b = this.on(onTrunk);
    const inside = TRUNK.filter(([y]) => y > from && y < to);
    const edge = (y: number): Ring => {
      const i = Math.max(1, TRUNK.findIndex((r) => r[0] >= y));
      const [p, q] = [TRUNK[i - 1]!, TRUNK[i]!];
      const t = (y - p[0]) / (q[0] - p[0]);
      return [y, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, p[3] + (q[3] - p[3]) * t];
    };
    const rings = [edge(from), ...inside, edge(to)].map(([y, x, f, k]): Ring => [y, x + puff, f + puff, k + puff]);
    stack(b, rings, (i, k) => s((rings[i]![0] + rings[Math.min(rings.length - 1, i + 1)]![0]) / 2, k), 16, 0.6);
  }

  arms(paint: Paint, fit: (y: number) => number = () => 1): void {
    const b = this.on(onArm);
    b.mirrored(() => stack(b, swell(ARM, fit), (i) => at(paint, (ARM[i]![0] + ARM[Math.min(ARM.length - 1, i + 1)]![0]) / 2), 10));
  }

  legs(paint: Paint, fit: (y: number) => number = () => 1): void {
    const b = this.on(onLeg);
    b.mirrored(() => stack(b, swell(LEG, fit), (i) => at(paint, (LEG[i]![0] + LEG[Math.min(LEG.length - 1, i + 1)]![0]) / 2), 10));
  }

  /** Fists closed round a bar, with thumbs of their own. */
  hands(s: Surf, cuff: Surf | null, back: Surf = s): void {
    const [cx, cy, cz] = FIST;
    this.pair(BONE.hand, (b) => {
      b.box([cx + 0.03, 0.812, cz], [0.036, 0.1, 0.09], back, { bevel: 0.012 });
      for (let i = 0; i < 4; i++) {
        const z = cz + (i - 1.5) * 0.0228;
        const r = 0.034;
        const curl = [28, -30, -85, -140, -190].map((d): V3 => [cx + Math.cos((d * Math.PI) / 180) * r, cy + Math.sin((d * Math.PI) / 180) * r, z]);
        b.tube(curl, i === 3 ? 0.0112 : 0.0128, s, 6);
      }
      turned(b, [0.2, 0.845, cz], [0.2, 0.885, cz], [[0, 0], [0, 0.036], [0.3, 0.041], [1, 0.043], [1, 0]], cuff ?? s, 10);
    });
    this.pair(BONE.thumb, (b) => {
      b.tube([THUMB.base, THUMB.knuckle, THUMB.tip], 0.0155, s, 7);
      egg(b, THUMB.tip, [0.0165, 0.0165, 0.0165], s, 7, 5);
    });
  }

  shoes(upper: Surf, sole: Surf, shaft: { to: number; fit: number; cuff?: Surf } | null, big = 1): void {
    this.pair(BONE.foot, (b) => {
      // The stack is laid down: up is ahead, ahead is down.
      b.within(place([0.095, 0.048, 0], -Math.PI / 2), () => {
        const k = big;
        stack(b, [[-0.088, 0.024 * k, 0.03, 0.03], [-0.07, 0.038 * k, 0.03, 0.05], [-0.02, 0.043 * k, 0.03, 0.074], [0.03, 0.045 * k, 0.03, 0.062], [0.1, 0.053 * k, 0.03, 0.036 * k], [0.16, 0.05 * k, 0.03, 0.024 * k], [0.195, 0.03 * k, 0.026, 0.008]], upper, 12, 1);
      });
      b.within(place([0.095, 0.012, 0], -Math.PI / 2), () => stack(b, [[-0.094, 0.03 * big, 0.012, 0.012], [-0.07, 0.044 * big, 0.012, 0.012], [0.03, 0.047 * big, 0.012, 0.012], [0.11, 0.058 * big, 0.012, 0.012], [0.17, 0.054 * big, 0.012, 0.012], [0.205, 0.03 * big, 0.012, 0.012]], sole, 10, 1));
    });
    if (!shaft) return;
    this.pair(BONE.shin, (b) => {
      const rings = LEG.filter(([y]) => y <= shaft.to).map(([y, x, f, k, cx]): Ring => [y, x * shaft.fit, f * shaft.fit, k * shaft.fit, cx]);
      stack(b, [...rings, [0.07, 0.042 * shaft.fit, 0.05, 0.05, 0.095]], upper, 12);
      const top = rings[0]!;
      if (shaft.cuff) stack(b, [[top[0] + 0.012, top[1] + 0.008, top[2] + 0.008, top[3] + 0.008, 0.095], [top[0] - 0.02, top[1] + 0.008, top[2] + 0.008, top[3] + 0.008, 0.095]], shaft.cuff, 12);
    });
  }

  neck(s: Surf, collar: Surf | null): void {
    const b = this.on((p) => [BONE.torso, BONE.head, smoothstep(1.46, 1.54, p[1])]);
    stack(b, [[1.45, 0.058, 0.055, 0.058], [1.49, 0.052, 0.052, 0.055], [1.56, 0.05, 0.05, 0.056, 0, 0]], s, 10);
    if (collar) turned(this.on(BONE.torso), [0, 1.455, 0.004], [0, 1.505, 0.008], [[0, 0.07], [1, 0.066], [1, 0.058], [0.2, 0.058]], collar, 12);
  }

  prop(plan: PropPlan): PartBuilder {
    if (this.props.length === PROP_LIMIT) throw new Error('Too many props');
    this.props.push(plan);
    return this.on(BONE.prop + this.props.length - 1);
  }

  streamer(plan: TailPlan): PartBuilder {
    if (plan.joints.length !== TAIL_LINKS + 1) throw new Error('A tail has one joint more than it has links');
    this.tail = plan;
    const lengths = plan.joints.map(([, y, z]) => [y, z] as const);
    return this.on((p) => {
      // Between the middles of two links, share them.
      let best = 0;
      let distance = Infinity;
      let along = 0;
      for (let i = 0; i < TAIL_LINKS; i++) {
        const [a, b] = [lengths[i]!, lengths[i + 1]!];
        const [dy, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.min(1, Math.max(0, ((p[1] - a[0]) * dy + (p[2] - a[1]) * dz) / (dy * dy + dz * dz)));
        const d = Math.hypot(p[1] - a[0] - dy * t, p[2] - a[1] - dz * t);
        if (d < distance - 1e-6) [best, distance, along] = [i, d, t];
      }
      const other = along > 0.5 ? Math.min(TAIL_LINKS - 1, best + 1) : best === 0 ? -1 : best - 1;
      if (other < 0) return [plan.limb, BONE.tail, 0.5 + along];
      return [BONE.tail + best, BONE.tail + other, Math.abs(along - 0.5)];
    });
  }

  finish(look: Cloth): RiderModel {
    return {
      skin: joinParts([...this.parts, ...this.builders.filter(({ b }) => !b.isEmpty).map(({ b, bone }) => ({ data: b.build(), bone }))]),
      props: this.props,
      tail: this.tail,
      cloth: look,
    };
  }
}

/** The right thumb, wrapped round a bar. The driver of the pose swings it up about its base. */
export const THUMB = {
  base: [0.196, 0.818, -0.046],
  knuckle: [0.176, 0.802, -0.052],
  tip: [0.15, 0.79, -0.05],
} as const satisfies Record<string, V3>;

// ------------------------------------------------------------------ heads

export const HEAD: V3 = [0, 1.605, -0.008];

export interface FaceLook {
  skin?: Surf;
  brow: Surf;
  /** Height the inner ends of the brows are raised (worried) or lowered (cross). */
  worry?: number;
  moustache?: { finish: Surf; droop: number; width: number };
  hasGlasses?: boolean;
  /** Mouth: how wide open. */
  gape?: number;
}

/** A face simple enough to read at a distance: eyes, brows, nose, and something on the lip. */
export function face(b: PartBuilder, f: FaceLook): void {
  const skin = f.skin ?? SKIN;
  const [, y, z] = HEAD;
  egg(b, HEAD, [0.092, 0.125, 0.106], skin, 14, 9, (bearing, up) => 1 + (up < -30 && Math.abs(((bearing + 180) % 360) - 180) < 60 ? 0.05 : 0));
  egg(b, [0, y - 0.012, z - 0.112], [0.021, 0.026, 0.026], skin, 8, 6);
  const gape = f.gape ?? 0.4;
  egg(b, [0, y - 0.066, z - 0.09], [0.03, 0.008 + 0.018 * gape, 0.012], surf(0x4a1512, 0.7), 8, 4);
  b.box([0, y - 0.06 + 0.012 * gape, z - 0.1], [0.036, 0.009, 0.006], surf(0xf4efe2, 0.5));
  b.mirrored(() => {
    egg(b, [0.036, y + 0.02, z - 0.088], [0.023, 0.026, 0.016], surf(0xf7f5ee, 0.35), 9, 6);
    egg(b, [0.034, y + 0.018, z - 0.102], [0.009, 0.011, 0.005], surf(0x14110f, 0.3), 7, 4);
    const w = f.worry ?? 0;
    b.box([0.038, y + 0.056, z - 0.097], [0.042, 0.011, 0.014], f.brow, { bevel: 0.003, rz: -w });
    if (f.moustache) {
      const { finish, droop, width } = f.moustache;
      turned(b, [0.002, y - 0.036, z - 0.112], [width, y - 0.036 - droop, z - 0.09], [[0, 0.009], [0.35, 0.014], [0.8, 0.008], [1, 0.002]], finish, 6);
    }
    if (f.hasGlasses) {
      const frame = surf(0x201d1c, 0.4);
      const [gx, gy, gz] = [0.038, y + 0.018, z - 0.12];
      const corners: V3[] = [[gx - 0.028, gy + 0.019, gz], [gx + 0.028, gy + 0.021, gz + 0.004], [gx + 0.026, gy - 0.019, gz + 0.004], [gx - 0.024, gy - 0.02, gz]];
      b.tube(corners, 0.0038, frame, 4, true);
      b.tube([[gx + 0.028, gy + 0.018, gz + 0.004], [0.094, gy + 0.018, z]], 0.0035, frame, 4);
      b.tube([[0, gy + 0.008, gz], [gx - 0.027, gy + 0.008, gz]], 0.0032, frame, 4);
    }
  });
}

/** Bearings with an opening from -`half` to `half`, for egg(). */
export const bearings = (half: number): number[] => {
  const front = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map((k) => k * half);
  const back = [half + (180 - half) * 0.25, half + (180 - half) * 0.5, half + (180 - half) * 0.75, 180];
  return [...back.map((a) => -a).reverse(), ...front, ...back];
};

export { S, place, egg, stack, turned };
