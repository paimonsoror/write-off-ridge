import { clamp, lerp, steps } from './geo.ts';
import type { V3 } from './geo.ts';
import { buildCabin, cabinCuts } from './cabin.ts';
import type { CabinDef, CabinFrame } from './cabin.ts';
import { PartBuilder, place } from './part-builder.ts';
import { deckSurface, Shell } from './shell.ts';
import type { Cell, ColumnCut, ShellDef } from './shell.ts';
import { mirrorPane, S, surf } from './surfaces.ts';
import type { Surf } from './surfaces.ts';

export const PART_NAMES = [
  'body',
  'hood',
  'bumperF',
  'bumperR',
  'doorR',
  'doorL',
  'trunk',
  'spoiler',
  'mirrorR',
  'mirrorL',
] as const;
export type PartName = (typeof PART_NAMES)[number];

/** Builders for one car. The right half is modelled inside `both`; the left is mirrored. */
export class CarKit {
  readonly parts: Record<PartName, PartBuilder>;
  readonly glassFixed = new PartBuilder();
  readonly glassDoorR = new PartBuilder();
  readonly glassDoorL = new PartBuilder();
  /** Things the vehicle came with that can be knocked off, by the ids in src/mods/fixtures.ts. */
  readonly fixtures: Record<string, PartBuilder> = {};
  /** Filled in by `buildBody`: what the cabin looks like from inside. */
  frame: CabinFrame | null = null;

  constructor() {
    this.parts = Object.fromEntries(PART_NAMES.map((n) => [n, new PartBuilder()])) as Record<PartName, PartBuilder>;
    for (const g of [this.glassFixed, this.glassDoorR, this.glassDoorL]) g.mapMirrored = mirrorPane;
  }

  fixture(id: string, fn: (b: PartBuilder) => void): void {
    fn((this.fixtures[id] ??= new PartBuilder()));
  }

  /** The same thing on both sides, modelled on the right: `${id}_r` and `${id}_l`. */
  fixturePair(id: string, fn: (b: PartBuilder) => void): void {
    const right = (this.fixtures[`${id}_r`] ??= new PartBuilder());
    right.mirrored(() => fn(right), (this.fixtures[`${id}_l`] ??= new PartBuilder()));
  }

  both(fn: () => void): void {
    const p = this.parts;
    const pairs: [PartBuilder, PartBuilder][] = [
      [p.body, p.body],
      [p.hood, p.hood],
      [p.bumperF, p.bumperF],
      [p.bumperR, p.bumperR],
      [p.trunk, p.trunk],
      [p.spoiler, p.spoiler],
      [p.doorR, p.doorL],
      [p.mirrorR, p.mirrorL],
      [this.glassFixed, this.glassFixed],
      [this.glassDoorR, this.glassDoorL],
    ];
    const before = pairs.map(([a]) => a.twin);
    for (const [a, b] of pairs) a.twin = b;
    fn();
    pairs.forEach(([a], i) => (a.twin = before[i]!));
  }

  /** Highest skin under (x, z) over the named parts. */
  top(x: number, z: number, ...names: PartName[]): number {
    let best = -Infinity;
    for (const n of names.length ? names : (['body', 'hood', 'trunk'] as const)) {
      const y = this.parts[n].heightAt(x, z);
      if (y !== null && y > best) best = y;
    }
    if (best === -Infinity) throw new Error(`No surface at ${x}, ${z}`);
    return best;
  }
}

