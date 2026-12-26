import type { Skin } from '../stages/plan-types.ts';
import { h, svg } from './dom.ts';
import { sketchStage } from './stage-sketch.ts';
import type { Attempt, Point, SketchFlight, SketchTarget, StageSketch } from './stage-sketch.ts';

const SKINS: Readonly<Record<Skin, string>> = {
  tarmac: '#7f8b92',
  concrete: '#b9c0ba',
  grass: '#7fb63f',
  sand: '#efcf8d',
  dirt: '#c08d57',
  rock: '#c98248',
  cliff: '#d9924f',
};
const SKY = '#c9e8fa';
const SEA = '#2d8fca';
const INK = '#000';
const PAINTS = ['#d5281e', '#ffc629', '#2f7fd6', '#fff', '#2f9e5b', '#f07f2e', '#8fa0ab', '#7b3fa0'];
const CRATES = ['#d5281e', '#2f7fd6', '#f07f2e', '#2f9e5b', '#ffc629'];

/** Land and sky run on this far outside the picture, so a frame of any shape is filled to its edges. */
const BLEED = 90;

const n = (value: number) => Number(value.toFixed(1));
const line = (points: readonly Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('');

/** Draws on a unit square: x from -0.5 to 0.5, y from 0 (ground) to 1 (top). */
class Stencil {
  readonly parts: SVGElement[] = [];
  private readonly target: SketchTarget;

  constructor(target: SketchTarget) {
    this.target = target;
  }

  shape(fill: string, points: readonly Point[], isOutlined = true): this {
    const { x, y, w, h } = this.target;
    const d = `${line(points.map(([px, py]) => [x + px * w, y - py * h]))}Z`;
    this.parts.push(svg('path', { d, fill, ...(isOutlined ? { stroke: INK, 'stroke-width': 0.7, 'stroke-linejoin': 'round' } : {}) }));
    return this;
  }

  box(fill: string, x0: number, y0: number, x1: number, y1: number, isOutlined = true): this {
    return this.shape(fill, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], isOutlined);
  }

  /** Circles in drawing units, so wheels stay round. */
  wheels(xs: readonly number[], radius: number): this {
    const { x, y, w } = this.target;
    for (const px of xs) this.parts.push(svg('circle', { cx: n(x + px * w), cy: n(y - radius), r: radius, fill: INK }));
    return this;
  }
}

function drawTarget(target: SketchTarget): SVGElement[] {
  const pen = new Stencil(target);
  const { kind, index } = target;
  switch (kind) {
    case 'car':
      return pen
        .shape(PAINTS[(index * 3) % PAINTS.length]!, [[-0.5, 0.08], [0.5, 0.08], [0.5, 0.55], [0.36, 1], [-0.36, 1], [-0.5, 0.55]])
        .box(INK, -0.3, 0.6, 0.3, 0.84, false).parts;
    case 'container':
      return pen.box(CRATES[(index * 2) % CRATES.length]!, -0.5, 0, 0.5, 1).box(INK, -0.08, 0.14, 0.08, 0.86, false).parts;
    case 'bus':
      return pen
        .box('#d5281e', -0.5, 0.08, 0.5, 1)
        .box('#cfe6f2', -0.36, 0.64, 0.36, 0.88)
        .box('#cfe6f2', -0.36, 0.26, 0.36, 0.5)
        .wheels([-0.3, 0.3], 0.9).parts;
    case 'caravan': {
      const row = index % 3;
      target.x += (row - 1) * 1.5;
      target.y -= (2 - row) * 0.9;
      return pen
        .shape('#fff6df', [[-0.42, 0.14], [0.42, 0.14], [0.5, 0.5], [0.4, 0.94], [0.2, 1], [-0.3, 1], [-0.45, 0.9], [-0.5, 0.5]])
        .shape(['#f07f2e', '#2f9e5b', '#2f7fd6'][Math.floor(index / 3) % 3]!, [[-0.5, 0.36], [0.47, 0.36], [0.5, 0.5], [-0.5, 0.5]], false)
        .box(INK, -0.28, 0.58, -0.02, 0.84, false)
        .wheels([0.02], 0.9).parts;
    }
    case 'boat':
      return pen
        .shape('#fff', [[-0.3, 0.42], [0.12, 0.42], [0.08, 0.78], [-0.26, 0.78]])
        .shape(['#2f7fd6', '#d5281e', '#2f9e5b'][index % 3]!, [[-0.5, 0.44], [-0.4, 0.04], [0.3, 0.04], [0.5, 0.52], [0.1, 0.42]])
        .box(INK, -0.12, 0.78, -0.08, 1.1, false).parts;
    case 'cabinet':
      return pen
        .box('#a9b8a2', -0.5, 0, 0, 0.86)
        .box('#a9b8a2', 0, 0, 0.5, 1)
        .box(INK, -0.33, 0.55, -0.17, 0.62, false)
        .box(INK, -0.33, 0.25, -0.17, 0.32, false)
        .box(INK, 0.17, 0.64, 0.33, 0.72, false)
        .box(INK, 0.17, 0.28, 0.33, 0.36, false).parts;
    case 'wagon':
      return pen.box('#a5482f', -0.5, 0.2, 0.5, 1).box(INK, -0.09, 0.2, 0.09, 0.86, false).wheels([-0.34, -0.2, 0.2, 0.34], 0.95).parts;
    case 'tanker':
      return pen
        .shape('#e9edf0', [[-0.42, 0.24], [0.42, 0.24], [0.5, 0.4], [0.5, 0.82], [0.42, 1], [-0.42, 1], [-0.5, 0.82], [-0.5, 0.4]])
        .box('#f07f2e', -0.08, 0.24, 0.08, 1, false)
        .wheels([-0.34, -0.2, 0.2, 0.34], 0.95).parts;
    case 'flatbed':
      return pen.box('#66737b', -0.5, 0.45, 0.5, 1).wheels([-0.34, -0.2, 0.2, 0.34], 0.95).parts;
    case 'pier':
      return pen.box('#c3c8c2', -0.36, 0, 0.36, 1).shape('#ffc629', [[-0.5, 0.94], [0.5, 0.94], [0.5, 1], [-0.5, 1]]).parts;
    default:
      return pen.box('#66737b', -0.5, 0, 0.5, 1).parts;
  }
}

