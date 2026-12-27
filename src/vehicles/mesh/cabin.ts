import { add, clamp, cross, lerp, mix, normalize, scale, steps, sub } from './geo.ts';
import type { Curve, V3 } from './geo.ts';
import type { PartBuilder } from './part-builder.ts';
import type { ColumnCut, Shell } from './shell.ts';
import { S, surf } from './surfaces.ts';
import type { Surf } from './surfaces.ts';

/** Where a side pillar or window edge meets the waistline (zb) and the roof (zt). */
export interface CabinNode {
  zb: number;
  zt: number;
}

/** `open` leaves a hole in the wall, for whatever is meant to be behind it. */
export type CabinSpan = 'paint' | 'black' | 'open' | { pane: number; part: 'fixed' | 'door' };

export interface CabinDef {
  /** Windscreen base / roof front / roof rear / backlight base on the centreline. */
  zw: number;
  zrf: number;
  zrr: number;
  zbl: number;
  /** How far each of those edges bends back (windscreen) or forward (backlight) at the corners. */
  bowW: number;
  bowRf: number;
  bowRr: number;
  bowBl: number;
  /** Waistline half width measured in from the shell shoulder. */
  ledge: Curve;
  /** Waistline rise above the shoulder. */
  rise: number;
  roofHW: Curve;
  roofY: Curve;
  roofCrown: number;
  roofEdge: number;
  /** Extra outward bow of the side glass at mid height. */
  bulge: number;
  /** Front-face width of the A pillars and rear-face width of the C pillars. */
  pillarA: number;
  pillarC: number;
  /** Interior nodes; the ends are the windscreen and backlight corners. */
  nodes: readonly CabinNode[];
  /** One more entry than `nodes`. */
  spans: readonly CabinSpan[];
  /** Glass height range as fractions from waist to roof. */
  glass: readonly [number, number];
  seal: number;
  windshield?: CabinSpan;
  backlight?: CabinSpan;
  roof?: Surf;
  pillar?: Surf;
}

/** Glass faces carry pane-space UVs for the crack texture; `light` holds the pane id. */
const glassSurf = (pane: number): Surf => surf(0x0d1418, 0.06, 0, 0, pane);

/** Shell stations the cabin needs so that waistline vertices line up with the body below. */
export function cabinCuts(def: CabinDef): ColumnCut[] {
  const front = def.zw + def.bowW;
  const rear = def.zbl - def.bowBl;
  const cuts: ColumnCut[] = [
    { id: 'cabin-front', z: def.zw },
    { id: 'cabin-front-corner', z: front },
    { id: 'cabin-rear-corner', z: rear },
    { id: 'cabin-rear', z: def.zbl },
  ];
  const zs = [front, ...def.nodes.map((n) => n.zb), rear];
  def.spans.forEach((span, i) => {
    if (i > 0) cuts.push({ id: `cabin-${i}`, z: zs[i]! });
    if (typeof span === 'object') {
      cuts.push({ id: `seal-${i}a`, z: zs[i]! + def.seal }, { id: `seal-${i}b`, z: zs[i + 1]! - def.seal });
    }
  });
  return cuts;
}

interface LoopPoint {
  base: V3;
  top: V3;
  /** Roof edge after the bevel. */
  roof: V3;
  span: CabinSpan;
  /** Pane-space U, or null outside glass. */
  key: number;
}

export interface CabinParts {
  body: PartBuilder;
  /** Skin of the side span between waist and shoulder, by z. */
  ledgePart: (z: number) => PartBuilder;
  glassFixed: PartBuilder;
  glassDoor: PartBuilder;
  /** Receives the backlight frame and rear pillars when the tailgate includes them. */
  rear?: PartBuilder;
  paint: Surf;
}

/** One face of the cabin's inner lining, right half. */
export interface LinerFace {
  quad: readonly [V3, V3, V3, V3];
  /** Direction it should look. */
  dir: V3;
  kind: 'pillar' | 'header' | 'foot' | 'reveal' | 'roof';
}

/** The cabin from inside: lining for everything that is bodywork, open where there is glass. */
export interface CabinFrame {
  liner: LinerFace[];
  /** Inner edges. Cowl and header run from the centreline out; waist runs from the windscreen back. */
  cowl: V3[];
  header: V3[];
  waist: V3[];
}

const LINER = 0.022;

