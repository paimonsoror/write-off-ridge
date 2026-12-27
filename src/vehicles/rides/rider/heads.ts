import { lerp } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import { place } from '../../mesh/part-builder.ts';
import { LIGHT, surf } from '../../mesh/surfaces.ts';
import type { Surf } from '../../mesh/surfaces.ts';
import type { Ring } from '../shapes.ts';
import type { RiderKit } from './rider-kit.ts';
import { egg, rope, rounded, stack, turned } from './sewing.ts';
import type { Tailor } from './sewing.ts';
import { BONE } from './skeleton.ts';

const RAD = Math.PI / 180;
/** Turn of a closed lid, radians. Lids are modelled shut, so that hatching lies across them like creases. */
export const SHUT = -1.03;
/** Eyes stay white in the shade, and after a fire. */
const WHITE = surf(0xfffdf5, 0.1, 0, 0.9, LIGHT.auxR);
const PUPIL = surf(0x0d0c10, 0.1, 0, 0.9);
const GLINT = surf(0xffffff, 0.3, 0, 0, LIGHT.auxR);
const MOUTH = surf(0x1f1218, 0.7);

/** A head is a stack of rings, and everything on a face is placed on its surface. */
export class HeadShape {
  readonly rings: readonly Ring[];
  private readonly square: number;

  constructor(rings: readonly Ring[], square = 0) {
    this.rings = rounded(rings, 1);
    this.square = square;
  }

  build(b: Tailor, s: Surf | ((row: number, column: number) => Surf), sides = 22): void {
    stack(b, this.rings, s, sides, this.square);
  }

  /** Point at a bearing in degrees, 0 = straight ahead, clockwise from above. */
  at(bearing: number, y: number, lift = 0): V3 {
    const { rings } = this;
    const i = Math.max(1, rings.findIndex((r, k) => k === rings.length - 1 || (r[0] - y) * (rings[0]![0] - y) <= 0));
    const [p, q] = [rings[i - 1]!, rings[i]!];
    const t = Math.min(1, Math.max(0, (y - p[0]) / (q[0] - p[0])));
    const mix = (k: 1 | 2 | 3 | 4 | 5): number => lerp(p[k] ?? 0, q[k] ?? 0, t);
    const [c, d] = [Math.sin(bearing * RAD), Math.cos(bearing * RAD)];
    const k = 1 + this.square * (Math.abs(c * d) * 2) ** 2 * 0.35;
    return [mix(4) + c * (mix(1) * k + lift), y, mix(5) - d * (mix(d > 0 ? 2 : 3) * k + lift)];
  }

  /** Point on the face, `x` to the right of its middle. */
  front(x: number, y: number, lift = 0): V3 {
    let [lo, hi] = [-58, 58];
    const middle = this.at(0, y)[0];
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (this.at(mid, y)[0] - middle < x) lo = mid;
      else hi = mid;
    }
    return this.at((lo + hi) / 2, y, lift);
  }
}

export interface EyeLook {
  /** Out from the middle of the face, and up. */
  x: number;
  y: number;
  r: number;
  /** How far the ball's middle stands out of the head, in radii. */
  out?: number;
  /** Turned outward and upward, radians. */
  yaw?: number;
  pitch?: number;
  /** Where the edge of the upper lid rests: radians above the middle of the eye. */
  open: number;
  /** Lids that slope: positive is cross, negative is worried. */
  slant?: number;
  /** Size of the pupil, radians across half of it. */
  pupil?: number;
  rim: Surf;
  lid: Surf;
  /** Bushy, and fixed to the lid, so that it goes down with every blink. */
  brow?: Surf;
}

/** What it takes to move an eye. */
export interface EyePlan {
  center: V3;
  yaw: number;
  pitch: number;
  /** From the middle of the ball to the face of the pupil. */
  front: number;
  open: number;
  slant: number;
}