export interface BodyPlan {
  shell: ShellDef;
  cabin: CabinDef;
  paint: Surf;
  /** Colour of each skin cell; default paint. */
  skin?: (c: Cell) => Surf;
  /** Cells to leave out of the lower body. */
  hole?: (c: Cell) => boolean;
  /** Extra stations for lamps and trims that must line up with the skin. */
  cuts?: ColumnCut[];
  /** Ids of shell lines used as shut-lines. */
  sillLine: string;
  bumperLineF: string;
  bumperLineR: string;
  door: { z0: number; z1: number };
  /** More shut-lines above the sill (side z), for doors that stay on. */
  seams?: readonly number[];
  /** Side z where each bumper ends. */
  bumperFEnd: number;
  bumperREnd: number;
  /** Bonnet half width at its leading edge, and where that edge sits (side z). */
  hood: { x: number; z: number } | null;
  trunk: { x: number; z: number } | null;
  /** Tailgate instead of a boot lid: takes the rear skin above the bumper out to this half width. */
  tailgateX?: number;
  /** The tailgate carries the backlight frame too. */
  gateHasWindow?: boolean;
  hoodBump: (u: number, z: number, v: number) => number;
  tailBump: (u: number, z: number, v: number) => number;
  hoodSurf?: (u: number, v: number, z: number) => Surf;
  tailSurf?: (u: number, v: number, z: number) => Surf;
  cowl?: Surf;
  /** Skip the flat rear deck, e.g. for a pickup bed. */
  openTail?: boolean;
  step?: number;
}

export interface BuiltBody {
  shell: Shell;
  plan: BodyPlan;
  /** Point on the windscreen: x across, v from cowl (0) to header (1). */
  screen: (x: number, v: number) => V3;
}

