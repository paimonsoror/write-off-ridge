import { clamp, lerp } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { place } from '../mesh/part-builder.ts';
import type { Surf } from '../mesh/surfaces.ts';
import type { CockpitKit, Reading } from './cockpit-kit.ts';
import { BONE } from './cockpit-materials.ts';
import type { RGB, Scale } from './gauge-sheet.ts';

export type Section = (x: number) => readonly (readonly [number, number])[];

export const ORANGE: RGB = [1, 0.26, 0.02];
export const RED: RGB = [1, 0.03, 0.02];
export const AMBER: RGB = [1, 0.42, 0.02];
export const GREEN: RGB = [0.1, 0.9, 0.2];
export const CYAN: RGB = [0.1, 0.75, 1];
export const WHITE: RGB = [0.95, 0.95, 0.9];

const sweep = { from: -128, to: 128 } as const;
export const speedo = (max: number, step: number, ticks: number): Scale => ({ max, step, ticks, caption: 'km/h', ...sweep });
export const tacho = (max: number, red: number): Scale => ({ max: max * 1000, step: 1000, ticks: 4, divide: 1000, redFrom: red * 1000, caption: 'x1000 rpm', ...sweep });
export const speedOn = (scale: Scale) => (s: Reading): number => s.speedKmh / scale.max;
/** rpm01 runs from idle to redline. */
export const rpmOn = (scale: Scale, idle: number) => (s: Reading): number => lerp(idle, scale.redFrom!, clamp(s.rpm01, 0, 1.05)) / scale.max;
export const small = (caption: string): Scale => ({ max: 4, step: 1, ticks: 2, caption, redFrom: 3.4, from: -60, to: 60 });

/** Point on the dash face at a height, a little proud of it, and the way the face leans there. */
export function faceAt(section: Section, x: number, y: number, proud = 0.007): { at: V3; tilt: number } {
  const p = section(x);
  // The face starts where the top pad turns down.
  for (let i = p.length - 2; i >= 0; i--) {
    const [a, b] = [p[i]!, p[i + 1]!];
    if (y <= a[1] + 1e-6 && y >= b[1]) {
      const t = (a[1] - y) / (a[1] - b[1] || 1);
      const tilt = Math.atan2(b[0] - a[0], a[1] - b[1]);
      return { at: [x, y + Math.sin(tilt) * proud, lerp(a[0], b[0], t) + Math.cos(tilt) * proud], tilt: -tilt };
    }
  }
  return { at: [x, y, p[p.length - 1]![0]], tilt: 0 };
}

/** Column of warning lamps. */
export function lamps(k: CockpitKit, at: (i: number) => V3, tilt: number, turn: number, size: number): void {
  (['handbrake', 'brakeHot', 'engine', 'oil', 'battery', 'hazard'] as const).forEach((icon, i) =>
    k.sheet.lamp(icon, at(i), tilt, turn, size, icon === 'hazard' ? GREEN : icon === 'engine' ? AMBER : RED),
  );
}

/** H-pattern lever travel: odd gears forward, even gears back. */
export const hGate = (columns: number) => (gear: number): readonly [number, number] => {
  if (gear === 0) return [0, 0];
  const g = gear < 0 ? columns * 2 : gear;
  const column = Math.ceil(g / 2) - (columns + 1) / 2;
  return [g % 2 ? -0.16 : 0.16, -column * 0.13];
};

/** Where a mirror sticks to the windscreen: `v` runs from the bottom edge to the top. */
export function onScreen(k: CockpitKit, v: number): V3 {
  const [a, b] = [k.frame.cowl[0]!, k.frame.header[0]!];
  return [0, lerp(a[1], b[1], v), lerp(a[2], b[2], v) + 0.01];
}

export const hang = (mirror: V3): V3 => [mirror[0], mirror[1] - 0.055, mirror[2] + 0.055];

/** Centre tunnel from the dash back between the seats. */
export function tunnel(k: CockpitKit, x: number, z0: number, z1: number, w: number, top: number, s: Surf, inlay: Surf = s): void {
  const { b } = k;
  k.part(BONE.fixed, () => {
    b.box([x, top - 0.15, (z0 + z1) / 2], [w, 0.3, z1 - z0], s, { bevel: 0.016 });
    if (inlay !== s) b.box([x, top + 0.001, (z0 + z1) / 2], [w * 0.72, 0.006, z1 - z0 - 0.05], inlay, { bevel: 0.002 });
  });
}

/** Flat metal spokes with holes in them. Angles are clockwise from the top of the wheel. */
export function drilledSpokes(k: CockpitKit, angles: readonly number[], r0: number, r1: number, w0: number, w1: number, holes: number, s: Surf, dish = -0.012): void {
  const { b } = k;
  for (const deg of angles) {
    b.within(place([0, 0, 0], 0, 0, (-deg * Math.PI) / 180), () => {
      const z = (r: number): number => lerp(dish, 0, clamp((r - r0) / (r1 - r0), 0, 1));
      const w = (r: number): number => lerp(w0, w1, (r - r0) / (r1 - r0)) / 2;
      // Outer strips stay solid; the middle is a ladder of rungs with daylight between.
      const n = holes * 2 + 1;
      for (let i = 0; i < n; i++) {
        const [a, c] = [lerp(r0, r1, i / n), lerp(r0, r1, (i + 1) / n)];
        for (const side of [-1, 1]) {
          const strip = (r: number, f: number): V3 => [side * w(r) * f, r, z(r)];
          b.quad(strip(a, 0.5), strip(a, 1), strip(c, 1), strip(c, 0.5), s, { dir: [0, 0, 1] });
          b.quad(strip(a, 1), [side * w(a), a, z(a) - 0.005], [side * w(c), c, z(c) - 0.005], strip(c, 1), s, { dir: [side, 0, 0] });
        }
        if (i % 2 === 0) b.quad([-w(a) * 0.5, a, z(a)], [w(a) * 0.5, a, z(a)], [w(c) * 0.5, c, z(c)], [-w(c) * 0.5, c, z(c)], s, { dir: [0, 0, 1] });
      }
    });
  }
}
