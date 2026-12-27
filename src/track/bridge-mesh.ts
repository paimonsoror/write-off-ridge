import type { Vec3 } from '../shared/contract.ts';
import { BELT, HEAD, TOLL, TOWER, besideRoad } from './bridge.ts';
import type { BridgePaint, BridgeSpec } from './bridge.ts';
import type { Course } from './layout.ts';
import { clamp, createRng, hash2 } from './rng.ts';
import { mixRgb, rgb, scaleRgb } from './span-mesh.ts';
import type { Rgb, SpanBuilder, Uv } from './span-mesh.ts';

const CORNERS: readonly [Uv, Uv, Uv, Uv] = [[0, 0], [1, 0], [1, 1], [0, 1]];
/** The girder's cross-section, [lateral, up], round from the top left to the top right. */
const GIRDER = [[-9.95, -0.1], [-9.95, -1.3], [-6.2, -3.3], [6.2, -3.3], [9.95, -1.3], [9.95, -0.1]] as const;
const BAY_M = 8;
const CABLE_LATERAL = 11.5;
/** The least a main cable clears the road by, halfway between two towers. */
const CABLE_LOW = 5.5;
const HANGER_M = 12;
const PIER_M = 58;
const UP: Vec3 = { x: 0, y: 1, z: 0 };

/** Everything of a bridge that is not its deck: towers, cables, what is under the road, and what is missing from it. */
export function addBridge(out: SpanBuilder, course: Course, bridge: BridgeSpec): void {
  const works = new Works(out, course, bridge);
  works.girder();
  works.brokenEnds();
  works.lostPieces();
  bridge.towers.forEach((s, i) => works.sailor(s, i));
  works.cables();
  works.piers();
  works.lamps();
  works.toll();
}

class Works {
  private readonly out: SpanBuilder;
  private readonly course: Course;
  private readonly bridge: BridgeSpec;
  private readonly paint: Record<keyof BridgePaint, Rgb>;
  private readonly open: readonly [number, number];
  private readonly sea: number;

  constructor(out: SpanBuilder, course: Course, bridge: BridgeSpec) {
    this.out = out;
    this.course = course;
    this.bridge = bridge;
    this.paint = Object.fromEntries(Object.entries(bridge.paint).map(([key, hex]) => [key, rgb(hex)])) as Record<keyof BridgePaint, Rgb>;
    this.open = course.spec.land.open![0]!;
    this.sea = course.flank.sea;
  }

  private at(s: number, lateral: number, up: number): Vec3 {
    return besideRoad(this.course.line, s, lateral, up);
  }

  /** On the deck's own cross-section, banking included. */
  private onDeck(s: number, lateral: number, up: number): Vec3 {
    const p = this.course.line.point(s, lateral);
    return { x: p.x, y: p.y + up, z: p.z };
  }

  /** An upright box square to the road. */
  private block(s: number, lateral: number, bottom: number, top: number, halfWidth: number, halfLength: number, color: Rgb, ahead = 0): void {
    const h = this.course.line.heading(s);
    const c = this.at(s, lateral, (bottom + top) / 2);
    this.out.box(
      { x: c.x + Math.sin(h) * ahead, y: c.y, z: c.z - Math.cos(h) * ahead },
      { x: Math.cos(h) * halfWidth, y: 0, z: Math.sin(h) * halfWidth },
      { x: 0, y: (top - bottom) / 2, z: 0 },
      { x: -Math.sin(h) * halfLength, y: 0, z: Math.cos(h) * halfLength },
      color,
    );
  }

  /** A square bar from one point to another. */
  private bar(a: Vec3, b: Vec3, half: number, color: Rgb): void {
    const y = { x: (b.x - a.x) / 2, y: (b.y - a.y) / 2, z: (b.z - a.z) / 2 };
    const length = Math.hypot(y.x, y.y, y.z);
    if (length < 1e-4) return;
    const other = Math.abs(y.y) / length > 0.9 ? { x: 1, y: 0, z: 0 } : UP;
    const x = scaled(cross(y, other), half);
    this.out.box({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }, x, y, scaled(cross(x, y), half), color);
  }

  /** Stretches of whole deck between the missing pieces and the steps. */
  private pieces(): { from: number; to: number; endsAtGap: boolean; startsAtGap: boolean }[] {
    const { gaps, drops } = this.course.plan;
    const [open, end] = this.open;
    const cuts = [...gaps.map((g) => ({ s0: g.s0, s1: g.s1, isGap: true })), ...drops.map((d) => ({ s0: d.s0, s1: d.s1, isGap: false }))]
      .filter((c) => c.s0 > open && c.s1 < end)
      .sort((a, b) => a.s0 - b.s0);
    const out: { from: number; to: number; endsAtGap: boolean; startsAtGap: boolean }[] = [];
    let from = open - 1;
    let startsAtGap = false;
    for (const cut of cuts) {
      out.push({ from, to: cut.s0, endsAtGap: cut.isGap, startsAtGap });
      from = cut.s1;
      startsAtGap = cut.isGap;
    }
    out.push({ from, to: end + 1, endsAtGap: false, startsAtGap });
    return out;
  }