export function buildBody(kit: CarKit, plan: BodyPlan): BuiltBody {
  const { cabin, paint, door } = plan;
  const g = { gap: true };
  const cuts: ColumnCut[] = [
    { id: 'door-front', z: door.z0, ...g },
    { id: 'door-rear', z: door.z1, ...g },
    { id: 'bumper-front-end', z: plan.bumperFEnd, ...g },
    { id: 'bumper-rear-end', z: plan.bumperREnd, ...g },
    ...(plan.seams ?? []).map((z): ColumnCut => ({ id: 'seam', z, ...g })),
    ...cabinCuts(cabin),
    ...(plan.cuts ?? []),
  ];
  if (plan.hood) cuts.push({ id: 'hood-side', frontX: plan.hood.x, ...g }, { id: 'hood-front', z: plan.hood.z, ...g });
  if (plan.trunk) cuts.push({ id: 'trunk-side', rearX: plan.trunk.x, ...g }, { id: 'trunk-rear', z: plan.trunk.z, ...g });
  if (plan.tailgateX) cuts.push({ id: 'gate-side', rearX: plan.tailgateX, ...g });
  const shell = new Shell(plan.shell, cuts, plan.step);
  const { body, hood, trunk, bumperF, bumperR, doorR } = kit.parts;
  const skin = plan.skin ?? (() => paint);
  const sFrontEnd = shell.cut('bumper-front-end');
  const sRearEnd = shell.cut('bumper-rear-end');
  const [sd0, sd1] = [shell.cut('door-front'), shell.cut('door-rear')];
  let screen: BuiltBody['screen'] = () => [0, 0, 0];
  const sGate = plan.tailgateX ? shell.cut('gate-side') : Infinity;

  kit.both(() => {
    for (const p of [hood, trunk, bumperF, bumperR]) p.lining = S.under;
    doorR.lining = S.cabin;
    shell.skin(body, (c) => {
      if (plan.hole?.(c)) return null;
      const low = !c.above(plan.bumperLineF);
      const lowR = !c.above(plan.bumperLineR);
      if (c.s < sFrontEnd) {
        if (c.gapRow === plan.bumperLineF) return 'groove';
        if (low) return { part: bumperF, surf: skin(c) };
      } else if (c.gapCol === 'bumper-front-end' && low) return 'groove';
      if (c.s > sRearEnd) {
        if (c.gapRow === plan.bumperLineR) return 'groove';
        if (lowR) return { part: bumperR, surf: skin(c) };
        if (c.s > sGate) {
          if (c.gapCol === 'gate-side') return 'groove';
          return { part: trunk, surf: skin(c) };
        }
      } else if (c.gapCol === 'bumper-rear-end' && lowR) return 'groove';
      if (c.gapCol === 'gate-side' && !lowR) return 'groove';
      if (c.s > sd0 - 0.02 && c.s < sd1 + 0.02) {
        const onSill = c.gapRow === plan.sillLine;
        const above = c.above(plan.sillLine);
        if ((c.gapCol === 'door-front' || c.gapCol === 'door-rear') && (above || onSill)) return 'groove';
        if (c.s > sd0 && c.s < sd1) {
          if (onSill) return 'groove';
          if (above) return { part: doorR, surf: skin(c) };
        }
      }
      if (c.gapCol === 'seam' && c.above(plan.sillLine)) return 'groove';
      return { part: body, surf: skin(c) };
    });

    const front = deckSurface(shell, 'front', cabin.zw, plan.hoodBump);
    const uHood = plan.hood ? plan.hood.x / shell.topPoint(shell.cornerF)[0] : 0;
    const topSurf = plan.hoodSurf ?? (() => paint);
    const vHood = plan.hood ? front.vs.find((_, k) => k + 1 < front.vs.length && shell.isCutBetween('hood-front', front.sideS[k]!, front.sideS[k + 1]!)) ?? 0 : 0;
    front.pick((c) => {
      if (plan.hood) {
        const inside = c.gapU !== 'hood-side' && c.u < uHood;
        if (c.gapV === 'hood-front' && (inside || c.gapU === 'hood-side')) return 'groove';
        if (c.v > vHood) {
          if (c.gapU === 'hood-side') return 'groove';
          if (inside) return { part: hood, surf: topSurf(c.u, c.v, c.z) };
        }
      }
      return { part: body, surf: topSurf(c.u, c.v, c.z) };
    }, body);

    const zwC = cabin.zw + cabin.bowW;
    const topAt = (z: number): number => shell.def.top(z);
    const cowlY = (u: number): number => topAt(zwC) + cabin.rise * clamp((1 - u) * 20, 0, 1) + plan.hoodBump(u, zwC, 1);
    const wX = shell.topPoint(shell.sAtZ(zwC))[0];
    const wBase = wX - cabin.ledge(zwC);
    const cowlFar = front.cabinEdge.map((_, i): V3 => {
      const x = front.us[i]! * wX;
      const f = Math.min(1, x / wBase);
      return i === front.cabinEdge.length - 1
        ? shell.topPoint(shell.sAtZ(zwC))
        : [x, cowlY(front.us[i]!), cabin.zw + cabin.bowW * f * f];
    });
    body.grid([front.cabinEdge, cowlFar], plan.cowl ?? S.black, { dir: [0, 1, 0] });

    const zblC = cabin.zbl - cabin.bowBl;
    const tailY = (u: number): number => topAt(zblC) + cabin.rise * clamp((1 - u) * 20, 0, 1) + plan.tailBump(u, zblC, 1);
    if (!plan.openTail) {
      const rear = deckSurface(shell, 'rear', cabin.zbl, plan.tailBump);
      const uTrunk = plan.trunk ? plan.trunk.x / shell.topPoint(shell.cornerR)[0] : 0;
      const tailSurf = plan.tailSurf ?? (() => paint);
      const vTrunk = plan.trunk ? rear.vs.find((_, k) => k + 1 < rear.vs.length && shell.isCutBetween('trunk-rear', rear.sideS[k]!, rear.sideS[k + 1]!)) ?? 0 : 0;
      rear.pick((c) => {
        if (plan.trunk) {
          const inside = c.gapU !== 'trunk-side' && c.u < uTrunk;
          if (c.gapV === 'trunk-rear' && (inside || c.gapU === 'trunk-side')) return 'groove';
          if (c.v > vTrunk) {
            if (c.gapU === 'trunk-side') return 'groove';
            if (inside) return { part: trunk, surf: tailSurf(c.u, c.v, c.z) };
          }
        }
        return { part: body, surf: tailSurf(c.u, c.v, c.z) };
      }, body);
      const rX = shell.topPoint(shell.sAtZ(zblC))[0];
      const rBase = Math.max(0.2, rX - cabin.ledge(zblC));
      const far = rear.cabinEdge.map((_, i): V3 => {
        const x = rear.us[i]! * rX;
        const f = Math.min(1, x / rBase);
        return i === rear.cabinEdge.length - 1
          ? shell.topPoint(shell.sAtZ(zblC))
          : [x, tailY(rear.us[i]!), cabin.zbl - cabin.bowBl * f * f];
      });
      body.grid([rear.cabinEdge, far], (i) => (rear.us[i]! * rX < rBase ? S.black : paint), { dir: [0, 1, 0] });
    }

    for (const p of [hood, trunk, bumperF, bumperR]) p.lining = null;
    const built = buildCabin(shell, cabin, cowlY, tailY, {
      body,
      ...(plan.gateHasWindow ? { rear: trunk } : {}),
      ledgePart: (z) => (z > door.z0 && z < door.z1 ? doorR : body),
      glassFixed: kit.glassFixed,
      glassDoor: kit.glassDoorR,
      paint,
    });
    screen = built.screen;
    kit.frame = built.frame;
    doorR.lining = null;
  });
  // Everything the car files add on top is trim.
  for (const p of [body, hood, trunk, bumperF, bumperR, doorR]) p.casts = false;
  return { shell, plan, screen };
}

