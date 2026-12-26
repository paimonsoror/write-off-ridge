import type { CarModelId, DamageState, DamageZone, TrackZone } from '../shared/contract.ts';
import { VEHICLE_CATALOG } from '../shared/vehicle-catalog.ts';
import { svg } from './dom.ts';

type Point = readonly [number, number];

/** Side view, facing right. x runs tail (0) to nose (1), y from sill (0) to roof (1). */
interface Profile {
  body: readonly Point[];
  glass: readonly Point[];
}

const PROFILES: Readonly<Record<CarModelId, Profile>> = {
  '86_coupe': {
    body: [[0, 0.12], [0, 0.6], [0.02, 0.67], [0.18, 0.69], [0.31, 1], [0.55, 1], [0.69, 0.67], [0.97, 0.58], [1, 0.5], [1, 0.1]],
    glass: [[0.235, 0.7], [0.33, 0.93], [0.54, 0.93], [0.645, 0.69]],
  },
  v12_wedge: {
    body: [[0, 0.22], [0, 0.74], [0.04, 0.8], [0.26, 0.86], [0.41, 1], [0.54, 1], [0.76, 0.56], [1, 0.24], [1, 0.1]],
    glass: [[0.4, 0.68], [0.43, 0.92], [0.54, 0.92], [0.69, 0.6]],
  },
  muscle_gt: {
    body: [[0, 0.15], [0, 0.64], [0.02, 0.72], [0.1, 0.73], [0.35, 1], [0.5, 1], [0.61, 0.7], [0.98, 0.66], [1, 0.58], [1, 0.12]],
    glass: [[0.24, 0.74], [0.365, 0.93], [0.49, 0.93], [0.57, 0.71]],
  },
  hyper_halo: {
    body: [[0, 0.24], [0.01, 0.7], [0.12, 0.8], [0.3, 0.94], [0.43, 1], [0.57, 0.98], [0.7, 0.76], [0.84, 0.55], [0.96, 0.36], [1, 0.2], [1, 0.08]],
    glass: [[0.36, 0.66], [0.44, 0.92], [0.56, 0.9], [0.73, 0.6]],
  },
  baja_hauler: {
    body: [[0, 0.26], [0, 0.62], [0.38, 0.62], [0.4, 1], [0.6, 1], [0.7, 0.66], [0.97, 0.6], [1, 0.52], [1, 0.22]],
    glass: [[0.44, 0.65], [0.445, 0.92], [0.59, 0.92], [0.665, 0.65]],
  },
  micro_van: {
    body: [[0, 0.08], [0, 0.93], [0.03, 1], [0.8, 1], [0.86, 0.94], [0.97, 0.5], [1, 0.42], [1, 0.08]],
    glass: [[0.62, 0.52], [0.62, 0.88], [0.83, 0.88], [0.925, 0.52]],
  },
};

const hex = (paint: number) => `#${paint.toString(16).padStart(6, '0')}`;

