import type { Skin } from '../stages/plan-types.ts';
import { h, svg } from './dom.ts';
import { sketchStage, targetRow } from './stage-sketch.ts';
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
const SKY = 'linear-gradient(#7db4e2, #d9e9ef)';
const SEA = '#2f86bd';
/** Windows, gaps and tyres. */
const DARK = '#26303c';
const PAINTS = ['#d5281e', '#ffc629', '#2f7fd6', '#f4efe3', '#2f9e5b', '#f07f2e', '#8fa0ab', '#7b3fa0'];
const CRATES = ['#d5281e', '#2f7fd6', '#f07f2e', '#2f9e5b', '#ffc629'];

/** Land and sky run on this far outside the picture, so a frame of any shape is filled to its edges. */
const BLEED = 90;

const n = (value: number) => Number(value.toFixed(1));
const line = (points: readonly Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('');

/** Sunlight on top of each thing and shade at the foot of it, shared by all the pictures. */
const light = () =>
  svg(
    'linearGradient',
    { id: 'stage-lit', x2: 0, y2: 1 },
    ...([[0, '#fff', 0.5], [0.4, '#fff', 0], [0.5, '#1d2650', 0], [1, '#1d2650', 0.42]] as const).map(([offset, color, opacity]) => svg('stop', { offset, 'stop-color': color, 'stop-opacity': opacity })),
  );

/** Draws on a unit square: x from -0.5 to 0.5, y from 0 (ground) to 1 (top). */
class Stencil {
  readonly parts: SVGElement[] = [];
  private readonly target: SketchTarget;

  constructor(target: SketchTarget) {
    this.target = target;
  }

  shape(fill: string, points: readonly Point[], isLit = true): this {
    const { x, y, w, h } = this.target;
    const d = `${line(points.map(([px, py]) => [x + px * w, y - py * h]))}Z`;
    this.parts.push(svg('path', { d, fill }), ...(isLit ? [svg('path', { d, fill: 'url(#stage-lit)' })] : []));
    return this;
  }

  box(fill: string, x0: number, y0: number, x1: number, y1: number, isLit = true): this {
    return this.shape(fill, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], isLit);
  }

  /** Circles in drawing units, so wheels stay round. */
  wheels(xs: readonly number[], radius: number): this {
    const { x, y, w } = this.target;
    for (const px of xs) this.parts.push(svg('circle', { cx: n(x + px * w), cy: n(y - radius), r: radius, fill: DARK }));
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
        .box(DARK, -0.3, 0.6, 0.3, 0.84, false).parts;
    case 'container':
      return pen.box(CRATES[(index * 2) % CRATES.length]!, -0.5, 0, 0.5, 1).box(DARK, -0.08, 0.14, 0.08, 0.86, false).parts;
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
        .box(DARK, -0.28, 0.58, -0.02, 0.84, false)
        .wheels([0.02], 0.9).parts;
    }
    case 'boat':
      return pen
        .shape('#fff', [[-0.3, 0.42], [0.12, 0.42], [0.08, 0.78], [-0.26, 0.78]])
        .shape(['#2f7fd6', '#d5281e', '#2f9e5b'][index % 3]!, [[-0.5, 0.44], [-0.4, 0.04], [0.3, 0.04], [0.5, 0.52], [0.1, 0.42]])
        .box(DARK, -0.12, 0.78, -0.08, 1.1, false).parts;
    case 'cabinet':
      return pen
        .box('#a9b8a2', -0.5, 0, 0, 0.86)
        .box('#a9b8a2', 0, 0, 0.5, 1)
        .box(DARK, -0.33, 0.55, -0.17, 0.62, false)
        .box(DARK, -0.33, 0.25, -0.17, 0.32, false)
        .box(DARK, 0.17, 0.64, 0.33, 0.72, false)
        .box(DARK, 0.17, 0.28, 0.33, 0.36, false).parts;
    case 'wagon':
      return pen.box('#a5482f', -0.5, 0.2, 0.5, 1).box(DARK, -0.09, 0.2, 0.09, 0.86, false).wheels([-0.34, -0.2, 0.2, 0.34], 0.95).parts;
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

/** A slab of road with a white line along its edge. */
const road = (points: readonly Point[]) =>
  points.length === 0
    ? []
    : [
        svg('path', { d: line(points), fill: 'none', stroke: '#5b5963', 'stroke-width': 3.4, 'stroke-linejoin': 'round' }),
        svg('path', { d: line(points), fill: 'none', stroke: '#fff', 'stroke-width': 1.1, 'stroke-linejoin': 'round', transform: 'translate(0 -0.9)' }),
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
    // The sun catches the top of the ground.
    ...land.map(({ points }) => svg('path', { d: line(points), fill: 'none', stroke: '#fff', 'stroke-opacity': 0.4, 'stroke-width': 1.2, 'stroke-linejoin': 'round' })),
    svg('path', { d: posts.map(line).join(''), stroke: '#7c7a84', 'stroke-width': 1.1 }),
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
      svg('defs', {}, light()),
      ...scenery(sketch),
      ...(sketch.flight
        ? penMarks(sketch.flight)
        : [svg('path', { d: line(sketch.plan), fill: 'none', stroke: DARK, 'stroke-width': 1.3, 'stroke-dasharray': '3 2.6' })]),
    ),
  );
}

/** What has to be cleared, all of it, with a tick in pen for each one that has been. */
export function targetStrip(id: string, count: number): { root: SVGSVGElement; tick(cleared: number): void } {
  const { targets, height } = targetRow(id, count, 200, 13);
  const ticks = svg('path', { class: 'target-ticks' });
  return {
    root: svg('svg', { viewBox: `0 0 200 ${height}`, class: 'targets', 'aria-hidden': 'true' }, svg('defs', {}, light()), ...targets.flatMap(drawTarget), ticks),
    tick(cleared) {
      const done = targets.slice(0, cleared);
      ticks.setAttribute('d', done.map(({ x, y, h }) => `M${n(x - 2.4)} ${n(y - h * 0.5)}l1.8 2.6l3.6-6.4`).join(''));
    },
  };
}
