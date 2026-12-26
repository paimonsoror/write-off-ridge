import type { VehicleState } from '../../shared/contract.ts';
import { sampleLoop } from '../mesh/cabin.ts';
import type { CabinFrame } from '../mesh/cabin.ts';
import { clamp, lerp, smoothstep, steps } from '../mesh/geo.ts';
import type { V3 } from '../mesh/geo.ts';
import { PartBuilder, place } from '../mesh/part-builder.ts';
import type { PartData } from '../mesh/part-builder.ts';
import { surf } from '../mesh/surfaces.ts';
import type { Surf } from '../mesh/surfaces.ts';
import { BONE, GRAIN } from './cockpit-materials.ts';
import type { CabinLight } from './cockpit-materials.ts';
import { GaugeSheet } from './gauge-sheet.ts';
import type { Cell, DialStyle, GaugeData, RGB, Scale } from './gauge-sheet.ts';

/** What a dial may show. */
export type Reading = Pick<VehicleState, 'speedKmh' | 'rpm01' | 'brakeHeat01'>;

export interface Dial {
  bone: number;
  at: V3;
  tilt: number;
  turn: number;
  /** Needle angle in degrees at 0 and at 1. */
  from: number;
  to: number;
  value01: (s: Reading) => number;
}

/** A finished interior: plain arrays plus the pivots its moving parts turn on. */
export interface CockpitData {
  cabin: PartData;
  /** How much daylight reaches each vertex. */
  shade: Float32Array;
  /** Vertices the bodywork's dents leave alone. */
  frozen: Uint8Array;
  /** Vertices of things lying on the dash: shoved about by dents, but never bent. */
  cargo: number[][];
  gauges: GaugeData;
  sheet: HTMLCanvasElement;
  light: CabinLight;
  eye: V3;
  /** `lock` is how far the wheel turns at full steer, radians. */
  wheel: { at: V3; tilt: number; lock: number };
  dials: Dial[];
  charm: V3;
  /** Bottom hinge of the dash panel that comes adrift. */
  flap: V3;
  visor: V3;
  mirror: V3;
  lever: { at: V3; pose: (gear: number) => readonly [number, number] };
}

export const m = (color: number, rough: number, metal = 0, grain: number = GRAIN.smooth): Surf => surf(color, rough, metal, grain);

export const C = {
  black: m(0x1c1d21, 0.72),
  soft: m(0x2b2d33, 0.86, 0, GRAIN.leather),
  recess: m(0x050506, 0.95),
  gloss: m(0x0c0d0f, 0.18),
  chrome: m(0xeef0f2, 0.1, 1),
  steel: m(0xb5b9be, 0.34, 0.95, GRAIN.metal),
  mirror: m(0xf4f7fa, 0.03, 1),
  rubber: m(0x101012, 0.9),
} as const;

const mirrorBone = (b: number): number =>
  b === BONE.doorR ? BONE.doorL : b === BONE.doorL ? BONE.doorR : b === BONE.visorR ? BONE.visorL : b === BONE.visorL ? BONE.visorR : b;

const MOVING: ReadonlySet<number> = new Set([BONE.wheel, BONE.charm, BONE.lever]);

export interface LiningStyle {
  pillar: Surf;
  roof: Surf;
  /** Door card, its padded insert, and the cap along the window. */
  card: Surf;
  insert: Surf;
  cap: Surf;
  floorSurf: Surf;
  floor: number;
  /** How the windows open. */
  opener: 'crank' | 'switch' | 'strap';
  /** Front edge of the door opening. */
  doorZ: number;
}

export class CockpitKit {
  readonly b = new PartBuilder();
  readonly sheet: GaugeSheet;
  readonly frame: CabinFrame;
  readonly eye: V3;
  readonly dials: Dial[] = [];
  private floor = -0.4;

  constructor(frame: CabinFrame, eye: V3, digitFont?: string) {
    this.frame = frame;
    this.eye = eye;
    this.sheet = new GaugeSheet(digitFont);
    this.b.mapMirrored = mirrorBone;
    this.b.casts = false;
  }