/** Seats, dash and floor: enough to read as an interior through tinted glass or a missing door. */
export function buildInterior(
  kit: CarKit,
  o: { floor: number; waist: number; z0: number; z1: number; hw: number; seatZ: number; seatX: number; seatH: number; dashZ: number; trim: Surf; rearSeatZ?: number },
): void {
  const b = kit.parts.body;
  const { floor, waist, z0, z1, hw } = o;
  const up = { dir: [0, 1, 0] as V3 };
  b.isStandIn = true;
  kit.both(() => {
    b.quad([0, floor, z0], [hw, floor, z0], [hw, floor, z1], [0, floor, z1], S.cabin, up);
    b.quad([0, floor, z0], [hw, floor, z0], [hw, waist, z0 - 0.02], [0, waist, z0 - 0.02], S.cabin, { dir: [0, 0, 1] });
    b.quad([0, floor, z1], [hw, floor, z1], [hw, waist, z1], [0, waist, z1], S.cabin, { dir: [0, 0, -1] });
    b.quad([0, waist, z1], [hw, waist, z1], [hw, waist, z1 + 0.35], [0, waist, z1 + 0.35], S.cabin, up);
    b.box([hw / 2, waist - 0.09, o.dashZ], [hw, 0.2, 0.3], S.cabin, { bevel: 0.04 });
    const seat = (z: number, h: number): void => {
      b.box([o.seatX, floor + 0.16, z - 0.05], [0.42, 0.16, 0.46], o.trim, { bevel: 0.04 });
      b.box([o.seatX, floor + 0.2 + h / 2, z + 0.24], [0.42, h, 0.13], o.trim, { bevel: 0.045, rx: 0.22 });
    };
    seat(o.seatZ, o.seatH);
    b.box([o.seatX, floor + 0.27 + o.seatH, o.seatZ + 0.31 + o.seatH * 0.1], [0.22, 0.13, 0.09], o.trim, { bevel: 0.03, rx: 0.22 });
    if (o.rearSeatZ !== undefined) seat(o.rearSeatZ, o.seatH * 0.75);
  });
  b.box([0, floor + 0.11, (z0 + z1) / 2], [0.2, 0.2, (z1 - z0) * 0.8], S.cabin, { bevel: 0.03 });
  // Left-hand drive.
  b.within(place([-o.seatX, waist + 0.0, o.dashZ + 0.27], -0.35), () => {
    const ring: V3[] = steps(0, Math.PI * 2, Math.PI / 7).slice(0, -1).map((a) => [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0]);
    b.tube(ring, 0.014, S.rubber, 4, true);
    b.box([0, -0.01, -0.02], [0.32, 0.04, 0.02], S.rubber);
    b.box([0, 0, -0.1], [0.05, 0.05, 0.2], S.rubber);
  });
  b.isStandIn = false;
}