/** Builds the right half; callers wrap this in `mirrored` on every builder involved. */
export function buildCabin(
  shell: Shell,
  def: CabinDef,
  cowlY: (u: number) => number,
  tailY: (u: number) => number,
  out: CabinParts,
): { screen: (x: number, v: number) => V3; frame: CabinFrame } {
  const zwC = def.zw + def.bowW;
  const zblC = def.zbl - def.bowBl;
  const zrfC = def.zrf + def.bowRf;
  const zrrC = def.zrr - def.bowRr;
  const shoulderX = (z: number): number => shell.topPoint(shell.sAtZ(z))[0];
  const baseHW = (z: number): number => shoulderX(z) - def.ledge(z);
  const wF = baseHW(zwC);
  const wR = baseHW(zblC);
  const rF = def.roofHW(zrfC);
  const rR = def.roofHW(zrrC);
  const e = def.roofEdge;
  const eh = e * 0.55;

  const across = (halfBase: number, halfTop: number, pillar: number): number[] => {
    // Same fractions on glass top and bottom: outer edge, seal, then even spacing to the centre.
    const w = (halfBase + halfTop) / 2;
    const g = 1 - pillar / w;
    const n = 5;
    return [...steps(0, g - def.seal / w, (g - def.seal / w) / n), g, 1];
  };
  const fracs = across(Math.max(wF, 0.3), rF, def.pillarA);
  const fracsR = across(Math.max(wR, 0.2), rR, def.pillarC);

  const zbs = [zwC, ...def.nodes.map((n) => n.zb), zblC];
  const zts = [zrfC, ...def.nodes.map((n) => n.zt), zrrC];
  const topZ = (zb: number): number => {
    for (let i = 0; i + 1 < zbs.length; i++)
      if (zb <= zbs[i + 1]! + 1e-6) return lerp(zts[i]!, zts[i + 1]!, clamp((zb - zbs[i]!) / (zbs[i + 1]! - zbs[i]!), 0, 1));
    return zrrC;
  };

  const screenSpan: CabinSpan = def.windshield ?? { pane: 0, part: 'fixed' };
  const backSpan: CabinSpan = def.backlight ?? { pane: 1, part: 'fixed' };
  const ws: LoopPoint[] = fracs.map((f, i) => ({
    base: [f * wF, cowlY((f * wF) / shoulderX(zwC)), def.zw + def.bowW * f * f],
    top: [f * rF, def.roofY(zrfC) + def.roofCrown * 0.4 * (1 - f * f), def.zrf + def.bowRf * f * f],
    roof: [f * (rF - e), def.roofY(zrfC) + eh + def.roofCrown * 0.55 * (1 - f * f), def.zrf + def.bowRf * f * f + e],
    span: i < fracs.length - 2 ? screenSpan : 'paint',
    key: 0,
  }));
  const bl: LoopPoint[] = fracsR.map((f, i) => ({
    base: [f * wR, tailY((f * wR) / shoulderX(zblC)), def.zbl - def.bowBl * f * f],
    top: [f * rR, def.roofY(zrrC) + def.roofCrown * 0.4 * (1 - f * f), def.zrr - def.bowRr * f * f],
    roof: [f * (rR - e), def.roofY(zrrC) + eh + def.roofCrown * 0.55 * (1 - f * f), def.zrr - def.bowRr * f * f - e],
    span: i < fracsR.length - 2 ? backSpan : 'paint',
    key: 0,
  }));

  const sideZ: number[] = [];
  for (const c of shell.columns) {
    if (c.z < zwC - 1e-4 || c.z > zblC + 1e-4 || c.x < 0.2) continue;
    if (sideZ.length === 0 || c.z - sideZ[sideZ.length - 1]! > 1e-4) sideZ.push(c.z);
  }
  sideZ[0] = zwC;
  sideZ[sideZ.length - 1] = zblC;
  const side: LoopPoint[] = sideZ.map((z) => {
    const zt = topZ(z);
    let k = 0;
    while (k < def.nodes.length && z >= zbs[k + 1]! - 1e-4) k++;
    const sTop = shell.sAtZ(z);
    return {
      base: [baseHW(z), shell.topAt(sTop) + def.rise, z] as V3,
      top: [def.roofHW(zt), def.roofY(zt), zt] as V3,
      roof: [def.roofHW(zt) - e, def.roofY(zt) + eh, clamp(zt, zrfC + e, zrrC - e)] as V3,
      span: def.spans[k]!,
      key: k,
    };
  });
  ws[ws.length - 1]!.base = side[0]!.base;
  bl[bl.length - 1]!.base = side[side.length - 1]!.base;

  // Height stations: pillar foot, seal, glass, seal, header.
  const [g0, g1] = def.glass;
  const tall = def.roofY((zrfC + zrrC) / 2) - shell.def.top((zwC + zblC) / 2);
  const sv = def.seal / tall;
  const vs = [0, ...(g0 > 0.005 ? [g0] : []), g0 + sv, ...steps(g0 + sv, g1 - sv, (g1 - g0) / 4).slice(1, -1), g1 - sv, g1, ...(g1 < 0.995 ? [1] : [])];
  const isGlassRow = (j: number): boolean => j >= 0 && j + 1 < vs.length && vs[j]! >= g0 + sv - 1e-6 && vs[j + 1]! <= g1 - sv + 1e-6;
  const isSealRow = (j: number): boolean => vs[j]! >= g0 - 1e-6 && vs[j + 1]! <= g1 + 1e-6;

  const frame: CabinFrame = { liner: [], cowl: [], header: [], waist: [] };
  // Into the cabin, square to the windscreen and to the side glass.
  const slope = normalize(sub(ws[0]!.top, ws[0]!.base));
  const inFront: V3 = [0, -slope[2] * LINER, slope[1] * LINER];
  const inSide: V3 = [-LINER, -0.15 * LINER, 0];
  const wall = (loop: LoopPoint[], face: 'front' | 'side' | 'rear'): void => {
    const rows = loop.map((p) =>
      vs.map((v): V3 => {
        const q: V3 = [lerp(p.base[0], p.top[0], v), lerp(p.base[1], p.top[1], v), lerp(p.base[2], p.top[2], v)];
        const b = 4 * v * (1 - v) * def.bulge;
        if (face === 'side') return [q[0] + b, q[1], q[2]];
        // Fade the bow in from the pillars so the corner stays shared with the side wall.
        const f = p.top[0] / (face === 'front' ? rF : rR);
        const k = b * (1 - f * f) * 0.6;
        return [q[0] + b * f * f * f * f, q[1] + k * 0.5, q[2] + (face === 'front' ? -k : k)];
      }),
    );
    const outward: V3 = face === 'side' ? [1, 0.2, 0] : [0, 0.6, face === 'front' ? -1 : 1];
    const inset = rows.map((row, i) =>
      row.map((p, j): V3 => {
        const a = rows[Math.max(0, i - 1)]![j]!;
        const b = rows[Math.min(rows.length - 1, i + 1)]![j]!;
        const c = row[Math.max(0, j - 1)]!;
        const d = row[Math.min(row.length - 1, j + 1)]!;
        let n = normalize(cross(sub(b, a), sub(d, c)));
        if (n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0) n = scale(n, -1);
        return add(p, scale(n, -0.009));
      }),
    );
    // The front and side linings share the pillar's edge, so they meet without a slit.
    const deep = rows.map((row, i) => {
      const f = loop[i]!.top[0] / rF;
      const shift = face === 'side' ? (i === 0 ? add(inFront, inSide) : inSide) : add(inFront, scale(inSide, f ** 6));
      return row.map((p) => add(p, shift));
    });
    const inward: V3 = face === 'side' ? [-1, 0, 0] : [0, -0.3, 1];
    if (face === 'front') {
      frame.cowl = deep.map((c) => c[0]!);
      frame.header = deep.map((c) => c[c.length - 1]!);
    } else if (face === 'side') frame.waist = deep.map((c) => c[0]!);
    const line = (i: number, j: number, kind: LinerFace['kind']): void => {
      // The rail over the screen is kept thin in here: the driver would rather have the sky.
      const isRail = face === 'front' && kind === 'header' && typeof loop[i]!.span === 'object';
      const low = (k: number): V3 => (isRail ? mix(deep[k]![j]!, deep[k]![deep[k]!.length - 1]!, 0.6) : deep[k]![j]!);
      if (isRail && j + 2 < vs.length) return;
      const face4: LinerFace = { quad: [low(i), deep[i]![j + 1]!, deep[i + 1]![j + 1]!, low(i + 1)], dir: inward, kind };
      frame.liner.push(face4);
      // The narrow strip that turns the corner into the pillar can face either way.
      if (face === 'side' && i === 0) frame.liner.push({ ...face4, dir: scale(inward, -1) });
    };
    if (face !== 'rear') {
      // Roof edge: from the top of the wall up to the headlining.
      for (let i = 0; i + 1 < loop.length; i++) {
        const top = vs.length - 1;
        const up = (k: number): V3 => add(loop[k]!.roof, [0, -LINER, 0]);
        frame.liner.push({ quad: [deep[i]![top]!, deep[i + 1]![top]!, up(i + 1), up(i)], dir: [face === 'side' ? -0.5 : 0, -1, 0.3], kind: 'roof' });
      }
    }
    // Spans in U that are glass, each with its seal columns at the ends.
    const spanOf = (i: number): { a: number; b: number } => {
      let a = i;
      let b = i;
      while (a > 0 && loop[a - 1]!.key === loop[i]!.key && loop[a - 1]!.span === loop[i]!.span) a--;
      while (b < loop.length - 2 && loop[b + 1]!.key === loop[i]!.key && loop[b + 1]!.span === loop[i]!.span) b++;
      return { a, b };
    };
    for (let i = 0; i + 1 < loop.length; i++) {
      const span = loop[i]!.span;
      const { a, b } = spanOf(i);
      const opensAtCentre = face !== 'side';
      for (let j = 0; j + 1 < vs.length; j++) {
        const quad = (src: readonly (readonly V3[])[]): [V3, V3, V3, V3] => [src[i]![j]!, src[i]![j + 1]!, src[i + 1]![j + 1]!, src[i + 1]![j]!];
        const body = face === 'rear' && out.rear ? out.rear : out.body;
        const kind = vs[j]! >= g1 - sv - 1e-6 ? 'header' : vs[j + 1]! <= g0 + 1e-6 ? 'foot' : 'pillar';
        // From the driver's seat the A pillars shrink to a slim post, open to the glass on both sides.
        const opensUp = kind === 'pillar' && (face === 'side' ? loop[i]!.key === 0 || (loop[i]!.key === 1 && i === a) : i === b && typeof span === 'object');
        const seesGlass = typeof span === 'object' && isGlassRow(j) && i !== b && (i !== a || opensAtCentre);
        if (face !== 'rear' && !seesGlass && !opensUp) line(i, j, kind);
        if (opensUp && face === 'side' && loop[i]!.key === 1) {
          // What is left of the side window's front frame: a thin upright, else its edge-on seal shimmers.
          const post = (jj: number, dz: number): V3 => add(inset[i + 1]![jj]!, [-0.006, 0, dz]);
          frame.liner.push({ quad: [post(j, -0.005), post(j + 1, -0.005), post(j + 1, 0.013), post(j, 0.013)], dir: inward, kind: 'reveal' });
        }
        if (face !== 'rear' && seesGlass) {
          // Depth of the window frame, between the lining and the pane.
          const mid = scale(add(inset[i]![j]!, inset[i + 1]![j + 1]!), 0.5);
          const reveal = (i0: number, j0: number, i1: number, j1: number): void => {
            const at = scale(add(inset[i0]![j0]!, inset[i1]![j1]!), 0.5);
            frame.liner.push({ quad: [inset[i0]![j0]!, inset[i1]![j1]!, deep[i1]![j1]!, deep[i0]![j0]!], dir: sub(mid, at), kind: 'reveal' });
          };
          if (!isGlassRow(j - 1)) reveal(i, j, i + 1, j);
          if (!isGlassRow(j + 1) && face === 'side') reveal(i, j + 1, i + 1, j + 1);
          if (i + 1 === b && face === 'side') reveal(i + 1, j, i + 1, j + 1);
          if (!opensAtCentre && i - 1 === a && loop[i]!.key > 1) reveal(i, j, i, j + 1);
        }
        if (span === 'open') continue;
        if (typeof span !== 'object') {
          const [p0, p1, p2, p3] = quad(rows);
          body.quad(p0, p1, p2, p3, span === 'black' ? S.satin : (def.pillar ?? out.paint), { dir: outward });
          continue;
        }
        const sealCol = (i === b || (i === a && !opensAtCentre));
        const isPane = isGlassRow(j) && !sealCol;
        // The windscreen runs on behind its seal and header, which are only skin-deep: seen from
        // inside there would be a clear gap round the edge of a cracked screen.
        const isLast = j + 2 === vs.length;
        if (isPane || (face === 'front' && vs[j]! >= g0 - 1e-6 && !(isLast && i === b))) {
          let [p0, p1, p2, p3] = quad(inset);
          // The roof edge rolls over the top row: stay well under it, the rail inside covers the rest.
          if (!isPane) [p0, p1, p2, p3] = [p0, isLast ? mix(p0, p1, 0.62) : p1, isLast ? mix(p3, p2, 0.62) : p2, p3];
          const u = (k: number): number => (opensAtCentre ? 0.5 + 0.5 * (rows[k]![0]![0] / rows[b]![0]![0]) : (k - a - 1) / Math.max(1, b - a - 1));
          const w = (k: number): number => (vs[k]! - g0) / (g1 - g0);
          const glass = span.part === 'door' ? out.glassDoor : out.glassFixed;
          glass.quad(p0, p1, p2, p3, glassSurf(span.pane), { dir: outward }, [
            [u(i), w(j)],
            [u(i), w(j + 1)],
            [u(i + 1), w(j + 1)],
            [u(i + 1), w(j)],
          ]);
          if (isPane) continue;
        }
        if (!isSealRow(j)) {
          const [p0, p1, p2, p3] = quad(rows);
          // The strip under the windscreen belongs to the cowl, not the pillars.
          const foot = face === 'front' && vs[j]! < g0;
          body.quad(p0, p1, p2, p3, foot ? S.black : (def.pillar ?? out.paint), { dir: outward });
          continue;
        }
        // Rubber seal: slopes from the body surface down to the recessed glass.
        const isIn = (ii: number, jj: number): boolean => {
          const colIn = opensAtCentre ? ii <= b : ii > a && ii <= b;
          return colIn && vs[jj]! >= g0 + sv - 1e-6 && vs[jj]! <= g1 - sv + 1e-6;
        };
        const at = (ii: number, jj: number): V3 => (isIn(ii, jj) ? inset[ii]![jj]! : rows[ii]![jj]!);
        body.quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), S.black, { dir: outward });
      }
    }
  };
  wall(ws, 'front');
  wall(side, 'side');
  wall(bl, 'rear');

  // Roof: rolled edge, then a crowned panel.
  const roof = def.roof ?? out.paint;
  const up = { dir: [0, 1, 0] as V3 };
  // The headlining also stops sunlight falling through the roof and out of the windows.
  out.body.lining = S.cabin;
  for (const loop of [ws, side, bl]) {
    for (let i = 0; i + 1 < loop.length; i++) {
      const [p, q] = [loop[i]!, loop[i + 1]!];
      out.body.quad(p.top, p.roof, q.roof, q.top, roof, up);
    }
  }
  const Rf = ws[ws.length - 1]!.roof;
  const Rb = bl[bl.length - 1]!.roof;
  const n = side.length;
  const cols = ws.length;
  const rows: V3[][] = [];
  for (let i = 0; i < cols; i++) {
    const row: V3[] = [];
    const f = ws[i]!.roof;
    const u = f[0] / Rf[0];
    // The rear loop may use different fractions; sample it at the same U.
    const b = sampleLoop(bl.map((p) => p.roof), u * Rb[0]);
    for (let k = 0; k < n; k++) {
      const r = side[k]!.roof;
      const v = (r[2] - Rf[2]) / (Rb[2] - Rf[2] || 1);
      const x = (1 - v) * f[0] + v * b[0] + u * r[0] - u * ((1 - v) * Rf[0] + v * Rb[0]);
      const crown = def.roofCrown * 0.45 * (1 - u * u) * 4 * v * (1 - v);
      const y = (1 - v) * f[1] + v * b[1] + r[1] - ((1 - v) * Rf[1] + v * Rb[1]) + crown;
      const z = (1 - v) * f[2] + v * b[2] + r[2] - ((1 - v) * Rf[2] + v * Rb[2]);
      row.push([x, y, z]);
    }
    rows.push(row);
  }
  out.body.grid(rows, roof, up);
  out.body.lining = null;
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let k = 0; k + 1 < n; k++) {
      const at = (a: number, b: number): V3 => add(rows[a]![b]!, [0, -LINER, 0]);
      frame.liner.push({ quad: [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], dir: [0, -1, 0], kind: 'roof' });
    }
  }

  // Waistline ledge from the shoulder in to the pillars and glass.
  for (let i = 0; i + 1 < side.length; i++) {
    const [p, q] = [side[i]!.base, side[i + 1]!.base];
    const a = shell.topPoint(shell.sAtZ(sideZ[i]!));
    const b = shell.topPoint(shell.sAtZ(sideZ[i + 1]!));
    out.ledgePart((sideZ[i]! + sideZ[i + 1]!) / 2).quad(a, p, q, b, out.paint, up);
  }

  const screen = (x: number, v: number): V3 => {
    const base = sampleLoop(ws.map((p) => p.base), Math.abs(x));
    const top = sampleLoop(ws.map((p) => p.top), Math.abs(x) * (rF / wF));
    return [lerp(x, Math.sign(x) * top[0], v), lerp(base[1], top[1], v), lerp(base[2], top[2], v)];
  };
  return { screen, frame };
}

export function sampleLoop(points: readonly V3[], x: number): V3 {
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    if (x <= b[0] + 1e-6) {
      const t = clamp((x - a[0]) / (b[0] - a[0] || 1), 0, 1);
      return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    }
  }
  return points[points.length - 1]!;
}
