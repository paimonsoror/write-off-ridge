import { createStagePlan } from '../stages/plans.ts';
import type { PropPlan, Skin, SolidKind, StagePlan } from '../stages/plan-types.ts';

export type Point = readonly [x: number, y: number];
export type TargetKind = PropPlan['kind'] | SolidKind;

/** One thing in the way, standing on `y` (its underside) with its middle at `x`. */
export interface SketchTarget {
  kind: TargetKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Counts them off for paint colors. */
  index: number;
}

export interface Attempt {
  jumpMeters: number;
  cleared: number;
}

export interface SketchFlight {
  path: readonly Point[];
  touch: Point;
  /** Where to tick off each cleared target, in order. */
  ticks: readonly Point[];
}

/** Side view of a stage in drawing units, ready to be painted. */
export interface StageSketch {
  width: number;
  height: number;
  ground: readonly { skin: Skin; points: readonly Point[] }[];
  sea: number;
  deck: readonly Point[];
  /** The far half of a broken bridge. */
  farDeck: readonly Point[];
  posts: readonly (readonly [Point, Point])[];
  targets: readonly SketchTarget[];
  lip: Point;
  /** The jump that would just do it. */
  plan: readonly Point[];
  /** What happened instead, when there was an attempt. */
  flight: SketchFlight | null;
}

/**
 * Drawn sizes in metres along the course and up. True lengths along the course; most things are drawn
 * taller than life, or their fun side forward, so they can be told apart at the size of a stamp.
 * A height of 0 keeps the real one.
 */
const DRAWN: Readonly<Record<TargetKind, { half: number; w: number; h: number }>> = {
  car: { half: 0.88, w: 2.3, h: 2.5 },
  container: { half: 1.22, w: 2.75, h: 2.6 },
  bus: { half: 1.25, w: 4.6, h: 7.4 },
  caravan: { half: 2.7, w: 8.2, h: 4.6 },
  boat: { half: 1.35, w: 8.8, h: 6 },
  cabinet: { half: 0.85, w: 5, h: 6.4 },
  wagon: { half: 7.5, w: 14.9, h: 7 },
  tanker: { half: 7.5, w: 14.9, h: 6.4 },
  flatbed: { half: 7.5, w: 14.9, h: 2.6 },
  pier: { half: 1.3, w: 3.4, h: 0 },
  garage: { half: 12, w: 24, h: 0 },
  barrel: { half: 0.3, w: 1, h: 1.4 },
  cone: { half: 0.3, w: 1, h: 1 },
  crate: { half: 0.5, w: 1.4, h: 1.4 },
};

/** Ramp this far behind the lip is drawn at half scale, and more so further back: all of it fits. */
const SQUEEZE_M = 60;
const BEYOND_M = 34;
/** Nobody has flown further than this and come down on anything. */
const MAX_DRAWN_M = 600;
/** Air between a flight and the tops of things, in drawing units. */
const CLEAR = 1.8;
/** Highest a flight may be drawn. */
const TOP = 1;
const FLOOR = 5;
const HEADROOM = 5;

const plans = new Map<string, StagePlan>();
function planOf(id: string): StagePlan {
  let plan = plans.get(id);
  if (!plan) plans.set(id, (plan = createStagePlan(id)));
  return plan;
}

/** Whole metres from the lip to where the landing begins: the jump being asked for. */
export function stageGap(id: string): number {
  const { landing, lip } = planOf(id);
  return Math.round(landing - lip.s);
}

/** Kilometres an hour at the lip that just reach the landing. Nobody has asked the air what it thinks. */
export function speedNeeded(id: string): number {
  const { landing, landingDeck, ground, lip } = planOf(id);
  const reach = landing - lip.s;
  const rise = (landingDeck ?? { line: ground }).line.y(landing) - lip.y;
  const metresPerSecond = Math.sqrt((9.81 * reach ** 2 * (1 + lip.slope ** 2)) / (2 * (lip.slope * reach - rise)));
  return metresPerSecond * 3.6;
}

/** All there is to clear, parked side by side on one line per row, each as big as fits. */
export function targetRow(id: string, count: number, width: number, rowHeight: number): { height: number; targets: SketchTarget[] } {
  const { props, solids } = planOf(id);
  const kinds = [...new Set([...props, ...solids].map(({ kind }) => kind))].filter((kind) => kind !== 'garage');
  const fit = (pitch: number, { w, h }: { w: number; h: number }) => Math.min((pitch * 0.86) / w, (rowHeight * 0.84) / (h || w * 1.5));
  // Two rows when one would leave them half the size they could be.
  const [first] = kinds;
  const rows = fit(width / count, DRAWN[first!]) < fit((width / count) * 2, DRAWN[first!]) * 0.6 ? 2 : 1;
  const perRow = Math.ceil(count / rows);
  const pitch = width / perRow;
  const targets = Array.from({ length: count }, (_, index): SketchTarget => {
    const kind = kinds[index % kinds.length]!;
    const { w, h } = DRAWN[kind];
    const size = fit(pitch, { w, h });
    return { kind, index, x: ((index % perRow) + 0.5) * pitch, y: (Math.floor(index / perRow) + 0.96) * rowHeight, w: w * size, h: (h || w * 1.5) * size };
  });
  return { height: rows * rowHeight, targets };
}

