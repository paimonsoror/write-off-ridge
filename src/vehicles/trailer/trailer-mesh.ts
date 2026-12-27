import type { TrailerSpec } from '../../shared/vehicle-catalog.ts';
import type { Livery } from '../materials.ts';
import { duck, parcel } from '../mesh/clutter.ts';
import { lerp, steps } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import type { PartData } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';

/** Sheets of the box, each of which can leave. What stays behind is the floor and a bare frame. */
export const SHEETS = ['front', 'sideRF', 'sideLF', 'sideRR', 'sideLR', 'roof', 'doorR', 'doorL'] as const;
export type SheetName = (typeof SHEETS)[number];

export interface TrailerMeshes {
  chassis: PartData;
  sheets: Record<SheetName, PartData>;
  duck: PartData;
  parcel: PartData;
  livery: Livery;
}

/** Axles either side of the middle one that physics has, and twin tyres. */
export const BOGIE = 0.55;
export const TWIN = 0.35;
export const DUCK_HEIGHT = 0.56;

const CREAM = '#f3e7c9';

const drawDuck = (ctx: CanvasRenderingContext2D, x: number, y: number, sx: number, sy: number, face: number): void => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx * face, sy);
  const blob = (cx: number, cy: number, rx: number, ry: number, turn: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, turn, 0, Math.PI * 2);
    ctx.fill();
  };
  blob(0.1, 0.32, 0.62, 0.4, -0.08, '#ffd21f');
  blob(0.62, 0.08, 0.2, 0.24, -0.7, '#ffd21f');
  blob(-0.34, -0.3, 0.35, 0.35, 0, '#ffd21f');
  blob(-0.74, -0.22, 0.2, 0.085, 0.15, '#f2761b');
  blob(0.2, 0.3, 0.3, 0.18, -0.25, '#eeb40e');
  blob(-0.46, -0.38, 0.075, 0.1, 0, '#1b1420');
  blob(-0.48, -0.42, 0.026, 0.034, 0, '#ffffff');
  ctx.restore();
};

const livery: Livery = {
  y0: -1.25,
  y1: 1.25,
  isLarge: true,
  flank: (l) => {
    const { ctx } = l;
    // Bath water, waves and all, along the bottom.
    ctx.fillStyle = '#7a2f8f';
    ctx.beginPath();
    ctx.moveTo(l.X(-4.3), l.Y(-1.3));
    for (let z = -4.3; z <= 4.3; z += 0.05) ctx.lineTo(l.X(z), l.Y(-0.62 + 0.09 * Math.sin(z * 4.2)));
    ctx.lineTo(l.X(4.3), l.Y(-1.3));
    ctx.fill();
    ctx.strokeStyle = '#f0a81e';
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let z = -4.3; z <= 4.3; z += 0.05) ctx.lineTo(l.X(z), l.Y(-0.55 + 0.09 * Math.sin(z * 4.2)));
    ctx.stroke();
    // Ducks face the way they are going.
    const face = Math.sign(l.X(1) - l.X(0));
    drawDuck(ctx, l.X(-2.85), l.Y(-0.02), l.sx * 0.98, l.sy * 0.98, face);
    l.text('PROBABLY', 1.15, 0.72, 0.62, '#7a2f8f', '900 italic', 4.4);
    l.text('FRAGILE', 1.15, 0.08, 0.72, '#1b1420', '900 italic', 4.4);
    l.text('BATH DUCKS · BULK ONLY · NO RETURNS', 0, -0.98, 0.2, CREAM, '900', 6.6);
  },
  top: (l) => {
    // Read from the chase camera, so it runs across the roof and up it.
    const { ctx } = l;
    ['THIS', 'WAY', 'UP'].forEach((word, i) => l.across(word, -1.5 + i * 1.1, 1, '#7a2f8f', 1.9));
    ctx.save();
    ctx.setTransform(0, -l.sy, l.sx, 0, l.X(0.6), l.Y(0));
    ctx.fillStyle = '#7a2f8f';
    ctx.beginPath();
    for (const [x, y] of [[-0.7, 2.0], [0, 1.0], [0.7, 2.0], [0.28, 2.0], [0.28, 2.9], [-0.28, 2.9], [-0.28, 2.0]] as const) ctx.lineTo(x, y);
    ctx.fill();
    ctx.restore();
  },
};

let made: TrailerMeshes | null = null;

/** Box trailer, in its own space: +Y up, -Z forward, origin in the middle of the box. */
export function trailerMeshes(spec: TrailerSpec): TrailerMeshes {
  return (made ??= build(spec));
}

