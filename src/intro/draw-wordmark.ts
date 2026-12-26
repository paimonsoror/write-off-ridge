/**
 * Draws the Write-Off Ridge lettering. Not part of the game bundle; run it after changing a letter:
 *   node src/intro/draw-wordmark.ts
 * It rewrites src/intro/art/*.svg, public/assets/wordmark*.svg and the drawings inlined in index.html.
 *
 * The letters are pressed steel. The word has driven nose first into something solid: a folded
 * mesh squeezes and buckles it from the E onward, and every facet is lit from its own angle.
 * Over that goes the same pen the game is drawn with: outlines heavy at the lower left and thin at
 * the upper right, and blue ballpoint hatching in the shade.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ShapeUtils, Vector2 } from 'three';

type Point = readonly [number, number];
type Ring = readonly Point[];
interface Glyph {
  width: number;
  /** First ring is the outline, the rest are holes. y runs down from the cap line, 0 to 100. */
  shapes: readonly (readonly Ring[])[];
}

// ---------------------------------------------------------------- letters

/** Rounds every corner, by less where the sides are short. Radii may be listed per corner. */
function soften(points: readonly Point[], radius: number | readonly number[]): Ring {
  const out: Point[] = [];
  const n = points.length;
  points.forEach((p, i) => {
    const a = points[(i + n - 1) % n]!;
    const b = points[(i + 1) % n]!;
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const wanted = typeof radius === 'number' ? radius : radius[i]!;
    const r = Math.min(wanted, la * 0.48, lb * 0.48);
    if (r < 0.5) {
      out.push(p);
      return;
    }
    const s: Point = [p[0] + ((a[0] - p[0]) / la) * r, p[1] + ((a[1] - p[1]) / la) * r];
    const e: Point = [p[0] + ((b[0] - p[0]) / lb) * r, p[1] + ((b[1] - p[1]) / lb) * r];
    const steps = r > 12 ? 7 : 3;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      // A cubic with long handles: squarer than a circle, like a stamped panel.
      const h = 0.62;
      const c1: Point = [s[0] + (p[0] - s[0]) * h, s[1] + (p[1] - s[1]) * h];
      const c2: Point = [e[0] + (p[0] - e[0]) * h, e[1] + (p[1] - e[1]) * h];
      out.push([
        u * u * u * s[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e[0],
        u * u * u * s[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e[1],
      ]);
    }
  });
  return out;
}

const R = 4;
const GLYPHS: Record<string, Glyph> = {
  W: {
    width: 132,
    shapes: [[soften([[0, 0], [33, 0], [40, 56], [50, 18], [82, 18], [92, 56], [99, 0], [132, 0], [116, 100], [78, 100], [66, 56], [54, 100], [16, 100]], R)]],
  },
  R: {
    width: 91,
    shapes: [[
      soften([[0, 0], [88, 0], [88, 62], [73, 66], [91, 100], [56, 100], [42, 70], [32, 70], [32, 100], [0, 100]], [R, 26, 22, 0, R, R, 0, 0, R, R]),
      soften([[32, 25], [57, 25], [57, 46], [32, 46]], [2, 8, 8, 2]),
    ]],
  },
  I: { width: 32, shapes: [[soften([[0, 0], [32, 0], [32, 100], [0, 100]], R)]] },
  T: { width: 86, shapes: [[soften([[0, 0], [86, 0], [86, 27], [59, 27], [59, 100], [27, 100], [27, 27], [0, 27]], [R, R, R, 2, R, R, 2, R])]] },
  E: {
    width: 75,
    shapes: [[soften([[0, 0], [75, 0], [75, 26], [32, 26], [32, 38], [66, 38], [66, 61], [32, 61], [32, 74], [75, 74], [75, 100], [0, 100]], [R, R, R, 2, 2, R, R, 2, 2, R, R, R])]],
  },
  '-': { width: 44, shapes: [[soften([[0, 38], [44, 38], [44, 65], [0, 65]], R)]] },
  O: {
    width: 95,
    shapes: [[soften([[0, 0], [95, 0], [95, 100], [0, 100]], 30), soften([[33, 26], [62, 26], [62, 74], [33, 74]], 11)]],
  },
  F: {
    width: 73,
    shapes: [[soften([[0, 0], [73, 0], [73, 27], [32, 27], [32, 41], [64, 41], [64, 66], [32, 66], [32, 100], [0, 100]], [R, R, R, 2, 2, R, R, 2, R, R])]],
  },
  D: {
    width: 90,
    shapes: [[soften([[0, 0], [90, 0], [90, 100], [0, 100]], [R, 34, 34, R]), soften([[32, 26], [58, 26], [58, 74], [32, 74]], [2, 14, 14, 2])]],
  },
  G: {
    width: 93,
    shapes: [[
      soften(
        [[0, 0], [91, 0], [91, 35], [60, 35], [60, 26], [33, 26], [33, 74], [61, 74], [61, 65], [49, 65], [49, 44], [93, 44], [93, 100], [0, 100]],
        [30, 26, R, 2, 6, 10, 10, 5, 0, 2, 2, R, 18, 30],
      ),
    ]],
  },
};

interface Triangle {
  p: [Point, Point, Point];
}

interface SetWord {
  triangles: Triangle[];
  width: number;
  /** Right-hand foot of each letter. */
  feet: Point[];
}

/** Sets a word: scales the letters to a cap height, tracks and slants them. */
function setWord(text: string, cap: number, stretchX: number, gap: number, slant: number): SetWord {
  const triangles: Triangle[] = [];
  const feet: Point[] = [];
  let pen = 0;
  for (const letter of text) {
    const glyph = GLYPHS[letter]!;
    for (const rings of glyph.shapes) {
      const place = (r: Ring): Vector2[] =>
        r.map(([x, y]) => new Vector2(pen + x * stretchX + (1 - y / 100) * cap * slant, (y / 100) * cap));
      const outline = place(rings[0]!);
      const holes = rings.slice(1).map(place);
      const all = [outline, ...holes].flat();
      for (const [a, b, c] of ShapeUtils.triangulateShape(outline, holes) as [number, number, number][]) {
        const p = [a, b, c].map((i): Point => [all[i]!.x, all[i]!.y]) as [Point, Point, Point];
        triangles.push({ p });
      }
    }
    feet.push([pen + Math.max(...glyph.shapes[0]![0]!.filter(([, y]) => y > 97).map(([x]) => x)) * stretchX, cap]);
    pen += glyph.width * stretchX + (letter === '-' || text[text.indexOf(letter) + 1] === '-' ? gap * 0.9 : gap);
  }
  return { triangles, width: pen - gap, feet };
}

// ---------------------------------------------------------------- cutting and joining

const area = (r: readonly Point[]): number => {
  let sum = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!;
    const b = r[(i + 1) % r.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
};

/** The part of a convex polygon on the left of the line a-b. */
function cut(poly: readonly Point[], a: Point, b: Point): Point[] {
  const side = (p: Point): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const sp = side(p);
    const sq = side(q);
    if (sp >= 0) out.push(p);
    if (sp >= 0 !== sq >= 0) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const GRID = 20;
const keyOf = (p: Point): string => `${Math.round(p[0] * GRID)},${Math.round(p[1] * GRID)}`;

/** Joins pieces that share edges into outlines by striking out every edge walked both ways. */
function join(pieces: readonly (readonly Point[])[]): Point[][] {
  const edges = new Map<string, { from: string; to: string; count: number }>();
  for (const piece of pieces) {
    const ring = area(piece) < 0 ? [...piece].reverse() : piece;
    for (let i = 0; i < ring.length; i++) {
      const from = keyOf(ring[i]!);
      const to = keyOf(ring[(i + 1) % ring.length]!);
      if (from === to) continue;
      const back = edges.get(`${to}>${from}`);
      if (back && back.count > 0) {
        back.count--;
        continue;
      }
      const forward = edges.get(`${from}>${to}`);
      if (forward) forward.count++;
      else edges.set(`${from}>${to}`, { from, to, count: 1 });
    }
  }
  const next = new Map<string, string[]>();
  for (const { from, to, count } of edges.values()) for (let i = 0; i < count; i++) next.set(from, [...(next.get(from) ?? []), to]);
  const rings: Point[][] = [];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const ring: string[] = [];
      let at = start;
      for (let guard = 0; guard < 5000; guard++) {
        const choices = next.get(at);
        if (!choices?.length) break;
        const to = choices.pop()!;
        ring.push(at);
        at = to;
        if (at === start) break;
      }
      if (ring.length > 2) rings.push(ring.map((k) => k.split(',').map((v) => Number(v) / GRID) as unknown as Point));
    }
  }
  return rings.map(simplify).filter((ring) => ring.length > 2 && Math.abs(area(ring)) > 0.3);
}

/** Drops points along straight runs, least noticeable first. */
function simplify(ring: Point[]): Point[] {
  const out = [...ring];
  while (out.length > 3) {
    let least = Infinity;
    let at = -1;
    out.forEach((p, i) => {
      const a = out[(i + out.length - 1) % out.length]!;
      const b = out[(i + 1) % out.length]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const off = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
      if (off < least) [least, at] = [off, i];
    });
    if (least > 0.14) break;
    out.splice(at, 1);
  }
  return out;
}

const f1 = (v: number): string => String(Math.round(v * 10) / 10);
function pathOf(rings: readonly (readonly Point[])[]): string {
  return rings
    .map((ring) => {
      let last: Point = [0, 0];
      const parts = ring.map((p, i) => {
        const q: Point = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
        const text = i === 0 ? `M${f1(q[0])} ${f1(q[1])}` : `l${f1(q[0] - last[0])} ${f1(q[1] - last[1])}`;
        last = q;
        return text;
      });
      return `${parts.join('').replaceAll(' -', '-')}z`;
    })
    .join('');
}

/** The slab behind the face: every outline edge swept along one direction. */
function sweep(rings: readonly (readonly Point[])[], dx: number, dy: number, facing: (nx: number, ny: number) => boolean): string {
  const quads: Point[][] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const nx = b[1] - a[1];
      const ny = -(b[0] - a[0]);
      if (nx * dx + ny * dy <= 0 || !facing(nx, ny)) continue;
      const quad: Point[] = [a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy]];
      quads.push(area(quad) < 0 ? quad.reverse() : quad);
    }
  }
  return pathOf(join(quads));
}