  girder(): void {
    const { girder, truss, concrete } = this.paint;
    const [first, last] = this.bridge.anchors;
    for (const { from, to } of this.pieces()) {
      const bays = Math.max(1, Math.round((to - from) / BAY_M));
      for (let i = 0; i < bays; i++) {
        const s0 = from + ((to - from) * i) / bays;
        const s1 = from + ((to - from) * (i + 1)) / bays;
        this.out.span(s0, s1);
        for (let k = 0; k + 1 < GIRDER.length; k++) {
          const [a, b] = [GIRDER[k]!, GIRDER[k + 1]!];
          const isFascia = k === 0 || k === GIRDER.length - 2;
          this.out.quad(this.onDeck(s0, a[0], a[1]), this.onDeck(s1, a[0], a[1]), this.onDeck(s1, b[0], b[1]), this.onDeck(s0, b[0], b[1]), CORNERS, isFascia ? concrete : scaleRgb(girder, k === 2 ? 0.8 : 1));
        }
        // Ends of the girder, showing at the gaps.
        if (i === 0) this.endFace(s0, 1);
        if (i === bays - 1) this.endFace(s1, -1);
        const isHung = s0 > first && s1 < last;
        if (!isHung) continue;
        for (const side of [-1, 1]) {
          const [top0, top1] = [this.onDeck(s0, side * 9.7, -1.2), this.onDeck(s1, side * 9.7, -1.2)];
          const [low0, low1] = [this.onDeck(s0, side * 9.7, -5.4), this.onDeck(s1, side * 9.7, -5.4)];
          this.bar(low0, low1, 0.22, truss);
          this.bar(top0, low0, 0.15, truss);
          this.bar(i % 2 ? top0 : low0, i % 2 ? low1 : top1, 0.13, truss);
        }
        this.bar(this.onDeck(s0, -9.7, -5.4), this.onDeck(s0, 9.7, -5.4), 0.14, truss);
      }
    }
  }

