import type { ColliderShape, SurfaceKind } from '../shared/contract.ts';
import { lerp, noise1 } from '../track/rng.ts';
import { SKIN_SURFACE } from './plan-types.ts';
import type { Section, SidePoint, Skin, StagePlan } from './plan-types.ts';

/** Lateral pieces of the level strip down the middle. */
const STRIP_COLUMNS = 6;

export interface GroundCell {
  skin: Skin;
  /** Null where nothing can get to. */
  surface: SurfaceKind | null;
}

/**
 * The land under a stage as one lattice: rows across, columns along. Colliders and meshes are both
 * read from it, so there are no cracks and nothing is drawn where it isn't solid.
 */
export class GroundSheet {
  readonly rowCount: number;
  readonly columnCount: number;
  /** xyz per vertex, row-major, x from left to right. */
  readonly positions: Float64Array;
  readonly stations: readonly number[];
  private readonly plan: StagePlan;
  private readonly leftCount: number;

  constructor(plan: StagePlan) {
    this.plan = plan;
    const { points } = plan.ground;
    const first = plan.sections[0]!;
    this.leftCount = first.left.length;
    this.stations = points.map((p) => p.s);
    this.rowCount = points.length;
    this.columnCount = first.left.length + STRIP_COLUMNS + 1 + first.right.length;
    this.positions = new Float64Array(this.rowCount * this.columnCount * 3);
    points.forEach((p, row) => {
      let o = row * this.columnCount * 3;
      const put = (x: number, y: number): void => {
        this.positions[o++] = x;
        this.positions[o++] = y;
        this.positions[o++] = -p.s;
      };
      const { left, right } = this.sectionAt(p.s);
      for (let i = left.length - 1; i >= 0; i--) this.putSide(put, left[i]!, p, i, -1);
      for (let i = 0; i <= STRIP_COLUMNS; i++) put(plan.stripHalf * ((2 * i) / STRIP_COLUMNS - 1), p.y);
      for (let i = 0; i < right.length; i++) this.putSide(put, right[i]!, p, i, 1);
    });
  }

  private putSide(put: (x: number, y: number) => void, corner: SidePoint, p: { s: number; y: number }, i: number, side: number): void {
    const rough = corner.rough ?? 0;
    const key = 31 + i * 7 + (side > 0 ? 100 : 0);
    const wobble = rough * noise1(p.s / 13 + i * 5, key);
    put(side * (this.plan.stripHalf + corner.out + rough * 0.8 * noise1(p.s / 17 + i * 3, key + 1)), p.y + corner.up + wobble);
  }

  private sectionAt(s: number): { left: readonly SidePoint[]; right: readonly SidePoint[] } {
    const { sections } = this.plan;
    let i = 0;
    while (i + 1 < sections.length && sections[i + 1]!.s <= s) i++;
    const a = sections[i]!;
    const b = sections[i + 1];
    if (!b || s <= a.s) return a;
    const t = (s - a.s) / (b.s - a.s);
    const blend = (key: keyof Omit<Section, 's'>): SidePoint[] =>
      a[key].map((p, k) => {
        const q = b[key][k]!;
        return { ...p, out: lerp(p.out, q.out, t), up: lerp(p.up, q.up, t), rough: lerp(p.rough ?? 0, q.rough ?? 0, t) };
      });
    return { left: blend('left'), right: blend('right') };
  }

  vertex(row: number, column: number): number {
    return row * this.columnCount + column;
  }

  /** What lies between this row and column and the next of each. */
  cell(row: number, column: number): GroundCell {
    const { plan, leftCount } = this;
    const s = (this.stations[row]! + this.stations[row + 1]!) / 2;
    const beyond = column - leftCount - STRIP_COLUMNS;
    if (column >= leftCount && beyond < 0) {
      const skin = plan.stripSkin(s);
      return { skin, surface: SKIN_SURFACE[skin] };
    }
    const { left, right } = this.sectionAt(s);
    const corner = column < leftCount ? left[leftCount - 1 - column]! : right[beyond]!;
    return { skin: corner.skin, surface: corner.isFar ? null : SKIN_SURFACE[corner.skin] };
  }