// ---------------------------------------------------------------- the crash

/** The same drawing every time. */
const rand = (() => {
  let s = 41;
  return (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
})();
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Knot {
  /** Where it was on the flat sheet. */
  u: number;
  v: number;
  /** Where the crash put it. */
  x: number;
  y: number;
  z: number;
}
interface Facet {
  knots: [Knot, Knot, Knot];
  /** 0 = black, 1 = white, 0.5 = facing us squarely. */
  light: number;
}

/** A sheet over the word, `from` onward folded like a bonnet. Columns are fold lines, alternately in and out. */
function crumpledSheet(width: number, cap: number, from: number, wall: number): Facet[] {
  const top = -14;
  const bottom = cap + 14;
  const columns: Knot[][] = [];
  const us: number[] = [-20, from * 0.5, from];
  while (us[us.length - 1]! < width + 24) {
    const t = smooth(from, width, us[us.length - 1]!);
    us.push(us[us.length - 1]! + mix(46, 21, t) * mix(0.82, 1.18, rand()));
  }
  us.forEach((u, i) => {
    const t = smooth(from - 6, width - 20, u);
    const rows = i % 2 ? 4 : 5;
    const column: Knot[] = [];
    for (let r = 0; r < rows; r++) {
      const isEdge = r === 0 || r === rows - 1;
      const v = mix(top, bottom, r / (rows - 1)) + (isEdge ? 0 : (rand() - 0.5) * 17 * t);
      const h = v / cap;
      const lean = isEdge ? 0 : (rand() - 0.5) * 12 * t;
      // Squeezed toward the wall; the middle, where it hit, more than the top.
      const reach = u - from;
      const hit = 1 - 0.3 * Math.abs(h - 0.6);
      const squeezed = reach <= 0 ? u : from + reach * (1 - 0.27 * t * hit);
      const fold = (i % 2 ? 1 : -1) * t;
      const x = Math.min(wall + (rand() - 0.5) * 2, squeezed + lean + fold * 2.5);
      // The bonnet tents upward, the sills sag, and each fold rides up over the one before it.
      const tent = -t * (1 - h) * (15 + 9 * Math.sin(u * 0.045)) + t * h * 6;
      const y = v + tent + fold * mix(7, 3.5, h) - t * 3;
      column.push({ u: u + lean * 0.6, v, x, y, z: fold * mix(12, 9, h) + (rand() - 0.5) * 9 * t });
    }
    columns.push(column);
  });
  const facets: Facet[] = [];
  const add = (a: Knot, b: Knot, c: Knot): void => {
    const e1 = [b.x - a.x, b.y - a.y, b.z - a.z] as const;
    const e2 = [c.x - a.x, c.y - a.y, c.z - a.z] as const;
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    n = n.map((c0) => (n[2]! < 0 ? -c0 : c0) / l);
    // Sun high on the left, y down.
    const sun = [-0.5, -0.62, 0.6];
    const flat = 0.6;
    const light = 0.5 + (n[0]! * sun[0]! + n[1]! * sun[1]! + n[2]! * sun[2]! - flat) * 0.62;
    facets.push({ knots: [a, b, c], light: Math.min(1, Math.max(0, light)) });
  };
  for (let i = 0; i < columns.length - 1; i++) {
    const a = columns[i]!;
    const b = columns[i + 1]!;
    let p = 0;
    let q = 0;
    while (p < a.length - 1 || q < b.length - 1) {
      const canA = p < a.length - 1;
      const canB = q < b.length - 1;
      if (canA && (!canB || a[p + 1]!.v <= b[q + 1]!.v)) {
        add(a[p]!, b[q]!, a[p + 1]!);
        p++;
      } else {
        add(a[p]!, b[q]!, b[q + 1]!);
        q++;
      }
    }
  }
  return facets;
}

interface Piece {
  poly: Point[];
  facet: number;
  band: number;
}

/** Lays the word on the sheet, slices it along folds and paint lines, and moves every slice to where the crash put it. */
function press(triangles: readonly Triangle[], facets: readonly Facet[], bands: readonly number[]): Piece[] {
  const pieces: Piece[] = [];
  facets.forEach(({ knots }, facet) => {
    let [a, b, c] = knots;
    if (area([[a.u, a.v], [b.u, b.v], [c.u, c.v]]) < 0) [b, c] = [c, b];
    const det = (b.v - c.v) * (a.u - c.u) + (c.u - b.u) * (a.v - c.v);
    const move = ([u, v]: Point): Point => {
      const wa = ((b.v - c.v) * (u - c.u) + (c.u - b.u) * (v - c.v)) / det;
      const wb = ((c.v - a.v) * (u - c.u) + (a.u - c.u) * (v - c.v)) / det;
      const wc = 1 - wa - wb;
      return [wa * a.x + wb * b.x + wc * c.x, wa * a.y + wb * b.y + wc * c.y];
    };
    const minU = Math.min(a.u, b.u, c.u);
    const maxU = Math.max(a.u, b.u, c.u);
    for (const { p } of triangles) {
      if (Math.max(p[0][0], p[1][0], p[2][0]) < minU || Math.min(p[0][0], p[1][0], p[2][0]) > maxU) continue;
      let poly: Point[] = area(p) < 0 ? [p[2], p[1], p[0]] : [...p];
      poly = cut(poly, [a.u, a.v], [b.u, b.v]);
      poly = cut(poly, [b.u, b.v], [c.u, c.v]);
      poly = cut(poly, [c.u, c.v], [a.u, a.v]);
      if (poly.length < 3) continue;
      for (let band = 0; band <= bands.length; band++) {
        let part = poly;
        if (band > 0) part = cut(part, [0, bands[band - 1]!], [1, bands[band - 1]!]);
        if (band < bands.length) part = cut(part, [1, bands[band]!], [0, bands[band]!]);
        if (part.length > 2 && Math.abs(area(part)) > 1e-3) pieces.push({ poly: part.map(move), facet, band });
      }
    }
  });
  return pieces;
}

// ---------------------------------------------------------------- ink

/** The game's outline colour, and its ballpoint for shade. */
const INK = '#051a16';
const PEN = '#26378f';
/** Which way the nib leans: lines facing this way come out heavier. */
const NIB: Point = [-0.62, 0.78];

/** Lands fat, leaves thin, and bows a little on the way. */
function penStroke([x0, y0]: Point, [x1, y1]: Point, width: number): Point[] {
  const length = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [-(y1 - y0) / length, (x1 - x0) / length];
  const bow = (rand() - 0.5) * length * 0.05;
  const at = (t: number, side: number): Point => {
    const off = side * width + bow * 4 * t * (1 - t);
    return [x0 + (x1 - x0) * t + nx * off, y0 + (y1 - y0) * t + ny * off];
  };
  return [at(0, 0.3), at(0.08, 0.5), at(0.7, 0.42), at(1, 0.06), at(0.7, -0.42), at(0.08, -0.5)];
}

/** A few strokes tucked into a foot, each shorter than the last. */
function hatchFoot([x, y]: Point, reach: number): Point[][] {
  const count = 6;
  return Array.from({ length: count }, (_, i) => {
    const l = reach * (1 - i / (count + 1)) * mix(0.85, 1.1, rand());
    const from: Point = [x + 2 - i * 5.4, y + 2];
    return penStroke(from, [from[0] + l * 0.55, from[1] - l], 1.7);
  });
}

/** Strokes across a facet that has turned away from the sun, following its fold. */
function hatchFacet({ knots: [a, b, c], light }: Facet): Point[][] {
  const edges = ([[a, b, c], [b, c, a], [c, a, b]] as const).toSorted((p, q) => Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) - Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y));
  const [p, q, tip] = edges[0]!;
  const [low, high] = p.y > q.y ? [p, q] : [q, p];
  const depth = Math.abs((high.x - low.x) * (tip.y - low.y) - (high.y - low.y) * (tip.x - low.x)) / Math.hypot(high.x - low.x, high.y - low.y);
  const count = Math.min(7, Math.round((depth / 5.2) * mix(1.1, 0.5, light * 2)));
  return Array.from({ length: count }, (_, i) => {
    // Slides from the fold toward the far corner; the strokes shorten as the triangle does.
    const t = (i + 0.3) / (count + 0.8);
    const on = (k: number): Point => [mix(mix(low.x, high.x, k), tip.x, t), mix(mix(low.y, high.y, k), tip.y, t)];
    return penStroke(on(-0.05), on(mix(0.8, 1.05, rand())), 1.5);
  });
}