/** Ball, rim, pupil and lid. The last two have bones of their own. */
export function eye(k: RiderKit, side: 0 | 1, head: HeadShape, look: EyeLook): EyePlan {
  const { r, out = 0.3, pitch = 0, slant = 0, pupil = 0.44 } = look;
  const dir = side ? 1 : -1;
  const yaw = (look.yaw ?? 0) * dir;
  const [sx, sy, sz] = head.front(look.x * dir, look.y);
  const center: V3 = [sx + Math.sin(yaw) * r * out, sy + Math.sin(pitch) * r * out, sz - Math.cos(yaw) * Math.cos(pitch) * r * out];
  const frame = place(center, pitch, -yaw);

  const socket = k.on(BONE.head);
  socket.within(frame, () => {
    egg(socket, [0, 0, 0], [r, r, r], WHITE, [-108, -84, -60, -36, -12, 12, 36, 60, 84, 108], [90, 70, 50, 30, 10, -10, -30, -50, -70]);
    turned(socket, [0, 0, r * 0.75], [0, 0, -r * 0.24], [[0, r * 1.08], [0.55, r * 1.215], [0.8, r * 1.225], [0.98, r * 1.165], [1.03, r * 1.075], [0.95, r * 0.98]], look.rim, 24);
  });

  const front = r * 1.045;
  const p = k.on(BONE.pupil + side);
  p.casts = false;
  p.within(frame, () => {
    const spot = (a: number, turn: number, lift = 1): V3 => [Math.sin(a) * Math.cos(turn) * front * lift, Math.sin(a) * Math.sin(turn) * front * lift, -Math.cos(a) * front * lift];
    const ring = (a: number, n: number): V3[] => Array.from({ length: n + 1 }, (_, i) => spot(a, ((i % n) / n) * Math.PI * 2));
    p.grid([ring(0, 18), ring(pupil * 0.55, 18), ring(pupil, 18)], PUPIL, { dir: [0, 0, -1] });
    const glint = Array.from({ length: 10 }, (_, i): V3 => {
      const [x, y] = [Math.cos((i / 10) * Math.PI * 2) * 0.27 - 0.34, Math.sin((i / 10) * Math.PI * 2) * 0.27 + 0.38];
      return spot(Math.hypot(x, y) * pupil, Math.atan2(y, x), 1.02);
    });
    p.fan(glint, GLINT, { dir: [0, 0, -1] });
  });

  const lid = k.on(BONE.lid + side);
  // A cap of a little more than half a ball, tipped back, so that nothing shows behind it when it shuts.
  if (look.brow) lid.within(frame, () => lid.within(place([0, 0, 0], SHUT), () => egg(lid, [-0.1 * r * dir, r * 0.86, -r * 0.86], [r * 1.12, r * 0.3, r * 0.34], look.brow!, 7, 5)));
  lid.within(frame, () => lid.within(place([0, 0, 0], 18 * RAD + SHUT), () => {
    const shell = r * 1.135;
    const edge = (k0: number): V3[] => Array.from({ length: 17 }, (_, i): V3 => {
      const a = ((i % 16) / 16) * Math.PI * 2;
      return [Math.sin(a) * Math.cos(18 * RAD) * k0, -Math.sin(18 * RAD) * k0, -Math.cos(a) * Math.cos(18 * RAD) * k0];
    });
    egg(lid, [0, 0, 0], [shell, shell, shell], look.lid, 16, [90, 70, 48, 26, 4, -18], (_, up) => (up < -5 ? 1.05 : 1));
    lid.grid([edge(shell * 1.05), edge(r * 0.99)], look.lid, { dir: [0, -1, 0] });
  }));
  return { center, yaw, pitch, front, open: look.open, slant: slant * dir };
}

/** Nothing that happens to these people ever reaches their mouths. */
export function mouth(b: Tailor, head: HeadShape, y: number, half: number, opt: { r?: number; tilt?: number; wave?: number; x?: number } = {}): void {
  const { r = 0.0078, tilt = 0, wave = 0, x: middle = 0 } = opt;
  const steps = wave ? 10 : 8;
  const path = Array.from({ length: steps + 1 }, (_, i): V3 => {
    const t = (i / steps) * 2 - 1;
    return head.front(middle + t * half, y + t * tilt + Math.sin(t * 9.4) * wave, r * 0.35);
  });
  // Lips that meet at the corners.
  rope(b, path, (t) => r * (0.35 + 0.65 * Math.min(1, Math.min(t, 1 - t) * 9)), MOUTH, 8, 1);
}
