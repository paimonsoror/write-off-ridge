import { clamp, lerp, steps } from './geo.ts';
import type { Curve, V3 } from './geo.ts';
import type { PartBuilder } from './part-builder.ts';
import { S } from './surfaces.ts';
import type { Surf } from './surfaces.ts';

export interface Arch {
  z: number;
  y: number;
  r: number;
}

/** A line running round the body at height `y(z)`. `gap` makes it a shut-line; `crisp` a hard crease. */
export interface RowLine {
  id: string;
  y: Curve;
  crisp?: boolean;
  gap?: boolean;
}

/**
 * Lower body as a skin wrapped round a plan outline. `s` runs from the nose centre (0), round the
 * right-hand corner, along the side and round to the tail centre (`length`). Height insets give
 * nose rake, tumblehome and tuck-under.
 */
export interface ShellDef {
  zf: number;
  zr: number;
  /** Half width along the car. */
  hw: Curve;
  /** How far the nose / tail sweeps back at its corners. */
  bowF: number;
  bowR: number;
  /** Plan corner radii. */
  rF: number;
  rR: number;
  bottom: Curve;
  top: Curve;
  lines: readonly RowLine[];
  /** Inset from the outline at height y: sides, nose, tail. */
  side: (y: number, z: number) => number;
  front: (y: number) => number;
  rear: (y: number) => number;
  /** Shoulder radius where the sides roll into the deck. */
  edge: number;
  arches: readonly Arch[];
  gapWidth: number;
  /** Tallest skin cell, metres. */
  rowStep?: number;
}

export interface ColumnCut {
  id: string;
  /** Position along the outline: give one. */
  z?: number;
  frontX?: number;
  rearX?: number;
  s?: number;
  gap?: boolean;
}

export interface Column {
  s: number;
  x: number;
  z: number;
  bottom: number;
}

export interface Cell {
  s: number;
  x: number;
  z: number;
  y: number;
  gapRow: string | null;
  gapCol: string | null;
  above(id: string): boolean;
}

export type SkinPick = (c: Cell) => { part: PartBuilder; surf: Surf } | 'groove' | null;

interface OutlinePoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
}

const EDGE_PHI = [0, 0.6, 1.1, Math.PI / 2];

export class Shell {
  readonly def: ShellDef;
  readonly length: number;
  /** Middle of the front and rear plan corners: where deck front edges become side edges. */
  readonly cornerF: number;
  readonly cornerR: number;
  readonly columns: Column[] = [];
  private readonly outline: OutlinePoint[] = [];
  private readonly colGaps: { id: string; s: number }[] = [];
  private readonly cutS = new Map<string, number>();
  private readonly rows: { frac: number; line: number }[] = [];
  private readonly lines: { id: string; y: Curve; crisp: boolean; gapBelow: string | null }[] = [];

  constructor(def: ShellDef, cuts: readonly ColumnCut[], step = 0.085) {
    this.def = def;
    this.buildOutline();
    this.length = this.outline[this.outline.length - 1]!.s;
    this.cornerF = this.cornerS(true);
    this.cornerR = this.cornerS(false);
    this.buildColumns(cuts, step);
    this.buildRows();
  }