/** What shows when the bonnet or engine cover is gone. */
export function buildBay(
  kit: CarKit,
  o: { z0: number; z1: number; hw: number; floor: number; top: number; engine: boolean; accent: number },
): void {
  const b = kit.parts.body;
  const { z0, z1, hw, floor, top } = o;
  const zc = (z0 + z1) / 2;
  const len = z1 - z0;
  kit.both(() => {
    b.quad([0, floor, z0], [hw, floor, z0], [hw, floor, z1], [0, floor, z1], S.under, { dir: [0, 1, 0] });
    b.quad([hw, floor, z0], [hw, top, z0], [hw, top, z1], [hw, floor, z1], S.under, { dir: [-1, 0, 0] });
    b.quad([0, floor, z0], [hw, floor, z0], [hw, top, z0], [0, top, z0], S.under, { dir: [0, 0, 1] });
    b.quad([0, floor, z1], [hw, floor, z1], [hw, top, z1], [0, top, z1], S.under, { dir: [0, 0, -1] });
  });
  const h = top - floor;
  if (o.engine) {
    b.box([0, floor + h * 0.3, zc], [hw * 0.7, h * 0.55, len * 0.55], S.engine, { bevel: 0.03 });
    kit.both(() => {
      b.box([hw * 0.26, floor + h * 0.62, zc], [hw * 0.24, h * 0.16, len * 0.5], surf(o.accent, 0.45, 0.2, 0.4), { bevel: 0.02, rz: -0.5 });
      b.box([hw * 0.78, floor + h * 0.4, zc - len * 0.22], [hw * 0.22, h * 0.45, len * 0.2], S.black, { bevel: 0.015 });
    });
    b.within(place([0, floor + h * 0.76, zc], -Math.PI / 2), () => {
      b.lathe([[-0.05, hw * 0.24], [0.03, hw * 0.24], [0.045, hw * 0.2], [0.045, 0]], 12, S.darkSteel);
    });
  } else {
    b.box([0, floor + h * 0.25, zc], [hw * 1.2, h * 0.45, len * 0.6], S.cabin, { bevel: 0.03 });
    b.box([hw * 0.2, floor + h * 0.58, zc + len * 0.05], [hw * 0.8, h * 0.25, len * 0.4], surf(0x7a4f2a, 0.7), { bevel: 0.03 });
  }
}

/** Door mirror on a stalk, hung off the right-hand door. */
export function addMirror(kit: CarKit, at: V3, size: V3, shell: Surf, stalkFrom: V3): void {
  const m = kit.parts.mirrorR;
  kit.both(() => {
    m.box(at, size, shell, { bevel: Math.min(size[1], size[2]) * 0.3, ry: -0.12 });
    m.box([at[0], at[1], at[2] + size[2] * 0.5], [size[0] * 0.82, size[1] * 0.76, 0.012], S.chrome, { ry: -0.12 });
    m.tube([stalkFrom, [lerp(stalkFrom[0], at[0], 0.6), at[1] - size[1] * 0.3, at[2]], at], 0.014, S.black, 5);
  });
}

/** Number plate with a few ink strokes, so it reads as text without being any. */
export function addPlate(part: PartBuilder, at: V3, facingRear: boolean, tilt = 0, width = 0.44): void {
  const h = width * 0.24;
  part.within(place(at, facingRear ? -tilt : tilt, facingRear ? 0 : Math.PI, 0), () => {
    part.box([0, 0, 0], [width, h, 0.014], S.plate, { bevel: 0.004 });
    const w = width / 11;
    const z = 0.0085;
    const bar = (cx: number, cy: number, sx: number, sy: number): void =>
      part.quad([cx - sx / 2, cy - sy / 2, z], [cx + sx / 2, cy - sy / 2, z], [cx + sx / 2, cy + sy / 2, z], [cx - sx / 2, cy + sy / 2, z], S.plateInk, { dir: [0, 0, 1] });
    // Seven-segment glyphs: top, upper right, lower right, bottom, lower left, upper left, middle.
    const t = w * 0.19;
    const [gw, gh] = [w * 0.5, h * 0.27];
    ['1110111', '0111110', '0111000', '', '1101101', '0110011', '1111110'].forEach((glyph, i) => {
      const x = (i - 3) * w * 1.18;
      const on = (k: number): boolean => glyph[k] === '1';
      if (on(0)) bar(x, gh, gw + t, t);
      if (on(1)) bar(x + gw / 2, gh / 2, t, gh);
      if (on(2)) bar(x + gw / 2, -gh / 2, t, gh);
      if (on(3)) bar(x, -gh, gw + t, t);
      if (on(4)) bar(x - gw / 2, -gh / 2, t, gh);
      if (on(5)) bar(x - gw / 2, gh / 2, t, gh);
      if (on(6)) bar(x, 0, gw, t);
    });
  });
}

