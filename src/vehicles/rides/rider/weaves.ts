import * as THREE from 'three';
import { lattice } from '../../noise.ts';

/** What clothes, shoes and faces are made of. */
export const WEAVE = { none: 0, rib: 1, knit: 2, twill: 3, leather: 4, cord: 5, terry: 6, skin: 7, linen: 8, felt: 9, rubber: 10, fur: 11 } as const;
export type Weave = (typeof WEAVE)[keyof typeof WEAVE];

/** A finish says what it is made of in its light channel, above every lamp there is. */
export const WEAVE_BASE = 20;
export const weaveOf = (light: number): Weave => (light >= WEAVE_BASE ? ((light - WEAVE_BASE) as Weave) : WEAVE.none);

interface Fabric {
  /** Metres covered by one tile. */
  tile: number;
  /** Height 0..1 at a point of the tile. Has to meet itself at the edges. */
  height: Field;
  /** How steep that is, how dark the hollows are, and how much light catches in the fuzz at the edges. */
  bump: number;
  hollow: number;
  fuzz: number;
}

const { cos, abs, sqrt, max, min, floor, PI } = Math;
/** -0.5..0.5 across each of `n` stripes. */
const across = (t: number, n: number): number => t * n - floor(t * n) - 0.5;
const dome = (f: number): number => sqrt(max(0, 1 - 4 * f * f));
const wave = (t: number): number => 0.5 + 0.5 * cos(2 * PI * t);
type Field = (u: number, v: number) => number;
/** Noise in `octaves` layers, each twice as fine as the last. */
const grain = (period: number, octaves: number, seed: number): Field => {
  const layers = Array.from({ length: octaves }, (_, o) => {
    const p = period << o;
    return { p, amp: 0.5 ** (o + 1), values: Float32Array.from({ length: p * p }, (_, i) => lattice(i % p, floor(i / p), p, seed + o)) };
  });
  return (u, v) => {
    let sum = 0;
    for (const { p, amp, values } of layers) {
      const x = floor(u * p);
      const y = floor(v * p);
      const fx = u * p - x;
      const fy = v * p - y;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const [r0, r1, c1] = [(y % p) * p, ((y + 1) % p) * p, (x + 1) % p];
      const top = values[r0 + (x % p)]! * (1 - sx) + values[r0 + c1]! * sx;
      const low = values[r1 + (x % p)]! * (1 - sx) + values[r1 + c1]! * sx;
      sum += amp * (top + (low - top) * sy);
    }
    return sum;
  };
};
/** Distance to the nearest of `n` by `n` scattered points, in cells; or how much further the next one is. */
const cells = (n: number, seed: number, isGap: boolean): Field => {
  const spot = (k: number): Float32Array => Float32Array.from({ length: n * n }, (_, i) => 0.15 + 0.7 * lattice(i % n, floor(i / n), n, k));
  const [xs, ys] = [spot(seed), spot(seed + 1)];
  return (u, v) => {
    const cx = floor(u * n);
    const cy = floor(v * n);
    let near = 9;
    let next = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const k = ((cy + j + n) % n) * n + ((cx + i + n) % n);
        const dx = cx + i + xs[k]! - u * n;
        const dy = cy + j + ys[k]! - v * n;
        const d = sqrt(dx * dx + dy * dy);
        if (d < near) {
          next = near;
          near = d;
        } else if (d < next) next = d;
      }
    }
    return isGap ? next - near : near;
  };
};
const [weft, creases, pores, down, loops, wax, dust, nap, grit] = [grain(16, 2, 3), grain(4, 2, 31), cells(11, 21, true), grain(32, 1, 7), cells(11, 51, false), grain(5, 2, 61), grain(48, 1, 71), grain(12, 3, 81), grain(24, 2, 91)];

/** Tufts in `n` rows, each lying over the root of the next. */
const tufts = (n: number, seed: number): Field => {
  const start = Float32Array.from({ length: n }, (_, i) => lattice(i, 0, n, seed));
  return (u, v) => {
    const x = u * n + 0.7 * Math.sin(2 * PI * v);
    const t = v * 3 + start[((floor(x) % n) + n) % n]!;
    return dome(x - floor(x) - 0.5) * (1 - 0.75 * (t - floor(t)));
  };
};
const [under, over] = [tufts(11, 101), tufts(17, 103)];

