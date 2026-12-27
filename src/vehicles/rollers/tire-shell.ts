import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import { lerp } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import type { PartBuilder } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import type { Surf } from '../mesh/surfaces.ts';
import { turned } from '../rides/shapes.ts';
import { chalk, chalkLine } from './chalk.ts';
import { onRim, ShellKit, TAU } from './shell-kit.ts';
import type { Shell } from './shell-kit.ts';

const { radius: R } = ROLLER_CATALOG.giant_tire;
/** The tread comes off in this many lengths. */
export const TREADS = 10;
/** Strokes on the wall, one for every run he has been through. */
export const TALLIES = 10;
const LUGS = 20;
const BARE = R - 0.058;

/** Half of the section through the tire, from the bead round the shoulder to the middle of the tread: [x, r]. */
const SECTION: readonly (readonly [x: number, r: number])[] = [
  [0.315, 0.5], [0.352, 0.525], [0.386, 0.6], [0.4, 0.69], [0.402, 0.78], [0.394, 0.87], [0.374, 0.955], [0.338, 1.012], [0.27, 1.034], [0.14, BARE], [0, BARE + 0.002],
];
/** How far out the wall is at a radius. */
const wall = (r: number): number => {
  const i = Math.max(1, SECTION.findIndex((p) => p[1] >= r));
  const [p, q] = [SECTION[i - 1]!, SECTION[i]!];
  return lerp(p[0], q[0], (r - p[1]) / (q[1] - p[1]));
};

/** Off a dump truck. It came off at speed, and has seen no reason to stop. */
export function tireShell(): Shell {
  const k = new ShellKit();
  const b = k.on('shell');
  const rubber = surf(0x222225, 0.78);
  const wallRubber = surf(0x2b2b2f, 0.66);
  const cords = surf(0x5a5049, 0.95);
  const full = [...SECTION, ...SECTION.slice(0, -1).reverse().map(([x, r]) => [-x, r] as const)];
  const SEGMENTS = 60;
  const ring = (x: number, r: number, n = SEGMENTS): V3[] => Array.from({ length: n + 1 }, (_, i) => onRim((i / n) * TAU, r, x));
  const last = full.length - 1;
  b.grid(full.map(([x, r]) => ring(x, r)), (i) => (Math.min(i, last - 1 - i) > 7 ? cords : Math.min(i, last - 1 - i) === 3 ? rubber : wallRubber), { out: [0, 0, 0] });
  // The inside of the tire, where it is dark, and a rib round each wall.
  for (const side of [1, -1]) {
    b.grid([ring(side * 0.315, 0.5, 40), ring(side * 0.27, 0.52, 40), ring(side * 0.1, 0.56, 40)], S.well, { in: [0, 0, 0] });
    b.grid([ring(side * (wall(0.6) - 0.002), 0.6), ring(side * (wall(0.612) + 0.011), 0.612), ring(side * (wall(0.626) + 0.011), 0.626), ring(side * (wall(0.638) - 0.002), 0.638)], rubber, { dir: [side, 0, 0] });
  }

  rim(b);
  // Instructions, and the previous owner's opinion.
  const white = surf(0xf3efe2, 1);
  chalk(b, 'THIS WAY UP', Math.PI, 0.755, 0.135, 1, wall, white);
  for (const a of [-0.2, 0.2]) chalk(b, 'v', a, 0.68, 0.15, 1, wall, white);
  chalk(b, 'ONE CAREFUL OWNER', Math.PI, 0.76, 0.118, -1, wall, white);
  for (let i = 0; i < TALLIES; i++) {
    const n = k.on(`tally${i}`);
    n.casts = false;
    const at = (u: number, v: number): V3 => {
      const [a, r] = [u / 0.8, 0.72 + v];
      return [-(wall(r) + 0.005), -Math.cos(a) * r, -Math.sin(a) * r];
    };
    const group = Math.floor(i / 5) * 0.27;
    const j = i % 5;
    const start = -0.24 + group + j * 0.042;
    chalkLine(n, j < 4 ? [[start, 0.0], [start + 0.012, 0.15]] : [[start - 0.2, 0.03], [start - 0.012, 0.125]], 0.017, at, [-1, 0, 0], white);
  }

  for (let i = 0; i < TREADS; i++) tread(k.on(`tread${i}`), i, rubber);
  return k.finish({ y0: -1, y1: 1 }, [0x222225, 0x2b2b2f, 0x222225, 0x5a5049, 0xffb21f], 1);
}

