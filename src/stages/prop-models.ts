import { CABINET_FRONT, CABINET_SIDE, CONTAINER_RIBS, LIVERY, liveryShift, numberCell, numberShift } from './atlas.ts';
import type { UvRect } from './atlas.ts';
import type { ModelBuilder, Skin } from './model-builder.ts';
import { BOAT, BUS, CABINET, CAR, CARAVAN, CONTAINER } from './prop-shapes.ts';

/** Fixed look for a model that is part of the scenery. Instanced ones get theirs per instance. */
export interface Fixed {
  livery: number;
  number?: number;
  paint?: number;
}

const RUBBER = 0x1c1f25;
const GLASS = 0x2c3e50;
const CHROME = 0xc9ced4;

const moved = (uv: UvRect, [du, dv]: readonly [number, number]): UvRect => [uv[0] + du, uv[1] + dv, uv[2] + du, uv[3] + dv];

function livery(kind: keyof typeof LIVERY, face: 'side' | 'end', fixed?: Fixed): Skin {
  const uv = LIVERY[kind][face];
  return fixed ? { uv: moved(uv, liveryShift(kind, fixed.livery)) } : { uv, part: 1 };
}

const plate = (fixed?: Fixed): Skin | null =>
  fixed ? (fixed.number ? { uv: moved(numberCell(1), numberShift(fixed.number)) } : null) : { uv: numberCell(1), part: 2 };

function wheels(b: ModelBuilder, x: number, y: number, zs: readonly number[], radius: number, width: number, sides = 10): void {
  for (const z of zs) for (const side of [-1, 1]) b.drum([side * x, y, z], radius, width / 2, sides, RUBBER, { axis: 'x', cap: 0x9aa0a8 });
}

/** Family car, middle of its box at the origin, nose toward -z. */
export function drawCar(b: ModelBuilder, fixed?: Fixed): void {
  const paint: Skin = fixed ? { color: fixed.paint ?? 0xd9dde2 } : { part: 3 };
  const { halfWidth: w, height, halfLength: l, belt } = CAR;
  const y = (h: number): number => h - height / 2;
  // Bumpers and sills, body, then a cabin with glass all round.
  b.slab([[-l, y(0.3)], [-l + 0.14, y(0.18)], [l - 0.14, y(0.18)], [l, y(0.3)], [l, y(0.48)], [-l, y(0.48)]], w, { color: 0x30343b }, { color: 0x30343b });
  b.slab([[-l + 0.03, y(0.48)], [l - 0.03, y(0.48)], [l - 0.06, y(0.84)], [1.55, y(belt + 0.04)], [-0.95, y(belt)], [-l + 0.1, y(0.72)]], w, paint, paint);
  b.slab([[-0.95, y(belt)], [1.55, y(belt + 0.02)], [1.12, y(height - 0.06)], [-0.28, y(height - 0.06)]], w * 0.84, { color: GLASS }, { color: GLASS });
  b.box([0, y(height - 0.03), 0.42], [w * 0.79, 0.03, 0.74], paint);
  for (const side of [-1, 1]) {
    // Door pillars.
    b.beam([side * w * 0.86, y(belt), 0.4], [side * w * 0.84, y(height - 0.05), 0.4], 0.05, 0x23272e);
    b.box([side * w * 0.68, y(0.63), -l + 0.05], [0.17, 0.08, 0.06], 0xfff1b8);
    b.box([side * w * 0.72, y(0.68), l - 0.03], [0.15, 0.07, 0.04], 0xd3202a);
  }
  b.box([0, y(0.6), -l + 0.04], [0.36, 0.08, 0.05], 0x20242a);
  const top = plate(fixed);
  if (top) b.quad([0.55, y(height + 0.008), 0.97], [0.55, y(height + 0.008), -0.13], [-0.55, y(height + 0.008), -0.13], [-0.55, y(height + 0.008), 0.97], top);
  wheels(b, w - 0.08, y(0.32), [-1.28, 1.3], 0.32, 0.22);
}