  part(bone: number, fn: () => void): void {
    const before = this.b.tag;
    this.b.tag = bone;
    fn();
    this.b.tag = before;
  }

  /** Loose items on the dash. */
  cargo(fn: () => void): void {
    this.part(BONE.dash + 0.25, fn);
  }

  /** Inside of the door at a given z, right-hand side. */
  wallX(z: number): number {
    return this.waistAt(z)[0];
  }

  waistAt(z: number): V3 {
    const { waist } = this.frame;
    if (z <= waist[0]![2]) return waist[0]!;
    for (let i = 0; i + 1 < waist.length; i++) {
      const [a, b] = [waist[i]!, waist[i + 1]!];
      if (z <= b[2]) {
        const t = (z - a[2]) / (b[2] - a[2] || 1);
        return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), z];
      }
    }
    return waist[waist.length - 1]!;
  }

  /** Bottom edge of the windscreen, inside. */
  cowlAt(x: number): V3 {
    const p = sampleLoop(this.frame.cowl, Math.abs(x));
    return [x, p[1], p[2]];
  }

  // ------------------------------------------------------------------ shell

  /** Pillars, headlining, door cards, floor: whatever is not dashboard. */
  lining(o: LiningStyle): void {
    const { b, frame, eye } = this;
    this.floor = o.floor;
    const far = eye[2] + 0.1;
    b.tag = BONE.fixed;
    b.mirrored(() => {
      for (const f of frame.liner) {
        if (Math.min(...f.quad.map((p) => p[2])) > far) continue;
        // The window sill leaves with the door.
        const mid = f.quad.reduce((sum, p) => sum + p[2] / 4, 0);
        const isSill = mid > o.doorZ && f.quad.every((p) => p[1] < this.waistAt(mid)[1] + 0.06 && p[0] > this.waistAt(mid)[0] - 0.08);
        b.tag = isSill ? BONE.doorR : BONE.fixed;
        b.quad(...f.quad, f.kind === 'roof' ? o.roof : f.kind === 'foot' || f.kind === 'reveal' ? C.black : o.pillar, { dir: f.dir });
      }
      b.tag = BONE.fixed;
      const front = frame.waist[0]![2];
      const zs = [...steps(front, o.doorZ, 0.14).slice(0, -1), ...steps(o.doorZ, far, 0.14)];
      const { floor } = o;
      const section: [number, number][] = [[0.004, 0.006], [-0.026, 0.004], [-0.036, -0.014], [-0.034, -0.05], [-0.05, -0.066], [-0.05, -0.19], [-0.036, -0.21], [-0.036, -1]];
      const cards = zs.map((z) => {
        const [x, y] = this.waistAt(z);
        return section.map(([dx, dy]): V3 => [x + dx, dy === -1 ? floor : y + dy, z]);
      });
      const rows = [o.cap, o.cap, o.cap, o.card, o.insert, o.card, o.card];
      for (let i = 0; i + 1 < cards.length; i++) {
        const isDoor = (zs[i]! + zs[i + 1]!) / 2 > o.doorZ;
        this.part(isDoor ? BONE.doorR : BONE.fixed, () => b.grid([cards[i]!, cards[i + 1]!], (_, j) => rows[j]!, { dir: [-1, 0.2, 0] }));
      }
      // Door furniture, where the eye falls when it looks down and sideways.
      const zA = clamp(eye[2] - 0.34, o.doorZ + 0.24, 9);
      const [wx, wy] = this.waistAt(zA);
      this.part(BONE.doorR, () => {
        b.box([wx - 0.075, wy - 0.17, zA + 0.05], [0.06, 0.045, 0.36], o.cap, { bevel: 0.014 });
        const handle = zA - 0.2;
        const hx = this.wallX(handle) - 0.05;
        b.box([hx, wy - 0.1, handle], [0.008, 0.05, 0.12], C.recess, { bevel: 0.002 });
        b.box([hx - 0.008, wy - 0.1, handle], [0.01, 0.018, 0.1], C.chrome, { bevel: 0.004 });
        if (o.opener === 'crank') {
          b.within(place([hx + 0.002, wy - 0.24, zA - 0.05], 0, -Math.PI / 2), () => {
            b.lathe([[0.03, 0], [0.03, 0.018], [0, 0.024]].reverse() as [number, number][], 10, C.chrome);
            b.box([0.045, -0.02, 0.028], [0.1, 0.014, 0.008], C.chrome, { bevel: 0.003, rz: -0.4 });
            b.box([0.09, -0.04, 0.045], [0.022, 0.022, 0.03], C.black, { bevel: 0.005 });
          });
        } else if (o.opener === 'switch') {
          for (const k of [0, 1]) b.box([wx - 0.075, wy - 0.144, zA - 0.06 + k * 0.035], [0.022, 0.012, 0.024], C.gloss, { bevel: 0.003 });
        } else {
          b.box([hx - 0.006, wy - 0.13, zA + 0.02], [0.008, 0.026, 0.24], C.rubber, { bevel: 0.003 });
        }
      });
      // Sill behind the card, so a missing door shows bodywork rather than daylight.
      const sill = (y: number, dx: number): V3[] => zs.map((z): V3 => [this.wallX(z) + dx, y, z]);
      b.grid([sill(floor, -0.01), sill(floor + 0.14, 0), sill(floor + 0.15, 0.09)], C.black, { dir: [-1, 1, 0] });
      const w = this.wallX(eye[2]);
      b.quad([0, floor, front], [w, floor, front], [w, floor, far], [0, floor, far], o.floorSurf, { dir: [0, 1, 0] });
    });
  }

  /**
   * Dashboard swept from door to door. `section` lists [z, y] from the windscreen toward the driver
   * and then down; the first point is always the glass itself.
   */
  dash(xs: readonly number[], section: (x: number) => readonly (readonly [number, number])[], finish: (row: number, x: number) => Surf): void {
    const { b, frame } = this;
    const corner = frame.cowl[frame.cowl.length - 1]!;
    const all = [-corner[0], ...xs.filter((x) => Math.abs(x) < corner[0] - 0.02), corner[0]];
    const cols = all.map((x, i): V3[] => {
      const isEnd = i === 0 || i === all.length - 1;
      const glass = this.cowlAt(x);
      const points = section(clamp(x, -corner[0] + 0.03, corner[0] - 0.03));
      return [
        [x, glass[1] - 0.004, glass[2]],
        ...points.map(([z, y], k): V3 => {
          const zz = Math.max(z, glass[2] + 0.012 * (k + 1));
          const wall = this.wallX(zz) - (y > this.waistAt(zz)[1] - 0.012 ? 0.012 : 0.03);
          return [isEnd ? Math.sign(x) * wall : clamp(x, -wall, wall), y, zz];
        }),
      ];
    });
    this.part(BONE.dash, () => {
      for (let i = 0; i + 1 < cols.length; i++) {
        const mid = (all[i]! + all[i + 1]!) / 2;
        for (let j = 0; j + 1 < cols[i]!.length; j++) {
          const [p, q, r, s] = [cols[i]![j]!, cols[i]![j + 1]!, cols[i + 1]![j + 1]!, cols[i + 1]![j]!];
          b.quad(p, q, r, s, finish(j, mid), { in: [mid, (p[1] + q[1]) / 2 + 0.5, (p[2] + q[2]) / 2 + 0.7] });
        }
      }
      // Close off the footwell below.
      const lows = cols.map((c) => c[c.length - 1]!);
      b.grid([lows, lows.map((p): V3 => [p[0], this.floor, p[2] - 0.2])], C.recess, { dir: [0, 0, 1] });
    });
  }

  // ------------------------------------------------------------------ instruments

  /** Housing round a dial: a short tube with a lip. */
  pod(at: V3, tilt: number, turn: number, radius: number, depth: number, s: Surf, lip: Surf = s): void {
    this.part(BONE.dash, () =>
      this.b.within(place(at, tilt, turn), () => {
        this.b.lathe([[-0.05, radius * 1.13], [depth, radius * 1.13]], 22, s);
        this.b.lathe([[depth, radius * 1.13], [depth + 0.005, radius * 1.08], [depth, radius * 1.02]], 22, lip);
        this.b.lathe([[depth, radius * 1.02], [0, radius * 0.99]], 22, C.black);
      }),
    );
  }

  dial(
    cell: Cell,
    bone: number,
    at: V3,
    tilt: number,
    turn: number,
    radius: number,
    scale: Scale,
    style: DialStyle,
    needle: RGB,
    value01: (s: Reading) => number,
  ): void {
    this.sheet.drawDial(cell, scale, style);
    this.sheet.disc(cell, at, tilt, turn, radius);
    this.sheet.needle(bone, radius * 0.86, radius * 0.075, needle);
    this.dials.push({ bone, at, tilt, turn, from: scale.from, to: scale.to, value01 });
  }

  // ------------------------------------------------------------------ fittings

  /** Rectangular air vent with slats. */
  vent(at: V3, w: number, h: number, tilt: number, turn = 0, frame: Surf = C.black, slats = 4): void {
    const { b } = this;
    this.part(BONE.dash, () =>
      b.within(place(at, tilt, turn), () => {
        const t = 0.006;
        for (const s of [-1, 1]) {
          b.box([(s * (w - t)) / 2, 0, 0], [t, h, 0.016], frame, { bevel: 0.002 });
          b.box([0, (s * (h - t)) / 2, 0], [w, t, 0.016], frame, { bevel: 0.002 });
        }
        b.quad([-w / 2, -h / 2, -0.004], [w / 2, -h / 2, -0.004], [w / 2, h / 2, -0.004], [-w / 2, h / 2, -0.004], C.recess, { dir: [0, 0, 1] });
        for (let i = 0; i < slats; i++) b.box([0, -h / 2 + ((i + 1) * h) / (slats + 1), 0.001], [w - t * 2, 0.0025, 0.01], frame, { rx: 0.35 });
      }),
    );
  }

  /** Round eyeball vent. */
  roundVent(at: V3, r: number, tilt: number, turn = 0, ring: Surf = C.black): void {
    const { b } = this;
    this.part(BONE.dash, () =>
      b.within(place(at, tilt, turn), () => {
        b.lathe([[0, r * 1.12], [0.01, r * 1.1], [0.012, r * 0.94], [0.002, r * 0.86]], 16, ring);
        b.lathe([[0.001, r * 0.88], [0.001, 0]], 16, C.recess);
        for (const k of [-0.45, 0, 0.45]) b.box([0, k * r, 0.004], [r * 1.6 * Math.sqrt(1 - k * k), 0.003, 0.008], C.black);
      }),
    );
  }

  /** Turned knob pointing at the driver. */
  knob(at: V3, r: number, depth: number, tilt: number, turn = 0, s: Surf = C.black, cap: Surf = C.chrome): void {
    this.b.within(place(at, tilt, turn), () => {
      this.b.lathe([[0, r * 1.05], [depth, r * 0.92]], 10, s);
      this.b.lathe([[depth, r * 0.92], [depth + 0.001, r * 0.55], [depth + 0.001, 0]], 10, cap);
    });
  }

  /** Rocker or push button, a little box with an optional lit bar. */
  button(at: V3, w: number, h: number, tilt: number, turn = 0, s: Surf = C.black, lit?: RGB): void {
    this.part(BONE.dash, () => this.b.box(at, [w, h, 0.012], s, { bevel: 0.0025, rx: tilt, ry: turn }));
    if (lit) {
      const p = place(at, tilt, turn)([0, h * 0.28, 0.0068]);
      this.sheet.patch(p, tilt, turn, w * 0.6, h * 0.16, lit);
    }
  }

  /** Rim and column. Spokes and pad are up to the car; model them about the wheel's own centre. */
  rim(path: readonly V3[], r: number, s: Surf | ((i: number) => Surf), sides = 8): void {
    this.part(BONE.wheel, () => {
      if (typeof s !== 'function') return this.b.tube(path, r, s, sides, true);
      // Split into coloured lengths that share their end rings.
      const n = path.length;
      for (let i = 0; i < n; i++) {
        const arc = [path[i]!, path[(i + 1) % n]!];
        const a = path[(i + n - 1) % n]!;
        const d = path[(i + 2) % n]!;
        this.b.grid([ringAt(a, arc[0]!, arc[1]!, r, sides), ringAt(arc[0]!, arc[1]!, d, r, sides)], s(i), { out: [(arc[0]![0] + arc[1]![0]) / 2, (arc[0]![1] + arc[1]![1]) / 2, 0] });
      }
    });
  }

  column(at: V3, tilt: number, s: Surf = C.black): void {
    this.part(BONE.dash, () =>
      this.b.within(place(at, -tilt), () => {
        this.b.box([0, -0.01, -0.13], [0.09, 0.08, 0.18], s, { bevel: 0.018 });
        for (const side of [-1, 1]) {
          this.b.tube([[side * 0.04, 0.005, -0.07], [side * 0.15, 0.03, -0.055]], 0.006, C.black, 5);
          this.b.box([side * 0.165, 0.034, -0.053], [0.045, 0.016, 0.014], C.black, { bevel: 0.004 });
        }
      }),
    );
  }

  /** Box whose front face sits exactly on a mount, for screens and control panels. */
  slab(at: V3, tilt: number, turn: number, size: V3, s: Surf, bevel = 0.005): void {
    this.part(BONE.dash, () => this.b.within(place(at, tilt, turn), () => this.b.box([0, 0, -size[2] / 2], size, s, { bevel })));
  }

  mirror(at: V3, w = 0.17, h = 0.046, body: Surf = C.black): void {
    const { b } = this;
    this.part(BONE.mirror, () => {
      const aim = (-0.5 * this.eye[0]) / Math.max(0.3, this.eye[2] - at[2]);
      b.tube([at, [at[0], at[1] - 0.02, at[2] + 0.03]], 0.006, body, 5);
      b.within(place([at[0], at[1] - 0.03, at[2] + 0.045], 0.08, -aim), () => {
        b.box([0, 0, 0], [w, h, 0.022], body, { bevel: 0.009 });
        b.quad([-w * 0.46, -h * 0.38, 0.0125], [w * 0.46, -h * 0.38, 0.0125], [w * 0.46, h * 0.38, 0.0125], [-w * 0.46, h * 0.38, 0.0125], C.mirror, { dir: [0, 0, 1] });
      });
    });
  }

  /** Pair of sun visors folded up against the headlining. */
  visors(at: V3, w: number, depth: number, s: Surf): void {
    const { b } = this;
    b.tag = BONE.visorR;
    b.mirrored(() => {
      b.box([at[0], at[1] - 0.006, at[2] + depth / 2], [w, 0.016, depth], s, { bevel: 0.006 });
      b.tube([[at[0] - w / 2 - 0.01, at[1] - 0.002, at[2]], [at[0] + w / 2 + 0.01, at[1] - 0.002, at[2]]], 0.005, C.steel, 5);
    });
    b.tag = BONE.fixed;
  }

  /** Passenger seat, slid well forward so that it can be seen from the driver's. */
  seat(x: number, z: number, h: number, main: Surf, insert: Surf, headrest = true): void {
    const { b, floor } = this;
    this.part(BONE.fixed, () => {
      const y = floor + 0.2;
      b.box([x, y, z - 0.03], [0.3, 0.13, 0.46], insert, { bevel: 0.035 });
      for (const s of [-1, 1]) b.box([x + s * 0.19, y + 0.025, z - 0.03], [0.1, 0.15, 0.47], main, { bevel: 0.04 });
      b.within(place([x, y + 0.02, z + 0.2], 0.2), () => {
        b.box([0, h / 2, 0], [0.3, h, 0.1], insert, { bevel: 0.03 });
        for (const s of [-1, 1]) b.box([s * 0.19, h * 0.45, -0.02], [0.1, h * 0.9, 0.14], main, { bevel: 0.045 });
        b.box([0, h + 0.02, 0], [0.36, 0.09, 0.11], main, { bevel: 0.035 });
        if (headrest) b.box([0, h + 0.13, -0.005], [0.22, 0.11, 0.08], main, { bevel: 0.03 });
      });
    });
  }

  // ------------------------------------------------------------------ finish

  build(o: Omit<CockpitData, 'cabin' | 'shade' | 'frozen' | 'cargo' | 'gauges' | 'sheet' | 'light' | 'eye' | 'dials'> & { dashFace: number }): CockpitData {
    const { frame, eye, floor } = this;
    const cabin = this.b.build();
    const n = cabin.position.length / 3;
    const shade = new Float32Array(n);
    const frozen = new Uint8Array(n);
    const cargo: number[][] = [[], []];
    const waist = this.waistAt(o.dashFace);
    const header = frame.header[0]!;
    const { position: p, normal, surf: s } = cabin;
    for (let i = 0; i < n; i++) {
      const [y, z] = [p[i * 3 + 1]!, p[i * 3 + 2]!];
      const bone = Math.round(s[i * 4 + 3]!);
      if (bone !== s[i * 4 + 3]) cargo[p[i * 3]! < 0 ? 0 : 1]!.push(i);
      const isMoving = MOVING.has(bone);
      // Dials do not dent, so neither does the panel they sit in; it shifts bodily instead.
      if ((isMoving && bone !== BONE.doorR && bone !== BONE.doorL) || (bone === BONE.dash && z > o.dashFace - 0.16)) frozen[i] = 1;
      if (isMoving) {
        shade[i] = 0.92;
        continue;
      }
      const low = smoothstep(floor, waist[1] + 0.03, y);
      let light = 0.16 + 0.94 * low ** 1.5;
      if (z < o.dashFace && y > waist[1] - 0.05) light = 1.15;
      if (y > waist[1] + 0.12) light = lerp(0.95, 0.74, smoothstep(waist[1] + 0.12, header[1], y));
      // Faces turned down or away from the glass see mostly shadow.
      light *= 1 - 0.4 * clamp(-normal[i * 3 + 1]!, 0, 1) * (y > waist[1] + 0.12 ? 0.3 : 1);
      if (normal[i * 3 + 2]! < -0.5 && y < waist[1]) light *= 0.7;
      shade[i] = light;
    }
    return {
      ...o,
      cabin,
      shade,
      frozen,
      cargo,
      gauges: this.sheet.build(),
      sheet: this.sheet.canvas,
      light: {
        halfWidth: waist[0],
        headerZ: header[2],
        cowlZ: frame.cowl[0]![2],
        rearZ: eye[2] + 0.35,
        roofY: header[1],
        waistY: waist[1],
      },
      eye,
      dials: this.dials,
    };
  }
}

/** Circle of points round `b`, square to the bend between its neighbours. */
function ringAt(a: V3, b: V3, c: V3, r: number, sides: number): V3[] {
  const t: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const l = Math.hypot(t[0], t[1]) || 1;
  // Wheels are flat, so the wheel's own axis always works as one of the ring's axes.
  const u: V3 = [t[1] / l, -t[0] / l, 0];
  return Array.from({ length: sides + 1 }, (_, k): V3 => {
    const f = (k / sides) * Math.PI * 2;
    return [b[0] + u[0] * Math.cos(f) * r, b[1] + u[1] * Math.cos(f) * r, b[2] + Math.sin(f) * r];
  });
}

/** Evenly spaced points on a circle about +Z. */
export function circle(r: number, n: number, z = 0): V3[] {
  return Array.from({ length: n }, (_, i): V3 => [Math.sin((i / n) * Math.PI * 2) * r, Math.cos((i / n) * Math.PI * 2) * r, z]);
}