// ---------------------------------------------------------------- paint

type Rgb = readonly [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as unknown as Rgb;
const toHex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => mix(a[i]!, b[i]!, t)) as unknown as Rgb;

interface Paint {
  /** One ramp per band: shadow, base, highlight. */
  bands: readonly (readonly [string, string, string])[];
  side: string;
  under: string;
}

/** The coupe's livery: white steel, three pinstripes. The shadow side is guide-sign green. */
const LIVERY: Paint = {
  bands: [
    ['#5d7a86', '#fbf8ec', '#ffffff'],
    ['#6d0b18', '#d8202c', '#ff8572'],
    ['#8a3204', '#ff7417', '#ffb072'],
    ['#8f5a00', '#ffc629', '#ffe791'],
    ['#4d6872', '#e3e6dc', '#ffffff'],
  ],
  side: '#0b4a3a',
  under: '#04291f',
};

function tone(ramp: readonly [string, string, string], light: number): string {
  const [dark, base, bright] = ramp.map(hex) as [Rgb, Rgb, Rgb];
  // Eight steps keep the file small and the facets crisp.
  const l = Math.round(light * 16) / 16;
  return toHex(l < 0.5 ? blend(dark, base, l * 2) : blend(base, bright, (l - 0.5) * 2));
}

interface WordArt {
  body: string;
  box: { x: number; y: number; w: number; h: number };
}

