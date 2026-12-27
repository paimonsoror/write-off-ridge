/**
 * Draws the Write-Off Ridge lettering. Not part of the game bundle; run it after changing a letter:
 *   node src/intro/draw-wordmark.ts
 * It rewrites src/intro/art/*.svg, public/assets/wordmark*.svg and the drawings inlined in index.html.
 *
 * The letters are pressed steel, enamelled white over green. The word has driven nose first into
 * something solid: a folded mesh squeezes and buckles it from the E onward. One sun, high on the left,
 * lights everything. There are no outlines: the green steel around the enamel sets it off from the sky.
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
}

/** Sets a word: scales the letters to a cap height, tracks and slants them. */
function setWord(text: string, cap: number, stretchX: number, gap: number, slant: number): SetWord {
  const triangles: Triangle[] = [];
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
    pen += glyph.width * stretchX + (letter === '-' || text[text.indexOf(letter) + 1] === '-' ? gap * 0.9 : gap);
  }
  return { triangles, width: pen - gap };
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

/** Toward the sun: high on the left. y runs down. */
const SUN = [-0.5, -0.62, 0.6] as const;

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
  /** At each knot: 0 = deepest shade, 1 = full sun, 0.5 = facing us squarely. */
  light: [number, number, number];
}
/** Where two facets meet. `turn` is how much brighter the left one is than the right one. */
interface Crease {
  from: Knot;
  to: Knot;
  turn: number;
}

/** A sheet over the word, `from` onward folded like a bonnet. Columns are fold lines, alternately in and out. */
function crumpledSheet(width: number, cap: number, from: number, wall: number): { facets: Facet[]; creases: Crease[] } {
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
  type Normal = [number, number, number];
  const flats: { knots: [Knot, Knot, Knot]; normal: Normal }[] = [];
  const around = new Map<Knot, Normal>();
  const add = (a: Knot, b: Knot, c: Knot): void => {
    const e1 = [b.x - a.x, b.y - a.y, b.z - a.z] as const;
    const e2 = [c.x - a.x, c.y - a.y, c.z - a.z] as const;
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]] as const;
    const l = (Math.hypot(...n) || 1) * (n[2] < 0 ? -1 : 1);
    const normal: Normal = [n[0] / l, n[1] / l, n[2] / l];
    flats.push({ knots: [a, b, c], normal });
    for (const knot of [a, b, c]) {
      const sum = around.get(knot) ?? [0, 0, 0];
      around.set(knot, [sum[0] + normal[0], sum[1] + normal[1], sum[2] + normal[2]]);
    }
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
  const lit = (n: Normal): number => 0.5 + ((n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]) / Math.hypot(...n) - SUN[2]) * 0.8;
  const facets = flats.map(({ knots, normal }): Facet => {
    // Steel bends before it folds: each corner takes half its light from the facets around it.
    const light = knots.map((knot) => Math.min(1, Math.max(0, mix(lit(normal), lit(around.get(knot)!), 0.5)))) as Facet['light'];
    return { knots, light };
  });
  const creases: Crease[] = [];
  flats.forEach((one, i) => {
    for (const other of flats.slice(i + 1)) {
      const [from, to] = one.knots.filter((knot) => other.knots.includes(knot));
      if (!from || !to) continue;
      const middle = (f: { knots: readonly Knot[] }): number => f.knots.reduce((sum, k) => sum + k.x, 0);
      const [left, right] = middle(one) < middle(other) ? [one, other] : [other, one];
      creases.push({ from, to, turn: lit(left.normal) - lit(right.normal) });
    }
  });
  return { facets, creases };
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

// ---------------------------------------------------------------- paint

const CAP = 132;
/** How far the sides reach back. */
const DEPTH = [-7, 9] as const;
/** The coupe's livery from the top down: white enamel, three pinstripes, white again. */
const LIVERY = ['#f4efe3', '#cf1f2c', '#f7701a', '#ffc02a', '#ece8dd'] as const;

interface WordArt {
  body: string;
  box: { x: number; y: number; w: number; h: number };
}

