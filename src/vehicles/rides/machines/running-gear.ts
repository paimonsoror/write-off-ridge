import { add, lerp, normalize, scale, sub } from '../../mesh/geo.ts';
import type { V3 } from '../../mesh/geo.ts';
import { place } from '../../mesh/part-builder.ts';
import type { PartBuilder } from '../../mesh/part-builder.ts';
import { S, surf } from '../../mesh/surfaces.ts';
import type { Surf } from '../../mesh/surfaces.ts';
import { along, coil, turned } from '../shapes.ts';
import type { MachineKit } from './machine.ts';

/** Wheels, forks, chains and controls that the machines share. */

export interface WheelLook {
  radius: number;
  width: number;
  /** Rim radius as a share of the tyre's. */
  rim: number;
  kind: 'cast' | 'wire' | 'plain';
  spokes: number;
  rimFinish: Surf;
  hubFinish: Surf;
  /** Height of tread blocks, or 0 for a road tyre. */
  knobs?: number;
  /** Brake disc radius and which sides have one. */
  disc?: number;
  discSides?: readonly number[];
  /** Stripe on the tyre wall. */
  wall?: Surf;
  /** Squarer shoulders, for tyres that never lean. */
  square?: boolean;
  segments?: number;
}

/** Wheel on an axle along X. You can see through it, so both faces are finished. */
export function wheel(b: PartBuilder, hub: V3, w: WheelLook): void {
  const { radius: R, spokes, rimFinish, hubFinish } = w;
  const h = w.width / 2;
  const rim = R * w.rim;
  const wall = R - rim;
  const n = w.segments ?? 22;
  const knob = w.knobs ?? 0;
  const T = R - knob;
  b.within(place(hub, 0, Math.PI / 2, 0), () => {
    const shoulder = w.square ? 0.9 : 0.72;
    b.lathe(
      [
        [-h * 0.62, rim],
        [-h, rim + wall * 0.42],
        [-h * 0.98, T - wall * (w.square ? 0.14 : 0.34)],
        [-h * shoulder, T - wall * (w.square ? 0.02 : 0.12)],
        [0, T],
        [h * shoulder, T - wall * (w.square ? 0.02 : 0.12)],
        [h * 0.98, T - wall * (w.square ? 0.14 : 0.34)],
        [h, rim + wall * 0.42],
        [h * 0.62, rim],
      ],
      n,
      (r) => (r === 0 || r === 7 ? (w.wall ?? S.tyreWall) : r === 1 || r === 6 ? S.tyreWall : S.tyre),
    );
    b.lathe([[-h * 0.62, rim + 0.004], [-h * 0.7, rim - 0.006], [-h * 0.5, rim - 0.022]], n, rimFinish);
    b.lathe([[h * 0.5, rim - 0.022], [h * 0.7, rim - 0.006], [h * 0.62, rim + 0.004]], n, rimFinish);
    b.casts = false;
    b.lathe([[-h * 0.5, rim - 0.022], [h * 0.5, rim - 0.022]], n, rimFinish, true);
    if (knob > 0) {
      const count = 16;
      for (let i = 0; i < count; i++) {
        for (const side of [-1, 0, 1]) {
          const a = ((i + (side === 0 ? 0.5 : 0)) / count) * Math.PI * 2;
          const length = ((Math.PI * 2 * R) / count) * 0.5;
          const across = h * (side === 0 ? 0.62 : 0.5);
          const drop = side === 0 ? 0 : knob * 0.55 + (w.square ? 0 : wall * 0.08);
          b.within(place([Math.cos(a) * (R - drop - knob * 0.6), Math.sin(a) * (R - drop - knob * 0.6), side * h * 0.72], 0, 0, a), () => {
            const [x1, y1, z1] = [knob * 0.6, length / 2, across / 2];
            const top = (y: number, z: number): V3 => [x1, y * 0.86, z * 0.88];
            const foot = (y: number, z: number): V3 => [-knob * 0.7, y, z];
            const out = { out: [-0.06, 0, 0] as V3 };
            b.quad(top(-y1, -z1), top(y1, -z1), top(y1, z1), top(-y1, z1), S.tyre, out);
            for (const [ya, za, yb, zb] of [[-y1, -z1, y1, -z1], [y1, -z1, y1, z1], [y1, z1, -y1, z1], [-y1, z1, -y1, -z1]] as const)
              b.quad(foot(ya, za), foot(yb, zb), top(yb, zb), top(ya, za), S.tyre, out);
          });
        }
      }
    }
    b.casts = true;
    const hubR = Math.max(0.028, R * 0.13);
    b.lathe([[-h * 0.9, 0], [-h * 0.9, hubR * 0.55], [-h * 0.62, hubR], [h * 0.62, hubR], [h * 0.9, hubR * 0.55], [h * 0.9, 0]], 10, hubFinish);
    for (const side of w.discSides ?? []) {
      const r = w.disc ?? R * 0.5;
      const z = side * h * 0.8;
      b.lathe([[z - 0.003, r * 0.62], [z - 0.003, r], [z + 0.003, r], [z + 0.003, r * 0.62]], 18, S.disc);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.box([(Math.cos(a) * (r * 0.66 + hubR)) / 2, (Math.sin(a) * (r * 0.66 + hubR)) / 2, z], [r * 0.66 - hubR * 0.4, 0.014, 0.006], S.darkSteel, { rz: a });
      }
    }
    if (w.kind === 'plain') {
      for (const side of [-1, 1]) {
        const z = side * h;
        b.lathe(side < 0 ? [[z * 0.52, 0], [z * 0.52, rim * 0.55], [z * 0.3, rim * 0.8], [z * 0.5, rim - 0.02]] : [[z * 0.5, rim - 0.02], [z * 0.3, rim * 0.8], [z * 0.52, rim * 0.55], [z * 0.52, 0]], n, (r) => (r === (side < 0 ? 0 : 2) ? hubFinish : rimFinish));
        for (let i = 0; i < 6; i++) {
          const a = ((i + 0.5) / 6) * Math.PI * 2;
          b.box([Math.cos(a) * rim * 0.72, Math.sin(a) * rim * 0.72, z * 0.44], [rim * 0.2, rim * 0.12, 0.01], S.well, { rz: a });
        }
      }
      return;
    }
    for (let i = 0; i < spokes; i++) {
      if (w.kind === 'wire') {
        b.casts = false;
        const a = (i / spokes) * Math.PI * 2;
        const side = i % 2 ? 1 : -1;
        // Crossed spokes, leaving the hub at a slant.
        const from: V3 = [Math.cos(a - 0.5) * hubR * 0.9, Math.sin(a - 0.5) * hubR * 0.9, side * h * 0.55];
        const to: V3 = [Math.cos(a) * (rim - 0.018), Math.sin(a) * (rim - 0.018), side * h * 0.1];
        b.tube([from, to], 0.0032, S.steel, 3);
        b.casts = true;
        continue;
      }
      const a = ((i + 0.25) / spokes) * Math.PI * 2;
      for (const fork of [-1, 1]) {
        b.within(place([0, 0, 0], 0, 0, a), () => {
          const slice = (t: number): V3[] => {
            const r = lerp(hubR * 0.8, rim - 0.014, t);
            const y = fork * (0.006 + r * 0.17 * t);
            const [t2, hz] = [lerp(0.013, 0.009, t), lerp(h * 0.46, h * 0.3, t)];
            return [[r, y - t2, -hz], [r, y + t2, -hz], [r, y + t2, hz], [r, y - t2, hz]];
          };
          const [p, q] = [slice(0), slice(1)];
          const mid = scale(add(p[0]!, q[2]!), 0.5);
          for (let k = 0; k < 4; k++) b.quad(p[k]!, p[(k + 1) % 4]!, q[(k + 1) % 4]!, q[k]!, rimFinish, { out: mid });
        });
      }
    }
  });
}