/**
 * A thrown object from the lip, at the ramp's own angle, that comes down at `reach` metres and height
 * `end`. `early` and `late` bulge its first and last halves upward, which physics doesn't do but drawings may.
 */
function throwCurve(plan: StagePlan, reach: number, end: number, early = 0, late = 0): (d: number) => number {
  const { y, slope } = plan.lip;
  const bend = (end - y - slope * reach) / (reach * reach);
  return (d) => y + slope * d + bend * d * d + (d / reach) * (1 - d / reach) * (early * (1 - d / reach) + (late * d) / reach);
}

/** Fits the whole jump in, `attempt` included: some of them land a very long way past the landing. */
export function sketchStage(id: string, width: number, height: number, attempt?: Attempt): StageSketch {
  const plan = planOf(id);
  const { lip, ground, inRun, landingDeck } = plan;
  const gapMeters = plan.landing - lip.s;
  const first = inRun.line.start.s;
  // A landing on top of a hill needs room for the far side of it.
  const last = Math.max(
    plan.landing + BEYOND_M + Math.max(0, ground.y(plan.landing) - lip.y) * 0.9,
    lip.s + Math.min(attempt?.jumpMeters ?? 0, MAX_DRAWN_M) + 14,
  );
  const squeeze = (back: number) => SQUEEZE_M * Math.log(1 + back / SQUEEZE_M);
  const rampWidth = squeeze(lip.s - first);
  const kx = width / (rampWidth + last - lip.s);
  const x = (s: number) => (s < lip.s ? rampWidth - squeeze(lip.s - s) : rampWidth + s - lip.s) * kx;

  /** Back from a drawing position beyond the lip. */
  const sAt = (at: number) => at / kx - rampWidth + lip.s;

  const surface = (s: number) => (landingDeck && s >= landingDeck.line.start.s ? landingDeck.line.y(s) : ground.y(s));
  const things = [...plan.props, ...plan.solids].filter((thing) => thing.s < last);
  const tallness = (thing: (typeof things)[number]) => DRAWN[thing.kind].h * kx * 1.05;
  const isRealHeight = (thing: (typeof things)[number]) => DRAWN[thing.kind].h === 0;

  // Stretch the ideal jump until it is over everything, corners of the last stack included.
  let reach = gapMeters + 1;
  let ideal = throwCurve(plan, reach, surface(lip.s + reach));
  const clears = () => things.every((thing) => {
    const far = thing.s + DRAWN[thing.kind].w / 2 - lip.s;
    const top = ground.y(thing.s) + (isRealHeight(thing) && 'half' in thing ? thing.half.y * 2 : thing.lift + DRAWN[thing.kind].h * 1.2);
    return ideal(Math.min(far, reach - 3)) > top + 2;
  });
  while (!clears() && lip.s + reach < last - 6) {
    reach += 2;
    ideal = throwCurve(plan, reach, surface(lip.s + reach));
  }
  for (let lift = 4; !clears() && lift < 120; lift += 4) ideal = throwCurve(plan, reach, surface(lip.s + reach), 0, lift);

  let low = Infinity;
  let high = inRun.line.start.y;
  for (const point of inRun.line.points) low = Math.min(low, point.y);
  for (let s = lip.s; s <= last; s += 1) low = Math.min(low, surface(s), ground.y(s));
  for (let d = 0; d <= reach; d += 2) high = Math.max(high, ideal(d));
  if (attempt) {
    const jump = Math.min(Math.max(1, attempt.jumpMeters), last - lip.s - 2);
    const flown = throwCurve(plan, jump, surface(lip.s + jump));
    for (let d = 0; d <= jump; d += 2) high = Math.max(high, flown(d));
  }
  const room = height - FLOOR - HEADROOM;
  let ky = Math.min(room / (high - low), kx * 1.5);
  // Things keep their drawn size whatever the height of the land, so leave room for the topmost and a jump over it.
  for (const thing of things) if (!isRealHeight(thing)) ky = Math.min(ky, (room - tallness(thing) - CLEAR * 3) / Math.max(1, ground.y(thing.s) - low));
  const y = (metres: number) => height - FLOOR - (metres - low) * ky;

  /** Traces a profile, dropping samples too close together to see. */
  const trace = (points: readonly { s: number; y: number }[], from: number, to: number): Point[] => {
    const out: [number, number][] = [];
    for (const point of points) {
      if (point.s < from || point.s > to) continue;
      const next: [number, number] = [x(point.s), y(point.y)];
      const prev = out[out.length - 1];
      if (!prev || Math.hypot(next[0] - prev[0], next[1] - prev[1]) > 0.9) out.push(next);
    }
    return out;
  };
  const between = (line: typeof ground, from: number, to: number): Point[] => [
    [x(from), y(line.y(from))],
    ...trace(line.points, from + 0.05, to - 0.05),
    [x(to), y(line.y(to))],
  ];

  // The ground changes skin along the way; one piece for each.
  const pieces: { skin: Skin; points: Point[] }[] = [];
  let from = first;
  for (let s = first; s <= last; s += 1) {
    const isEnd = s + 1 > last;
    if (!isEnd && plan.stripSkin(s + 1) === plan.stripSkin(from)) continue;
    const to = isEnd ? last : s + 1;
    pieces.push({ skin: plan.stripSkin(from), points: between(ground, from, to) });
    from = to;
  }

  const posts: (readonly [Point, Point])[] = [];
  const stand = (line: typeof ground, s: number) => {
    const top = line.y(s);
    if (top - ground.y(s) > 2.5) posts.push([[x(s), y(top)], [x(s), y(ground.y(s))]]);
  };
  for (let back = 3; back < lip.s - first; back += 9 + back * 0.12) stand(inRun.line, lip.s - back);
  if (landingDeck) for (let s = plan.landing + 5; s < last; s += 14) stand(landingDeck.line, s);

  const targets = things.map((thing, index): SketchTarget => ({
    kind: thing.kind,
    x: x(thing.s),
    y: y(ground.y(thing.s)) - (isRealHeight(thing) ? 0 : thing.lift * kx * 1.05),
    w: DRAWN[thing.kind].w * kx,
    h: isRealHeight(thing) && 'half' in thing ? (thing.half.y * 2 + thing.lift) * ky : tallness(thing),
    index,
  }));

  /** The top of whatever stands at a distance, in drawing units, or the ground there. */
  const topAt = (s: number): number => {
    const at = x(s);
    const over = targets.filter((target) => Math.abs(target.x - at) <= target.w / 2 + 0.2);
    return Math.min(y(surface(s)), ...over.map((target) => target.y - target.h));
  };
  /**
   * The arc from the lip down to `end`. Targets are drawn oversized, so a true curve can cut through
   * things the car really flew over: it is raised until it passes above them.
   */
  const fly = (to: number, endMeters: number, end: Point): Point[] => {
    const steps = 28;
    const flat = throwCurve(plan, to, endMeters);
    let early = 0;
    let late = 0;
    for (const target of targets) {
      const t = (sAt(target.x) - lip.s) / to;
      if (target.x + target.w / 2 > end[0] - 3) continue;
      const shortfall = (y(flat(t * to)) - (target.y - target.h - CLEAR)) / ky;
      if (t < 0.5) early = Math.max(early, shortfall / (t * (1 - t) ** 2));
      else late = Math.max(late, shortfall / (t ** 2 * (1 - t)));
    }
    const raised = throwCurve(plan, to, endMeters, early, late);
    // Coming down right behind something tall would need an arc out of the picture. Clip its corner instead.
    let share = 1;
    for (let i = 1; i < steps; i++) {
      const [low, high] = [y(flat((to * i) / steps)), y(raised((to * i) / steps))];
      if (high < TOP) share = Math.min(share, Math.max(0, (low - TOP) / (low - high)));
    }
    const curve = throwCurve(plan, to, endMeters, early * share, late * share);
    const path: Point[] = Array.from({ length: steps }, (_, i) => [x(lip.s + (to * i) / steps), y(curve((to * i) / steps))]);
    return [...path, end];
  };

  const drawFlight = ({ jumpMeters, cleared }: Attempt): SketchFlight => {
    const s = Math.min(lip.s + Math.max(1, jumpMeters), last - 2);
    const touch: Point = [x(s), topAt(s)];
    const touchMeters = low + (height - FLOOR - touch[1]) / ky;
    const { half } = DRAWN[things[0]!.kind];
    const stacked = new Map<number, number>();
    const ticks = plan.targets.slice(0, cleared).map((far): Point => {
      const row = stacked.get(far) ?? 0;
      stacked.set(far, row + 1);
      return [x(far - half), topAt(far - half) - 3.4 - row * 4.6];
    });
    return { path: fly(s - lip.s, touchMeters, touch), touch, ticks };
  };

  return {
    width,
    height,
    ground: pieces,
    sea: y(plan.seaLevel),
    deck: between(inRun.line, first, lip.s),
    farDeck: landingDeck ? between(landingDeck.line, plan.landing, last) : [],
    posts,
    targets,
    lip: [x(lip.s), y(lip.y)],
    plan: fly(reach, surface(lip.s + reach), [x(lip.s + reach), y(surface(lip.s + reach))]),
    flight: attempt ? drawFlight(attempt) : null,
  };
}