/** Colours shared by every drawing on a page, under the drawing's own name. */
const ramp = (id: string, from: Point, to: Point, stops: readonly (readonly [number, string, number?])[]): string =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f1(from[0])}" y1="${f1(from[1])}" x2="${f1(to[0])}" y2="${f1(to[1])}">` +
  stops.map(([at, color, opacity]) => `<stop offset="${at}" stop-color="${color}"${opacity === undefined ? '' : ` stop-opacity="${opacity}"`}/>`).join('') +
  '</linearGradient>';

/** What lies between the enamel and the sun: blue shade, nothing, warm glare. */
const SHADE = [[0, '#1d2650', 0.86], [0.24, '#36426f', 0.56], [0.5, '#5a6286', 0], [0.5, '#fffdf6', 0], [0.8, '#fffdf6', 0.9]] as const;

/** Light running evenly across a triangle is a straight gradient, so each facet needs only the line from no light to full. */
function facetLight({ knots, light }: Facet, id: string, shade: string): { defs: string; art: string } {
  const [a, b, c] = knots;
  const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  const gx = ((light[1] - light[0]) * (c.y - a.y) - (light[2] - light[0]) * (b.y - a.y)) / det;
  const gy = ((light[2] - light[0]) * (b.x - a.x) - (light[1] - light[0]) * (c.x - a.x)) / det;
  const g2 = Math.max(gx * gx + gy * gy, 1e-7);
  const at = (l: number): Point => [a.x + (gx * (l - light[0])) / g2, a.y + (gy * (l - light[0])) / g2];
  const [from, to] = [at(0), at(1)];
  // A hair wider than it is, so no light shows through where two of them meet.
  const mid: Point = [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3];
  const wide = knots.map(({ x, y }): Point => {
    const l = Math.hypot(x - mid[0], y - mid[1]) || 1;
    return [x + ((x - mid[0]) / l) * 0.35, y + ((y - mid[1]) / l) * 0.35];
  });
  const r = (v: number): string => String(Math.round(v));
  return {
    defs: `<linearGradient id="${id}" href="#${shade}" x1="${r(from[0])}" y1="${r(from[1])}" x2="${r(to[0])}" y2="${r(to[1])}"/>`,
    art: `<path fill="url(#${id})" d="${pathOf([wide])}"/>`,
  };
}

/** The same light in a few even tones, for drawings too small to show the bend. */
function evenLight(facets: readonly Facet[]): string {
  const tones = new Map<number, Point[][]>();
  for (const { knots, light } of facets) {
    const tone = Math.round((light[0] + light[1] + light[2]) * 4) / 12;
    if (Math.abs(tone - 0.5) > 0.05) tones.set(tone, [...(tones.get(tone) ?? []), knots.map(({ x, y }): Point => [x, y])]);
  }
  return [...tones].map(([tone, polys]) => `<path fill="${tone < 0.5 ? '#2b3660' : '#fffdf6'}" opacity="${f1(Math.abs(tone - 0.5) * 2)}" d="${pathOf(join(polys))}"/>`).join('');
}

const creaseLines = (creases: readonly Crease[]): string =>
  creases.map(({ from: a, to: b }) => `M${f1(a.x)} ${f1(a.y)}l${f1(b.x - a.x)} ${f1(b.y - a.y)}`).join('').replaceAll(' -', '-');

/** Enamel does not bend: it comes off along the sharpest folds and leaves bare steel. */
function chips(creases: readonly Crease[]): Point[][] {
  return creases
    .toSorted((p, q) => Math.abs(q.turn) - Math.abs(p.turn))
    .slice(0, 8)
    .map(({ from: a, to: b }) => {
      const at = mix(0.25, 0.75, rand());
      const reach = mix(4, 10, rand());
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const [ux, uy] = [(b.x - a.x) / l, (b.y - a.y) / l];
      const [x, y] = [mix(a.x, b.x, at), mix(a.y, b.y, at)];
      return Array.from({ length: 9 }, (_, i): Point => {
        const turn = (i / 9) * Math.PI * 2;
        const [along, across] = [Math.cos(turn) * reach * mix(0.7, 1.2, rand()), Math.sin(turn) * 2.6 * mix(0.25, 1.5, rand())];
        return [x + ux * along - uy * across, y + uy * along + ux * across];
      });
    });
}