/** `id` keeps the shapes of several drawings on one page apart. */
function paintWord(pieces: readonly Piece[], facets: readonly Facet[], paint: Paint, depth: readonly [number, number], stroke: number, hatching: readonly Point[][], id: string): WordArt {
  const outline = join(pieces.map((p) => p.poly));
  const groups = new Map<string, Point[][]>();
  for (const { poly, facet, band } of pieces) {
    const color = tone(paint.bands[band]!, facets[facet]!.light);
    groups.set(color, [...(groups.get(color) ?? []), poly]);
  }
  const [dx, dy] = depth;
  const lean = (by: number): string => `translate(${f1(NIB[0] * by)} ${f1(NIB[1] * by)})`;
  const faces = [...groups].map(([color, polys]) => `<path fill="${color}" d="${pathOf(join(polys))}"/>`).join('');
  const base = '#c9d2cf';
  const slab = sweep(outline, dx, dy, () => true);
  const lit = sweep(outline, dx, dy, (nx, ny) => Math.abs(nx) > Math.abs(ny) * 1.4);
  const heavy = stroke * 0.62;
  const body =
    `<defs><path id="${id}" d="${pathOf(outline)}"/><path id="${id}s" d="${slab}"/><clipPath id="${id}c"><use href="#${id}"/></clipPath></defs>` +
    `<g stroke-linejoin="round"><g id="${id}o" fill="${INK}" stroke="${INK}" stroke-width="${f1(stroke * 1.7)}"><use href="#${id}s"/><use href="#${id}"/></g><use href="#${id}o" transform="${lean(heavy)}"/>` +
    `<use href="#${id}s" fill="${paint.under}"/><path fill="${paint.side}" d="${lit}"/>` +
    `<g fill="${INK}" stroke="${INK}"><use href="#${id}" stroke-width="${f1(stroke * 0.5)}"/><use href="#${id}" transform="${lean(stroke * 0.6)}"/></g>` +
    `<use href="#${id}" fill="${base}"/>${faces}` +
    (hatching.length ? `<path clip-path="url(#${id}c)" fill="${PEN}" d="${pathOf(hatching)}"/>` : '') +
    '</g>';
  const xs = outline.flat().map((p) => p[0]);
  const ys = outline.flat().map((p) => p[1]);
  const pad = stroke + 1;
  const x = Math.min(...xs, Math.min(...xs) + dx) - pad - heavy;
  const y = Math.min(...ys, Math.min(...ys) + dy) - pad;
  return { body, box: { x, y, w: Math.max(...xs, Math.max(...xs) + dx) + pad - x, h: Math.max(...ys, Math.max(...ys) + dy) + pad + heavy - y } };
}