  private buildOutline(): void {
    const { hw, zf, zr, bowF, bowR, rF, rR } = this.def;
    const raw: [number, number][] = [];
    const end = (front: boolean): [number, number][] => {
      const zEnd = front ? zf : zr;
      const dir = front ? 1 : -1;
      const bow = (front ? bowF : bowR) * dir;
      const r = front ? rF : rR;
      const zc = zEnd + bow;
      const xc = hw(zc);
      const pts: [number, number][] = [];
      const at = (x: number): [number, number] => [x, zEnd + bow * (x / xc) ** 2];
      const x1 = xc - r;
      for (let i = 0; i <= 24; i++) pts.push(at((x1 * i) / 24));
      const a = pts[pts.length - 1]!;
      const b: [number, number] = [hw(zc + dir * r), zc + dir * r];
      for (let i = 1; i <= 16; i++) {
        const t = i / 16;
        const k = (1 - t) * (1 - t);
        const m = 2 * t * (1 - t);
        pts.push([k * a[0] + m * xc + t * t * b[0], k * a[1] + m * zc + t * t * b[1]]);
      }
      return pts;
    };
    const f = end(true);
    const r = end(false).reverse();
    raw.push(...f);
    const z0 = f[f.length - 1]![1];
    const z1 = r[0]![1];
    for (let i = 1; i < 240; i++) {
      const z = lerp(z0, z1, i / 240);
      raw.push([hw(z), z]);
    }
    raw.push(...r);
    let s = 0;
    for (let i = 0; i < raw.length; i++) {
      const p = raw[i]!;
      const a = raw[Math.max(0, i - 1)]!;
      const b = raw[Math.min(raw.length - 1, i + 1)]!;
      if (i > 0) s += Math.hypot(p[0] - a[0], p[1] - a[1]);
      const tx = b[0] - a[0];
      const tz = b[1] - a[1];
      const l = Math.hypot(tx, tz) || 1;
      this.outline.push({ x: p[0], z: p[1], nx: tz / l, nz: -tx / l, s });
    }
    this.outline[0]!.nx = 0;
    this.outline[0]!.nz = -1;
    this.outline[raw.length - 1]!.nx = 0;
    this.outline[raw.length - 1]!.nz = 1;
  }

  private cornerS(front: boolean): number {
    let best = 0;
    let bestScore = Infinity;
    for (const p of this.outline) {
      if (front !== p.z < (this.def.zf + this.def.zr) / 2) continue;
      const score = Math.abs(p.nx - Math.abs(p.nz));
      if (score < bestScore) {
        bestScore = score;
        best = p.s;
      }
    }
    return best;
  }