export interface ForkLook {
  /** Where the steering axis meets the axle's height, and how far it leans back, radians. */
  axle: V3;
  rake: number;
  /** Half the gap between the legs. */
  half: number;
  /** Heights where the sliding part ends and the fixed part is clamped. */
  joint: number;
  top: number;
  upper: number;
  lower: number;
  upperFinish: Surf;
  lowerFinish: Surf;
  /** Offset of the axle ahead of the legs. */
  lead?: number;
}

/** Up along the steering axis. */
export const rakeAxis = (rake: number): V3 => [0, Math.cos(rake), Math.sin(rake)];

/** Point on the steering line at a height. */
export function onFork(f: ForkLook, y: number, x = 0): V3 {
  const [, ay, az] = rakeAxis(f.rake);
  return [x, y, f.axle[2] + (f.lead ?? 0) + ((y - f.axle[1]) * az) / ay];
}

/** Two telescopic legs with clamps. The lower half slides with the wheel. */
export function fork(kit: MachineKit, f: ForkLook): void {
  const steer = kit.on('steer');
  const slider = kit.on('slider');
  steer.mirrored(() => turned(steer, onFork(f, f.joint - 0.02, f.half), onFork(f, f.top, f.half), [[0, 0], [0, f.upper], [1, f.upper], [1, 0]], f.upperFinish, 8));
  slider.mirrored(() => {
    const foot = onFork(f, f.axle[1] - 0.03, f.half);
    turned(slider, foot, onFork(f, f.joint + 0.06, f.half), [[0, 0], [0, f.lower * 0.8], [0.12, f.lower * 1.15], [0.3, f.lower], [0.94, f.lower], [0.95, f.lower * 1.25], [1, f.lower * 1.25], [1, 0]], f.lowerFinish, 8);
    slider.box([f.half, f.axle[1], f.axle[2] + (f.lead ?? 0) * 0.4], [f.lower * 1.6, 0.055, 0.05 + Math.abs(f.lead ?? 0)], f.lowerFinish, { bevel: 0.008 });
  });
  turned(slider, [-f.half - 0.03, ...tail(f.axle)], [f.half + 0.03, ...tail(f.axle)], [[0, 0], [0, 0.017], [0.06, 0.017], [0.06, 0.009], [0.94, 0.009], [0.94, 0.017], [1, 0.017], [1, 0]], S.steel, 6);
  for (const y of [f.top - 0.03, f.joint + 0.42 * (f.top - f.joint)]) {
    const at = onFork(f, y);
    steer.box([0, at[1], at[2]], [f.half * 2 + f.upper * 3.2, 0.032, f.upper * 3.4], S.darkSteel, { bevel: 0.008, rx: f.rake });
  }
}