const svg = ({ body, box }: WordArt, label: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[box.x, box.y, box.w, box.h].map(f1).join(' ')}"${label ? ` role="img" aria-label="${label}"` : ' aria-hidden="true"'}>${body}</svg>\n`;

// ---------------------------------------------------------------- output

const CAP = 132;
const word = setWord('WRITE-OFF', CAP, 1, 7, 0.14);
const flat: Facet[] = [
  { knots: [{ u: -50, v: -50, x: -50, y: -50, z: 0 }, { u: 2000, v: -50, x: 2000, y: -50, z: 0 }, { u: -50, v: 2000, x: -50, y: 2000, z: 0 }], light: 0.5 },
];
const paintLines = [0.66, 0.71, 0.76, 0.81].map((v) => v * CAP);
const from = 330;
const wall = word.width - 92;
const sheet = crumpledSheet(word.width + CAP * 0.14, CAP, from, wall);

const outDir = 'src/intro/art';
mkdirSync(outDir, { recursive: true });
const DEPTH = [-7, 9] as const;
const footed = word.feet.filter((_, i) => 'WRITE-OFF'[i] !== '-');
// The R kicks its foot out, so long strokes would run on into the I.
const hatched = (feet: readonly Point[]): Point[][] => feet.flatMap((foot) => hatchFoot(foot, foot === word.feet[1] ? 24 : 40));
const straight = paintWord(press(word.triangles, flat, paintLines), flat, LIVERY, DEPTH, 3.6, hatched(footed), 'wo');
const shade = [...hatched(footed.filter(([x]) => x < from + 130)), ...sheet.filter(({ light }) => light < 0.47).flatMap(hatchFacet)];
const wrecked = paintWord(press(word.triangles, sheet, paintLines), sheet, LIVERY, DEPTH, 4.2, shade, 'ww');
const sign = drawSign(true);
writeFileSync(`${outDir}/word-wrecked.svg`, svg(wrecked, ''));
writeFileSync(`${outDir}/sign.svg`, svg(sign, ''));
writeFileSync(`${outDir}/frame.svg`, drawFrame(false));
writeFileSync(`${outDir}/frame-hatched.svg`, drawFrame(true));
writeFileSync(`${outDir}/rule.svg`, drawRule());
writeFileSync(`${outDir}/chevrons.svg`, drawChevrons());
writeFileSync('public/assets/wordmark.svg', svg(lockup(), 'Write-Off Ridge'));
writeFileSync('public/assets/wordmark-compact.svg', svg(compact(), 'Write-Off Ridge'));