  private search(value: number, key: 'z' | 's'): OutlinePoint {
    const o = this.outline;
    let lo = 0;
    let hi = o.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (o[mid]![key] <= value) lo = mid;
      else hi = mid;
    }
    const a = o[lo]!;
    const b = o[hi]!;
    const t = clamp((value - a[key]) / (b[key] - a[key] || 1), 0, 1);
    const nx = lerp(a.nx, b.nx, t);
    const nz = lerp(a.nz, b.nz, t);
    const l = Math.hypot(nx, nz) || 1;
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), nx: nx / l, nz: nz / l, s: lerp(a.s, b.s, t) };
  }

  sAtZ(z: number): number {
    return this.search(z, 'z').s;
  }

  sAtFrontX(x: number): number {
    return this.sAtX(x, true);
  }

  sAtRearX(x: number): number {
    return this.sAtX(x, false);
  }

  private sAtX(x: number, front: boolean): number {
    const o = this.outline;
    const n = o.length;
    for (let i = 0; i + 1 < n; i++) {
      const a = o[front ? i : n - 1 - i]!;
      const b = o[front ? i + 1 : n - 2 - i]!;
      if (b.x >= x) return lerp(a.s, b.s, clamp((x - a.x) / (b.x - a.x || 1), 0, 1));
    }
    throw new Error(`No outline point at x=${x}`);
  }

  cut(id: string): number {
    const s = this.cutS.get(id);
    if (s === undefined) throw new Error(`Unknown cut ${id}`);
    return s;
  }

  /** Id of the shut-line filling the span between two neighbouring stations, if any. */
  gapBetween(s0: number, s1: number): string | null {
    if (Math.abs(s1 - s0) > this.def.gapWidth * 1.3) return null;
    const mid = (s0 + s1) / 2;
    return this.colGaps.find((g) => Math.abs(g.s - mid) < this.def.gapWidth * 0.25)?.id ?? null;
  }

  isCutBetween(id: string, s0: number, s1: number): boolean {
    return this.gapBetween(s0, s1) === id;
  }

  plan(s: number): OutlinePoint {
    return this.search(s, 's');
  }

  topAt(s: number): number {
    return this.def.top(this.plan(s).z);
  }

  /** Point on the skin. `off` moves it straight out from the body. */
  point(s: number, y: number, off = 0): V3 {
    const p = this.plan(clamp(s, 0, this.length));
    const d = this.def;
    let inset = p.nx * p.nx * d.side(y, p.z) + p.nz * p.nz * (p.z < 0 ? d.front(y) : d.rear(y));
    const top = d.top(p.z);
    if (y > top - d.edge) {
      const t = clamp((y - (top - d.edge)) / d.edge, 0, 1);
      inset += d.edge * (1 - Math.sqrt(1 - t * t));
    }
    const k = off - inset;
    return [p.x + p.nx * k, y, p.z + p.nz * k];
  }

  sidePoint(z: number, y: number, off = 0): V3 {
    return this.point(this.sAtZ(z), y, off);
  }

  topPoint(s: number): V3 {
    return this.point(s, this.topAt(s));
  }

  /** Arch angles from front to back, plus where the arc meets the sill. */
  archAngles(arch: Arch, segments = 14): number[] {
    const [a0, a1] = [-1, 1].map((side) => {
      let a = 0;
      // The sill height depends on where the arc lands, so settle it by iteration.
      for (let i = 0; i < 8; i++) a = Math.asin(clamp((this.def.bottom(arch.z + side * arch.r * Math.cos(a)) - arch.y) / arch.r, 0, 0.95));
      return a;
    }) as [number, number];
    return steps(a0, Math.PI - a1, (Math.PI - a0 - a1) / segments);
  }

  private buildColumns(cuts: readonly ColumnCut[], step: number): void {
    const { arches, bottom, gapWidth } = this.def;
    // Where stations nearly coincide the higher rank survives: structure, then shut-lines, then the rest.
    const marks: { s: number; rank: number }[] = [0, this.cornerF, this.cornerR, this.length].map((s) => ({ s, rank: 3 }));
    // Extra stations through the plan corners keep them round.
    for (const [mid, front] of [[this.cornerF, true], [this.cornerR, false]] as const) {
      const r = (front ? this.def.rF : this.def.rR) * 0.8;
      for (const k of [-1, -0.5, 0.5, 1]) marks.push({ s: mid + k * r, rank: 0 });
    }
    for (const c of cuts) {
      const s =
        c.s ?? (c.z !== undefined ? this.sAtZ(c.z) : c.frontX !== undefined ? this.sAtFrontX(c.frontX) : this.sAtRearX(c.rearX!));
      this.cutS.set(c.id, s);
      if (c.gap) {
        marks.push({ s: s - gapWidth / 2, rank: 2 }, { s: s + gapWidth / 2, rank: 2 });
        this.colGaps.push({ id: c.id, s });
      } else marks.push({ s, rank: 1 });
    }
    const arcs = arches.map((a) => {
      const angles = this.archAngles(a);
      const z0 = a.z - a.r * Math.cos(angles[0]!);
      const z1 = a.z - a.r * Math.cos(angles[angles.length - 1]!);
      return { a, angles, z0, z1, s0: this.sAtZ(z0), s1: this.sAtZ(z1) };
    });
    for (const arc of arcs) marks.push({ s: arc.s0, rank: 3 }, { s: arc.s1, rank: 3 });
    marks.sort((p, q) => p.s - q.s);
    const kept: { s: number; rank: number }[] = [];
    for (const m of marks) {
      const last = kept[kept.length - 1];
      if (!last || m.s - last.s > gapWidth * 0.6) kept.push(m);
      else if (m.rank > last.rank) kept[kept.length - 1] = m;
    }
    const unique = kept.map((m) => m.s);
    const inArch = (s: number) => arcs.find((r) => s > r.s0 + 1e-4 && s < r.s1 - 1e-4);
    const put = (s: number, b?: number): void => {
      const p = this.plan(s);
      this.columns.push({ s, x: p.x, z: p.z, bottom: b ?? bottom(p.z) });
    };
    for (let i = 0; i < unique.length; i++) {
      const s = unique[i]!;
      if (inArch(s)) continue;
      const arc = arcs.find((r) => Math.abs(r.s0 - s) < 1e-6);
      put(s);
      if (arc) {
        const { a, angles } = arc;
        const inner = unique.filter((m) => m > arc.s0 + 1e-4 && m < arc.s1 - 1e-4);
        const stations = angles.map((t) => this.sAtZ(a.z - a.r * Math.cos(t)));
        // Cuts inside an arch replace the nearest arc station so shut-lines stay straight.
        for (const m of inner) {
          let k = 1;
          for (let j = 1; j < stations.length - 1; j++) if (Math.abs(stations[j]! - m) < Math.abs(stations[k]! - m)) k = j;
          if (Math.abs(stations[k]! - m) < 0.02) stations[k] = m;
          else stations.push(m);
        }
        stations.sort((p, q) => p - q);
        for (const st of stations) {
          const z = this.plan(st).z;
          put(st, a.y + Math.sqrt(Math.max(0, a.r * a.r - (z - a.z) ** 2)));
        }
        continue;
      }
      const next = unique[i + 1];
      if (next === undefined || inArch((s + next) / 2)) continue;
      const fill = steps(s, next, step);
      for (let k = 1; k < fill.length - 1; k++) put(fill[k]!);
    }
  }

  private buildRows(): void {
    const { lines, gapWidth } = this.def;
    for (const l of lines) {
      if (l.gap) {
        this.lines.push({ id: l.id, y: (z) => l.y(z) - gapWidth / 2, crisp: !!l.crisp, gapBelow: null });
        this.lines.push({ id: l.id, y: (z) => l.y(z) + gapWidth / 2, crisp: !!l.crisp, gapBelow: l.id });
      } else this.lines.push({ id: l.id, y: l.y, crisp: !!l.crisp, gapBelow: null });
    }
    const zs = steps(this.def.zf, this.def.zr, 0.3);
    const yAt = (i: number, z: number): number =>
      i < 0 ? this.def.bottom(z) : i < this.lines.length ? this.lines[i]!.y(z) : this.def.top(z) - this.def.edge;
    for (let i = 0; i <= this.lines.length; i++) {
      let tallest = 0;
      for (const z of zs) tallest = Math.max(tallest, yAt(i, z) - yAt(i - 1, z));
      const n = Math.max(1, Math.round(tallest / (this.def.rowStep ?? 0.095)));
      for (let k = 0; k < n; k++) this.rows.push({ frac: k / n, line: i });
    }
    this.rows.push({ frac: 1, line: this.lines.length });
    for (let k = 1; k < EDGE_PHI.length; k++) this.rows.push({ frac: k, line: this.lines.length + 1 });
  }

  /** Row heights for a column, squeezed upward where a wheel arch cuts into it. */
  rowHeights(col: Column): number[] {
    const n = this.lines.length;
    const { edge } = this.def;
    const top = this.def.top(col.z);
    const cap = top - edge;
    const eps = Math.min(0.012, Math.max(0.001, (cap - col.bottom) / (n + 3)));
    const y = [col.bottom];
    for (let i = 0; i < n; i++) {
      const gap = this.lines[i]!.gapBelow ? this.def.gapWidth : eps;
      y.push(Math.max(y[i]! + Math.min(gap, eps), Math.min(this.lines[i]!.y(col.z), cap - eps * (n - i))));
    }
    y.push(cap);
    return this.rows.map((r) =>
      r.line > n ? cap + edge * Math.sin(EDGE_PHI[r.frac]!) : lerp(y[r.line]!, y[r.line + 1]!, r.frac),
    );
  }

  skin(groove: PartBuilder, pick: SkinPick): void {
    const cols = this.columns;
    const heights = cols.map((c) => this.rowHeights(c));
    const n = this.lines.length;
    for (let i = 0; i + 1 < cols.length; i++) {
      const [a, b] = [cols[i]!, cols[i + 1]!];
      if (b.s - a.s < 1e-6) continue;
      const s = (a.s + b.s) / 2;
      const gapCol = this.gapBetween(a.s, b.s);
      let smooth = 0;
      for (let r = 0; r + 1 < this.rows.length; r++) {
        const line = this.rows[r]!.line;
        if (this.rows[r]!.frac === 0 && line > 0 && line <= n && this.lines[line - 1]!.crisp) smooth++;
        const [ya0, ya1, yb0, yb1] = [heights[i]![r]!, heights[i]![r + 1]!, heights[i + 1]![r]!, heights[i + 1]![r + 1]!];
        const gapRow = line < n ? this.lines[line]!.gapBelow : null;
        const cell: Cell = {
          s,
          x: (a.x + b.x) / 2,
          z: (a.z + b.z) / 2,
          y: (ya0 + ya1 + yb0 + yb1) / 4,
          gapRow,
          gapCol,
          above: (id) => {
            for (let k = 0; k < line && k < n; k++) if (this.lines[k]!.id === id && (k + 1 >= n || this.lines[k + 1]!.id !== id)) return true;
            return false;
          },
        };
        const choice = pick(cell);
        if (!choice) continue;
        if (choice === 'groove') {
          // V-shaped shut-line: dark and watertight from any angle.
          const depth = -0.014;
          if (gapCol) {
            const [m0, m1] = [this.point(s, (ya0 + yb0) / 2, depth), this.point(s, (ya1 + yb1) / 2, depth)];
            groove.quad(this.point(a.s, ya0), this.point(a.s, ya1), m1, m0, S.gap);
            groove.quad(m0, m1, this.point(b.s, yb1), this.point(b.s, yb0), S.gap);
          } else {
            const [m0, m1] = [this.point(a.s, (ya0 + ya1) / 2, depth), this.point(b.s, (yb0 + yb1) / 2, depth)];
            groove.quad(this.point(a.s, ya0), m0, m1, this.point(b.s, yb0), S.gap);
            groove.quad(m0, this.point(a.s, ya1), this.point(b.s, yb1), m1, S.gap);
          }
          continue;
        }
        choice.part.smooth = smooth;
        choice.part.quad(
          this.point(a.s, ya0),
          this.point(a.s, ya1),
          this.point(b.s, yb1),
          this.point(b.s, yb0),
          choice.surf,
        );
        choice.part.smooth = 0;
      }
    }
  }

  /** Raised pad that follows the body: lamps, trims, bumper bars, vents. */
  patch(
    part: PartBuilder,
    o: {
      s0: number;
      s1: number;
      y0: number | ((t: number) => number);
      y1: number | ((t: number) => number);
      off: number;
      base?: number;
      bevel?: number;
      surf: Surf;
      side?: Surf;
      rows?: number;
      step?: number;
    },
  ): void {
    const fn = (v: number | ((t: number) => number)) => (typeof v === 'number' ? () => v : v);
    const [y0, y1] = [fn(o.y0), fn(o.y1)];
    const bevel = o.bevel ?? 0.008;
    const base = o.base ?? -0.004;
    // Enough rows to follow the body's curve instead of cutting through it.
    const rows = o.rows ?? Math.max(1, Math.ceil((y1(0.5) - y0(0.5) - 0.02) / 0.06));
    // Pads that run to the centreline join their mirror image, so that end stays open and square.
    const open0 = o.s0 < 1e-6;
    const open1 = o.s1 > this.length - 1e-6;
    const ts = this.patchStations(o.s0, o.s1, o.step ?? 0.08);
    const face: V3[][] = [];
    const rim: V3[][] = [[], []];
    for (const t of ts) {
      const s = lerp(o.s0, o.s1, t);
      const k = bevel / (o.s1 - o.s0);
      const si = lerp(o.s0, o.s1, clamp(t, open0 ? 0 : k, open1 ? 1 : 1 - k));
      const [lo, hi] = [y0(t), y1(t)];
      const b = Math.min(bevel, (hi - lo) * 0.45);
      face.push(steps(0, 1, 1 / rows).map((v) => this.point(si, lerp(lo + b, hi - b, v), o.off)));
      rim[0]!.push(this.point(s, lo, base));
      rim[1]!.push(this.point(s, hi, base));
    }
    part.grid(face, (_i, _j) => o.surf, { out: this.inner(o.s0, o.s1, y0(0.5)) });
    const side = o.side ?? o.surf;
    const last = ts.length - 1;
    for (let i = 0; i < last; i++) {
      part.quad(rim[0]![i]!, rim[0]![i + 1]!, face[i + 1]![0]!, face[i]![0]!, side, { dir: [0, -1, 0] });
      part.quad(rim[1]![i]!, rim[1]![i + 1]!, face[i + 1]![rows]!, face[i]![rows]!, side, { dir: [0, 1, 0] });
    }
    for (const [i, sEnd, sIn] of [[0, o.s0, o.s1], [last, o.s1, o.s0]] as const) {
      if (i === 0 ? open0 : open1) continue;
      const a = this.point(sEnd, (y0(0.5) + y1(0.5)) / 2);
      const c = this.point(sIn, (y0(0.5) + y1(0.5)) / 2);
      const dir: V3 = [a[0] - c[0], 0, a[2] - c[2]];
      for (let j = 0; j < rows; j++) {
        const lo = lerp(y0(ts[i]!), y1(ts[i]!), j / rows);
        const hi = lerp(y0(ts[i]!), y1(ts[i]!), (j + 1) / rows);
        part.quad(this.point(sEnd, lo, base), this.point(sEnd, hi, base), face[i]![j + 1]!, face[i]![j]!, side, { dir });
      }
    }
  }

  /** Even spacing along a pad, plus the body's own stations round the corners so it cannot cut across. */
  private patchStations(s0: number, s1: number, step: number): number[] {
    const { rF, rR } = this.def;
    const corners = this.columns.map((c) => c.s).filter((s) => {
      const isNear = Math.abs(s - this.cornerF) < rF + 0.02 || Math.abs(s - this.cornerR) < rR + 0.02;
      return isNear && s > s0 + 0.02 && s < s1 - 0.02;
    });
    const even = steps(0, 1, step / Math.max(0.01, s1 - s0)).filter((t, i, all) => {
      return i === 0 || i === all.length - 1 || corners.every((c) => Math.abs(lerp(s0, s1, t) - c) > 0.018);
    });
    return [...even, ...corners.map((c) => (c - s0) / (s1 - s0))].sort((a, b) => a - b);
  }

  private inner(s0: number, s1: number, y: number): V3 {
    return this.point((s0 + s1) / 2, y, -2.5);
  }

  /** Lip standing proud of a wheel arch. */
  flare(part: PartBuilder, arch: Arch, width: number, off: number, s: Surf, profile = 0.62): void {
    const angles = this.archAngles(arch, 16);
    const rows: V3[][] = [];
    const top = (z: number): number => this.def.top(z) - 0.004;
    for (const t of angles) {
      const at = (r: number, o: number): V3 => {
        const z = arch.z - r * Math.cos(t);
        return this.sidePoint(z, Math.min(top(z), arch.y + r * Math.sin(t)), o);
      };
      const r = arch.r;
      rows.push([at(r - 0.004, -0.05), at(r - 0.004, off), at(r + width * profile, off), at(r + width, 0.001)]);
    }
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j < 3; j++) {
        const [a, b, c, d] = [rows[i]![j]!, rows[i]![j + 1]!, rows[i + 1]![j + 1]!, rows[i + 1]![j]!];
        const facing = j === 0 ? { in: [a[0], arch.y, arch.z] as V3 } : { dir: [1, 0, 0] as V3 };
        part.quad(a, b, c, d, j === 0 ? S.well : s, facing);
      }
    }
  }

  /** Dark tub round each wheel, with a painted return on the fender edge. */
  wells(part: PartBuilder, xInner: number, lip: Surf): void {
    const { casts } = part;
    part.casts = true;
    for (const arch of this.def.arches) {
      const sill = this.def.bottom;
      const profile: [number, number][] = this.archAngles(arch).map((t) => [
        arch.z - arch.r * Math.cos(t),
        arch.y + arch.r * Math.sin(t),
      ]);
      const [zA, zB] = [profile[0]![0], profile[profile.length - 1]![0]];
      if (profile[0]![1] > sill(zA) + 1e-3) profile.unshift([zA, sill(zA)]);
      if (profile[profile.length - 1]![1] > sill(zB) + 1e-3) profile.push([zB, sill(zB)]);
      const strips = profile.map(([z, y]) => {
        const e = this.sidePoint(z, y);
        const xi = Math.min(xInner, e[0] - 0.05);
        return [e, [e[0] - 0.028, y, z] as V3, [xi, y, z] as V3, [xi, sill(z), z] as V3];
      });
      const hub: V3 = [strips[0]![0]![0], arch.y - arch.r * 0.2, arch.z];
      for (let i = 0; i + 1 < strips.length; i++) {
        const p = strips[i]!;
        const q = strips[i + 1]!;
        for (let j = 0; j < 3; j++) {
          const mid: V3 = [(p[j]![0] + p[j + 1]![0]) / 2, hub[1], hub[2]];
          const facing = j === 2 ? { dir: [1, 0, 0] as V3 } : { in: mid };
          part.quad(p[j]!, p[j + 1]!, q[j + 1]!, q[j]!, j === 0 ? lip : S.well, facing);
        }
      }
    }
    part.casts = casts;
  }

  /** Flat floor closing the underside. */
  undertray(part: PartBuilder, xInner: number, s: Surf = S.under): void {
    const strip: V3[][] = [];
    const push = (x: number, y: number, z: number): void => {
      strip.push([
        [0, y, z],
        [x * 0.55, y, z],
        [x, y, z],
      ]);
    };
    const arcs = this.def.arches.map((a) => {
      const angles = this.archAngles(a);
      return [a.z - a.r * Math.cos(angles[0]!), a.z - a.r * Math.cos(angles[angles.length - 1]!)] as const;
    });
    for (const c of this.columns) {
      const arc = arcs.find(([z0, z1]) => c.z > z0 - 1e-3 && c.z < z1 + 1e-3);
      const p = this.point(c.s, this.def.bottom(c.z));
      if (!arc) push(p[0], p[1], p[2]);
      else if (Math.abs(c.z - arc[0]) < 2e-3) {
        push(p[0], p[1], p[2]);
        push(xInner, p[1], p[2]);
      } else if (Math.abs(c.z - arc[1]) < 2e-3) {
        push(xInner, p[1], p[2]);
        push(p[0], p[1], p[2]);
      }
    }
    // The belly is what faces away from the sun, so it draws most of the car's shadow.
    const { casts } = part;
    part.casts = true;
    part.grid(strip, s, { dir: [0, -1, 0] });
    part.casts = casts;
  }

  /** Dark structure just behind removable panels, so a missing bumper shows a crash beam and not sky. */
  backing(part: PartBuilder, s0: number, s1: number, y0: number, y1: number, depth: number): void {
    const rows = steps(s0, s1, 0.12).map((s) => steps(y0, y1, 0.15).map((y) => this.point(s, y, -depth)));
    part.grid(rows, S.under, { out: this.inner(s0, s1, y0) });
  }
}

