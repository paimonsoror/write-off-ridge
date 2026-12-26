export interface Rng {
  /** 0 <= x < 1 */
  next(): number;
  range(min: number, max: number): number;
  sign(): 1 | -1;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed: number): Rng {
  let a = (seed * 0x9e3779b1) >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    sign: () => (next() < 0.5 ? -1 : 1),
    chance: (probability) => next() < probability,
    pick: (items) => items[Math.floor(next() * items.length)],
  };
}

/** Stateless hash of two integers, 0..1. */
export function hash2(i: number, j: number, seed: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function smoothstep(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

export function clamp(x: number, min: number, max: number): number {
  return x < min ? min : x > max ? max : x;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth 1D value noise, -1..1. */
export function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  return lerp(hash2(i, 0, seed), hash2(i + 1, 0, seed), smoothstep(x - i)) * 2 - 1;
}

/** Smooth 2D value noise, -1..1. */
export function noise2(x: number, y: number, seed: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smoothstep(x - i);
  const near = lerp(hash2(i, j, seed), hash2(i + 1, j, seed), u);
  const far = lerp(hash2(i, j + 1, seed), hash2(i + 1, j + 1, seed), u);
  return lerp(near, far, smoothstep(y - j)) * 2 - 1;
}