// The loading screen has to paint before any other file arrives, so its drawings live in the page.
let page = readFileSync('index.html', 'utf8');
for (const [name, art] of Object.entries({ word: svg(straight, ''), sign: svg(drawSign(false), ''), rule: drawRule() })) {
  const slot = new RegExp(`(<!-- art:${name} -->)[\\s\\S]*?(<!-- /art -->)`);
  if (!slot.test(page)) throw new Error(`index.html has no slot for ${name}`);
  page = page.replace(slot, (_, open: string, close: string) => open + art.trim() + close);
}
writeFileSync('index.html', page);

/** Points along a line, each a little off it. */
function shaky(a: Point, b: Point, steps: number, by: number): Point[] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return Array.from({ length: steps }, (_, i) => {
    const t = i / steps;
    const off = i === 0 ? 0 : (rand() - 0.5) * 2 * by;
    return [mix(a[0], b[0], t) - ((b[1] - a[1]) / l) * off, mix(a[1], b[1], t) + ((b[0] - a[0]) / l) * off];
  });
}

/**
 * A box drawn with the nib, for buttons, keys and panels of any size. In CSS:
 *   border: 0.7em solid transparent; border-image: url(frame.svg) 26 / 0.7em;
 */
function drawFrame(isHatched: boolean): string {
  const box = (corners: readonly Point[], r: number): Ring => {
    const points = corners.flatMap((p, i) => shaky(p, corners[(i + 1) % 4]!, 3, 0.45));
    return soften(points, points.map((_, i) => (i % 3 ? 0 : r)));
  };
  const outer = box([[0.6, 0.8], [119.4, 0.4], [119, 79.4], [0.4, 79.6]], 12);
  const inner = box([[5.4, 3.4], [116.4, 3.2], [115.8, 73.2], [5.8, 73.8]], 9);
  const strokes = isHatched ? [0, 1, 2, 3].map((i) => penStroke([113 - i * 4.6, 74], [116.5 - i * 1.2, 74 - (4 - i) * 5], 1.3)) : [];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><path fill="${INK}" fill-rule="evenodd" d="${pathOf([outer, inner])}"/>${isHatched ? `<path fill="${INK}" d="${pathOf(strokes)}"/>` : ''}</svg>\n`;
}

/** The inked edge of a sheet of paper. Stretch it to any width. */
function drawRule(): string {
  const top = shaky([0, 1.2], [400, 1.4], 9, 0.5);
  const bottom = shaky([400, 5], [0, 4.4], 11, 0.9);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 6" preserveAspectRatio="none" aria-hidden="true"><path fill="${INK}" d="${pathOf([[...top, [400, 1.4], ...bottom, [0, 4.4]]])}"/></svg>\n`;
}

