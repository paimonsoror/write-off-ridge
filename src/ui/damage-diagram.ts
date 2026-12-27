import type { DamageState, VehicleModelId } from '../shared/contract.ts';
import { isRoller, specOf } from '../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { svg } from './dom.ts';
import { plan } from './pictures.ts';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Red where it was hit, deeper the worse it is. */
function sore({ x0, y0, x1, y1 }: Box, points: number): SVGElement[] {
  if (points < 0.05) return [];
  const depth = 0.25 + 0.75 * Math.min(1, points / 35) ** 0.8;
  return [svg('ellipse', { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: (x1 - x0) * 0.66, ry: (y1 - y0) * 0.8, fill: 'url(#damage-red)', opacity: depth.toFixed(2) })];
}

/** The adjuster circles the worst of it: once round, and a bit more. */
function loop({ x0, y0, x1, y1 }: Box): SVGPathElement {
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const [rx, ry] = [(x1 - x0) / 2 + 7, (y1 - y0) / 2 + 6];
  const steps = 14;
  const at = (i: number): readonly [number, number] => {
    const angle = -2.4 + (i / steps) * Math.PI * 2.16;
    // Spirals out a little, so the ends pass each other.
    const out = 0.96 + (i / steps) * 0.12;
    return [cx + Math.cos(angle) * rx * out, cy + Math.sin(angle) * ry * out];
  };
  let d = `M${at(0).map((v) => v.toFixed(1)).join(' ')}`;
  for (let i = 1; i < steps; i++) {
    const [a, b] = [at(i), at(i + 1)];
    d += `Q${a[0].toFixed(1)} ${a[1].toFixed(1)} ${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  }
  return svg('path', { d, pathLength: 1, class: 'pen', style: '--order:12' });
}

const WIDTH = 300;
const HEIGHT = 150;

type Zones = Record<'front' | 'rear' | 'sides' | 'roof' | 'belly', Box> & { wheels: Box[] };

/** A roller is one big circle: whatever side of it got hit is on that side of the picture. */
function zonesOnWheel({ x0, y0, x1, y1 }: Box): Zones {
  const part = (left: number, top: number, right: number, bottom: number): Box => ({ x0: x0 + (x1 - x0) * left, y0: y0 + (y1 - y0) * top, x1: x0 + (x1 - x0) * right, y1: y0 + (y1 - y0) * bottom });
  return { front: part(0.74, 0.2, 1, 0.8), rear: part(0, 0.2, 0.26, 0.8), sides: part(0.3, 0.3, 0.7, 0.7), roof: part(0.22, 0, 0.78, 0.26), belly: part(0.2, 0.76, 0.8, 1), wheels: [] };
}

/** Where the vehicle's damage zones are in its picture: side on, nose to the right, wheels on the bottom edge. */
function zonesIn(spec: VehicleSpec, frame: Box): Zones {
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

/** The claim's picture of what was damaged: the vehicle's own, sore where it was hit, with the worst of it circled. */
export function damageDiagram(modelId: VehicleModelId, { zones }: DamageState): SVGSVGElement {
  const id = `damage-${++count}`;
  const root = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'plan', 'aria-hidden': 'true' });
  const image = new Image();
  image.onload = () => {
    const scale = Math.min(WIDTH / image.naturalWidth, (HEIGHT - 4) / image.naturalHeight);
    const [width, height] = [image.naturalWidth * scale, image.naturalHeight * scale];
    const frame = { x0: (WIDTH - width) / 2, x1: (WIDTH + width) / 2, y0: HEIGHT - 2 - height, y1: HEIGHT - 2 };
    const at = isRoller(modelId) ? zonesOnWheel(frame) : zonesIn(specOf(modelId), frame);
    const drawing = (): SVGImageElement => svg('image', { href: image.src, x: frame.x0, y: frame.y0, width, height });
    const areas = [
      { box: at.front, points: zones.front },
      { box: at.rear, points: zones.rear },
      { box: at.sides, points: zones.left + zones.right },
      { box: at.roof, points: zones.roof },
      { box: at.belly, points: zones.wheels },
    ];
    const worst = areas.reduce((a, b) => (b.points > a.points ? b : a));
    const stop = (offset: number, opacity: number) => svg('stop', { offset, 'stop-color': '#d8101f', 'stop-opacity': opacity });
    root.append(
      svg('defs', {}, svg('radialGradient', { id: 'damage-red' }, stop(0, 0.95), stop(0.45, 0.75), stop(1, 0))),
      // Nothing of it runs over the edges of the vehicle.
      svg('mask', { id, style: 'mask-type: alpha' }, drawing()),
      drawing(),
      svg('g', { mask: `url(#${id})` }, ...areas.flatMap(({ box, points }) => sore(box, points)), ...at.wheels.flatMap((wheel) => sore(wheel, zones.wheels))),
      ...(worst.points >= 1 ? [loop(worst.box)] : []),
    );
  };
  image.src = plan(modelId);
  return root;
}
