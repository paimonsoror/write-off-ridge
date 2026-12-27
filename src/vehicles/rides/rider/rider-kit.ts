import { lerp, smoothstep } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import { place } from '../../mesh/part-builder.ts';
import { surf } from '../../mesh/surfaces.ts';
import type { Surf } from '../../mesh/surfaces.ts';
import type { P2, Ring } from '../shapes.ts';
import { joinParts } from '../skin.ts';
import type { SkinData, Weigh } from '../skin.ts';
import type { Cloth } from './cloth.ts';
import type { EyePlan } from './heads.ts';
import { egg, stack, Tailor, turned } from './sewing.ts';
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
  eyes: readonly [left: EyePlan, right: EyePlan];
  cloth: Cloth;
}

/** Lacquer, bone, brass: things with no thread or grain to them. */
export const plain = (color: number, rough = 0.85): Surf => surf(color, rough);

/** A barrel in a jumper: a turned-up hem, straight sides, and shoulders that give up at once. */
const TRUNK: readonly Ring[] = [
  [0.85, 0.1, 0.08, 0.09],
  [0.866, 0.168, 0.118, 0.134],
  [0.9, 0.186, 0.134, 0.15],
  [0.945, 0.186, 0.134, 0.15],
  [0.958, 0.174, 0.124, 0.138],
  [1.02, 0.186, 0.138, 0.144],
  [1.12, 0.196, 0.15, 0.148],
  [1.22, 0.2, 0.154, 0.148],
  [1.32, 0.196, 0.146, 0.144],
  [1.39, 0.18, 0.126, 0.13],
  [1.44, 0.146, 0.102, 0.11],
  [1.47, 0.09, 0.07, 0.075],
];
/** The ring round the trunk at a height: half width, and how far it goes ahead and behind. */
export const trunkAt = (y: number): Ring => {
  const i = Math.max(1, TRUNK.findIndex((r) => r[0] >= y));
  const [p, q] = [TRUNK[i - 1]!, TRUNK[i]!];
  const mix = (k: 1 | 2 | 3): number => lerp(p[k], q[k], (y - p[0]) / (q[0] - p[0]));
  return [y, mix(1), mix(2), mix(3)];
};
/** How far the front of the chest is from its middle. */
export const chest = (y: number): number => trunkAt(y)[2];
/** Heights of the rings round an arm or leg, close together where it bends. */
const ARM = [1.468, 1.452, 1.41, 1.33, 1.25, 1.2, 1.155, 1.12, 1.085, 1.04, 0.98, 0.9, 0.865] as const;
const LEG = [0.985, 0.96, 0.9, 0.78, 0.66, 0.595, 0.55, 0.51, 0.47, 0.425, 0.34, 0.22, 0.1] as const;

const rightOf = (p: V3): number => (p[0] > 0 ? 1 : 0);
const onTrunk: Weigh = (p) => [BONE.pelvis, BONE.torso, smoothstep(0.96, 1.16, p[1])];
/** Arms and legs are hose. They have no corners. */
const onArm: Weigh = (p) => [BONE.upperArm + rightOf(p), BONE.forearm + rightOf(p), 1 - smoothstep(0.98, 1.26, p[1])];
const onLeg: Weigh = (p) => [BONE.thigh + rightOf(p), BONE.shin + rightOf(p), 1 - smoothstep(0.36, 0.66, p[1])];
/** Skirts and aprons lie across the lap. */
export const onLap: Weigh = (p) => (p[1] > 0.85 ? [BONE.pelvis, BONE.thigh + rightOf(p), 1 - smoothstep(0.87, 0.99, p[1])] : [BONE.thigh, BONE.thigh + 1, smoothstep(-0.09, 0.09, p[0])]);

type Paint = Surf | ((y: number) => Surf);
type Girth = number | ((y: number) => number);
const at = <T>(p: T | ((y: number) => T), y: number): T => (typeof p === 'function' ? (p as (y: number) => T)(y) : p);