/** Every car is drawn at the same scale, so the van really is shorter than the truck. */
export function carSilhouette(modelId: CarModelId): SVGSVGElement {
  const spec = VEHICLE_CATALOG[modelId];
  const { body, glass } = PROFILES[modelId];
  const scale = 21;
  const width = 112;
  const ground = 43;
  const length = spec.halfExtents.z * 2 * scale;
  const height = spec.halfExtents.y * 2 * scale;
  const left = (width - length) / 2;
  const sill = ground - spec.stock.rideHeight * scale;
  const points = (list: readonly Point[]) =>
    list.map(([x, y]) => `${(left + x * length).toFixed(1)},${(sill - y * height).toFixed(1)}`).join(' ');
  const wheels = [-1, 1].flatMap((side) => {
    const cx = width / 2 + (side * spec.wheelbase * scale) / 2;
    const r = spec.wheelRadius * scale;
    return [
      svg('circle', { cx, cy: ground - r, r, fill: '#000' }),
      svg('circle', { cx, cy: ground - r, r: r * 0.45, fill: '#fff' }),
    ];
  });
  return svg(
    'svg',
    { viewBox: `0 0 ${width} 45`, class: 'silhouette', 'aria-hidden': 'true' },
    svg('polygon', { points: points(body), fill: hex(spec.paint), stroke: '#000', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }),
    svg('polygon', { points: points(glass), fill: '#000', stroke: '#000', 'stroke-linejoin': 'round' }),
    ...wheels,
  );
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Repeatable pen wobble: the same damage always draws the same marks. */
function wobble(seed: number): (amount: number) => number {
  let state = seed * 7919 + 13;
  return (amount) => {
    state = (state * 16807) % 2147483647;
    return (state / 2147483647 - 0.5) * 2 * amount;
  };
}

/** One continuous back-and-forth pen stroke across a box, slanted like hand shading. */
function hatch({ x0, y0, x1, y1 }: Box, spacing: number, slant: number, jitter: (amount: number) => number): string {
  const lean = (y1 - y0) * 0.45 * slant;
  let path = '';
  let isTop = true;
  for (let x = Math.min(x0, x0 - lean); x <= Math.max(x1, x1 - lean); x += spacing) {
    const at = isTop ? x + lean : x;
    path += `${path ? 'L' : 'M'}${(at + jitter(spacing * 0.3)).toFixed(1)} ${((isTop ? y0 : y1) + jitter(2.5)).toFixed(1)}`;
    isTop = !isTop;
  }
  return path;
}

/** Pen shading over a damaged area: a cross for a scratch, then ever closer hatching. */
export function penMarks(box: Box, points: number, seed: number, scale = 1): SVGPathElement[] {
  if (points < 0.05) return [];
  const jitter = wobble(seed);
  const pen = (d: string, order: number) => svg('path', { d, pathLength: 1, class: 'pen', style: `--order:${order}` });
  if (points < 2) {
    const cx = (box.x0 + box.x1) / 2 + jitter(6);
    const cy = (box.y0 + box.y1) / 2 + jitter(3);
    return [pen(`M${cx - 6} ${cy - 6}L${cx + 6} ${cy + 6}M${cx + 6} ${cy - 7}L${cx - 6} ${cy + 6}`, seed)];
  }
  // Closer strokes for heavier damage, then a second pass the other way.
  const weight = Math.min(1, points / 30);
  const marks = [pen(hatch(box, (15 - 10 * weight) * scale, 1, jitter), seed)];
  if (points > 12) marks.push(pen(hatch(box, (14 - 7 * weight) * scale, -1, jitter), seed + 1));
  return marks;
}

let diagramCount = 0;

/** Claim-form car plan, nose to the right, with the damaged areas shaded in pen. */
export function carDiagram(modelId: CarModelId, damage: DamageState): SVGSVGElement {
  const spec = VEHICLE_CATALOG[modelId];
  const { glass, body } = PROFILES[modelId];
  const id = `plan-${++diagramCount}`;
  const width = 300;
  const height = 168;
  const scale = 56;
  const length = spec.halfExtents.z * 2 * scale;
  const half = spec.halfExtents.x * scale;
  const cx = width / 2;
  const cy = height / 2;
  const left = cx - length / 2;
  const right = cx + length / 2;
  const at = (x: number) => left + x * length;

  // Cabin edges come from the side profile, so each plan matches its own silhouette.
  const roofY = Math.max(...body.map(([, y]) => y));
  const roofXs = body.filter(([, y]) => y > roofY - 0.03).map(([x]) => x);
  const roofRear = at(Math.max(0.06, Math.min(...roofXs)));
  const roofFront = at(Math.max(...roofXs));
  const screen = at(glass[3][0] + 0.03);
  const rearGlass = at(modelId === 'micro_van' ? 0.03 : Math.max(0.03, Math.min(glass[0][0], Math.min(...roofXs) - 0.02)));
  const roofHalf = half * 0.72;
  const nose = modelId === 'v12_wedge' || modelId === 'hyper_halo' ? 0.8 : 0.9;

  const outline =
    `M${left + 8} ${cy - half * 0.94}` +
    `Q${cx} ${cy - half * 1.04} ${right - length * 0.16} ${cy - half * 0.97}` +
    `Q${right} ${cy - half * nose} ${right} ${cy - half * 0.45}` +
    `L${right} ${cy + half * 0.45}` +
    `Q${right} ${cy + half * nose} ${right - length * 0.16} ${cy + half * 0.97}` +
    `Q${cx} ${cy + half * 1.04} ${left + 8} ${cy + half * 0.94}` +
    `Q${left} ${cy + half * 0.92} ${left} ${cy + half * 0.7}L${left} ${cy - half * 0.7}Q${left} ${cy - half * 0.92} ${left + 8} ${cy - half * 0.94}Z`;

  const wheelHalf = spec.wheelRadius * scale;
  const wheelThick = Math.max(11, spec.wheelWidth * scale);
  const wheels: Box[] = [1, -1].flatMap((end) =>
    [-1, 1].map((side) => {
      const wx = cx + (end * spec.wheelbase * scale) / 2;
      const inner = cy + side * (half + 1);
      return { x0: wx - wheelHalf, x1: wx + wheelHalf, y0: side < 0 ? inner - wheelThick : inner, y1: side < 0 ? inner : inner + wheelThick };
    }),
  );
  const boxes: Record<Exclude<DamageZone, 'wheels'>, Box> = {
    front: { x0: screen, x1: right, y0: cy - half, y1: cy + half },
    rear: { x0: left, x1: Math.max(rearGlass, left + length * 0.12), y0: cy - half, y1: cy + half },
    left: { x0: rearGlass, x1: screen, y0: cy - half - 1, y1: cy - roofHalf },
    right: { x0: rearGlass, x1: screen, y0: cy + roofHalf, y1: cy + half + 1 },
    roof: { x0: roofRear, x1: roofFront, y0: cy - roofHalf, y1: cy + roofHalf },
  };

  const line = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linejoin': 'round' };
  const pane = (x0: number, x1: number, wide: number, narrow: number) =>
    svg('path', { ...line, d: `M${x0} ${cy - wide}L${x1} ${cy - narrow}L${x1} ${cy + narrow}L${x0} ${cy + wide}Z` });

  const bodyMarks = (Object.keys(boxes) as (keyof typeof boxes)[]).flatMap((zone, i) =>
    penMarks(boxes[zone], damage.zones[zone], i * 2 + 1),
  );
  const wheelMarks = wheels.flatMap((box, i) => penMarks(box, damage.zones.wheels / 2, 20 + i, 0.6));

  return svg(
    'svg',
    { viewBox: `0 0 ${width} ${height}`, class: 'plan', 'aria-hidden': 'true' },
    svg('defs', {}, svg('clipPath', { id }, svg('path', { d: outline }))),
    ...wheels.map((w) => svg('rect', { ...line, x: w.x0, y: w.y0, width: w.x1 - w.x0, height: w.y1 - w.y0, rx: 3, fill: '#fff' })),
    svg('path', { ...line, d: outline, 'stroke-width': 2.2, fill: '#fff' }),
    pane(screen, roofFront, half * 0.86, roofHalf * 0.94),
    pane(rearGlass, roofRear, half * 0.84, roofHalf * 0.94),
    svg('rect', { ...line, x: roofRear, y: cy - roofHalf, width: roofFront - roofRear, height: roofHalf * 2, rx: 5 }),
    svg('g', { 'clip-path': `url(#${id})` }, ...bodyMarks),
    ...wheelMarks,
  );
}

/** Foil seal for a run under 5%. Every other result gets an ink stamp. */
export function honourSeal(): SVGSVGElement {
  const rays = 28;
  const points = Array.from({ length: rays * 2 }, (_, i) => {
    const r = i % 2 === 0 ? 99 : 88;
    const a = (i * Math.PI) / rays;
    return `${(100 + Math.cos(a) * r).toFixed(1)},${(100 + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');
  return svg(
    'svg',
    { viewBox: '0 0 200 200', 'aria-hidden': 'true' },
    svg('polygon', { points, class: 'seal-foil' }),
    svg('circle', { cx: 100, cy: 100, r: 77, class: 'seal-ring' }),
  );
}

type SignId = TrackZone['id'] | 'unknown';

/** Pictograms for the zone warning signs, on a 48-unit square. Lines are drawn 5 units wide. */
const SIGN_SHAPES: Readonly<Record<SignId, string>> = {
  run_in: 'M5 19L43 37V41H5ZM17 9h13v5h5l5 7-3.4 7.4L12.6 17z',
  bumps: 'M4 36v-5h4c3 0 3-12 8-12s5 12 8 12 3-12 8-12 5 12 8 12h4v5z',
  launch_ramps: 'M4 38L27 22v16zM29.5 17.5l-3-4.5 14-4 1 14.500-3.600-3.200-5.600 5-2.500-3z',
  pillar_gauntlet: 'M5 23h11v20H5zM32 5h11v20H32zM14 2l8 11H6z',
  meat_grinder: 'M4 8h40v5l-5 9-5-9-5 9-5-9-5 9-5-9-5 9-5-9zM4 40h40v-5l-5-9-5 9-5-9-5 9-5-9-5 9-5-9-5 9z',
  run_out: 'M9 6h4v36H9zM13 8h7v6h-7zM27 8h7v6h-7zM20 14h7v6h-7zM34 14h7v6h-7zM13 20h7v6h-7zM27 20h7v6h-7zM20 8h21v18H13v-1.500h26.500v-15H20z',
  unknown: 'M20 8h8l-1.500 21h-5zM20.500 33h7v7h-7z',
};

const SIGN_LINES: Partial<Record<SignId, string>> = {
  // Slalom between two pillars.
  pillar_gauntlet: 'M36 45C36 33 24 38 24 28S14 21 14 11',
};

export interface ZoneSign {
  readonly root: SVGSVGElement;
  set(id: SignId): void;
}

export function createZoneSign(): ZoneSign {
  const shape = svg('path', { fill: '#000' });
  const line = svg('path', { fill: 'none', stroke: '#000', 'stroke-width': 5 });
  return {
    root: svg('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' }, shape, line),
    set(id) {
      shape.setAttribute('d', SIGN_SHAPES[id]);
      line.setAttribute('d', SIGN_LINES[id] ?? '');
    },
  };
}