interface Finish {
  /** Keeps the shapes of several drawings on one page apart. */
  id: string;
  /** Width of the green steel around the enamel. */
  lip: number;
  /** Room around the word. The title screen counts on the shape of its box. */
  pad: number;
  isPlain?: boolean;
}

function paintWord(pieces: readonly Piece[], facets: readonly Facet[], creases: readonly Crease[], { id, lip, pad, isPlain }: Finish): WordArt {
  const outline = join(pieces.map((p) => p.poly));
  const [dx, dy] = DEPTH;
  // Each paint covers everything below it as well, so nothing shows between two of them.
  const paint = LIVERY.slice(1).map((color, i) => `<path fill="${color}" d="${pathOf(join(pieces.filter((p) => p.band > i).map((p) => p.poly)))}"/>`).join('');
  const lit = sweep(outline, dx, dy, (nx, ny) => nx < 0 && -nx > Math.abs(ny));
  const lights = isPlain ? [] : facets.filter(({ light }) => light.some((l) => Math.abs(l - 0.5) > 0.02)).map((facet, i) => facetLight(facet, `${id}${i.toString(36)}`, `${id}-l`));
  const sharp = creases.filter(({ turn }) => Math.abs(turn) > 0.15);
  const bare = isPlain ? [] : chips(creases);
  const all = outline.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const box = { x: Math.min(...xs) + dx - pad, y: Math.min(...ys) - pad + 2.6, w: 0, h: 0 };
  box.w = Math.max(...xs) + pad - 2.6 - box.x;
  box.h = Math.max(...ys) + dy + pad - box.y;
  const defs =
    `<path id="${id}" d="${pathOf(outline)}"/><clipPath id="${id}-c"><use href="#${id}"/></clipPath>` +
    `<filter id="${id}-b" x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur stdDeviation="5"/></filter>` +
    ramp(`${id}-e`, [0, 0], [0, CAP + 6], [[0, '#3fa27f'], [0.35, '#14694f'], [1, '#063026']]) +
    ramp(`${id}-s`, [0, 0], [0, CAP + dy], [[0, '#2c8a6a'], [0.6, '#0f5742'], [1, '#07382c']]) +
    ramp(`${id}-u`, [0, 0], [0, CAP + dy], [[0, '#0a4031'], [1, '#021a14']]) +
    // Sky in the top of the enamel, road in the bottom of it.
    ramp(`${id}-g`, [0, 0], [0, CAP], [[0, '#fff', 0.95], [0.34, '#fff', 0.15], [0.5, '#5b6590', 0.03], [0.62, '#4d5784', 0.1], [0.67, '#4d5784', 0.02], [0.8, '#4d5784', 0.02], [0.83, '#4d5784', 0.1], [1, '#39426b', 0.34]]) +
    (lights.length ? ramp(`${id}-l`, [0, 0], [1, 0], SHADE) : '') +
    lights.map((l) => l.defs).join('');
  const body =
    `<defs>${defs}</defs><g stroke-linejoin="round">` +
    `<use href="#${id}" transform="translate(${dx - 3} ${dy + 5})" filter="url(#${id}-b)" fill="#0b1830" stroke="#0b1830" stroke-width="${f1(lip * 2)}" opacity=".5"/>` +
    // The sides: the same shape again and again, back to where the sheet ends.
    `<g fill="url(#${id}-u)" stroke="url(#${id}-u)" stroke-width="${f1(lip * 2)}">${[1, 0.8, 0.6, 0.4, 0.2].map((t) => `<use href="#${id}" transform="translate(${f1(dx * t)} ${f1(dy * t)})"/>`).join('')}</g>` +
    `<path fill="url(#${id}-s)" d="${lit}"/>` +
    `<use href="#${id}" fill="none" stroke="url(#${id}-e)" stroke-width="${f1(lip * 2)}"/>` +
    `<use href="#${id}" fill="${LIVERY[0]}"/>${paint}` +
    `<g clip-path="url(#${id}-c)"><use href="#${id}" fill="url(#${id}-g)"/>${lights.map((l) => l.art).join('')}` +
    (isPlain ? evenLight(facets) : '') +
    (sharp.length
      ? `<g fill="none"><path stroke="#1b2348" opacity=".45" d="${creaseLines(sharp.filter(({ turn }) => turn < 0))}"/><path stroke="#fffdf6" stroke-width="1.3" opacity=".9" d="${creaseLines(sharp.filter(({ turn }) => turn > 0))}"/></g>`
      : '') +
    (bare.length ? `<g fill="#3c4560"><path id="${id}-f" d="${pathOf(bare)}"/></g><use href="#${id}-f" fill="#b3bcbb" transform="translate(.6 .8)"/>` : '') +
    // The enamel rolls over at its edges: bright toward the sun, dark away from it.
    `<g fill="none"><use href="#${id}" stroke="#fff" stroke-width="3.4" opacity=".75" transform="translate(.9 1.2)"/><use href="#${id}" stroke="#2a3260" stroke-width="4.6" opacity=".2" transform="translate(-1.3 -1.6)"/><use href="#${id}" stroke="#2a3260" stroke-width="2.4" opacity=".26" transform="translate(-.7 -.9)"/></g></g></g>`;
  return { body, box };
}