  /** Row at or just before a distance. */
  rowAt(s: number): number {
    let lo = 0;
    let hi = this.rowCount - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.stations[mid]! <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Lateral position of a column at a distance. */
  columnAt(s: number, column: number): number {
    const lo = this.rowAt(s);
    const [a, b] = [this.stations[lo]!, this.stations[lo + 1]!];
    const t = Math.min(1, Math.max(0, (s - a) / (b - a)));
    return lerp(this.positions[this.vertex(lo, column) * 3]!, this.positions[this.vertex(lo + 1, column) * 3]!, t);
  }

  /** Height of the land at a distance and lateral offset. */
  heightAt(s: number, x: number): number {
    const { stations, positions, columnCount } = this;
    const lo = this.rowAt(s);
    const hi = lo + 1;
    const t = Math.min(1, Math.max(0, (s - stations[lo]!) / (stations[hi]! - stations[lo]!)));
    const at = (column: number, k: number): number =>
      lerp(positions[this.vertex(lo, column) * 3 + k]!, positions[this.vertex(hi, column) * 3 + k]!, t);
    let column = 0;
    while (column < columnCount - 2 && at(column + 1, 0) < x) column++;
    // Each cell is two triangles, split from its first corner to the opposite one.
    const first = this.vertex(lo, column) * 3;
    const last = this.vertex(hi, column + 1) * 3;
    const split = { x: lerp(positions[first]!, positions[last]!, t), y: lerp(positions[first + 1]!, positions[last + 1]!, t) };
    const side = x < split.x ? column : column + 1;
    const width = split.x - at(side, 0);
    const u = Math.abs(width) < 1e-9 ? 0 : Math.min(1, Math.max(0, (x - at(side, 0)) / width));
    return lerp(at(side, 1), split.y, u);
  }

  /** One mesh per kind of surface; where two meet, each dives under its neighbour. */
  meshes(): { surface: SurfaceKind; shape: ColliderShape }[] {
    const kinds = new Map<SurfaceKind, SurfaceMesh>();
    const surfaceAt = (row: number, column: number): SurfaceKind | null =>
      row < 0 || column < 0 || row >= this.rowCount - 1 || column >= this.columnCount - 1 ? null : this.cell(row, column).surface;
    const grid: (SurfaceKind | null)[] = [];
    for (let row = 0; row < this.rowCount - 1; row++) for (let c = 0; c < this.columnCount - 1; c++) grid.push(surfaceAt(row, c));
    const look = (row: number, c: number): SurfaceKind | null =>
      row < 0 || c < 0 || row >= this.rowCount - 1 || c >= this.columnCount - 1 ? null : grid[row * (this.columnCount - 1) + c]!;

    for (let row = 0; row < this.rowCount - 1; row++) {
      for (let c = 0; c < this.columnCount - 1; c++) {
        const surface = look(row, c);
        if (!surface) continue;
        let mesh = kinds.get(surface);
        if (!mesh) kinds.set(surface, (mesh = new SurfaceMesh(this.positions)));
        const a = this.vertex(row, c);
        const b = a + 1;
        const d = a + this.columnCount;
        const e = d + 1;
        mesh.quad(a, b, e, d);
        const meets = (other: SurfaceKind | null): boolean => other !== null && other !== surface;
        const row1 = this.columnCount;
        if (meets(look(row, c - 1))) mesh.skirt(d, a, d - 1, a - 1);
        if (meets(look(row, c + 1))) mesh.skirt(b, e, b + 1, e + 1);
        if (meets(look(row - 1, c))) mesh.skirt(a, b, a - row1, b - row1);
        if (meets(look(row + 1, c))) mesh.skirt(e, d, e + row1, d + row1);
      }
    }
    return [...kinds].map(([surface, mesh]) => ({ surface, shape: mesh.build() }));
  }
}

const SKIRT_REACH = 0.6;
const SKIRT_DROP = 0.35;

/** Triangles picked from a shared lattice, with unused vertices left out. */
class SurfaceMesh {
  private readonly lattice: Float64Array;
  private readonly vertices: number[] = [];
  private readonly ids = new Map<string, number>();
  private readonly indices: number[] = [];

  constructor(lattice: Float64Array) {
    this.lattice = lattice;
  }

  private use(v: number): number {
    const key = String(v);
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.vertices.length / 3;
      this.vertices.push(this.lattice[v * 3]!, this.lattice[v * 3 + 1]!, this.lattice[v * 3 + 2]!);
      this.ids.set(key, id);
    }
    return id;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.triangle(this.use(a), this.use(b), this.use(c));
    this.triangle(this.use(a), this.use(c), this.use(d));
  }

  /** Carry the surface on past edge p-q and in under the neighbour, whose next vertices are pn and qn. */
  skirt(p: number, q: number, pn: number, qn: number): void {
    const [po, qo] = [this.under(p, pn), this.under(q, qn)];
    this.triangle(this.use(q), this.use(p), po);
    this.triangle(this.use(q), po, qo);
  }

  private under(p: number, next: number): number {
    const key = `${p}:${next}`;
    const known = this.ids.get(key);
    if (known !== undefined) return known;
    const at = (v: number, k: number): number => this.lattice[v * 3 + k]!;
    const [dx, dy, dz] = [at(next, 0) - at(p, 0), at(next, 1) - at(p, 1), at(next, 2) - at(p, 2)];
    const k = Math.min(0.5, SKIRT_REACH / Math.hypot(dx, dz));
    const id = this.vertices.length / 3;
    this.vertices.push(at(p, 0) + dx * k, at(p, 1) + dy * k - SKIRT_DROP, at(p, 2) + dz * k);
    this.ids.set(key, id);
    return id;
  }

  private triangle(a: number, b: number, c: number): void {
    const v = this.vertices;
    const u = [0, 1, 2].map((k) => v[b * 3 + k]! - v[a * 3 + k]!);
    const w = [0, 1, 2].map((k) => v[c * 3 + k]! - v[a * 3 + k]!);
    const area = Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2;
    if (area > 1e-4) this.indices.push(a, b, c);
  }

  build(): ColliderShape {
    return { type: 'trimesh', vertices: new Float32Array(this.vertices), indices: new Uint32Array(this.indices) };
  }
}