/** The board for the wipe: a curve warning sign, painted by hand. Both ends stick out ahead and are cut in behind by the same amount. */
function drawChevrons(): string {
  const edge = (x: number): Point[] => [...shaky([x, 0], [x + 40, 50], 7, 0.3), ...shaky([x + 40, 50], [x, 100], 7, 0.3), [x, 100]];
  const bar = (x: number, width: number): Point[] => [...edge(x + width), ...edge(x).reverse()];
  // Where the brush ran dry: slivers of the other colour along both edges.
  const dry = (x: number, count: number): Point[][] =>
    Array.from({ length: count }, (_, i) => {
      const isLower = i % 2 === 1;
      const y0 = 4 + rand() * 30;
      const y1 = y0 + 6 + rand() * 12;
      const slide = (rand() - 0.5) * 2.4;
      const on = (y: number): Point => (isLower ? [x + slide + (y * 40) / 50, 100 - y] : [x + slide + (y * 40) / 50, y]);
      return penStroke(on(y0), on(y1), 0.42);
    });
  const bars = [[0, 10], [22, 20], [118, 20], [150, 10]] as const;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" preserveAspectRatio="none"><path fill="#ffc629" d="M0 0H160L200 50 160 100H0L40 50z"/>` +
    `<path fill="${INK}" d="${pathOf([...bars.map(([x, w]) => bar(x, w)), ...bars.flatMap(([x, w]) => [...dry(x - 1.4, 5), ...dry(x + w + 1.4, 5)])])}"/>` +
    `<path fill="#ffc629" d="${pathOf(bars.flatMap(([x, w]) => [...dry(x + 1.8, 5), ...dry(x + w - 1.8, 7)]))}"/></svg>\n`
  );
}

