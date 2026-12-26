import { lerp } from '../../vehicles/mesh/geo.ts';
import type { V3 } from '../../vehicles/mesh/geo.ts';
import { PartBuilder, place } from '../../vehicles/mesh/part-builder.ts';
import type { PartData } from '../../vehicles/mesh/part-builder.ts';
import { S, surf } from '../../vehicles/mesh/surfaces.ts';
import type { Surf } from '../../vehicles/mesh/surfaces.ts';
import { buildWheel } from '../../vehicles/mesh/wheel.ts';
import type { WheelDef } from '../../vehicles/mesh/wheel.ts';
import type { TireStyle } from '../types.ts';

type Profile = readonly (readonly [number, number])[];

const SPARE_YELLOW = surf(0xf0b41a, 0.5, 0.1, 0.4);
/** Glossy vinyl, one gore each. */
const BEACH = [0xe5322d, 0xf6f4ec, 0xf7c21b, 0xf6f4ec, 0x1f7fe0, 0xf6f4ec].map((c) => surf(c, 0.22, 0, 0.9));

const RIMS: Record<Exclude<TireStyle, 'tall'>, Omit<WheelDef, 'radius' | 'width' | 'rim'>> = {
  mud: { spokes: 6, spokeHub: 0.034, spokeRim: 0.05, dishHub: 0.045, dishRim: 0.03, hubRadius: 0.07, bolts: true, spoke: surf(0x24272b, 0.45, 0.5, 0.2), lip: surf(0xb9bdc1, 0.32, 0.85), hub: S.steel },
  slick: { spokes: 9, spokeHub: 0.013, spokeRim: 0.013, dishHub: 0.05, dishRim: 0.016, hubRadius: 0.05, twin: true, spoke: surf(0xb08a3e, 0.32, 0.7, 0.3), lip: surf(0xb08a3e, 0.32, 0.7, 0.3), hub: surf(0xd01f1f, 0.35, 0.4, 0.4) },
  spare: { spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.03, dishRim: 0.012, hubRadius: 0.05, spoke: SPARE_YELLOW, lip: SPARE_YELLOW, hub: S.black, cap: S.black },
  balloon: { spokes: 0, spokeHub: 0, spokeRim: 0, dishHub: 0.02, dishRim: 0.012, hubRadius: 0.05, spoke: surf(0xf4f5f2, 0.35, 0.1, 0.5), lip: S.chrome, hub: S.chrome, cap: S.chrome },
};

/** Rim radius as a share of the tyre's. */
const RIM_SHARE: Record<Exclude<TireStyle, 'tall'>, number> = { mud: 0.56, slick: 0.7, spare: 0.7, balloon: 0.42 };

export interface WheelSize {
  radius: number;
  width: number;
}

/** A tyre mod's wheel, at its fitted size. `stock` supplies the rim when the mod keeps the car's own. */
export function modWheel(style: TireStyle, size: WheelSize, stock: PartData, was: WheelSize): PartData {
  if (style === 'tall') {
    const rim = rimRadius(stock);
    // The car's own rim, a touch wider, inside a much taller sidewall.
    const kept = resize(rimOf(stock, rim), (r) => r, size.width / was.width);
    return merge(kept, tyre(style, size, rim));
  }
  const share = RIM_SHARE[style];
  const rim = size.radius * share;
  const whole = buildWheel({ ...RIMS[style], ...size, rim: share });
  return merge(rimOf(whole, rim), tyre(style, size, rim));
}

/** The factory wheel stretched to a new size, for kits and suspensions that change it a little. */
export function stretchedWheel(stock: PartData, size: WheelSize, was: WheelSize): PartData {
  const k = size.radius / was.radius;
  return resize(stock, (r) => r * k, size.width / was.width);
}

// ---------------------------------------------------------------- tyres

