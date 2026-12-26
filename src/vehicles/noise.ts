/** Deterministic hash noise that repeats every `period` cells, so cars always wear the same way. */
export function lattice(x: number, y: number, period: number, seed: number): number {
  const xi = ((x % period) + period) % period;
  const yi = ((y % period) + period) % period;
  const s = Math.sin(xi * 127.1 + yi * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smoothly interpolated `lattice`. */
export function tileNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = lattice(xi, yi, period, seed);
  const b = lattice(xi + 1, yi, period, seed);
  const c = lattice(xi, yi + 1, period, seed);
  const d = lattice(xi + 1, yi + 1, period, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