/** Without a label it is decoration on a page, where the shadow may fall outside the box that places it. */
const svg = ({ body, box }: WordArt, label: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[box.x, box.y, box.w, box.h].map(f1).join(' ')}"${label ? ` role="img" aria-label="${label}"` : ' overflow="visible" aria-hidden="true"'}>${body}</svg>\n`;

// ---------------------------------------------------------------- output

const word = setWord('WRITE-OFF', CAP, 1, 7, 0.14);
const flat: Facet[] = [
  { knots: [{ u: -50, v: -50, x: -50, y: -50, z: 0 }, { u: 2000, v: -50, x: 2000, y: -50, z: 0 }, { u: -50, v: 2000, x: -50, y: 2000, z: 0 }], light: [0.5, 0.5, 0.5] },
];
const paintLines = [0.66, 0.71, 0.76, 0.81].map((v) => v * CAP);
const sheet = crumpledSheet(word.width + CAP * 0.14, CAP, 330, word.width - 92);
const bent = press(word.triangles, sheet.facets, paintLines);
const straight = paintWord(press(word.triangles, flat, paintLines), flat, [], { id: 'wo', lip: 2.6, pad: 6.8 });
const wrecked = paintWord(bent, sheet.facets, sheet.creases, { id: 'ww', lip: 2.6, pad: 7.8 });
const sign = drawSign(true);

const outDir = 'src/intro/art';
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/word-wrecked.svg`, svg(wrecked, ''));
writeFileSync(`${outDir}/sign.svg`, svg(sign, ''));
writeFileSync(`${outDir}/chevrons.svg`, drawChevrons());
writeFileSync('public/assets/wordmark.svg', svg(lockup(), 'Write-Off Ridge'));
writeFileSync('public/assets/wordmark-compact.svg', svg(compact(), 'Write-Off Ridge'));

// The loading screen has to paint before any other file arrives, so its drawings live in the page.
let page = readFileSync('index.html', 'utf8');
for (const [name, art] of Object.entries({ word: svg(straight, ''), sign: svg(drawSign(false), '') })) {
  const slot = new RegExp(`(<!-- art:${name} -->)[\\s\\S]*?(<!-- /art -->)`);
  if (!slot.test(page)) throw new Error(`index.html has no slot for ${name}`);
  page = page.replace(slot, (_, open: string, close: string) => open + art.trim() + close);
}
writeFileSync('index.html', page);

/** The board for the wipe: a curve warning sign in the sun. Both ends stick out ahead and are cut in behind by the same amount. */
function drawChevrons(): string {
  const bar = (x: number, width: number): string => `M${x} 0h${width}l40 50-40 50h${-width}l40-50z`;
  const bars = ([[0, 10], [22, 20], [118, 20], [150, 10]] as const).map(([x, width]) => bar(x, width)).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" preserveAspectRatio="none"><defs>` +
    ramp('cv-y', [0, 0], [0, 100], [[0, '#ffdc6b'], [0.4, '#ffc629'], [1, '#e59a14']]) +
    ramp('cv-k', [0, 0], [0, 100], [[0, '#2c3b3c'], [0.4, '#0f1f20'], [1, '#050f12']]) +
    `</defs><path fill="url(#cv-y)" d="M0 0H160L200 50 160 100H0L40 50z"/><path fill="url(#cv-k)" d="${bars}"/></svg>\n`
  );
}