  /** `toward` 1 faces back up the course, -1 down it. */
  private endFace(s: number, toward: 1 | -1): void {
    const color = scaleRgb(this.paint.girder, 0.55);
    const [tl, ll, bl, br, rl, tr] = GIRDER.map(([x, y]) => this.onDeck(s, x, y)) as [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3];
    const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): void => (toward === 1 ? this.out.quad(a, b, c, d, CORNERS, color) : this.out.quad(b, a, d, c, CORNERS, color));
    face(ll, rl, tr, tl);
    face(bl, br, rl, ll);
  }

  /** Bent rods and hanging lumps, where the deck stops and where it starts again. Below the road, so nothing catches a wheel. */
  brokenEnds(): void {
    const { rust, concrete } = this.paint;
    for (const { from, to, startsAtGap, endsAtGap } of this.pieces()) {
      for (const [s, direction] of [[from, -1], [to, 1]] as const) {
        if (direction === -1 ? !startsAtGap : !endsAtGap) continue;
        this.out.span(s - 3, s + 3);
        for (let i = 0; i < 26; i++) {
          const key = Math.round(s) + i * 7;
          const lateral = -9.4 + (i + hash2(key, 1, 5) * 0.7) * 0.74;
          const reach = 0.6 + 1.7 * hash2(key, 2, 5);
          const up = -0.45 - 0.55 * hash2(key, 3, 5);
          const root = this.onDeck(s - direction * 0.3, lateral, up);
          const knee = this.onDeck(s + direction * reach * 0.6, lateral + (hash2(key, 4, 5) - 0.5) * 0.3, up - 0.05);
          this.bar(root, knee, 0.035, rust);
          this.bar(knee, this.onDeck(s + direction * reach, lateral + (hash2(key, 5, 5) - 0.5) * 0.7, up - reach * (0.25 + 0.6 * hash2(key, 6, 5))), 0.035, rust);
          if (i % 5 !== 2) continue;
          // A lump of deck still hanging on by its reinforcement.
          const size = 0.25 + 0.3 * hash2(key, 7, 5);
          const lump = this.onDeck(s + direction * reach, lateral, up - reach * 0.6 - size);
          const lean = hash2(key, 8, 5) * 0.8;
          this.out.box(lump, { x: size * Math.cos(lean), y: size * Math.sin(lean), z: 0 }, { x: -size * Math.sin(lean) * 0.6, y: size * Math.cos(lean) * 0.6, z: 0 }, { x: 0, y: 0, z: size * 0.8 }, scaleRgb(concrete, 0.8));
        }
      }
    }
  }

  /** A ball or egg with its own smooth shading. `from` and `to` cut it off, radians down from the top; `tip` leans it toward the driver. */
  private egg(s: number, lateral: number, up: number, ahead: number, half: readonly [number, number, number], color: Rgb, { sides = 14, from = 0, to = Math.PI, tip = 0 } = {}): void {
    const h = this.course.line.heading(s);
    const c = this.at(s, lateral, up);
    const [ch, sh, ct, st] = [Math.cos(h), Math.sin(h), Math.cos(tip), Math.sin(tip)];
    const rings = Math.max(3, Math.round((sides * 0.6 * (to - from)) / Math.PI));
    // Local axes: x across, y up, z up the course.
    const world = (x: number, y: number, z: number): Vec3 => {
      const [ty, tz] = [y * ct - z * st, y * st + z * ct];
      return { x: x * ch - tz * sh, y: ty, z: x * sh + tz * ch };
    };
    const corner = (i: number, k: number): readonly [Vec3, Vec3] => {
      const a = (i / sides) * Math.PI * 2;
      const b = from + ((to - from) * k) / rings;
      const [x, y, z] = [Math.sin(a) * Math.sin(b), Math.cos(b), Math.cos(a) * Math.sin(b)];
      const p = world(x * half[0], y * half[1], z * half[2]);
      const n = scaled(world(x / half[0], y / half[1], z / half[2]), 1);
      return [{ x: c.x + p.x - sh * -ahead, y: c.y + p.y, z: c.z + p.z - ch * ahead }, n];
    };
    for (let k = 0; k < rings; k++) {
      for (let i = 0; i < sides; i++) {
        const [[p, np], [q, nq], [r, nr], [t, nt]] = [corner(i, k + 1), corner(i + 1, k + 1), corner(i + 1, k), corner(i, k)];
        this.out.quad(p, q, r, t, CORNERS, color, [np, nq, nr, nt]);
      }
    }
  }

  /** A round limb in stripes, `stripe` metres each. */
  private limb(s: number, lateral: number, bottom: number, top: number, r0: number, r1: number, stripe: number): void {
    const { jersey, stripe: navy } = this.paint;
    const count = Math.max(1, Math.round((top - bottom) / stripe));
    const h = this.course.line.heading(s);
    const sides = 12;
    for (let k = 0; k < count; k++) {
      const [t0, t1] = [k / count, (k + 1) / count];
      const [low, high] = [this.at(s, lateral, bottom + (top - bottom) * t0), this.at(s, lateral, bottom + (top - bottom) * t1)];
      const [a, b] = [r0 + (r1 - r0) * t0, r0 + (r1 - r0) * t1];
      for (let i = 0; i < sides; i++) {
        const [n0, n1] = [i, i + 1].map((j) => ({ x: Math.cos((j / sides) * Math.PI * 2 - h), y: 0, z: -Math.sin((j / sides) * Math.PI * 2 - h) })) as [Vec3, Vec3];
        const put = (c: Vec3, n: Vec3, r: number): Vec3 => ({ x: c.x + n.x * r, y: c.y, z: c.z + n.z * r });
        this.out.quad(put(low, n0, a), put(low, n1, a), put(high, n1, b), put(high, n0, b), CORNERS, k % 2 ? navy : jersey, [n0, n1, n1, n0]);
      }
    }
  }

  /** Fishermen, up to their boots in it. They were told this was temporary. */
  sailor(s: number, who: number): void {
    const { jersey, stripe, skin, oilskin, beard, pier } = this.paint;
    const { lateral, halfWidth, top } = TOWER;
    const foot = this.sea - this.course.line.surfaceY(s);
    this.out.span(s - 14, s + 14);
    for (const side of [-1, 1]) {
      const x = side * lateral;
      const boot = foot + 17;
      this.limb(s, x, -7, top, halfWidth * 1.25, halfWidth * 1.1, 4.2);
      this.limb(s, x, boot - 1, -7, halfWidth * 2.2, halfWidth * 1.25, 9);
      // Boots, toes toward whoever is coming.
      this.egg(s, x, boot, 0, [4.4, 1.1, 4.4], scaleRgb(oilskin, 0.8));
      this.egg(s, x, foot + 6, 0, [4, 13, 4], oilskin);
      this.egg(s, x, foot + 1, -4, [4.2, 5, 8], oilskin);
      this.egg(s, x, foot - 0.6, -3, [6.4, 1.6, 10.5], pier);
      // Mittens, round the cable.
      this.egg(s, side * (CABLE_LATERAL + 0.5), top + 0.6, 0, [2.7, 3.2, 3.2], oilskin);
      this.egg(s, side * (CABLE_LATERAL - 1.6), top - 0.2, -1.4, [0.95, 1.7, 1], oilskin, { sides: 10 });
    }
    // The belt, and shoulders that go straight into both arms.
    this.block(s, 0, BELT.bottom, BELT.top, lateral, 1.1, oilskin);
    this.block(s, 0, BELT.bottom + 0.25, BELT.top - 0.25, 2.1, 1.35, scaleRgb(oilskin, 0.7));
    const [low, high] = HEAD.shoulders;
    for (let i = 0; i < 5; i++) {
      const half = (lateral - 0.4) / 5;
      this.block(s, (i - 2) * half * 2, low, high, half, 1.35, i % 2 ? stripe : jersey);
    }
    this.face(s, who, skin, oilskin, beard);
  }

  private face(s: number, who: number, skin: Rgb, oilskin: Rgb, beard: Rgb): void {
    const [rx, ry, rz] = HEAD.half;
    const { eye } = HEAD;
    const isShut = who % 3 === 2;
    this.egg(s, 0, HEAD.up, 0, [rx, ry, rz], skin, { sides: 20 });
    for (const side of [-1, 1]) {
      const x = side * eye.lateral;
      this.egg(s, side * rx, HEAD.up - 0.4, 0.4, [1.1, 1.9, 1.4], scaleRgb(skin, 0.9), { sides: 8 });
      if (isShut) {
        // He can't look. He knows what comes next. `Onlookers` opens one of these now and then.
        this.egg(s, x, eye.up, eye.ahead, [eye.radius, eye.radius, eye.radius], scaleRgb(skin, 0.93), { sides: 16 });
        // Lashes along the ball, turned up at the ends.
        const lash = (k: number): Vec3 => {
          const [turn, dip] = [k * 0.95, -0.34 + 0.12 * k * k];
          const out = eye.radius + 0.04;
          return this.down(s, this.at(s, x + Math.sin(turn) * Math.cos(dip) * out, eye.up + Math.sin(dip) * out), eye.ahead - Math.cos(turn) * Math.cos(dip) * out);
        };
        for (let k = -4; k < 4; k++) this.bar(lash(k / 4), lash((k + 1) / 4), 0.2, rgb(0x2a2230));
      } else {
        this.egg(s, x, eye.up, eye.ahead, [eye.radius, eye.radius, eye.radius], rgb(0xffffff), { sides: 16 });
        const lid = eye.radius + 0.14;
        this.egg(s, x, eye.up, eye.ahead, [lid, lid, lid], scaleRgb(skin, 0.86), { sides: 16, to: [1.35, 1.62][who % 3]!, tip: 0.15 });
      }
      // Brows, or what the wind has left of them.
      const lift = [0.55, 0, -0.35][who % 3]!;
      const [a, b] = [this.at(s, side * 1.5, eye.up + 2.75 + lift), this.at(s, side * 5.6, eye.up + 2.5 - lift)];
      this.bar(this.down(s, a, eye.ahead - 2.7), this.down(s, b, eye.ahead - 1.7), 0.5, beard);
    }
    this.egg(s, 0, HEAD.up - 1.7, -7.2, [1.8, 1.6, 1.9], mixRgb(skin, rgb(0xe2553c), 0.45), { sides: 12 });
    if (who % 3 === 0) {
      this.egg(s, 0, HEAD.up - 6.3, -2.7, [7, 5.2, 5.2], beard, { sides: 14 });
      this.egg(s, 0, HEAD.up - 4.8, -7.3, [1.4, 0.55, 0.8], rgb(0x6a2a2c), { sides: 10 });
    } else if (who % 3 === 1) {
      for (const side of [-1, 1]) this.egg(s, side * 2.2, HEAD.up - 3.8, -6.5, [2.7, 1.05, 1.2], beard, { sides: 10 });
    } else {
      this.block(s, 0, HEAD.up - 5, HEAD.up - 4.4, 2.2, 0.5, rgb(0x6a2a2c), -5.9);
    }
    // Sou'wester: short in front, long down the neck.
    this.egg(s, 0, HEAD.up + 5.7, 1.9, [11, 1, 10.8], scaleRgb(oilskin, 0.86), { sides: 20, tip: -0.24 });
    this.egg(s, 0, HEAD.up + 5.9, 0.4, [8.3, 5.4, 7.4], oilskin, { sides: 18, to: Math.PI * 0.55 });
  }

  /** A point moved down the course. */
  private down(s: number, p: Vec3, ahead: number): Vec3 {
    const h = this.course.line.heading(s);
    return { x: p.x + Math.sin(h) * ahead, y: p.y, z: p.z - Math.cos(h) * ahead };
  }

  /** Beside every hole hangs what used to be in it, still on its ropes. And the plates it was torn out of. */
  lostPieces(): void {
    const { concrete, truss, cable, girder } = this.paint;
    const { gaps } = this.course.plan;
    const [first, last] = this.bridge.anchors;
    const asphalt = rgb(0x86838c);
    const white = rgb(0xf8f5ec);
    const yellow = rgb(0xf2b632);
    gaps.forEach((gap, n) => {
      const middle = (gap.s0 + gap.s1) / 2;
      this.out.span(gap.s0 - 5, gap.s1 + 5);
      // Peeled up on both sides, at both ends: you can see the bite from a long way off.
      for (const [s, toward] of [[gap.s0, 1], [gap.s1, -1]] as const) {
        for (const side of [-1, 1]) {
          for (let i = 0; i < 3; i++) this.plate(s, toward, side, i, i % 2 ? truss : girder);
        }
      }
      const isHung = middle > first && middle < last;
      const side = n % 2 ? -1 : 1;
      const lateral = side * 17.5;
      const half = Math.min(6.2, (gap.s1 - gap.s0) * 0.42);
      // Hanging by one corner, a slab as thick as the deck, road side toward you.
      const lean = 0.42 * side;
      const h = this.course.line.heading(middle);
      const c = this.at(middle, lateral, isHung ? 1 : -6);
      const [cl, sl] = [Math.cos(lean), Math.sin(lean)];
      const x = { x: Math.cos(h) * cl, y: sl, z: Math.sin(h) * cl };
      const y = { x: -Math.cos(h) * sl, y: cl, z: -Math.sin(h) * sl };
      const z = { x: -Math.sin(h), y: 0, z: Math.cos(h) };
      const slab = (u: number, v: number, w: number, hu: number, hv: number, hw: number, color: Rgb): void => {
        this.out.box({ x: c.x + x.x * u + y.x * v + z.x * w, y: c.y + x.y * u + y.y * v, z: c.z + x.z * u + y.z * v + z.z * w }, scaled(x, hu), scaled(y, hv), scaled(z, hw), color);
      };
      slab(0, 0, 0, 5, half, 0.6, concrete);
      slab(0, 0, 0.62, 4.7, half, 0.05, asphalt);
      for (const v of [-0.6, 0.15, 0.85]) slab(-0.6, v * half * 0.8, 0.7, 0.14, half * 0.2, 0.04, white);
      slab(4.2, 0, 0.7, 0.12, half, 0.04, yellow);
      // What carried it, on the back. Looks only: nothing here can be driven into.
      for (const u of [-3.5, 0, 3.5]) slab(u, -0.2 - 0.3 * hash2(n, Math.round(u), 11), -0.95, 0.26, half, 0.38, girder);
      for (const v of [-0.75, -0.25, 0.25, 0.75]) slab(0, v * half, -0.78, 4.7, 0.14, 0.2, truss);
      for (let i = 0; i < 9; i++) {
        const u = -4.6 + i * 1.15;
        const long = 0.6 + 1.3 * hash2(n, i, 9);
        slab(u, -half - long, 0.1, 0.05, long, 0.05, this.paint.rust);
      }
      if (!isHung) return;
      const corner = (u: number): Vec3 => ({ x: c.x + x.x * u + y.x * half, y: c.y + x.y * u + y.y * half, z: c.z + x.z * u + y.z * half });
      for (const u of [-4.4, 4.4]) this.bar(corner(u), this.cableAt(middle + (u > 0 ? 0.6 : -0.6), side), 0.075, cable);
    });
  }

  /** A quad seen from the side `out` points to, whichever way round its corners come. */
  private facing(corners: readonly [Vec3, Vec3, Vec3, Vec3], out: Vec3, color: Rgb): void {
    const [a, b, c, d] = corners;
    const n = cross({ x: c.x - a.x, y: c.y - a.y, z: c.z - a.z }, { x: d.x - b.x, y: d.y - b.y, z: d.z - b.z });
    if (n.x * out.x + n.y * out.y + n.z * out.z >= 0) this.out.quad(a, b, c, d, CORNERS, color);
    else this.out.quad(d, c, b, a, CORNERS, color);
  }

  /** Side plating torn up at a hole: curls outward, folded over and ragged along the top, with its ribs and rivets on the road side. */
  private plate(s: number, toward: number, side: number, i: number, color: Rgb): void {
    const [columns, rows, thick] = [4, 5, 0.17];
    const key = Math.round(s) + i * 11 + side;
    const [back, wide] = [i * 2.5, 2.75];
    const tall = (6.6 - i * 1.75) * (0.8 + 0.4 * hash2(key, 1, 9));
    const ragged = Array.from({ length: columns + 1 }, (_, c) => 0.72 + 0.28 * hash2(key, c + 20, 9));
    const place = (c: number, r: number, inward: number): Vec3 => {
      const [u, t] = [c / columns, r / rows];
      const isFold = r === rows;
      const [c0, c1] = [Math.floor(c), Math.ceil(c)];
      const up = tall * (ragged[c0]! + (ragged[c1]! - ragged[c0]!) * (c - c0)) * (isFold ? 0.86 : t * 1.06);
      const out = 0.05 + tall * 0.34 * t ** 2.3 + (isFold ? 0.55 : 0);
      const along = back + wide * (u + 0.13 * t * (0.5 - u)) - tall * 0.13 * t * t;
      return this.onDeck(s - toward * along, side * (9.95 + out - inward), up - 1.2);
    };
    const h = this.course.line.heading(s);
    const outward = { x: Math.cos(h) * side, y: 0.25, z: Math.sin(h) * side };
    const inner = { x: -outward.x, y: 0.25, z: -outward.z };
    const ahead = { x: Math.sin(h) * toward, y: 0, z: -Math.cos(h) * toward };
    const [bare, dark] = [rgb(0xdfe4e4), scaleRgb(color, 0.62)];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        this.facing([place(c, r, 0), place(c + 1, r, 0), place(c + 1, r + 1, 0), place(c, r + 1, 0)], outward, color);
        this.facing([place(c, r, thick), place(c + 1, r, thick), place(c + 1, r + 1, thick), place(c, r + 1, thick)], inner, scaleRgb(color, 0.86));
      }
      // The torn edges are bare metal.
      this.facing([place(0, r, 0), place(0, r, thick), place(0, r + 1, thick), place(0, r + 1, 0)], ahead, bare);
      this.facing([place(columns, r, 0), place(columns, r, thick), place(columns, r + 1, thick), place(columns, r + 1, 0)], scaled(ahead, -1), bare);
    }
    for (let c = 0; c < columns; c++) this.facing([place(c, rows, 0), place(c + 1, rows, 0), place(c + 1, rows, thick), place(c, rows, thick)], UP, bare);
    for (const c of [1, 3]) for (let r = 0; r + 1 < rows; r++) this.bar(place(c, r, thick + 0.07), place(c, r + 1, thick + 0.07), 0.1, dark);
    for (const c of [1, 3]) for (const beside of [-0.35, 0.35]) for (let r = 1; r + 1 < rows; r++) this.rivet(place(c + beside, r, thick), inner, bare);
  }

  private rivet(p: Vec3, out: Vec3, color: Rgb): void {
    const n = scaled(out, 1);
    const x = scaled(cross(UP, n), 0.13);
    const y = scaled(cross(n, x), 0.13);
    const tip = { x: p.x + n.x * 0.1, y: p.y + n.y * 0.1, z: p.z + n.z * 0.1 };
    const rim = ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).map(([a, b]) => ({ x: p.x + x.x * a + y.x * b, y: p.y + x.y * a + y.y * b, z: p.z + x.z * a + y.z * b }));
    for (let k = 0; k < 4; k++) this.out.tri(rim[k]!, rim[(k + 1) % 4]!, tip, [[0, 0], [0, 0], [0, 0]], [color, color, color]);
  }

  /** The main cable on one side, wherever along the bridge. */
  private cableAt(s: number, side: number): Vec3 {
    const { towers, anchors } = this.bridge;
    const stops = [anchors[0], ...towers, anchors[1]];
    let i = 0;
    while (i + 2 < stops.length && s > stops[i + 1]!) i++;
    const [from, to] = [stops[i]!, stops[i + 1]!];
    const isAnchor = (k: number): boolean => k === 0 || k === stops.length - 1;
    const end = (k: number): Vec3 => this.at(stops[k]!, side * CABLE_LATERAL, isAnchor(k) ? -0.6 : TOWER.top);
    const [a, b] = [end(i), end(i + 1)];
    const t = clamp((s - from) / (to - from), 0, 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - this.sag(i, from, to, a.y, b.y) * 4 * t * (1 - t), z: a.z + (b.z - a.z) * t };
  }

  private readonly sags = new Map<number, number>();

  /** As deep as the road under it allows. */
  private sag(i: number, from: number, to: number, y0: number, y1: number): number {
    const known = this.sags.get(i);
    if (known !== undefined) return known;
    const isSide = i === 0 || i === this.bridge.towers.length;
    let most = isSide ? 9 : Infinity;
    for (let t = 0.1; t < 0.91 && !isSide; t += 0.04) {
      const room = y0 + (y1 - y0) * t - this.course.line.surfaceY(from + (to - from) * t) - CABLE_LOW;
      most = Math.min(most, room / (4 * t * (1 - t)));
    }
    this.sags.set(i, most);
    return most;
  }

  cables(): void {
    const { cable, concrete } = this.paint;
    const { anchors, snapped = [] } = this.bridge;
    const { gaps } = this.course.plan;
    const { billboards } = this.course.spec.signs;
    const count = Math.round((anchors[1] - anchors[0]) / HANGER_M);
    for (const side of [-1, 1]) {
      for (let k = 0; k < count; k++) {
        const s = anchors[0] + ((anchors[1] - anchors[0]) * k) / count;
        const next = anchors[0] + ((anchors[1] - anchors[0]) * (k + 1)) / count;
        this.out.span(s, next);
        const hung = this.cableAt(s, side);
        this.tube(hung, this.cableAt(next, side), 0.4, cable);
        const deck = this.onDeck(s, side * 9.9, -0.4);
        if (k === 0 || hung.y - deck.y < 1.5 || this.bridge.towers.some((t) => Math.abs(t - s) < 4)) continue;
        // The council insisted on the signs, so the ropes in front of them had to go.
        if (side === 1 && billboards.some((b) => s > b.s - 27 && s < b.s + 1)) {
          const clear = hung.y - deck.y - 9;
          if (clear > 2) this.loose(hung, { ...deck, y: hung.y - clear }, k);
          continue;
        }
        const isLoose = gaps.some((g) => s > g.s0 - 3 && s < g.s1 + 3) || snapped.some(([at, where]) => where === side && Math.abs(at - s) < 19);
        if (isLoose) {
          this.loose(hung, deck, k);
          continue;
        }
        // A pair of ropes, clamped on.
        for (const ahead of [-0.22, 0.22]) this.bar(this.down(s, hung, ahead), this.onDeck(s + ahead, side * 9.9, -0.4), 0.06, cable);
      }
      for (const s of anchors) {
        this.out.span(s - 4, s + 4);
        this.block(s, side * CABLE_LATERAL, -3.4, 0.9, 1.3, 4, concrete);
      }
    }
  }

  /** A rope with nothing on the end of it, blown about, and frayed. */
  private loose(top: Vec3, deck: Vec3, key: number): void {
    const { cable } = this.paint;
    const length = (top.y - deck.y) * (0.45 + 0.25 * hash2(key, 1, 11));
    let from = top;
    const bends = 5;
    for (let i = 0; i < bends; i++) {
      const k = (i + 1) / bends;
      const to = { x: top.x + (1.6 * k * k + 0.5 * Math.sin(k * 7 + key)) * 1.4, y: top.y - length * k, z: top.z + 0.6 * Math.sin(k * 5 + key * 2) };
      this.bar(from, to, 0.07, cable);
      from = to;
    }
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26;
      this.bar(from, { x: from.x + Math.cos(a) * 0.5, y: from.y - 0.6, z: from.z + Math.sin(a) * 0.5 }, 0.03, cable);
    }
  }

  /** Six-sided, so that it catches the light along its top. */
  private tube(a: Vec3, b: Vec3, radius: number, color: Rgb): void {
    const along = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const x = scaled(cross(along, UP), 1);
    const y = scaled(cross(x, along), 1);
    const at = (p: Vec3, i: number): readonly [Vec3, Vec3] => {
      const [c, s] = [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)];
      const n = { x: x.x * c + y.x * s, y: x.y * c + y.y * s, z: x.z * c + y.z * s };
      return [{ x: p.x + n.x * radius, y: p.y + n.y * radius, z: p.z + n.z * radius }, n];
    };
    for (let i = 0; i < 6; i++) {
      const [[p, np], [q, nq], [r, nr], [t, nt]] = [at(a, i), at(b, i), at(b, i + 1), at(a, i + 1)];
      this.out.quad(p, q, r, t, CORNERS, color, [np, nq, nr, nt]);
    }
  }

  /** The rest of the way it stands on legs in the sea. */
  piers(): void {
    const { pier, concrete } = this.paint;
    const { anchors } = this.bridge;
    const { gaps, drops } = this.course.plan;
    const [open, end] = this.open;
    for (const [from, to] of [[open + 22, anchors[0] - 12], [anchors[1] + 12, end - 16]] as const) {
      const count = Math.max(1, Math.round((to - from) / PIER_M));
      for (let i = 0; i <= count; i++) {
        const s = from + ((to - from) * i) / count;
        if ([...gaps, ...drops].some((g) => s > g.s0 - 5 && s < g.s1 + 5)) continue;
        this.out.span(s - 4, s + 4);
        const foot = this.sea - this.course.line.surfaceY(s);
        this.block(s, 0, -5.4, -3.2, 8.6, 1.7, concrete);
        for (const side of [-1, 1]) this.column(s, side * 5.6, foot - 3, -5.4, 2.5, 1.35, pier);
        for (let y = -34; y > foot + 14; y -= 34) this.block(s, 0, y - 0.9, y + 0.9, 5.6, 0.9, pier);
      }
    }
  }

  private column(s: number, lateral: number, bottom: number, top: number, wide: number, narrow: number, color: Rgb): void {
    const sides = 8;
    const h = this.course.line.heading(s);
    const ring = (up: number, r: number): Vec3[] =>
      Array.from({ length: sides + 1 }, (_, i) => {
        const a = (i / sides) * Math.PI * 2 + Math.PI / sides - h;
        const c = this.at(s, lateral, up);
        return { x: c.x + Math.cos(a) * r, y: c.y, z: c.z - Math.sin(a) * r };
      });
    const [low, high] = [ring(bottom, wide), ring(top, narrow)];
    for (let i = 0; i < sides; i++) this.out.quad(low[i]!, low[i + 1]!, high[i + 1]!, high[i]!, CORNERS, [scaleRgb(color, 0.72), scaleRgb(color, 0.72), color, color]);
  }

  /** Street lamps, bent the way the wind has been teaching them. */
  lamps(): void {
    const { cable, lamp } = this.paint;
    const rng = createRng(this.course.plan.seed + 940);
    const { gaps } = this.course.plan;
    const [open, end] = this.open;
    let side = 1;
    for (let s = open + 14; s < end - 8; s += 42) {
      side = -side;
      if (gaps.some((g) => s > g.s0 - 6 && s < g.s1 + 6) || this.bridge.towers.some((t) => Math.abs(t - s) < 9)) continue;
      this.out.span(s - 1, s + 1);
      const lean = rng.range(0.1, 0.9);
      const [foot, knee, arm] = [this.onDeck(s, side * 9.7, -0.4), this.onDeck(s, side * (9.7 + lean * 0.4), 5.6), this.onDeck(s, side * (7.6 + lean), 7.4)];
      this.bar(foot, knee, 0.085, cable);
      this.bar(knee, arm, 0.07, cable);
      this.out.box(arm, { x: 0.5, y: -0.08, z: 0 }, { x: 0.02, y: 0.1, z: 0 }, { x: 0, y: 0, z: 0.2 }, lamp);
    }
  }

  toll(): void {
    const { tollAt } = this.bridge;
    if (tollAt === undefined) return;
    const { concrete, truss, stripe, cable } = this.paint;
    const { islands, islandHalf, booth, roof, halfLength } = TOLL;
    this.out.span(tollAt - halfLength, tollAt + halfLength);
    const glass = rgb(0x9fd4e0);
    const white = rgb(0xf8f5ec);
    const slope = (ahead: number): number => this.course.line.surfaceY(tollAt + ahead) - this.course.line.surfaceY(tollAt);
    for (const x of islands) {
      for (let i = 0; i < 6; i++) {
        const ahead = -halfLength + ((i + 0.5) * halfLength) / 3;
        this.block(tollAt, x, slope(ahead) - 0.4, slope(ahead) + 0.62, islandHalf - 0.36, halfLength / 6 + 0.01, concrete, ahead);
      }
      this.block(tollAt, x, 0, 1.05, booth.halfWidth, booth.halfLength, truss);
      this.block(tollAt, x, 1.05, 2.2, booth.halfWidth - 0.05, booth.halfLength - 0.05, glass);
      for (const ahead of [-booth.halfLength + 0.08, 0, booth.halfLength - 0.08]) this.block(tollAt, x, 1.05, 2.2, booth.halfWidth, 0.08, white, ahead);
      this.block(tollAt, x, 2.2, booth.height, booth.halfWidth + 0.16, booth.halfLength + 0.3, white);
      this.block(tollAt, x, booth.height, roof.bottom, 0.16, 0.16, cable);
    }
    for (const side of [-1, 1]) for (const ahead of [-4.4, 4.4]) this.block(tollAt, side * 9.72, slope(ahead) - 1, roof.bottom, 0.2, 0.2, cable, ahead);
    this.block(tollAt, 0, roof.bottom, roof.bottom + 0.35, roof.halfWidth, roof.halfLength, stripe);
    this.block(tollAt, 0, roof.bottom + 0.35, roof.top, roof.halfWidth + 0.3, roof.halfLength + 0.3, truss);
    this.block(tollAt, 0, roof.top, roof.top + 0.18, roof.halfWidth - 0.4, roof.halfLength - 0.4, white);
  }
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function scaled(v: Vec3, length: number): Vec3 {
  const k = length / (Math.hypot(v.x, v.y, v.z) || 1);
  return { x: v.x * k, y: v.y * k, z: v.z * k };
}