/** Hose with a round top end, hanging from (x, z). */
const hose = (heights: readonly number[], r: Girth, x: number, z: number): Ring[] => heights.map((y, i): Ring => {
  const k = at(r, y) * (i === 0 ? 0.45 : i === 1 ? 0.84 : 1);
  return [y, k, k, k, x, z];
});

export interface ShoeLook {
  upper: Surf;
  sole: Surf;
  toe?: Surf;
  /** Boots go up to here; shoes do not. */
  shaft?: { to: number; fit: number; cuff?: Surf };
  /** Width. */
  big?: number;
}

/** Dresses one body in different clothes. Right-hand pieces are mirrored on to left-hand bones. */
export class RiderKit {
  private readonly builders: { b: Tailor; bone: number | Weigh }[] = [];
  private readonly props: PropPlan[] = [];
  private tail: TailPlan | null = null;

  /** A builder whose faces follow a limb, or a rule. */
  on(bone: number | Weigh): Tailor {
    const b = new Tailor();
    this.builders.push({ b, bone });
    return b;
  }

  /** Something on both arms or legs: give the left limb's bone and model the right one. */
  pair(leftBone: number, fn: (b: Tailor) => void): void {
    const b = this.on((p) => [leftBone + rightOf(p), leftBone + rightOf(p), 0]);
    b.mirrored(() => fn(b));
  }

  trunk(paint: Paint, fit: (y: number) => number = () => 1): void {
    const rings = TRUNK.map(([y, x, f, k]): Ring => [y, x * fit(y), f * fit(y), k * fit(y)]);
    stack(this.on(onTrunk), rings, (i) => at(paint, (TRUNK[i]![0] + TRUNK[Math.min(TRUNK.length - 1, i + 1)]![0]) / 2), 16, 0.5);
  }

  /** Extra layer over the trunk between two heights: waistcoats, vests, bibs. `side` picks columns of 16 from the front, clockwise. */
  layer(from: number, to: number, puff: number, s: (y: number, side: number) => Surf | null): void {
    const rings = [trunkAt(from), ...TRUNK.filter(([y]) => y > from && y < to), trunkAt(to)].map(([y, x, f, k]): Ring => [y, x + puff, f + puff, k + puff]);
    stack(this.on(onTrunk), rings, (i, k) => s((rings[i]![0] + rings[Math.min(rings.length - 1, i + 1)]![0]) / 2, k), 16, 0.5);
  }

  arms(paint: Paint, girth: Girth): void {
    const b = this.on(onArm);
    b.mirrored(() => stack(b, hose(ARM, girth, 0.199, 0.004), (i) => at(paint, (ARM[i]! + ARM[Math.min(ARM.length - 1, i + 1)]!) / 2), 10));
  }

  legs(paint: Paint, girth: Girth): void {
    const b = this.on(onLeg);
    b.mirrored(() => stack(b, hose(LEG, girth, 0.095, 0), (i) => at(paint, (LEG[i]! + LEG[Math.min(LEG.length - 1, i + 1)]!) / 2), 9));
  }

  /** A band round a sleeve or trouser leg. */
  band(bone: number, x: number, from: number, to: number, r: number, s: Surf): void {
    this.pair(bone, (b) => turned(b, [x, from, 0.004], [x, to, 0.004], [[0, r - 0.014], [0.08, r], [0.92, r], [1, r - 0.014]], s, 12));
  }

  /** Three fat fingers closed round a bar, and a thumb with a mind of its own. */
  hands(s: Surf, cuff: Surf | null): void {
    const [cx, cy, cz] = FIST;
    this.pair(BONE.hand, (b) => {
      egg(b, [cx + 0.03, 0.806, cz], [0.031, 0.058, 0.054], s, 9, 6);
      for (let i = 0; i < 3; i++) {
        const z = cz + (i - 1) * 0.033;
        const curl = [24, -40, -98, -152, -196].map((d): V3 => [cx + Math.cos((d * Math.PI) / 180) * 0.037, cy + Math.sin((d * Math.PI) / 180) * 0.037, z]);
        b.tube(curl, 0.0178, s, 8);
      }
      turned(b, [0.2, 0.842, cz], [0.2, 0.888, cz], [[0, 0], [0, 0.046], [0.25, 0.054], [0.8, 0.054], [1, 0.044], [1, 0]], cuff ?? s, 10);
    });
    this.pair(BONE.thumb, (b) => {
      b.tube([THUMB.base, THUMB.knuckle, THUMB.tip], 0.0185, s, 8);
      egg(b, THUMB.tip, [0.0215, 0.0215, 0.0215], s, 8, 5);
    });
  }