const tail = (p: V3): [number, number] => [p[1], p[2]];

/** Spring and damper between two holds. */
export function shock(kit: MachineKit, bone: string, from: { on: string; at: V3 }, to: { on: string; at: V3 }, radius: number, finish: Surf, turns = 6): void {
  const b = kit.link({ bone, from, to });
  along(b, from.at, to.at, (l) => coil(b, l, radius, turns, finish));
}

/** A plain rod or box-section arm between two holds. */
export function arm(kit: MachineKit, bone: string, from: { on: string; at: V3 }, to: { on: string; at: V3 }, radius: number, finish: Surf, sides = 6): void {
  const b = kit.link({ bone, from, to });
  turned(b, from.at, to.at, [[0, 0], [0, radius * 1.4], [0.06, radius], [0.94, radius], [1, radius * 1.4], [1, 0]], finish, sides);
}

const CHAIN = [surf(0x6f7478, 0.38, 0.9), surf(0x2a2c2f, 0.5, 0.7)] as const;
export const CHAIN_PITCH = 0.05;

/** Both runs of a chain from the engine sprocket to the wheel, each sliding along itself. */
export function chain(kit: MachineKit, x: number, front: V3, back: V3, r0: number, r1: number): void {
  const teeth = kit.on('chassis');
  turned(teeth, [x - 0.012, front[1], front[2]], [x + 0.012, front[1], front[2]], [[0, 0], [0, r0 + 0.01], [1, r0 + 0.01], [1, 0]], S.darkSteel, 10);
  for (const side of [1, -1]) {
    const from = { on: 'chassis', at: [x, front[1] + side * r0, front[2]] as V3 };
    const to = { on: 'swing', at: [x, back[1] + side * r1, back[2]] as V3 };
    const b = kit.link({ bone: `chain${side}`, from, to, pitch: CHAIN_PITCH * side });
    b.casts = false;
    along(b, from.at, to.at, (l) => {
      const count = Math.floor(l / CHAIN_PITCH);
      const start = (l - count * CHAIN_PITCH) / 2;
      for (let i = 0; i < count; i++)
        for (const k of [0, 1]) {
          const y = start + (i + 0.25 + k * 0.5) * CHAIN_PITCH;
          b.box([0, y, 0], [k ? 0.01 : 0.018, CHAIN_PITCH * 0.5, k ? 0.016 : 0.024], CHAIN[k]!);
        }
    });
  }
}