/** The second word: a guide sign, whole or with a corner bent where its bolt pulled through. */
function drawSign(isTorn: boolean): WordArt {
  const cap = 84;
  const ridge = setWord('RIDGE', cap, 0.86, 9, 0);
  const letters = pathOf(join(ridge.triangles.map((t) => t.p)));
  const w = ridge.width + 74;
  const h = cap + 62;
  // The missing corner, or a sliver too small to see.
  const [cx, cy, r] = isTorn ? [30, 26, 3] : [15, 15, 9];
  const face = pathOf([soften([[0, 0], [w - cx, 0], [w, cy], [w, h], [0, h]], [15, r, r, 15, 15])]);
  const line = pathOf([soften([[8, 8], [w - cx - 3, 8], [w - 8, cy + 4], [w - 8, h - 8], [8, h - 8]], [10, r, r, 10, 10])]);
  const inner = pathOf([soften([[12.5, 12.5], [w - cx - 4.5, 12.5], [w - 12.5, cy + 6], [w - 12.5, h - 12.5], [12.5, h - 12.5]], [7, r, r, 7, 7])]);
  const slab = pathOf([soften([[-6, 8], [w - cx - 6, 8], [w - 6, cy + 8], [w - 6, h + 8], [-6, h + 8]], [15, r, r, 15, 15])]);
  const id = isTorn ? 'st' : 'sg';
  const fold = !isTorn
    ? ''
    : `<g stroke="${INK}" stroke-width="2.4"><path fill="#7f9189" d="M${f1(w - 30)} 0L${f1(w)} 26L${f1(w - 35)} 33z"/><path fill="#4a5c54" d="M${f1(w - 30)} 0L${f1(w - 35)} 33L${f1(w - 47)} 0z"/></g>`;
  const bolt = (x: number): string => `<g transform="translate(${f1(x - 26)} 0)"><circle cx="25.6" cy="22.4" r="7.6" fill="${INK}"/><circle cx="26" cy="21.4" r="5.4" fill="#c9d2cf"/><path d="M22.4 23.4l7-4" stroke="${INK}" stroke-width="1.8"/></g>`;
  // Shade in the lower right corner, as on the letters.
  const shade = Array.from({ length: 9 }, (_, i) => penStroke([w - 6 - i * 9, h - 9], [w + 14 - i * 9 + (9 - i) * 1.5, h - 9 - (9 - i) * 7 - 8], 3));
  const text = `translate(35 31)`;
  const body =
    `<defs><path id="${id}" d="${letters}"/><clipPath id="${id}c"><path d="${inner}"/></clipPath></defs>` +
    `<g stroke-linejoin="round"><g id="${id}o" fill="${INK}" stroke="${INK}" stroke-width="5"><path d="${slab}${face}"/></g><use href="#${id}o" transform="translate(-1.8 2.3)"/><path fill="#04291f" d="${slab}"/>` +
    `<path fill="${INK}" transform="translate(-1.6 2)" d="${face}"/><path fill="#00634a" d="${face}"/><path fill="#fff" fill-rule="evenodd" d="${line}${inner}"/><path fill="#00634a" d="${inner}"/>` +
    `<path clip-path="url(#${id}c)" fill="#003a2c" d="${pathOf(shade)}"/>` +
    `${fold}<use href="#${id}" fill="${INK}" stroke="${INK}" stroke-width="1.6" transform="translate(33.6 32.9)"/><use href="#${id}" fill="#fff" transform="${text}"/>${bolt(26)}${isTorn ? '' : bolt(w - 26)}</g>`;
  return { body, box: { x: -11, y: -4, w: w + 15, h: h + 18 } };
}

/** Both words together, for the poster, the social card and anywhere the parts do not move. */
function lockup(): WordArt {
  const [x, y, scale, tilt] = [250, CAP + 6, 0.86, 7];
  const strap = (sx: number, sy: number, length: number, turn: number): string =>
    `<g transform="translate(${sx} ${sy}) rotate(${turn})"><path fill="#8b9a94" stroke="${INK}" stroke-width="3" d="M-6-14h12v${length}h-12z"/></g>`;
  const body =
    `${strap(x + 24, y + 8, 40, 0)}${strap(556, CAP + 4, 34, -24)}${wrecked.body}` +
    `<g transform="translate(${x} ${y}) scale(${scale}) rotate(${tilt} 26 22)">${sign.body}</g>`;
  const bottom = y + (sign.box.h + sign.box.w * Math.sin((tilt * Math.PI) / 180)) * scale;
  return { body, box: { ...wrecked.box, h: bottom - wrecked.box.y } };
}

/** One line for headers and other small places: the word has run into the sign. Fine detail is left out. */
function compact(): WordArt {
  const paint: Paint = { ...LIVERY, bands: [LIVERY.bands[0]!, LIVERY.bands[1]!, LIVERY.bands[3]!, LIVERY.bands[4]!] };
  const run = paintWord(press(word.triangles, sheet, [0.6, 0.71, 0.82].map((v) => v * CAP)), sheet, paint, DEPTH, 7, [], 'wc');
  const cap = 92;
  const ridge = setWord('RIDGE', cap, 0.9, 11, 0);
  const letters = pathOf(join(ridge.triangles.map((t) => t.p)));
  const [w, h] = [ridge.width + 48, cap + 44];
  const plate = pathOf([soften([[0, 0], [w, 0], [w, h], [0, h]], 16)]);
  const [x, y, tilt] = [run.box.x + run.box.w - 6, -8, 6];
  const body =
    `<g transform="translate(${f1(x)} ${y}) rotate(${tilt})"><path fill="#fff" stroke="${INK}" stroke-width="14" stroke-linejoin="round" d="${plate}"/>` +
    `<path fill="#00634a" stroke="#fff" stroke-width="7" stroke-linejoin="round" d="${plate}"/><path fill="#fff" transform="translate(24 22)" d="${letters}"/></g>${run.body}`;
  const [sin, cos] = [Math.sin((tilt * Math.PI) / 180), Math.cos((tilt * Math.PI) / 180)];
  const top = Math.min(run.box.y, y - 8);
  const bottom = Math.max(run.box.y + run.box.h, y + w * sin + h * cos + 8);
  return { body, box: { x: run.box.x, y: top, w: x + w * cos + 8 - run.box.x, h: bottom - top } };
}
