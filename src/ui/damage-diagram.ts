import type { DamageState, VehicleModelId } from '../shared/contract.ts';
import { specOf } from '../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { svg } from './dom.ts';
import { plan } from './pictures.ts';

interface Box {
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
function penMarks(box: Box, points: number, seed: number, scale = 1): SVGPathElement[] {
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

const WIDTH = 300;
const HEIGHT = 150;

/** Where the vehicle's damage zones are in its picture: side on, nose to the right, wheels on the bottom edge. */
function zonesIn(spec: VehicleSpec, frame: Box): Record<'front' | 'rear' | 'sides' | 'roof' | 'belly', Box> & { wheels: Box[] } {
  const { halfExtents, wheelbase, axleOffset = 0, wheelRadius, beltline, trailer, stock } = spec;
  const axles = [axleOffset - wheelbase / 2, axleOffset + wheelbase / 2].map((z) => ({ z, r: wheelRadius }));
  let tail = halfExtents.z;
  if (trailer) {
    const middle = trailer.hitch.z - trailer.pin.z;
    axles.push({ z: middle + trailer.axleZ, r: trailer.wheelRadius });
    tail = middle + trailer.halfExtents.z;
  }
  const front = Math.min(-halfExtents.z, ...axles.map(({ z, r }) => z - r));
  const back = Math.max(tail, ...axles.map(({ z, r }) => z + r));
  const perMetre = (frame.x1 - frame.x0) / (back - front);
  const x = (z: number): number => frame.x0 + (back - z) * perMetre;
  const y = (up: number): number => frame.y1 - up * perMetre;
  const along = (from: number, to: number): Pick<Box, 'x0' | 'x1'> => ({ x0: frame.x0 + (frame.x1 - frame.x0) * from, x1: frame.x0 + (frame.x1 - frame.x0) * to });
  const sill = stock.rideHeight;
  const belt = y(sill + halfExtents.y * 2 * beltline);
  const top = y(sill + halfExtents.y * 2);
  return {
    front: { ...along(0.76, 1), y0: belt, y1: y(sill) },
    rear: { ...along(0, 0.24), y0: belt, y1: y(sill) },
    sides: { ...along(0.3, 0.7), y0: belt, y1: y(sill) },
    roof: { ...along(0.26, 0.72), y0: top, y1: belt },
    belly: { ...along(0.04, 0.96), y0: y(sill + halfExtents.y * 0.35), y1: y(sill * 0.8) },
    wheels: axles.map(({ z, r }) => ({ x0: x(z + r), x1: x(z - r), y0: y(2 * r), y1: y(0) })),
  };
}

let count = 0;

/** The claim's drawing of what was damaged: the vehicle's own picture, with the pen gone over the bad bits. */
export function damageDiagram(modelId: VehicleModelId, { zones }: DamageState): SVGSVGElement {
  const id = `damage-${++count}`;
  const root = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'plan', 'aria-hidden': 'true' });
  const image = new Image();
  image.onload = () => {
    const scale = Math.min(WIDTH / image.naturalWidth, (HEIGHT - 4) / image.naturalHeight);
    const [width, height] = [image.naturalWidth * scale, image.naturalHeight * scale];
    const frame = { x0: (WIDTH - width) / 2, x1: (WIDTH + width) / 2, y0: HEIGHT - 2 - height, y1: HEIGHT - 2 };
    const at = zonesIn(specOf(modelId), frame);
    const drawing = (): SVGImageElement => svg('image', { href: image.src, x: frame.x0, y: frame.y0, width, height });
    const marks = [
      penMarks(at.front, zones.front, 1),
      penMarks(at.rear, zones.rear, 3),
      penMarks(at.sides, zones.left + zones.right, 5),
      penMarks(at.roof, zones.roof, 7),
      penMarks(at.belly, zones.wheels / 2, 9, 0.8),
      ...at.wheels.map((wheel, i) => penMarks(wheel, zones.wheels / 2, 20 + i, 0.6)),
    ];
    root.append(
      // The pen stays inside the lines.
      svg('mask', { id, style: 'mask-type: alpha' }, drawing()),
      drawing(),
      svg('g', { mask: `url(#${id})` }, ...marks.flat()),
    );
  };
  image.src = plan(modelId);
  return root;
}