export function drawContainer(b: ModelBuilder, fixed?: Fixed): void {
  const { halfLength: l, halfHeight: h, halfDepth: d } = CONTAINER;
  const [side, end] = [livery('container', 'side', fixed), livery('container', 'end', fixed)];
  b.box([0, 0, 0], [d, h, l], side, { front: end, back: end, top: null, bottom: { color: 0x3a3f47 } });
  // Ribs run across the roof.
  const roof: Skin = fixed ? { uv: moved(CONTAINER_RIBS, liveryShift('container', fixed.livery)) } : { uv: CONTAINER_RIBS, part: 1 };
  const bays = 12;
  for (let i = 0; i < bays; i++) {
    const [z0, z1] = [-l + (2 * l * i) / bays, -l + (2 * l * (i + 1)) / bays];
    b.quad([d, h, z1], [d, h, z0], [-d, h, z0], [-d, h, z1], roof);
  }
  // Corner posts and castings, proud of the walls.
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [-1, 1]) b.box([x * (d - 0.07), y * (h - 0.07), z * (l - 0.1)], [0.09, 0.09, 0.12], 0x2b2f36);
  // Read from the air by a car coming down the course, with the container lying across it.
  const top = plate(fixed);
  if (top) for (const z of [-l * 0.5, l * 0.5]) b.quad([1, h + 0.012, z + 1], [1, h + 0.012, z - 1], [-1, h + 0.012, z - 1], [-1, h + 0.012, z + 1], top);
}

export function drawBus(b: ModelBuilder, fixed?: Fixed): void {
  const { halfWidth: w, halfHeight: h, halfLength: l } = BUS;
  const [side, end] = [livery('bus', 'side', fixed), livery('bus', 'end', fixed)];
  const floor = -h + 0.32;
  b.box([0, (h + floor) / 2, 0], [w, (h - floor) / 2, l], side, { left: side, right: side, front: end, back: end, top: { color: 0xf2efe6 }, bottom: { color: 0x24282e } });
  b.box([0, floor - 0.08, 0], [w * 0.9, 0.1, l * 0.94], 0x24282e, { top: null });
  const top = plate(fixed);
  if (top) for (const z of [-l * 0.45, l * 0.45]) b.quad([1, h + 0.012, z + 1], [1, h + 0.012, z - 1], [-1, h + 0.012, z - 1], [-1, h + 0.012, z + 1], top);
  wheels(b, w - 0.14, -h + 0.5, [-l * 0.56, l * 0.5], 0.5, 0.3, 12);
}

export function drawCaravan(b: ModelBuilder, fixed?: Fixed): void {
  const { halfWidth: w, halfHeight: h, halfLength: l } = CARAVAN;
  const floor = -h + 0.34;
  const [side, end] = [livery('caravan', 'side', fixed), livery('caravan', 'end', fixed)];
  b.slab(
    [[-l * 0.86, floor], [l * 0.86, floor], [l, floor + 0.7], [l * 0.84, h * 0.8], [l * 0.6, h], [-l * 0.6, h], [-l * 0.84, h * 0.8], [-l, floor + 0.7]],
    w, (i) => (i === 0 ? { color: 0x3a3f47 } : i === 2 || i === 6 ? end : { color: 0xf3eddc }), side,
  );
  const top = plate(fixed);
  if (top) b.quad([-0.75, h + 0.012, 0.75], [0.75, h + 0.012, 0.75], [0.75, h + 0.012, -0.75], [-0.75, h + 0.012, -0.75], top);
  b.beam([-0.5, floor + 0.05, -l * 0.8], [0, floor - 0.05, -l - 0.9], 0.05, CHROME).beam([0.5, floor + 0.05, -l * 0.8], [0, floor - 0.05, -l - 0.9], 0.05, CHROME);
  b.box([0, -h + 0.16, -l - 0.7], [0.05, 0.16, 0.05], CHROME);
  wheels(b, w - 0.1, -h + 0.32, [0.25], 0.32, 0.2);
}