/** One length of tread: a belt with four lugs on it. */
function tread(b: PartBuilder, n: number, s: Surf): void {
  const span = TAU / TREADS;
  const from = (n - 0.5) * span;
  const at = (a: number, r: number, x: number): V3 => onRim(from + a, r, x);
  const belt = surf(0x1b1b1e, 0.9);
  const across = [-0.345, -0.18, 0.18, 0.345];
  const down = (x: number): number => (Math.abs(x) > 0.3 ? 0.016 : 0);
  const rows = Array.from({ length: 7 }, (_, i) => across.map((x) => at((i / 6) * span, BARE + 0.014 - down(x), x)));
  b.grid(rows, belt, { out: [0, 0, 0] });
  // Seen when it has come off.
  b.grid(rows.map((r) => r.map(([x, y, z]): V3 => [x, y * 0.985, z * 0.985])), surf(0x6b5d50, 0.95), { in: [0, 0, 0] });
  const pitch = TAU / LUGS;
  const edge = surf(0x2f2f33, 0.7);
  for (let i = 0; i < LUGS / TREADS; i++) {
    for (const side of [1, -1]) {
      const middle = (i + (side > 0 ? 0.3 : 0.72)) * pitch;
      // A slanted block: its inner end leads, its outer end hangs over the shoulder.
      const slant = (x: number): number => middle + (0.13 - x * 0.62) / R;
      const half = (x: number, top: boolean): number => ((top ? 0.062 : 0.078) + x * 0.045) / R;
      const xs = [0.028, 0.17, 0.315, 0.402];
      const height = [R - 0.004, R, R - 0.004, R - 0.045];
      const foot = [BARE, BARE, BARE - 0.014, 0.955];
      const line = (e: number, top: boolean): V3[] => xs.map((x, j) => at(slant(x) + e * half(x, top), top ? height[j]! : foot[j]!, side * (x + (top || j < 3 ? 0 : -0.028))));
      const [ta, tb, fa, fb] = [line(-1, true), line(1, true), line(-1, false), line(1, false)];
      const mid = at(slant(0.2), BARE - 0.05, side * 0.2);
      b.grid([ta, tb], s, { out: mid });
      b.grid([ta, fa], edge, { out: mid });
      b.grid([tb, fb], edge, { out: mid });
      b.quad(ta[0]!, tb[0]!, fb[0]!, fa[0]!, edge, { out: mid });
      b.quad(ta[3]!, tb[3]!, fb[3]!, fa[3]!, edge, { out: mid });
    }
  }
}

/** Steel, dump truck yellow, and bent where it met the last thing. */
function rim(b: PartBuilder): void {
  const yellow = paint(0xffb21f);
  const bare = surf(0x8a8f95, 0.4, 0.85);
  const profile = [[0.33, 0.552], [0.372, 0.55], [0.376, 0.528], [0.34, 0.5], [0.3, 0.49], [0.235, 0.452], [0.14, 0.436], [0, 0.434]] as const;
  const full = [...profile, ...profile.slice(0, -1).reverse().map(([x, r]) => [-x, r] as const)];
  const n = 48;
  const last = full.length - 1;
  const rows = full.map(([x, r]) => Array.from({ length: n + 1 }, (_, i): V3 => {
    const a = ((i % n) / n) * TAU;
    // A flat on one side, where the lip has curled in.
    const near = Math.exp(-(((a - 2.2) / 0.24) ** 2)) * Math.max(0, x) * 2.6;
    const other = Math.exp(-(((a - 5.1) / 0.17) ** 2)) * Math.max(0, -x) * 2.6;
    return onRim(a, r - (near + other) * 0.075, x + near * 0.04 - other * 0.05);
  }));
  const worn = (_: number, j: number): Surf => (Math.abs(j - 16.8) < 3 || Math.abs(j - 39) < 2 ? bare : yellow);
  b.grid(rows.slice(2, last - 1), yellow, { in: [0, 0, 0] });
  b.grid(rows.slice(1, 3), worn, { dir: [1, 0, 0] });
  b.grid(rows.slice(last - 2, last), worn, { dir: [-1, 0, 0] });
  for (const i of [0, last - 1]) b.grid(rows.slice(i, i + 2), yellow, { out: [0, 0, 0] });
  // Holes for nuts. The nuts are with the truck.
  for (let i = 0; i < 10; i++) for (const side of [1, -1]) {
    const a = ((i + 0.5) / 10) * TAU;
    turned(b, onRim(a, 0.45, side * 0.21), onRim(a, 0.426, side * 0.2), [[0, 0.02], [0.9, 0.024], [1, 0.017], [0.6, 0]], (r) => (r > 1 ? S.gap : bare), 7);
  }
  // Valve, with the only cap in the workshop.
  b.tube([onRim(4.0, 0.46, 0.25), onRim(4.0, 0.42, 0.29), onRim(4.0, 0.41, 0.35)], 0.009, S.darkSteel, 5);
  turned(b, onRim(4.0, 0.41, 0.345), onRim(4.0, 0.409, 0.375), [[0, 0.012], [1, 0.011], [1, 0]], surf(0xe23b2e, 0.4), 7);
}