/** A road drawn as white between two ink edges. */
const road = (points: readonly Point[]) =>
  points.length === 0
    ? []
    : [
        svg('path', { d: line(points), fill: 'none', stroke: INK, 'stroke-width': 3.6, 'stroke-linejoin': 'round' }),
        svg('path', { d: line(points), fill: 'none', stroke: '#fff', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
      ];

/** Carries a line straight on past its last point. */
function runOn(points: readonly Point[]): readonly Point[] {
  const [a, b] = points.slice(-2);
  if (!a || !b) return points;
  return [...points, [b[0] + BLEED, b[1] + (BLEED * (b[1] - a[1])) / Math.max(0.1, b[0] - a[0])]];
}

function scenery(sketch: StageSketch): SVGElement[] {
  const { height, ground, sea, deck, farDeck, posts, targets } = sketch;
  const land = ground.map(({ skin, points }, i) => {
    const before: Point[] = i === 0 ? [[-BLEED, points[0]![1]]] : [];
    return { skin, points: [...before, ...(i === ground.length - 1 ? runOn(points) : points)] };
  });
  const bottom = height + BLEED;
  return [
    ...(sea < height ? [svg('rect', { x: -BLEED, y: n(sea), width: sketch.width + 2 * BLEED, height: n(bottom - sea), fill: SEA })] : []),
    ...land.map(({ skin, points }) =>
      svg('path', { d: `${line(points)}L${n(points[points.length - 1]![0])} ${bottom}L${n(points[0]![0])} ${bottom}Z`, fill: SKINS[skin] }),
    ),
    ...land.map(({ points }) => svg('path', { d: line(points), fill: 'none', stroke: INK, 'stroke-width': 0.8, 'stroke-linejoin': 'round' })),
    svg('path', { d: posts.map(line).join(''), stroke: INK, 'stroke-width': 0.8 }),
    ...targets.flatMap(drawTarget),
    ...road(deck),
    ...road(runOn(farDeck)),
  ];
}

/** Clips the picture and fills in the sky. */
const framed = (picture: SVGSVGElement) => h('span', { class: 'picture-frame', style: `background:${SKY}` }, picture);

const penLine = (d: string, order: number, extra = '') => svg('path', { d, pathLength: 1, class: `pen ${extra}`, style: `--order:${n(order)}` });

/** What really happened, in the adjuster's pen: the flight, a tick for everything cleared, and a cross. */
function penMarks({ path, touch, ticks }: SketchFlight): SVGElement[] {
  const [x, y] = touch;
  const step = 34 / Math.max(1, ticks.length);
  return [
    penLine(line(path), 0, 'pen-flight'),
    ...ticks.map(([tx, ty], i) => penLine(`M${n(tx - 0.7)} ${n(ty + 1.8)}L${n(tx + 0.9)} ${n(ty - 1.8)}`, 4 + i * step, 'pen-tick')),
    penLine(`M${n(x - 4)} ${n(y - 4.4)}L${n(x + 4)} ${n(y + 3.6)}M${n(x + 4.4)} ${n(y - 4)}L${n(x - 3.6)} ${n(y + 4)}`, 42, 'pen-cross'),
  ];
}

export interface PictureOptions {
  width?: number;
  height?: number;
  /** Draws this flight in pen. Without one, a dotted line shows the jump being asked for. */
  attempt?: Attempt;
}

export function stagePicture(id: string, { width = 300, height = 62, attempt }: PictureOptions = {}): HTMLElement {
  const sketch = sketchStage(id, width, height, attempt);
  return framed(
    svg(
      'svg',
      { viewBox: `0 0 ${width} ${height}`, class: 'picture', 'aria-hidden': 'true' },
      ...scenery(sketch),
      ...(sketch.flight
        ? penMarks(sketch.flight)
        : [svg('path', { d: line(sketch.plan), fill: 'none', stroke: INK, 'stroke-width': 1.3, 'stroke-dasharray': '3 2.6' })]),
    ),
  );
}

/** Height of the mountain road in the picture below. */
const slope = (x: number) => 13 + 39 * (x / 300) ** 0.85;

/** The way down as a strip cartoon: bumps, ramps, pillars, the grinder, the sea. Not to scale at all. */
export function coursePicture(): HTMLElement {
  const width = 300;
  const height = 62;
  const at = (x: number, up = 0): Point => [x, slope(x) - up];
  const surface: Point[] = [];
  surface.push([-BLEED, slope(0) - BLEED * 0.2]);
  for (let x = 0; x <= 284; x += 2) surface.push(at(x, x > 34 && x < 88 ? Math.max(0, Math.sin((x - 34) * 0.7)) * 3 : 0));
  const wedge = (x: number, length: number, rise: number) => `${line([at(x), at(x + length, rise), at(x + length)])}Z`;
  const pillar = (x: number, tall: number) => `${line([at(x, -1), at(x, tall), at(x + 4.5, tall), at(x + 4.5, -1)])}Z`;
  const jaw = (x: number, down: number) => {
    const [, y] = at(x);
    const top = y - 25;
    return `M${n(x)} ${n(top)}h15v${down}l-3.75 5l-3.75-5l-3.75 5l-3.75-5z`;
  };
  const ink = { stroke: INK, 'stroke-width': 0.9, 'stroke-linejoin': 'round' };
  const [flagX, flagY] = at(280);
  return framed(svg(
    'svg',
    { viewBox: `0 0 ${width} ${height}`, class: 'picture', 'aria-hidden': 'true' },
    svg('rect', { x: 250, y: 55, width: 50 + BLEED, height: 7 + BLEED, fill: SEA }),
    svg('path', { d: `${line(surface)}L290 ${height}L300 ${height + BLEED}H${-BLEED}Z`, fill: SKINS.cliff, ...ink }),
    svg('path', { d: line(surface), fill: 'none', stroke: INK, 'stroke-width': 3.2, 'stroke-linejoin': 'round' }),
    svg('path', { d: line(surface), fill: 'none', stroke: '#8d9296', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }),
    svg('path', { d: `${wedge(98, 14, 9)}${wedge(154, 13, 7)}`, fill: '#fff', ...ink }),
    svg('path', { d: `M112 ${n(slope(112) - 9)}Q128 ${n(slope(128) - 27)} 142 ${n(slope(142) - 5)}`, fill: 'none', stroke: INK, 'stroke-width': 1.2, 'stroke-dasharray': '3 2.4' }),
    svg(
      'g',
      { transform: `translate(127 ${n(slope(127) - 18)}) rotate(-7)` },
      svg('path', { d: 'M-7 0v-2.600l2.200-.5 2.200-2.700h4.400l2.400 2.700 3 .7v2.400z', fill: '#d5281e', ...ink }),
      svg('path', { d: 'M-2.300-3.300l1.300-1.500h2.500l1.300 1.500z', fill: INK }),
      svg('circle', { cx: -4, cy: 0.2, r: 1.7 }),
      svg('circle', { cx: 4.2, cy: 0.2, r: 1.7 }),
    ),
    svg('path', { d: `${pillar(176, 15)}${pillar(190, 20)}${pillar(204, 14)}`, fill: '#c3c8c2', ...ink }),
    svg('path', { d: `${jaw(222, 9)}${jaw(243, 11)}`, fill: '#ffc629', ...ink }),
    svg('path', { d: `M${n(flagX)} ${n(flagY)}V${n(flagY - 19)}`, stroke: INK, 'stroke-width': 1.2 }),
    svg('path', { d: `M${n(flagX)} ${n(flagY - 19)}h12v8h-12z`, fill: '#fff', ...ink }),
    svg('path', { d: `M${n(flagX)} ${n(flagY - 19)}h4v4h-4zM${n(flagX + 8)} ${n(flagY - 19)}h4v4h-4zM${n(flagX + 4)} ${n(flagY - 15)}h4v4h-4z`, fill: INK }),
  ));
}