/** Raised tread block. x is around the wheel, z across it; `skew` slants it. */
function lug(b: PartBuilder, angle: number, z: number, base: number, height: number, len: number, wide: number, skew = 0, wrap = 0): void {
  b.within(place([Math.cos(angle) * base, Math.sin(angle) * base, z], 0, 0, angle), () => {
    const [hy, hz] = [len / 2, wide / 2];
    const foot = (y: number, w: number): V3 => [-0.012 - Math.max(0, w * wrap) * 0.6, y * hy * 1.08 + w * skew, w * hz];
    const top = (y: number, w: number): V3 => [height - Math.max(0, w * wrap) * 0.55, y * hy * 0.86 + w * skew, w * hz * 0.95];
    const out = { out: [-0.03, 0, 0] as V3 };
    b.quad(top(-1, -1), top(1, -1), top(1, 1), top(-1, 1), S.tyre, out);
    for (const [y0, w0, y1, w1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) {
      b.quad(foot(y0, w0), foot(y1, w1), top(y1, w1), top(y0, w0), S.tyreWall, out);
    }
  });
}

/** Tyre about the X axis with the outer face toward +X, matching buildWheel. */
function tyre(style: TireStyle, { radius: R, width }: WheelSize, rim: number): PartData {
  const b = new PartBuilder();
  const w = width / 2;
  const wall = R - rim;
  const n = style === 'spare' ? 24 : 28;
  /** Outer half of a cross-section, bead to centre line, mirrored for the back. */
  const carcass = (half: Profile, s: Surf | ((row: number) => Surf), segments = n): void => {
    const back = half.map(([z, r]) => [-z, r] as const);
    b.lathe([...back, ...[...half].reverse()], segments, s);
  };
  b.within(place([0, 0, 0], 0, Math.PI / 2, 0), () => {
    const bead: Profile = [[w - 0.022, rim - 0.006]];
    switch (style) {
      case 'tall': {
        const base = R - 0.014;
        carcass([...bead, [w - 0.006, rim + wall * 0.25], [w + 0.004, rim + wall * 0.55], [w - 0.012, base - wall * 0.16], [w * 0.72, base]], S.tyreWall);
        b.casts = false;
        const count = 18;
        const step = (Math.PI * 2) / count;
        for (let i = 0; i < count; i++) {
          const a = i * step;
          const len = R * step;
          for (const side of [-1, 1]) {
            lug(b, a + (side > 0 ? step / 2 : 0), side * w * 0.76, base - 0.002, 0.014, len * 0.62, w * 0.42);
            lug(b, a + (side > 0 ? 0 : step / 2), side * w * 0.25, base, 0.014, len * 0.74, w * 0.38, side * 0.012);
          }
        }
        break;
      }
      case 'mud': {
        const base = R - 0.036;
        carcass([...bead, [w - 0.008, rim + wall * 0.3], [w - 0.004, rim + wall * 0.6], [w - 0.02, base - wall * 0.1], [w * 0.7, base]], S.tyreWall);
        b.casts = false;
        const count = 15;
        const step = (Math.PI * 2) / count;
        for (let i = 0; i < count; i++) {
          for (const side of [-1, 1]) {
            const a = (i + (side > 0 ? 0.5 : 0)) * step;
            // Big paddles that wrap onto the shoulder, with a claw behind each.
            b.within(side < 0 ? place([0, 0, 0], Math.PI) : place([0, 0, 0]), () => {
              lug(b, side < 0 ? -a : a, w * 0.62, base, 0.036, R * step * 0.44, w * 0.7, 0.026, 0.03);
              lug(b, (side < 0 ? -a : a) + step * 0.48, w * 0.24, base, 0.034, R * step * 0.32, w * 0.4, -0.02);
            });
          }
        }
        break;
      }
      case 'slick': {
        const stripe = (row: number): Surf => (row === 1 || row === 7 ? SLICK_BAND : row > 2 && row < 6 ? SLICK_FACE : S.tyreWall);
        carcass([...bead, [w - 0.002, rim + wall * 0.34], [w, rim + wall * 0.52], [w - 0.004, rim + wall * 0.72], [w * 0.86, R]], stripe);
        break;
      }
      case 'spare': {
        carcass([...bead, [w, rim + wall * 0.45], [w * 0.8, R - 0.006], [w * 0.3, R], [w * 0.22, R - 0.007], [0, R - 0.007]], (row) => (row > 1 && row < 9 ? S.tyre : S.tyreWall), n);
        break;
      }
      case 'balloon': {
        const segments = 30;
        const half: [number, number][] = [[w - 0.055, rim - 0.006]];
        const [cz, cr] = [w * 0.42, (rim + R) / 2];
        const [az, ar] = [w - cz, (R - rim) / 2];
        for (let i = 1; i <= 6; i++) {
          const a = -Math.PI / 2 + 0.35 + ((Math.PI - 0.35) * i) / 6;
          half.push([cz + Math.cos(a) * az, cr + Math.sin(a) * ar]);
        }
        // One lathe per gore, so each can have its own colour.
        const back = half.map(([z, r]) => [-z, r] as const);
        const rows = [...back, ...[...half].reverse()];
        for (let g = 0; g < 6; g++) arc(b, rows, (g / 6) * Math.PI * 2, ((g + 1) / 6) * Math.PI * 2, segments / 6, BEACH[g]!);
        // Inflation valve, because of course.
        b.casts = false;
        const at = rim + wall * 0.3;
        const face = cz + az * 0.86;
        b.within(place([at, 0, face]), () => b.lathe([[-0.03, 0.026], [0.012, 0.024], [0.012, 0.012], [0.034, 0.012], [0.034, 0]], 8, BEACH[1]!));
        break;
      }
    }
  });
  return b.build();
}

const SLICK_BAND = surf(0xe8b51f, 0.6);
const SLICK_FACE = surf(0x202022, 0.55);

/** Part of a surface of revolution about +Z. */
function arc(b: PartBuilder, profile: Profile, a0: number, a1: number, segments: number, s: Surf): void {
  const at = (a: number, [z, r]: readonly [number, number]): V3 => [Math.cos(a) * r, Math.sin(a) * r, z];
  for (let k = 0; k < segments; k++) {
    const [p, q] = [lerp(a0, a1, k / segments), lerp(a0, a1, (k + 1) / segments)];
    const m = (p + q) / 2;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [c, d] = [profile[i]!, profile[i + 1]!];
      const [nr, nz] = [d[0] - c[0], c[1] - d[1]];
      b.quad(at(p, c), at(q, c), at(q, d), at(p, d), s, { dir: [Math.cos(m) * nr, Math.sin(m) * nr, nz] });
    }
  }
}

