import * as THREE from 'three';
import { lattice } from '../../vehicles/noise.ts';

const SIZE = 512;

/** `lattice` at every point of a period. Looked up, because each map asks for it millions of times. */
function table(period: number, seed: number): Float64Array {
  const values = new Float64Array(period * period);
  for (let y = 0; y < period; y++) for (let x = 0; x < period; x++) values[y * period + x] = lattice(x, y, period, seed);
  return values;
}

const wrap = (i: number, period: number): number => ((i % period) + period) % period;

/** The vehicles' `tileNoise`, number for number. */
function noise(period: number, seed: number): (x: number, y: number) => number {
  const values = table(period, seed);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const [x0, x1] = [wrap(xi, period), wrap(xi + 1, period)];
    const [y0, y1] = [wrap(yi, period) * period, wrap(yi + 1, period) * period];
    const a = values[y0 + x0]!;
    const b = values[y0 + x1]!;
    const c = values[y1 + x0]!;
    const d = values[y1 + x1]!;
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** Layers of tiling noise at every texel, `period` cells across at the coarsest. */
function layers(period: number, octaves: number, seed: number): Float64Array {
  const sums = new Float64Array(SIZE * SIZE);
  const [first, next] = [new Uint16Array(SIZE), new Uint16Array(SIZE)];
  const ease = new Float64Array(SIZE);
  let share = 0.5;
  for (let o = 0; o < octaves; o++) {
    const p = period << o;
    const values = table(p, seed + o);
    // Rows and columns fall in the same places.
    for (let k = 0; k < SIZE; k++) {
      const at = (k / SIZE) * p;
      const cell = Math.floor(at);
      const f = at - cell;
      first[k] = cell;
      next[k] = (cell + 1) % p;
      ease[k] = f * f * (3 - 2 * f);
    }
    for (let y = 0; y < SIZE; y++) {
      const [y0, y1, v] = [first[y]! * p, next[y]! * p, ease[y]!];
      for (let x = 0; x < SIZE; x++) {
        const u = ease[x]!;
        const a = values[y0 + first[x]!]!;
        const b = values[y0 + next[x]!]!;
        const c = values[y1 + first[x]!]!;
        const d = values[y1 + next[x]!]!;
        sums[y * SIZE + x]! += share * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
      }
    }
    share *= 0.5;
  }
  const whole = 1 - 0.5 ** octaves;
  for (let k = 0; k < sums.length; k++) sums[k]! /= whole;
  return sums;
}

interface Cells {
  /** To the nearest of a set of scattered points. */
  distance: Float64Array;
  /** A number of that point's own. */
  id: Float64Array;
  /** How much farther the next one is: 0 on the border between two. */
  border: Float64Array;
}

function cells(count: number, seed: number): Cells {
  const [across, down, ids] = [table(count, seed), table(count, seed + 7), table(count, seed + 13)];
  const [distance, id, border] = [new Float64Array(SIZE * SIZE), new Float64Array(SIZE * SIZE), new Float64Array(SIZE * SIZE)];
  for (let py = 0; py < SIZE; py++) {
    const y = (py / SIZE) * count;
    const cy = Math.floor(y);
    for (let px = 0; px < SIZE; px++) {
      const x = (px / SIZE) * count;
      const cx = Math.floor(x);
      let nearest = 9;
      let second = 9;
      let whose = 0;
      for (let j = -1; j <= 1; j++) {
        const row = wrap(cy + j, count) * count;
        for (let i = -1; i <= 1; i++) {
          const at = row + wrap(cx + i, count);
          const dx = cx + i + across[at]! - x;
          const dy = cy + j + down[at]! - y;
          const d = dx * dx + dy * dy;
          if (d < nearest) {
            second = nearest;
            nearest = d;
            whose = at;
          } else if (d < second) second = d;
        }
      }
      const k = py * SIZE + px;
      distance[k] = Math.sqrt(nearest);
      id[k] = ids[whose]!;
      border[k] = Math.sqrt(second) - distance[k]!;
    }
  }
  return { distance, id, border };
}

/** What goes into texel `k`, 0 to 1 for each channel, written to `out`. */
type Texel = (out: number[], k: number, x: number, y: number) => void;

function paint(at: Texel, anisotropy: number): THREE.DataTexture {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  const c = [0, 0, 0, 0];
  for (let y = 0, k = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, k++) {
      at(c, k, x, y);
      for (let i = 0; i < 4; i++) pixels[k * 4 + i] = Math.min(255, Math.max(0, Math.round(c[i]! * 255)));
    }
  }
  const texture = new THREE.DataTexture(pixels, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** Height field to slope in R and G, height in B, and anything else in A. */
function relief(height: (k: number) => number, strength: number, extra: (k: number) => number, anisotropy: number): THREE.DataTexture {
  const field = new Float32Array(SIZE * SIZE);
  for (let k = 0; k < field.length; k++) field[k] = height(k);
  return paint((out, k, x, y) => {
    const [row, above, below] = [y * SIZE, ((y + 1) % SIZE) * SIZE, ((y + SIZE - 1) % SIZE) * SIZE];
    const dx = (field[row + ((x + 1) % SIZE)]! - field[row + ((x + SIZE - 1) % SIZE)]!) * strength;
    const dy = (field[above + x]! - field[below + x]!) * strength;
    const l = Math.sqrt(dx * dx + dy * dy + 1);
    out[0] = 0.5 - (dx / l) * 0.5;
    out[1] = 0.5 - (dy / l) * 0.5;
    out[2] = field[k]!;
    out[3] = extra(k);
  }, anisotropy);
}

export interface GrainMaps {
  /** R: soft blotches, G: fine grit, B: grass blades, A: broad drifts. */
  grain: THREE.DataTexture;
  /** Bedded rock: slope, height, and dark seams. */
  rock: THREE.DataTexture;
  /** Clumps of leaves or treetops: slope, height, and a value per clump. */
  leaf: THREE.DataTexture;
  dispose(): void;
}

export function createGrainMaps(anisotropy: number): GrainMaps {
  const [patches, coarse, fine] = [layers(4, 2, 71), noise(96, 72), noise(128, 73)];
  const [blotches, grit, drifts] = [layers(6, 5, 21), layers(64, 2, 35), layers(2, 4, 51)];
  const grain = paint((out, k, x, y) => {
    const [u, v] = [x / SIZE, y / SIZE];
    // Grass lies in short combed strokes, each patch its own way.
    const bend = (patches[k]! - 0.5) * 0.16;
    out[0] = blotches[k]!;
    out[1] = lattice(x, y, SIZE, 31) * 0.55 + grit[k]! * 0.45;
    out[2] = coarse((u + bend) * 96, v * 24) * 0.6 + fine((u - bend) * 128, v * 32) * 0.4;
    out[3] = drifts[k]!;
  }, anisotropy);

  // Beds of different hardness, each with its own depth, worn back at the joints.
  const beds: { top: number; depth: number }[] = [];
  for (let y = 0, i = 0; y < 1; i++) {
    y += 0.035 + 0.15 * lattice(i, 3, 64, 81) ** 1.5;
    beds.push({ top: Math.min(1, y), depth: lattice(i, 5, 64, 82) });
  }
  const [sag, joints, stones, rough] = [layers(3, 4, 83), cells(9, 85), cells(14, 87), layers(6, 6, 88)];
  // For each texel, the depth of its bed and how far it is to the bed's edge.
  const [depths, edges] = [new Float64Array(SIZE * SIZE), new Float64Array(SIZE * SIZE)];
  for (let k = 0; k < depths.length; k++) {
    const v = Math.floor(k / SIZE) / SIZE + (sag[k]! - 0.5) * 0.08;
    const w = v - Math.floor(v);
    let i = 0;
    while (beds[i]!.top <= w) i++;
    depths[k] = beds[i]!.depth;
    edges[k] = Math.min(w - (i > 0 ? beds[i - 1]!.top : 0), beds[i]!.top - w);
  }
  const rock = relief((k) => {
    const shoulder = Math.min(1, edges[k]! / 0.014);
    return Math.min(1, 0.06 + 0.26 * depths[k]! * shoulder + 0.1 * shoulder + 0.3 * (0.4 + (stones.id[k]! - 0.4) * Math.min(1, stones.border[k]! * 2.6)) + 0.38 * rough[k]!);
  }, 7, (k) => Math.min(1, edges[k]! / 0.0065) * (0.86 + 0.14 * Math.min(1, Math.max(0, joints.distance[k]! - 0.12) * 4)), anisotropy);

  const [big, small] = [cells(18, 91), cells(46, 93)];
  const leaf = relief((k) => Math.max(0, 1 - big.distance[k]! * 1.05) * 0.66 + Math.max(0, 1 - small.distance[k]!) * 0.34, 5, (k) => big.id[k]! * 0.6 + small.id[k]! * 0.4, anisotropy);
  return {
    grain,
    rock,
    leaf,
    dispose() {
      grain.dispose();
      rock.dispose();
      leaf.dispose();
    },
  };
}
