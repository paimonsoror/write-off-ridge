import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import type { V3 } from '../mesh/geo.ts';
import type { PartBuilder } from '../mesh/part-builder.ts';
import { place } from '../mesh/part-builder.ts';
import { paint, S, surf } from '../mesh/surfaces.ts';
import { along, turned } from '../rides/shapes.ts';
import { onRim, ShellKit, TAU } from './shell-kit.ts';
import type { Shell } from './shell-kit.ts';

const { radius: R, width } = ROLLER_CATALOG.hamster_wheel;
const X = width / 2;
export const RUNGS = 36;
export const RUNG_GAP = TAU / RUNGS;
export const NOTES = 7;
/** Feet run on this. */
export const WHEEL_FLOOR = R - 0.05;
const RUNG_AT = R - 0.03;
const YELLOW = 0xffc21f;

const hoop = (b: PartBuilder, r: number, x: number, thick: number, s: Parameters<PartBuilder['tube']>[2], count: number, sides: number): void =>
  b.tube(Array.from({ length: count }, (_, i) => onRim((i / count) * TAU, r, x)), thick, s, sides, true);

/** The office gym. It used to be bolted to the floor. */
export function wheelShell(): Shell {
  const k = new ShellKit();
  const frame = paint(YELLOW);
  const wire = surf(0xd3d9de, 0.24, 0.85);
  const b = k.on('shell');
  for (const x of [-X, X]) hoop(b, R - 0.027, x, 0.027, frame, 56, 8);
  hoop(b, 0.6, -X, 0.0125, wire, 32, 5);
  // Wire on one side only: somebody has to get in.
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * TAU;
    b.tube([onRim(a, 0.13, -X), onRim(a, 0.6, -X - 0.012), onRim(a, R - 0.04, -X)], 0.0105, i % 3 === 1 ? frame : wire, 5);
  }

  // Rungs: straight at the ends, free to bow in the middle.
  for (let i = 0; i < RUNGS; i++) {
    const [ends, middle] = [k.bone(`rung${i}`), k.bone(`bow${i}`)];
    const r = k.on(`rung${i}`, ([x]) => [ends, middle, Math.max(0, 1 - (x / X) ** 2)]);
    r.tube([-1, -0.72, -0.36, 0, 0.36, 0.72, 1].map((t) => onRim(0, RUNG_AT, t * (X - 0.012))), 0.0145, wire, 6);
  }

  // The hub is a clock. It is always one minute to five.
  const face = -X + 0.032;
  const dial = (r: number, x: number): V3[] => Array.from({ length: 25 }, (_, i) => onRim((i / 24) * TAU, r, x));
  turned(b, [-X - 0.055, 0, 0], [face, 0, 0], [[0, 0], [0, 0.13], [0.25, 0.185], [0.7, 0.2], [1, 0.2], [1.08, 0.19], [1, 0.178]], surf(0x2b2f3a, 0.35, 0.1, 0.6), 24);
  b.fan(dial(0.18, face - 0.004).slice(0, 24), surf(0xfcfaf2, 0.35, 0, 0.5), { dir: [1, 0, 0] });
  const ink = surf(0x1c1e26, 0.6);
  for (let h = 0; h < 12; h++) b.box(onRim((h / 12) * TAU, 0.15, face), [0.004, h % 3 ? 0.03 : 0.045, h % 3 ? 0.009 : 0.016], ink, { rx: -(h / 12) * TAU });
  // Seen from the open side, which is where the hands go round the right way.
  const hand = (share: number, length: number, thick: number, s: typeof ink, x: number): void => {
    const a = Math.PI - share * TAU;
    b.box(onRim(a, length / 2 - 0.02, x), [0.004, length, thick], s, { rx: -a });
  };
  hand(4.983 / 12, 0.1, 0.018, ink, face + 0.004);
  hand(59 / 60, 0.15, 0.012, ink, face + 0.007);
  hand(0.61, 0.155, 0.005, surf(0xe0342b, 0.5), face + 0.01);
  turned(b, [face, 0, 0], [face + 0.018, 0, 0], [[0, 0.018], [1, 0.013], [1, 0]], surf(0xe0342b, 0.4), 10);

  // Employee of the month. There is only the one.
  const poster = k.on('poster');
  const [py, pz] = [0.8, 0];
  poster.within(place([-X + 0.018, py, pz]), () => {
    poster.box([0, 0, 0], [0.024, 0.46, 0.36], surf(0x7a4a26, 0.45, 0, 0.5), { bevel: 0.007 });
    poster.box([0.008, 0, 0], [0.018, 0.4, 0.3], paint(0xfdf8ea));
  });

  // Reminders.
  const colors = [0xffe14a, 0xff8fc0, 0x8fe0ff, 0xffe14a, 0xb6f27a, 0xffe14a, 0xffb257];
  for (let i = 0; i < NOTES; i++) {
    const n = k.on(`note${i}`);
    n.casts = false;
    const s = surf(colors[i]!, 0.9);
    // Stuck by its top edge; the rest is free to flap.
    const curl = (t: number): number => 0.03 * t * t;
    for (const dir of [1, -1]) {
      const rows = [0, 0.5, 1].map((t) => [-0.06, 0.06].map((z): V3 => [curl(t) + dir * 0.001, -t * 0.12, z]));
      n.grid(rows, s, { dir: [dir, 0, 0] });
      if (dir > 0) for (const t of [0.3, 0.52, 0.74]) n.quad([curl(t) + 0.0035, -t * 0.12, -0.04], [curl(t) + 0.0035, -t * 0.12, 0.035 - t * 0.02], [curl(t) + 0.004, -t * 0.12 - 0.007, 0.035 - t * 0.02], [curl(t) + 0.004, -t * 0.12 - 0.007, -0.04], ink, { dir: [1, 0, 0] });
    }
  }

  stand(k.on('stand'));
  return k.finish(
    {
      y0: 0.55,
      y1: 1.05,
      flank: ({ ctx, X: toX, Y, sx, sy, text }) => {
        const [x, y] = [toX(pz), Y(py)];
        // It hangs on the far side and faces this one, so what is written for that side has to be turned round.
        if (toX(1) > toX(0)) ctx.transform(-1, 0, 0, 1, 2 * x, 0);
        ctx.fillStyle = '#ffd34d';
        ctx.fillRect(x - 0.13 * sx, y - 0.13 * sy, 0.26 * sx, 0.23 * sy);
        text('EMPLOYEE', pz, py + 0.162, 0.05, '#c3272f', '900', 0.27);
        text('OF THE MONTH', pz, py - 0.142, 0.046, '#c3272f', '900', 0.27);
        // He sat for it between two meetings.
        const oval = (dx: number, dy: number, rx: number, ry: number, color: string): void => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.ellipse(x + dx * sx, y - dy * sy, rx * sx, ry * sy, 0, 0, TAU);
          ctx.fill();
        };
        oval(0, 0.012, 0.062, 0.088, '#4fbfae');
        for (const s of [-1, 1]) {
          oval(s * 0.032, 0.036, 0.028, 0.028, '#ffffff');
          oval(s * 0.032, 0.034, 0.011, 0.011, '#15161a');
        }
        ctx.fillStyle = '#23262f';
        ctx.fillRect(x - 0.024 * sx, y + 0.032 * sy, 0.048 * sx, 0.007 * sy);
      },
    },
    [YELLOW, 0xd3d9de, YELLOW, 0xffe14a, 0x2b2f3a],
    0.5,
  );
}