const FABRICS: Record<Weave, Fabric> = {
  [WEAVE.none]: { tile: 1, height: () => 1, bump: 0, hollow: 0, fuzz: 0 },
  // Somebody's aunt made this: fat ribs, each a plait of slanting stitches.
  [WEAVE.rib]: { tile: 0.078, height: (u, v) => { const f = across(u, 4); return cos(PI * f) ** 0.8 * (0.7 + 0.3 * wave(v * 5 + abs(f) * 1.2)); }, bump: 6, hollow: 0.5, fuzz: 0.75 },
  [WEAVE.knit]: { tile: 0.042, height: (u, v) => { const f = abs(across(u, 6)); return max(0, cos((f - 0.25) * 2 * PI)) * (0.5 + 0.5 * wave(v * 6 + f * 1.7)); }, bump: 3, hollow: 0.25, fuzz: 0.35 },
  [WEAVE.twill]: { tile: 0.034, height: (u, v) => wave(u * 12 + v * 12) * 0.7 + weft(u, v) * 0.4, bump: 1.7, hollow: 0.28, fuzz: 0.15 },
  [WEAVE.leather]: { tile: 0.06, height: (u, v) => min(1, pores(u, v) * 2.6) * 0.75 + creases(u, v) * 0.35, bump: 1.5, hollow: 0.2, fuzz: 0 },
  [WEAVE.cord]: { tile: 0.05, height: (u, v) => dome(across(u, 6)) * 0.88 + down(u, v) * 0.24, bump: 4, hollow: 0.42, fuzz: 0.6 },
  [WEAVE.terry]: { tile: 0.05, height: (u, v) => max(0, 1 - loops(u, v) * 1.25), bump: 3.6, hollow: 0.35, fuzz: 0.7 },
  // Wax: nothing you could point at, but light knows it is there.
  [WEAVE.skin]: { tile: 0.15, height: (u, v) => wax(u, v) * 0.85 + dust(u, v) * 0.1, bump: 1.1, hollow: 0, fuzz: 0.35 },
  [WEAVE.linen]: { tile: 0.034, height: (u, v) => { const p = dome(across(u, 12)); const q = dome(across(v, 12)); return (floor(u * 12) + floor(v * 12)) % 2 ? p * (0.6 + 0.4 * q) : q * (0.6 + 0.4 * p); }, bump: 1.5, hollow: 0.14, fuzz: 0.12 },
  [WEAVE.felt]: { tile: 0.08, height: (u, v) => nap(u, v) * 1.1, bump: 2, hollow: 0.22, fuzz: 0.55 },
  [WEAVE.rubber]: { tile: 0.06, height: grit, bump: 0.7, hollow: 0.1, fuzz: 0.05 },
  [WEAVE.fur]: { tile: 0.13, height: (u, v) => max(under(u, v), 0.9 * over(u, v)), bump: 2.6, hollow: 0.3, fuzz: 1 },
};
const LAYERS = Object.values(FABRICS);
export const tileOf = (w: Weave): number => FABRICS[w].tile;

const PX = 128;
let pixels: Uint8Array<ArrayBuffer> | null = null;

/** One layer per fabric. Red and green lean the light, blue is the height. */
export function weaveTexture(): THREE.DataArrayTexture {
  if (!pixels) {
    pixels = new Uint8Array(PX * PX * 4 * LAYERS.length);
    const h = new Float32Array(PX * PX);
    LAYERS.forEach(({ height, bump }, k) => {
      for (let i = 0; i < h.length; i++) h[i] = height(((i % PX) + 0.5) / PX, (floor(i / PX) + 0.5) / PX);
      const at = (x: number, y: number): number => h[(y & (PX - 1)) * PX + (x & (PX - 1))]!;
      for (let i = 0; i < h.length; i++) {
        const x = i % PX;
        const y = floor(i / PX);
        const o = (k * PX * PX + i) * 4;
        const a = (at(x - 1, y) - at(x + 1, y)) * bump;
        const b = (at(x, y - 1) - at(x, y + 1)) * bump;
        const l = sqrt(a * a + b * b + 1);
        pixels![o] = 127.5 + (127.5 * a) / l;
        pixels![o + 1] = 127.5 + (127.5 * b) / l;
        pixels![o + 2] = 255 * min(1, max(0, h[i]!));
        pixels![o + 3] = 255;
      }
    });
  }
  const t = new THREE.DataArrayTexture(pixels, PX, PX, LAYERS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const list = (key: 'hollow' | 'fuzz'): string => `float[${LAYERS.length}](${LAYERS.map((f) => f[key].toFixed(2)).join(', ')})`;
export const WEAVE_GLSL = /* glsl */ `
const float HOLLOW[${LAYERS.length}] = ${list('hollow')};
const float FUZZ[${LAYERS.length}] = ${list('fuzz')};
`;
