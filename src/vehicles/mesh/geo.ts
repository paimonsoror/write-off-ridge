/** Small build-time geometry helpers. Tuples keep the car definitions readable. */
export type V3 = readonly [number, number, number];
export type Curve = (t: number) => number;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** Exact at both ends, so neighbouring patches meet without hairline cracks. */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t;
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const mix = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: V3): number => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export const normalize = (a: V3): V3 => {
  const l = length(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Piecewise-linear curve through (t, value) keys, held flat past the ends. */
export function linear(...keys: readonly (readonly [number, number])[]): Curve {
  return (t) => {
    const first = keys[0]!;
    if (t <= first[0]) return first[1];
    for (let i = 1; i < keys.length; i++) {
      const b = keys[i]!;
      if (t <= b[0]) {
        const a = keys[i - 1]!;
        return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0] || 1));
      }
    }
    return keys[keys.length - 1]![1];
  };
}

/** Monotone cubic through (t, value) keys: smooth body lines that never overshoot their keys. */
export function curve(...keys: readonly (readonly [number, number])[]): Curve {
  const n = keys.length;
  if (n < 3) return linear(...keys);
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) slope.push((keys[i + 1]![1] - keys[i]![1]) / (keys[i + 1]![0] - keys[i]![0]));
  const m: number[] = [slope[0]!];
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1]!;
    const b = slope[i]!;
    m.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  }
  m.push(slope[n - 2]!);
  return (t) => {
    if (t <= keys[0]![0]) return keys[0]![1];
    if (t >= keys[n - 1]![0]) return keys[n - 1]![1];
    let i = 0;
    while (t > keys[i + 1]![0]) i++;
    const [t0, v0] = keys[i]!;
    const [t1, v1] = keys[i + 1]!;
    const h = t1 - t0;
    const u = (t - t0) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * v0 +
      (u3 - 2 * u2 + u) * h * m[i]! +
      (3 * u2 - 2 * u3) * v1 +
      (u3 - u2) * h * m[i + 1]!
    );
  };
}

export const flat = (v: number): Curve => () => v;

/** Evenly spaced values from a to b inclusive, no step longer than `step`. */
export function steps(a: number, b: number, step: number): number[] {
  const n = Math.max(1, Math.ceil(Math.abs(b - a) / step - 1e-6));
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push(lerp(a, b, i / n));
  return out;
}