/** What it stood on, as far as it came along. It hangs from the axle and stays the right way up. */
function stand(b: PartBuilder): void {
  const frame = surf(0x2e8f86, 0.4, 0.05, 0.8);
  const torn = surf(0xb9bfc4, 0.3, 0.95);
  const x = -X - 0.12;
  turned(b, [-X - 0.05, 0, 0], [x - 0.05, 0, 0], [[0, 0.035], [0.35, 0.035], [0.36, 0.085], [0.95, 0.085], [1, 0.07], [1, 0]], frame, 14);
  turned(b, [x - 0.05, 0, 0], [x - 0.075, 0, 0], [[0, 0.04], [1, 0.034], [1, 0]], S.chrome, 6);
  const leg = (to: V3, isWhole: boolean): void => {
    b.tube([[x, -0.05, to[2] * 0.06], [x, to[1] * 0.55, to[2] * 0.55], to], 0.032, frame, 8);
    if (isWhole) return;
    // Metal that did not want to go.
    along(b, to, [to[0], to[1] - 0.05, to[2] * 1.07], (l) => {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU;
        const p = (da: number, y: number, r = 0.033): V3 => [Math.cos(a + da) * r, y, Math.sin(a + da) * r];
        for (const dir of [1, -1]) b.tri(p(-0.45, -0.004), p(0.45, -0.004), p(0.1, l * (0.5 + ((i * 5) % 7) / 6), 0.044), torn, { dir: [Math.cos(a) * dir, 0, Math.sin(a) * dir] });
      }
    });
  };
  leg([x - 0.02, -0.5, 0.21], false);
  leg([x + 0.01, -0.86, -0.36], true);
  b.tube([[x, -0.3, 0.126], [x - 0.05, -0.36, 0.0], [x, -0.33, -0.14]], 0.018, frame, 6);
  // It took its bolts, and some of the carpet.
  b.within(place([x + 0.01, -0.885, -0.375], 0.4), () => {
    b.box([0, 0, 0], [0.17, 0.022, 0.2], frame, { bevel: 0.005 });
    const pile = surf(0x5b6fa8, 0.98);
    const tuft = [[-0.17, -0.13], [-0.05, -0.19], [0.08, -0.15], [0.19, -0.17], [0.16, -0.02], [0.21, 0.12], [0.07, 0.18], [-0.06, 0.15], [-0.2, 0.17], [-0.15, 0.02]] as const;
    const at = (y: number, s: number): V3[] => tuft.map(([px, pz]): V3 => [px * s, y, pz * s]);
    b.fan(at(-0.012, 1), pile, { dir: [0, 1, 0] });
    b.fan(at(-0.04, 0.94), surf(0x3d3a38, 0.95), { dir: [0, -1, 0] });
    const [top, low] = [at(-0.012, 1), at(-0.04, 0.94)];
    top.forEach((p, i) => b.quad(p, top[(i + 1) % 10]!, low[(i + 1) % 10]!, low[i]!, pile, { out: [0, -0.026, 0] }));
    for (const [px, pz] of [[-0.055, -0.065], [0.055, 0.065]] as const) {
      turned(b, [px, 0.01, pz], [px, 0.03, pz], [[0, 0.018], [1, 0.018], [1, 0]], S.steel, 6);
      turned(b, [px, -0.036, pz], [px + 0.008, -0.13, pz], [[0, 0.0095], [0.95, 0.0095], [1, 0]], S.steel, 6);
    }
  });
  // The water cooler. The spout ends a hand's width from his mouth.
  const water = surf(0x58b7ee, 0.08, 0, 0.9);
  const [by, bz] = [0.4, 0.06];
  b.within(place([x - 0.12, by, bz], 0.14, 0, -0.1), () => {
    turned(b, [0, -0.2, 0], [0, 0.26, 0], [[-0.14, 0], [-0.14, 0.042], [0, 0.046], [0.1, 0.15], [0.16, 0.158], [0.34, 0.158], [0.37, 0.148], [0.4, 0.158], [0.6, 0.158], [0.63, 0.148], [0.66, 0.158], [0.92, 0.156], [1, 0.12], [1, 0]], (i) => (i < 3 ? surf(0xf2f4f5, 0.4) : water), 16);
    // Label.
    turned(b, [0, 0.0, 0], [0, 0.07, 0], [[0, 0.158], [0, 0.1605], [1, 0.1605], [1, 0.158]], surf(0xfdfdf8, 0.6), 16);
    b.tube([[0, -0.25, 0], [0.004, -0.31, -0.006], [0.05, -0.335, -0.03], [0.105, -0.335, -0.05]], 0.0135, S.chrome, 7);
  });
  for (const y of [0.31, 0.5]) b.tube(Array.from({ length: 9 }, (_, i): V3 => [x - 0.12 + (y - by) * 0.1 + Math.cos((i / 8) * TAU) * 0.166, y, bz + (y - by) * 0.14 + Math.sin((i / 8) * TAU) * 0.166]).slice(0, 8), 0.009, frame, 5, true);
  b.tube([[x, 0.05, 0], [x + 0.02, 0.24, 0.05], [x + 0.035, 0.52, 0.075]], 0.017, frame, 6);
}