/** Tailpipe pointing backwards from `at`. */
export function addExhaust(part: PartBuilder, at: V3, radius: number, len = 0.16, tip: Surf = S.chrome): void {
  part.isTailpipe = true;
  part.within(place(at), () => {
    part.lathe([[-len, radius * 0.9], [0, radius]], 16, tip);
    part.lathe([[0, radius], [0, radius * 0.78]], 16, tip);
    part.lathe([[0, radius * 0.78], [-len * 0.6, radius * 0.75]], 16, S.well);
    part.lathe([[-len * 0.6, radius * 0.75], [-len * 0.6, 0]], 16, S.well);
  });
  part.isTailpipe = false;
}

/** Round lamp facing forwards (or backwards) with bowl, lens and bezel. */
export function addRoundLamp(part: PartBuilder, at: V3, radius: number, lens: Surf, rear = false, bezel: Surf = S.chrome, isFreestanding = false): void {
  part.within(place(at, 0, rear ? 0 : Math.PI), () => {
    // Lamps let into the body need no back.
    if (isFreestanding) part.lathe([[-0.085, 0], [-0.08, radius * 0.7], [-0.06, radius * 1.1]], 16, bezel);
    part.lathe([[-0.06, radius * 1.1], [0.012, radius * 1.12], [0.02, radius * 1.04], [0.004, radius * 0.96]], 16, bezel);
    part.lathe([[0.004, radius * 0.96], [0.02, radius * 0.7], [0.028, radius * 0.35], [0.03, 0]], 16, lens);
  });
}

/** Aerofoil across the car. Heights are to the trailing edge's top surface. */
export function addWing(
  part: PartBuilder,
  o: { z: number; y: number; half: number; chord: number; thick: number; pitch: number; surf: Surf; dihedral?: number; sweep?: number },
): void {
  const c = o.chord;
  const t = o.thick;
  const section: [number, number][] = [
    [-0.5 * c, 0],
    [-0.42 * c, 0.42 * t],
    [-0.15 * c, 0.6 * t],
    [0.2 * c, 0.45 * t],
    [0.5 * c, 0.12 * t],
    [0.5 * c, -0.05 * t],
    [0.1 * c, -0.35 * t],
    [-0.3 * c, -0.42 * t],
  ];
  const [cp, sp] = [Math.cos(o.pitch), Math.sin(o.pitch)];
  const ring = (f: number): V3[] => {
    const x = f * o.half;
    const dz = (o.sweep ?? 0) * f * f;
    const dy = (o.dihedral ?? 0) * f * f;
    return section.map(([z, y]) => [x, o.y + dy + y * cp + z * sp, o.z + dz + z * cp - y * sp]);
  };
  const rings = steps(0, 1, 0.2).map(ring);
  part.mirrored(() => {
    for (let i = 0; i + 1 < rings.length; i++) {
      const [p, q] = [rings[i]!, rings[i + 1]!];
      const mid: V3 = [(p[0]![0] + q[0]![0]) / 2, o.y + (o.dihedral ?? 0) * ((i + 0.5) / 5) ** 2, p[2]![2]];
      for (let k = 0; k < section.length; k++) {
        const n = (k + 1) % section.length;
        part.quad(p[k]!, p[n]!, q[n]!, q[k]!, o.surf, { out: mid });
      }
    }
    part.fan(rings[rings.length - 1]!, o.surf, { dir: [1, 0, 0] });
  });
}

/** Two wiper blades lying against the bottom of the screen. */
export function addWipers(kit: CarKit, screen: (x: number, v: number) => V3, pivots: readonly number[], reach: number, v = 0.2): void {
  const lift = (p: V3): V3 => [p[0], p[1] + 0.012, p[2] - 0.012];
  for (const x of pivots) {
    const a = lift(screen(x, 0.0));
    const b = lift(screen(x + reach, v));
    kit.parts.body.tube([a, b], 0.006, S.black, 3);
    kit.parts.body.tube([lift(screen(x + reach * 0.35, v * 0.95)), lift(screen(x + reach * 1.5, v * 0.7))], 0.008, S.black, 3);
  }
}
