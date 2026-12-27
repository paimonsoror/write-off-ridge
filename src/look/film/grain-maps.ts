import * as THREE from 'three';
import { lattice, tileNoise } from '../../vehicles/noise.ts';

const SIZE = 512;

/** Layers of tiling noise, `period` cells across at the coarsest. */
function layers(u: number, v: number, period: number, octaves: number, seed: number): number {
  let sum = 0;
  let share = 0.5;
  for (let o = 0; o < octaves; o++) {
    const p = period << o;
    sum += share * tileNoise(u * p, v * p, p, seed + o);
    share *= 0.5;
  }
  return sum / (1 - 0.5 ** octaves);
}

/** Distance to the nearest of a set of scattered points, which point it is, and how much farther the next one is: 0 on the border between two. */
function cells(u: number, v: number, count: number, seed: number): { distance: number; id: number; border: number } {
  const [x, y] = [u * count, v * count];
  const [cx, cy] = [Math.floor(x), Math.floor(y)];
  let distance = 9;
  let second = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const dx = cx + i + lattice(cx + i, cy + j, count, seed) - x;
      const dy = cy + j + lattice(cx + i, cy + j, count, seed + 7) - y;
      const d = dx * dx + dy * dy;
      if (d < distance) {
        second = distance;
        distance = d;
        id = lattice(cx + i, cy + j, count, seed + 13);
      } else if (d < second) second = d;
    }
  }
  distance = Math.sqrt(distance);
  return { distance, id, border: Math.sqrt(second) - distance };
}

type Texel = readonly [number, number, number, number];

function paint(at: (u: number, v: number) => Texel, anisotropy: number): THREE.DataTexture {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = at(x / SIZE, y / SIZE);
      for (let k = 0; k < 4; k++) pixels[(y * SIZE + x) * 4 + k] = Math.min(255, Math.max(0, Math.round(c[k]! * 255)));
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
function relief(height: (u: number, v: number) => number, strength: number, extra: (u: number, v: number) => number, anisotropy: number): THREE.DataTexture {
  const field = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) field[y * SIZE + x] = height(x / SIZE, y / SIZE);
  const read = (x: number, y: number): number => field[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  return paint((u, v) => {
    const [x, y] = [Math.round(u * SIZE), Math.round(v * SIZE)];
    const dx = (read(x + 1, y) - read(x - 1, y)) * strength;
    const dy = (read(x, y + 1) - read(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    return [0.5 - (dx / l) * 0.5, 0.5 - (dy / l) * 0.5, read(x, y), extra(u, v)];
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
  const blade = (u: number, v: number): number => {
    // Grass lies in short combed strokes, each patch its own way.
    const bend = (layers(u, v, 4, 2, 71) - 0.5) * 0.16;
    return tileNoise((u + bend) * 96, v * 24, 96, 72) * 0.6 + tileNoise((u - bend) * 128, v * 32, 128, 73) * 0.4;
  };
  const grain = paint((u, v) => [layers(u, v, 6, 5, 21), lattice(Math.round(u * SIZE), Math.round(v * SIZE), SIZE, 31) * 0.55 + layers(u, v, 64, 2, 35) * 0.45, blade(u, v), layers(u, v, 2, 4, 51)], anisotropy);

  // Beds of different hardness, each with its own depth, worn back at the joints.
  const beds: { top: number; depth: number }[] = [];
  for (let y = 0, i = 0; y < 1; i++) {
    y += 0.035 + 0.15 * lattice(i, 3, 64, 81) ** 1.5;
    beds.push({ top: Math.min(1, y), depth: lattice(i, 5, 64, 82) });
  }
  const bedAt = (v: number): { depth: number; edge: number } => {
    const w = v - Math.floor(v);
    const i = beds.findIndex((b) => b.top > w);
    const bed = beds[Math.max(0, i)]!;
    const from = i > 0 ? beds[i - 1]!.top : 0;
    return { depth: bed.depth, edge: Math.min(w - from, bed.top - w) };
  };
  const seam = (u: number, v: number): number => {
    const { edge } = bedAt(v + (layers(u, v, 3, 4, 83) - 0.5) * 0.08);
    const joint = cells(u, v * 1, 9, 85).distance;
    return Math.min(1, edge / 0.0065) * (0.86 + 0.14 * Math.min(1, Math.max(0, joint - 0.12) * 4));
  };
  const rock = relief((u, v) => {
    const { depth, edge } = bedAt(v + (layers(u, v, 3, 4, 83) - 0.5) * 0.08);
    const shoulder = Math.min(1, edge / 0.014);
    const chips = cells(u, v, 14, 87);
    return Math.min(1, 0.06 + 0.26 * depth * shoulder + 0.1 * shoulder + 0.3 * (0.4 + (chips.id - 0.4) * Math.min(1, chips.border * 2.6)) + 0.38 * layers(u, v, 6, 6, 88));
  }, 7, seam, anisotropy);

  const leaf = relief((u, v) => {
    const big = cells(u, v, 18, 91);
    const small = cells(u, v, 46, 93);
    return Math.max(0, 1 - big.distance * 1.05) * 0.66 + Math.max(0, 1 - small.distance) * 0.34;
  }, 5, (u, v) => cells(u, v, 18, 91).id * 0.6 + cells(u, v, 46, 93).id * 0.4, anisotropy);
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