function build({ halfExtents: h, pin, axleZ, wheelRadius: r }: TrailerSpec): TrailerMeshes {
  const cream = paint(0xf3e7c9);
  const purple = paint(0x7a2f8f);
  const inside = surf(0x8f8a80, 0.75, 0.1);
  const alu = surf(0xb9bec4, 0.4, 0.6);
  const red = surf(0xd8281f, 0.5);
  const white = surf(0xf2f0ea, 0.5);
  const floor = -h.y + 0.12;
  const hub = -h.y - 1.2 + r;
  const [x, y, z] = [h.x - 0.01, h.y - 0.005, h.z - 0.01];

  // ---------------------------------------------------------------- what stays
  const c = new PartBuilder();
  c.box([0, -h.y + 0.06, 0], [2 * x, 0.12, 2 * z], S.under, { bevel: 0.01 });
  c.casts = false;
  c.box([0, floor + 0.004, 0], [2 * x - 0.12, 0.01, 2 * z - 0.12], surf(0x8a6237, 0.85));
  c.mirrored(() => {
    c.casts = true;
    for (const side of [-1, 1]) c.box([x - 0.05, 0, side * (z - 0.05)], [0.1, 2 * y, 0.1], alu, { bevel: 0.01 });
    c.box([x - 0.03, y - 0.05, 0], [0.06, 0.1, 2 * z], alu, { bevel: 0.01 });
    c.box([x - 0.015, -h.y + 0.08, 0], [0.05, 0.17, 2 * z], alu, { bevel: 0.01 });
    c.casts = false;
    for (const zz of steps(-z, z, 0.85).slice(1, -1)) c.box([x - 0.045, 0, zz], [0.05, 2 * y - 0.1, 0.04], alu);
    // Rails, bogie and legs.
    c.box([0.42, -h.y - 0.1, 0.6], [0.09, 0.2, 7.0], S.under);
    for (const dz of [-BOGIE, BOGIE]) {
      c.tube([[0, hub, axleZ + dz], [0.62, hub, axleZ + dz]], 0.075, S.darkSteel, 7);
      c.box([0.42, hub + 0.2, axleZ + dz], [0.08, 0.36, 0.22], S.darkSteel, { bevel: 0.02 });
    }
    c.box([0.42, -h.y - 0.24, axleZ], [0.12, 0.1, 1.9], S.darkSteel, { bevel: 0.02 });
    c.tube([[0.72, -h.y, -1.7], [0.72, -h.y - 0.78, -1.7]], 0.06, S.darkSteel, 7);
    c.box([0.72, -h.y - 0.8, -1.7], [0.26, 0.05, 0.26], S.steel, { bevel: 0.01 });
    c.tube([[0.72, -h.y - 0.55, -1.7], [0.42, -h.y - 0.1, -1.1]], 0.025, S.darkSteel, 5);
    c.box([0.79, hub + 0.02, axleZ + BOGIE + r + 0.14], [0.6, 0.72, 0.016], S.rubber);
    // Under-run guard with the lamps in it.
    c.box([0.42, -h.y - 0.33, z - 0.06], [0.07, 0.62, 0.07], S.under);
    for (const k of [0, 1, 2, 3]) c.box([0.14 + k * 0.28, -h.y - 0.62, z - 0.03], [0.28, 0.12, 0.09], k % 2 ? white : red);
    c.box([0.9, -h.y + 0.07, z + 0.012], [0.24, 0.1, 0.03], S.tailR, { bevel: 0.008 });
    c.box([0.62, -h.y + 0.07, z + 0.012], [0.12, 0.1, 0.03], S.amberR, { bevel: 0.008 });
    for (const xx of [0.12, 0.95]) c.box([xx, y - 0.03, z + 0.006], [0.1, 0.045, 0.025], S.tailR, { bevel: 0.006 });
    for (const zz of [-z + 0.2, 0, z - 0.4]) c.box([x + 0.012, -h.y + 0.05, zz], [0.02, 0.05, 0.1], S.amberR, { bevel: 0.005 });
    for (const zz of steps(-z + 0.5, z - 0.5, 0.62)) c.box([x + 0.012, -h.y + 0.12, zz], [0.012, 0.045, 0.3], Math.round(zz / 0.62) % 2 ? red : white);
  });
  for (const zz of steps(-z, z, 0.85).slice(1, -1)) c.box([0, y - 0.05, zz], [2 * x - 0.1, 0.05, 0.05], alu);
  c.box([0, y - 0.05, z - 0.05], [2 * x, 0.1, 0.1], alu, { bevel: 0.01 });
  c.box([0, y - 0.05, -z + 0.05], [2 * x, 0.1, 0.1], alu, { bevel: 0.01 });
  // Kingpin under its plate.
  c.box([0, -h.y - 0.005, pin.z], [1.3, 0.02, 1.2], S.darkSteel, { bevel: 0.005 });
  c.tube([[0, -h.y, pin.z], [0, -h.y - 0.1, pin.z]], 0.045, S.steel, 8);

  // ---------------------------------------------------------------- what does not
  const sheet = (fn: (b: PartBuilder) => void): PartData => {
    const b = new PartBuilder();
    b.lining = inside;
    fn(b);
    return b.build();
  };
  /** Flat panel between two corners, cut fine enough to crumple. */
  const flat = (b: PartBuilder, at: (u: number, v: number) => V3, lu: number, lv: number, dir: V3): void => {
    const [us, vs] = [steps(0, 1, 0.27 / lu), steps(0, 1, 0.27 / lv)];
    b.grid(us.map((u) => vs.map((v) => at(u, v))), cream, { dir });
  };
  const side = (sx: number, z0: number, z1: number): PartData =>
    sheet((b) => {
      flat(b, (u, v) => [sx * (x + 0.004), lerp(-h.y + 0.13, y - 0.02, v), lerp(z0, z1, u)], z1 - z0, 2 * h.y, [sx, 0, 0]);
    });
  const door = (sx: number): PartData =>
    sheet((b) => {
      const face = z + 0.012;
      flat(b, (u, v) => [sx * lerp(0.008, x - 0.03, u), lerp(-h.y + 0.15, y - 0.08, v), face], x, 2 * h.y, [0, 0, 1]);
      b.lining = null;
      b.casts = false;
      for (const k of [0.3, 0.86]) {
        b.tube([[sx * k * x, -h.y + 0.16, face + 0.03], [sx * k * x, y - 0.1, face + 0.03]], 0.018, S.steel, 6);
        b.box([sx * k * x, -0.62, face + 0.04], [0.05, 0.05, 0.05], S.steel);
      }
      b.box([sx * 0.44 * x, -0.62, face + 0.05], [0.3, 0.03, 0.025], S.chrome);
      for (const hy of [-0.85, 0, 0.85]) b.box([sx * (x - 0.04), hy, face + 0.012], [0.09, 0.08, 0.03], S.steel, { bevel: 0.006 });
      b.box([sx * 0.5 * x, -h.y + 0.23, face + 0.006], [x - 0.12, 0.13, 0.008], purple);
      // Half a duck on each door.
      const blob = (cx: number, cy: number, rx: number, ry: number, off: number, s: typeof cream): void => {
        const pts: V3[] = [];
        for (let i = 0; i <= 26; i++) {
          const a = (i / 26) * Math.PI * 2;
          pts.push([clampSide(cx + Math.cos(a) * rx, sx), cy + Math.sin(a) * ry, face + off]);
        }
        b.fan(pts, s, { dir: [0, 0, 1] });
      };
      const eye = surf(0x1b1420, 0.3);
      const yellow = surf(0xffd21f, 0.4);
      blob(0, 0.05, 0.67, 0.45, 0.009, yellow);
      blob(0, 0.62, 0.39, 0.39, 0.012, yellow);
      blob(0, 0.52, 0.24, 0.1, 0.015, surf(0xf2761b, 0.5));
      blob(sx * 0.17, 0.72, 0.065, 0.09, 0.015, eye);
      blob(sx * 0.155, 0.75, 0.022, 0.03, 0.018, white);
    });
  const sheets: Record<SheetName, PartData> = {
    front: sheet((b) => {
      flat(b, (u, v) => [lerp(-x + 0.03, x - 0.03, u), lerp(-h.y + 0.13, y - 0.02, v), -z - 0.004], 2 * x, 2 * h.y, [0, 0, -1]);
      b.lining = null;
      b.casts = false;
      b.box([0, 0.75, -z - 0.012], [1.5, 0.5, 0.02], purple, { bevel: 0.008 });
    }),
    sideRF: side(1, -z, 0),
    sideLF: side(-1, -z, 0),
    sideRR: side(1, 0, z),
    sideLR: side(-1, 0, z),
    roof: sheet((b) => flat(b, (u, v) => [lerp(-x + 0.01, x - 0.01, v), y + 0.004 + 0.02 * (1 - (2 * v - 1) ** 2), lerp(-z, z, u)], 2 * z, 2 * x, [0, 1, 0])),
    doorR: door(1),
    doorL: door(-1),
  };

  // ---------------------------------------------------------------- what it was carrying
  const d = new PartBuilder();
  d.within(place([0, -DUCK_HEIGHT / 2, 0]), () => duck(d, DUCK_HEIGHT));
  const box = new PartBuilder();
  parcel(box, [0, 0, 0], [1, 1, 1], surf(0xb98a55, 0.85));
  box.box([0.2, 0.1, 0.505], [0.3, 0.24, 0.01], white);
  return { chassis: c.build(), sheets, duck: d.build(), parcel: box.build(), livery };
}

const clampSide = (v: number, side: number): number => (side > 0 ? Math.max(0.008, v) : Math.min(-0.008, v));