  /** Too large, and proud of it. */
  shoes({ upper, sole, toe = upper, shaft, big = 1 }: ShoeLook): void {
    this.pair(BONE.foot, (b) => {
      // The stack is laid down: up is ahead, ahead is down.
      b.within(place([0.095, 0.05, 0], -Math.PI / 2), () => {
        const k = big;
        stack(b, [[-0.098, 0.03 * k, 0.03, 0.03], [-0.082, 0.047 * k, 0.03, 0.058], [-0.02, 0.054 * k, 0.03, 0.082], [0.075, 0.063 * k, 0.03, 0.056], [0.14, 0.066 * k, 0.03, 0.05], [0.185, 0.056 * k, 0.03, 0.038], [0.21, 0.03 * k, 0.026, 0.014]], (i) => (i > 2 ? toe : upper), 12, 0.7);
      });
      b.within(place([0.095, 0.014, 0], -Math.PI / 2), () => stack(b, [[-0.106, 0.036 * big, 0.014, 0.014], [-0.085, 0.053 * big, 0.014, 0.014], [0.12, 0.071 * big, 0.014, 0.014], [0.185, 0.062 * big, 0.014, 0.014], [0.218, 0.034 * big, 0.014, 0.014]], sole, 10, 1));
    });
    if (!shaft) return;
    this.pair(BONE.shin, (b) => {
      const r = 0.052 * shaft.fit;
      stack(b, [[shaft.to, r, r, r, 0.095], [0.2, r * 0.96, r, r * 1.05, 0.095], [0.12, r * 0.9, r, r, 0.095], [0.07, r * 0.85, r, r, 0.095]], upper, 10);
      if (shaft.cuff) turned(b, [0.095, shaft.to - 0.028, 0], [0.095, shaft.to + 0.012, 0], [[0, r], [0.1, r + 0.011], [0.9, r + 0.011], [1, r - 0.01]], shaft.cuff, 10);
    });
  }

  /** The roll of wool, leather or lace a head stands in. There are no necks. */
  collar(s: Surf, r: number, from = 1.435, to = 1.515, fat = 0.024): void {
    const profile: P2[] = [[0, r], [0.14, r + fat * 0.8], [0.5, r + fat], [0.86, r + fat * 0.8], [1, r], [0.9, r - fat]];
    turned(this.on(BONE.collar), [0, from, 0.004], [0, to, 0.006], profile, s, 20);
  }

  prop(plan: PropPlan): Tailor {
    if (this.props.length === PROP_LIMIT) throw new Error('Too many props');
    this.props.push(plan);
    return this.on(BONE.prop + this.props.length - 1);
  }

  /** Headgear, which leaves when its owner does. */
  hat(center: V3, half: V3): Tailor {
    return this.prop({ limb: BONE.head, center, half, isPaper: false, isHidden: false });
  }

  streamer(plan: TailPlan): Tailor {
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

  finish(eyes: RiderModel['eyes'], look: Cloth): RiderModel {
    return {
      skin: joinParts(this.builders.filter(({ b }) => !b.isEmpty).map(({ b, bone }) => ({ data: b.build(), bone }))),
      props: this.props,
      tail: this.tail,
      eyes,
      cloth: look,
    };
  }
}

/** The right thumb, wrapped round a bar. The driver of the pose swings it up about its base. */
export const THUMB = {
  base: [0.196, 0.818, -0.052],
  knuckle: [0.174, 0.8, -0.06],
  tip: [0.146, 0.788, -0.056],
} as const satisfies Record<string, V3>;