/** The sprocket, on the wheel it turns. */
export function sprocket(b: PartBuilder, x: number, hub: V3, r: number, finish: Surf): void {
  turned(b, [x - 0.005, hub[1], hub[2]], [x + 0.005, hub[1], hub[2]], [[0, r * 0.55], [0, r], [1, r], [1, r * 0.55]], finish, 16);
}

export interface BarLook {
  /** Middle of the right-hand grip, and the way along it, outward. */
  grip: V3;
  out: V3;
  length?: number;
  radius?: number;
  gripFinish?: Surf;
  /** Finger levers, and mirrors on stalks. */
  hasLever?: boolean;
  tube?: Surf;
}

/** A pair of grips with levers and switchgear, where hands expect them. */
export function controls(b: PartBuilder, g: BarLook): void {
  const { grip, length = 0.13, radius = 0.0175 } = g;
  const out = normalize(g.out);
  b.mirrored(() => {
    const at = (k: number): V3 => add(grip, scale(out, k));
    const half = length / 2;
    turned(b, at(-half), at(half), [[0, 0], [0, radius * 1.45], [0.07, radius * 1.45], [0.08, radius], [0.93, radius], [0.94, radius * 1.3], [1, radius * 1.2], [1, 0]], g.gripFinish ?? S.rubber, 8);
    const inner = at(-half - 0.028);
    turned(b, at(-half - 0.045), at(-half - 0.008), [[0, 0], [0, 0.024], [1, 0.024], [1, 0]], S.satin, 8);
    b.box(add(inner, [0, 0.022, 0.004]), [0.022, 0.012, 0.016], surf(0xc8352c, 0.5), { bevel: 0.003 });
    if (g.hasLever === false) return;
    const reach: V3 = [0, -0.012, -0.058];
    b.tube([add(at(-half - 0.03), [0, 0.004, -0.02]), add(at(-half - 0.012), reach), add(at(half * 0.3), add(reach, [0, -0.004, 0.006])), add(at(half + 0.004), add(reach, [0, -0.006, 0.014]))], 0.0062, S.steel, 5);
  });
}

export function mirrors(kit: MachineKit, on: string, foot: V3, head: V3, size: V3, finish: Surf, gone = 5): void {
  for (const side of [1, -1]) {
    const f: V3 = [foot[0] * side, foot[1], foot[2]];
    const h: V3 = [head[0] * side, head[1], head[2]];
    const b = kit.piece({ bone: side > 0 ? 'mirrorR' : 'mirrorL', on, zone: side > 0 ? 'right' : 'left', share: 0.8, loose: 2.2, gone, pivot: f, axis: [0, 0.3 * side, 1], sag: -0.5 * side });
    b.tube([f, [f[0] + (h[0] - f[0]) * 0.3, h[1] - 0.02, f[2] + (h[2] - f[2]) * 0.4], sub(h, [0, 0.01, 0.01])], 0.006, S.satin, 5);
    b.box(h, size, finish, { bevel: 0.012, ry: -0.12 * side });
    b.box([h[0] - 0.12 * size[2] * side, h[1], h[2] + size[2] * 0.5], [size[0] * 0.84, size[1] * 0.78, 0.004], S.chrome, { ry: -0.12 * side });
  }
}

export { lerp };