/** A plate of sign aluminium with a face stuck on it, and its bolts. */
function plate(id: string, w: number, h: number, corner: readonly [number, number, number]): { defs: string; back: string; front: string; inner: string } {
  const [cx, cy, r] = corner;
  const shape = (inset: number, radius: number): string =>
    pathOf([soften([[inset, inset], [w - cx - inset * 0.36, inset], [w - inset, cy + inset * 0.5], [w - inset, h - inset], [inset, h - inset]], [radius, r, r, radius, radius])]);
  const face = shape(0, 15);
  const defs =
    `<path id="${id}-p" d="${face}"/><filter id="${id}-b" x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur stdDeviation="5"/></filter>` +
    ramp(`${id}-f`, [0, 0], [w * 0.3, h], [[0, '#138f6c'], [0.45, '#006f53'], [1, '#004c39']]) +
    ramp(`${id}-m`, [0, 0], [0, h + 8], [[0, '#d8dfdc'], [0.5, '#87938f'], [1, '#3d4947']]) +
    ramp(`${id}-w`, [0, 0], [0, h], [[0, '#fff'], [0.6, '#f7f6ef'], [1, '#d5dcd8']]) +
    // Where the sky catches the reflective sheet.
    ramp(`${id}-g`, [w * 0.1, 0], [w * 0.62, h], [[0.18, '#fff', 0], [0.36, '#e9fff6', 0.2], [0.5, '#e9fff6', 0.13], [0.501, '#fff', 0.03], [0.7, '#fff', 0]]);
  const back =
    `<use href="#${id}-p" transform="translate(-8 13)" filter="url(#${id}-b)" fill="#0b1830" opacity=".5"/>` +
    `<g fill="url(#${id}-m)">${[1, 0.75, 0.5, 0.25].map((t) => `<use href="#${id}-p" transform="translate(${f1(-5 * t)} ${f1(6.5 * t)})"/>`).join('')}</g>`;
  const front =
    `<use href="#${id}-p" fill="url(#${id}-f)" stroke="#cfe0d8" stroke-width="1.2" stroke-opacity=".7"/><path fill="none" stroke="url(#${id}-w)" stroke-width="4.5" d="${shape(10.2, 9)}"/>`;
  return { defs, back, front, inner: `<use href="#${id}-p" fill="url(#${id}-g)"/>` };
}

function bolt(id: string, x: number, y: number): string {
  return `<g transform="translate(${f1(x)} ${y})"><circle cx="-1.2" cy="1.8" r="6.6" fill="#00251b" opacity=".55"/><circle r="5.8" fill="url(#${id}-m)"/><path fill="#4b5855" d="M-3 0l1.5-2.6h3l1.5 2.6-1.5 2.6h-3z"/></g>`;
}

