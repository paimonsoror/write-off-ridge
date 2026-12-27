/**
 * What the wind has found in people's gardens. Metres from halfway up; plain numbers, because the
 * physics tests load this without three.
 */

/** Stands on its edge like a wheel, turning about X. */
export const TRAMPOLINE = { radius: 1.75, tube: 0.07, bed: 1.52, leg: 0.75, massKg: 38 } as const;
/** Taken. */
export const TOILET = { halfWidth: 0.58, halfHeight: 1.18, halfLength: 0.6, massKg: 62 } as const;

/** Corners of a hull in rings: what a trampoline on its edge rolls on. */
export function trampolinePoints(sides = 16): number[] {
  const { radius, tube } = TRAMPOLINE;
  const points: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    for (const x of [-tube - 0.05, tube + 0.05]) points.push(x, Math.sin(a) * radius, Math.cos(a) * radius);
  }
  return points;
}