export interface DeckCell {
  /** 0 at the centreline, 1 at the shoulder. */
  u: number;
  /** 0 at the nose/tail edge, 1 where the cabin starts. */
  v: number;
  x: number;
  z: number;
  gapU: string | null;
  gapV: string | null;
  uIndex: number;
}

/**
 * Bonnet or boot surface: a Coons patch hung between the shell's nose (or tail) edge, its shoulders
 * and a straight line at the cabin. Bonnet shut-lines follow the patch, so they taper with the car.
 */
export function deckSurface(
  shell: Shell,
  end: 'front' | 'rear',
  zCabin: number,
  bump: (u: number, z: number, v: number) => number,
): { points: V3[][]; us: number[]; vs: number[]; sideS: number[]; cabinEdge: V3[]; pick: (fn: (c: DeckCell) => { part: PartBuilder; surf: Surf } | 'groove' | null, groove: PartBuilder) => void } {
  const front = end === 'front';
  const corner = front ? shell.cornerF : shell.cornerR;
  const sCabin = shell.sAtZ(zCabin);
  const eps = 1e-5;
  const seen = (list: Column[]): number[] => {
    const out: number[] = [];
    for (const c of list) if (out.length === 0 || Math.abs(out[out.length - 1]! - c.s) > 1e-6) out.push(c.s);
    return out;
  };
  const edgeS = seen(shell.columns.filter((c) => (front ? c.s <= corner + eps : c.s >= corner - eps)));
  const sideS = seen(
    shell.columns.filter((c) => (front ? c.s >= corner - eps && c.s <= sCabin + eps : c.s <= corner + eps && c.s >= sCabin - eps)),
  );
  if (!front) {
    edgeS.reverse();
    sideS.reverse();
  }
  const F = edgeS.map((s) => shell.topPoint(s));
  const R = sideS.map((s) => shell.topPoint(s));
  const Fc = F[F.length - 1]!;
  const Bc = R[R.length - 1]!;
  const us = F.map((p) => p[0] / Fc[0]);
  const vs = R.map((p) => (p[2] - Fc[2]) / (Bc[2] - Fc[2]));
  const points = us.map((u, i) =>
    vs.map((v, k): V3 => {
      const f = F[i]!;
      const r = R[k]!;
      const bil = (a: number, b: number): number => (1 - v) * a + v * b;
      const x = (1 - v) * f[0] + v * u * Bc[0] + u * r[0] - u * bil(Fc[0], Bc[0]);
      const y = (1 - v) * f[1] + v * Bc[1] + r[1] - bil(Fc[1], Bc[1]);
      const z = (1 - v) * f[2] + v * Bc[2] + r[2] - bil(Fc[2], Bc[2]);
      return [x, y + (v > 0 && u < 1 ? bump(u, z, v) : 0), z];
    }),
  );
  const cabinEdge = points.map((row) => row[row.length - 1]!);
  return {
    points,
    us,
    vs,
    sideS,
    cabinEdge,
    pick: (fn, groove) => {
      for (let i = 0; i + 1 < us.length; i++) {
        for (let k = 0; k + 1 < vs.length; k++) {
          const [a, b, c, d] = [points[i]![k]!, points[i]![k + 1]!, points[i + 1]![k + 1]!, points[i + 1]![k]!];
          const cell: DeckCell = {
            u: (us[i]! + us[i + 1]!) / 2,
            v: (vs[k]! + vs[k + 1]!) / 2,
            x: (a[0] + b[0] + c[0] + d[0]) / 4,
            z: (a[2] + b[2] + c[2] + d[2]) / 4,
            gapU: shell.gapBetween(edgeS[i]!, edgeS[i + 1]!),
            gapV: shell.gapBetween(sideS[k]!, sideS[k + 1]!),
            uIndex: i,
          };
          const choice = fn(cell);
          if (!choice) continue;
          if (choice === 'groove') {
            const drop = 0.016;
            const mid = (p: V3, q: V3): V3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - drop, (p[2] + q[2]) / 2];
            const up = { dir: [0, 1, 0] as V3 };
            if (cell.gapU) {
              const [m0, m1] = [mid(a, d), mid(b, c)];
              groove.quad(a, b, m1, m0, S.gap, up);
              groove.quad(m0, m1, c, d, S.gap, up);
            } else {
              const [m0, m1] = [mid(a, b), mid(d, c)];
              groove.quad(a, m0, m1, d, S.gap, up);
              groove.quad(m0, b, c, m1, S.gap, up);
            }
          } else choice.part.quad(a, b, c, d, choice.surf, { dir: [0, 1, 0] });
        }
      }
    },
  };
}