/** The second word: a guide sign, whole or with a corner bent where its bolt pulled through. */
function drawSign(isTorn: boolean): WordArt {
  const cap = 84;
  const ridge = setWord('RIDGE', cap, 0.86, 9, 0);
  const letters = pathOf(join(ridge.triangles.map((t) => t.p)));
  const w = ridge.width + 74;
  const h = cap + 62;
  const id = isTorn ? 'st' : 'sg';
  // The missing corner, or a sliver too small to see.
  const { defs, back, front, inner } = plate(id, w, h, isTorn ? [30, 26, 3] : [15, 15, 9]);
  const fold = !isTorn
    ? ''
    : `<path fill="#00251b" opacity=".45" d="M${f1(w - 34)} 1L${f1(w + 1)} 32L${f1(w - 44)} 44z"/>` +
      `<path fill="url(#${id}-k)" d="M${f1(w - 31)}-0.5L${f1(w + 0.5)} 27L${f1(w - 36)} 34z"/><path fill="#56635f" d="M${f1(w - 31)}-0.5L${f1(w - 36)} 34L${f1(w - 48)}-0.5z"/>`;
  const creased = isTorn ? ramp(`${id}-k`, [w - 38, 34], [w - 6, 8], [[0, '#8b9894'], [0.6, '#eef2f0'], [1, '#aab5b1']]) : '';
  const body =
    `<defs>${defs}${creased}<path id="${id}" d="${letters}"/></defs>${back}${front}` +
    `<use href="#${id}" fill="#00382a" opacity=".6" transform="translate(33.8 32.8)"/><use href="#${id}" fill="url(#${id}-w)" transform="translate(35 31)"/>${inner}${fold}` +
    `${bolt(id, 26, 21.4)}${isTorn ? '' : bolt(id, w - 26, 21.4)}`;
  return { body, box: { x: -11, y: -4, w: w + 15, h: h + 18 } };
}

/** A picture of its own is cut off at its box, and the shadow falls to the lower left. */
function roomForShadow({ x, y, w, h }: WordArt['box']): WordArt['box'] {
  return { x: x - 10, y, w: w + 10, h: h + 12 };
}

/** Both words together, for the poster, the social card and anywhere the parts do not move. */
function lockup(): WordArt {
  const [x, y, scale, tilt] = [250, CAP + 6, 0.86, 7];
  const strap = (sx: number, sy: number, length: number, turn: number): string =>
    `<path fill="url(#lk-s)" transform="translate(${sx} ${sy}) rotate(${turn})" d="M-6-14h12v${length}h-12z"/>`;
  const body =
    `<defs>${ramp('lk-s', [-6, 0], [6, 0], [[0, '#e3e9e6'], [0.35, '#9aa6a2'], [1, '#4b5855']])}</defs>` +
    `${strap(x + 24, y + 8, 40, 0)}${strap(556, CAP + 4, 34, -24)}${wrecked.body}` +
    `<g transform="translate(${x} ${y}) scale(${scale}) rotate(${tilt} 26 22)">${sign.body}</g>`;
  const bottom = y + (sign.box.h + sign.box.w * Math.sin((tilt * Math.PI) / 180)) * scale;
  return { body, box: roomForShadow({ ...wrecked.box, h: bottom - wrecked.box.y }) };
}

/** One line for headers and other small places: the word has run into the sign. Fine detail is left out. */
function compact(): WordArt {
  const run = paintWord(bent, sheet.facets, [], { id: 'wc', lip: 4, pad: 9, isPlain: true });
  const cap = 92;
  const ridge = setWord('RIDGE', cap, 0.9, 11, 0);
  const letters = pathOf(join(ridge.triangles.map((t) => t.p)));
  const [w, h] = [ridge.width + 48, cap + 44];
  const { defs, back, front } = plate('wd', w, h, [16, 16, 10]);
  const [x, y, tilt] = [run.box.x + run.box.w - 6, -8, 6];
  const body =
    `<g transform="translate(${f1(x)} ${y}) rotate(${tilt})"><defs>${defs}</defs>${back}${front}<path fill="url(#wd-w)" transform="translate(24 22)" d="${letters}"/></g>${run.body}`;
  const [sin, cos] = [Math.sin((tilt * Math.PI) / 180), Math.cos((tilt * Math.PI) / 180)];
  const top = Math.min(run.box.y, y - 8);
  const bottom = Math.max(run.box.y + run.box.h, y + w * sin + h * cos + 8);
  return { body, box: roomForShadow({ x: run.box.x, y: top, w: x + w * cos + 8 - run.box.x, h: bottom - top }) };
}