// ---------------------------------------------------------------- reworking finished wheels

const tyreWallRough = Math.fround(S.tyreWall.rough);
const radiusAt = (p: Float32Array, i: number): number => Math.hypot(p[i * 3 + 1]!, p[i * 3 + 2]!);

/** Where the tyre meets the rim, read off the sidewall's innermost edge. */
function rimRadius(d: PartData): number {
  let least = Infinity;
  for (let i = 0; i < d.position.length / 3; i++) {
    if (d.surf[i * 4] === tyreWallRough && d.surf[i * 4 + 1] === 0) least = Math.min(least, radiusAt(d.position, i));
  }
  return least + 0.006;
}

/** Everything inside the tyre. */
function rimOf(d: PartData, rim: number): PartData {
  const keep = (t: number): boolean => [0, 1, 2].every((k) => radiusAt(d.position, d.index[t + k]!) < rim + 0.0055);
  const map = new Map<number, number>();
  const index: number[] = [];
  let shadowCount = 0;
  for (let t = 0; t < d.index.length; t += 3) {
    if (!keep(t)) continue;
    for (let k = 0; k < 3; k++) {
      const v = d.index[t + k]!;
      if (!map.has(v)) map.set(v, map.size);
      index.push(map.get(v)!);
    }
    if (t < d.shadowCount) shadowCount = index.length;
  }
  const from = [...map.keys()];
  const pick = (a: Float32Array, n: number): Float32Array => {
    const out = new Float32Array(from.length * n);
    from.forEach((v, i) => out.set(a.subarray(v * n, v * n + n), i * n));
    return out;
  };
  return {
    position: pick(d.position, 3),
    normal: pick(d.normal, 3),
    color: pick(d.color, 3),
    surf: pick(d.surf, 4),
    uv: pick(d.uv, 2),
    index: new Uint32Array(index),
    shadowCount,
    pipesFrom: index.length,
    coreCount: index.length,
    normalGroup: new Uint32Array(from.map((v) => d.normalGroup[v]!)),
    groupCount: d.groupCount,
  };
}

/** Stretch along the axle by `kx` and radially by any rising function. */
function resize(d: PartData, radial: (r: number) => number, kx: number): PartData {
  const position = d.position.slice();
  const normal = d.normal.slice();
  for (let i = 0; i < position.length; i += 3) {
    const r = Math.hypot(position[i + 1]!, position[i + 2]!);
    const k = r > 1e-6 ? radial(r) / r : 1;
    position[i] = position[i]! * kx;
    position[i + 1] = position[i + 1]! * k;
    position[i + 2] = position[i + 2]! * k;
    const [x, y, z] = [normal[i]! / kx, normal[i + 1]! / k, normal[i + 2]! / k];
    const l = Math.hypot(x, y, z) || 1;
    normal[i] = x / l;
    normal[i + 1] = y / l;
    normal[i + 2] = z / l;
  }
  return { ...d, position, normal };
}

function merge(a: PartData, b: PartData): PartData {
  const cat = (x: Float32Array, y: Float32Array): Float32Array => {
    const out = new Float32Array(x.length + y.length);
    out.set(x);
    out.set(y, x.length);
    return out;
  };
  const base = a.position.length / 3;
  const moved = b.index.map((i) => i + base);
  const groups = new Uint32Array(a.normalGroup.length + b.normalGroup.length);
  groups.set(a.normalGroup);
  groups.set(b.normalGroup.map((g) => g + a.groupCount), a.normalGroup.length);
  const index = new Uint32Array(a.index.length + b.index.length);
  let at = 0;
  for (const part of [a.index.subarray(0, a.shadowCount), moved.subarray(0, b.shadowCount), a.index.subarray(a.shadowCount), moved.subarray(b.shadowCount)]) {
    index.set(part, at);
    at += part.length;
  }
  return {
    position: cat(a.position, b.position),
    normal: cat(a.normal, b.normal),
    color: cat(a.color, b.color),
    surf: cat(a.surf, b.surf),
    uv: cat(a.uv, b.uv),
    index,
    shadowCount: a.shadowCount + b.shadowCount,
    pipesFrom: index.length,
    coreCount: index.length,
    normalGroup: groups,
    groupCount: a.groupCount + b.groupCount,
  };
}