/** Small cabin cruiser, bow toward -z, sitting on its keel. */
export function drawBoat(b: ModelBuilder, fixed?: Fixed): void {
  const { halfWidth: w, halfLength: l, height } = BOAT;
  const m = height / 2;
  const paint: Skin = fixed ? { color: fixed.paint ?? 0x2f6fb0 } : { part: 3 };
  const y = (t: number): number => t * height - m;
  // Rings from bow to stern: keel, chine, gunwale.
  const rings: [number, number, number, number, number, number][] = [
    [-l, 0.02, 0.44, 0.04, 0.5, 0.62], [-l * 0.62, 0.04, 0.12, w * 0.5, 0.3, 0.57], [-l * 0.1, 0.06, 0, w * 0.86, 0.24, 0.51], [l, 0.06, 0, w * 0.84, 0.24, 0.5],
  ];
  for (let i = 0; i + 1 < rings.length; i++) {
    const [a, c] = [rings[i]!, rings[i + 1]!];
    for (const side of [-1, 1]) {
      const p = ([z, kx, ky, cx, cy, gy]: (typeof rings)[number]) => ({ keel: [side * kx, y(ky), z], chine: [side * cx, y(cy), z], rail: [side * Math.min(w, cx + 0.16), y(gy), z] }) as const;
      const [f, g] = [p(a), p(c)];
      const quad = (s: Skin, q0: readonly [number, number, number], q1: readonly [number, number, number], q2: readonly [number, number, number], q3: readonly [number, number, number]): void =>
        side < 0 ? b.quad(q0, q1, q2, q3, s) : b.quad(q1, q0, q3, q2, s);
      quad({ color: 0x9d3a2c }, f.keel, g.keel, g.chine, f.chine);
      quad(paint, f.chine, g.chine, g.rail, f.rail);
      const deck: Skin = { color: 0xf4efe2 };
      const mid = (z: number, h: number): readonly [number, number, number] => [0, y(h) + 0.02, z];
      quad(deck, f.rail, g.rail, mid(c[0], c[5]), mid(a[0], a[5]));
    }
  }
  b.quad([-w * 0.84, y(0.24), l], [w * 0.84, y(0.24), l], [w, y(0.5), l], [-w, y(0.5), l], paint);
  b.quad([-0.06, y(0), l], [0.06, y(0), l], [w * 0.84, y(0.24), l], [-w * 0.84, y(0.24), l], { color: 0x9d3a2c });
  // Wheelhouse.
  b.slab([[-l * 0.24, y(0.5)], [l * 0.42, y(0.5)], [l * 0.42, y(0.96)], [-l * 0.1, y(0.96)]], w * 0.62, { color: GLASS }, { color: 0xf7f3e8 });
  b.box([0, y(0.97), l * 0.16], [w * 0.68, 0.05, l * 0.32], 0xf7f3e8);
  for (const side of [-1, 1]) b.quad(
    side < 0 ? [side * w * 0.63, y(0.66), -l * 0.1] : [side * w * 0.63, y(0.66), l * 0.3], side < 0 ? [side * w * 0.63, y(0.66), l * 0.3] : [side * w * 0.63, y(0.66), -l * 0.1],
    side < 0 ? [side * w * 0.63, y(0.88), l * 0.3] : [side * w * 0.63, y(0.88), -l * 0.06], side < 0 ? [side * w * 0.63, y(0.88), -l * 0.06] : [side * w * 0.63, y(0.88), l * 0.3], { color: GLASS });
  const top = plate(fixed);
  if (top) b.quad([0.72, y(0.97) + 0.06, l * 0.16 + 0.72], [0.72, y(0.97) + 0.06, l * 0.16 - 0.72], [-0.72, y(0.97) + 0.06, l * 0.16 - 0.72], [-0.72, y(0.97) + 0.06, l * 0.16 + 0.72], top);
  b.beam([0, y(0.98), l * 0.3], [0, y(1.5), l * 0.34], 0.04, CHROME);
  b.box([0, y(0.42), l + 0.18], [0.16, 0.38, 0.2], 0x2b2f36);
}

export function drawCabinet(b: ModelBuilder): void {
  const { halfWidth: w, halfHeight: h, halfDepth: d } = CABINET;
  const [front, side] = [{ uv: CABINET_FRONT }, { uv: CABINET_SIDE }];
  b.box([0, 0, 0], [w, h, d], { color: 0x98a690 }, { back: front, front, left: side, right: side });
}
