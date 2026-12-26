import type { DamageState, RideModelId } from '../shared/contract.ts';
import { RIDE_CATALOG } from '../shared/ride-catalog.ts';
import { penMarks } from './car-art.ts';
import type { Box } from './car-art.ts';
import { svg } from './dom.ts';

/** A flat shape: fill, then "x,y x,y ..." corners. */
type Part = readonly [fill: string, points: string];

/**
 * Traced from the 3D models' side view (dev/rides.html?ride=all&view=side), in that picture's pixels.
 * Back to front.
 */
interface Tracing {
  /** Middle between the wheels, and the ground. */
  mid: number;
  ground: number;
  pixelsPerMeter: number;
  parts: readonly Part[];
}

const PAINT = 'paint';
const INK = '#000';
const SKIN = '#e0a070';
const WHITE = '#fff';
const NAVY = '#23376b';
const BROWN = '#8a4b22';
const STEEL = '#a9b3b9';

const TRACINGS: Readonly<Record<RideModelId, Tracing>> = {
  sport_bike: {
    mid: 250, ground: 394, pixelsPerMeter: 179,
    parts: [
      [STEEL, '360,262 372,258 384,334 374,338'],
      [PAINT, '86,222 180,240 240,254 262,232 330,214 372,230 416,254 412,268 385,268 352,300 300,354 215,362 208,340 256,292 180,262 100,238'],
      [INK, '90,292 104,288 212,340 204,356'],
      [INK, '184,222 212,214 268,278 258,298 218,336 176,320 222,290'],
      [WHITE, '188,218 232,160 268,150 284,182 242,234 204,240'],
      ['#ff7a5c', '256,166 280,180 292,220 336,234 332,248 278,240 262,204'],
      [WHITE, '238,130 250,114 272,112 290,122 296,146 286,166 258,168 242,154'],
      [INK, '268,126 292,126 296,146 274,148'],
    ],
  },
  dirt_bike: {
    mid: 249.5, ground: 396, pixelsPerMeter: 179,
    parts: [
      [STEEL, '112,330 212,298 216,312 118,344'],
      [STEEL, '214,278 288,278 292,322 214,322'],
      [WHITE, '332,196 340,190 392,332 380,338'],
      [PAINT, '76,204 88,196 150,206 236,212 262,202 310,198 348,234 348,264 272,268 228,240 160,232'],
      [PAINT, '348,236 424,250 420,260 350,250'],
      [INK, '144,202 238,206 226,220 152,216'],
      ['#6a3fd0', '186,176 236,184 266,240 250,264 208,218 188,202'],
      [WHITE, '238,250 264,262 234,320 188,318 190,304 218,300'],
      ['#6a3fd0', '188,186 234,102 262,98 268,140 242,184 232,208'],
      [PAINT, '238,110 266,110 286,150 334,164 332,178 274,174 246,142'],
      [WHITE, '224,62 236,48 258,46 274,58 292,88 270,98 238,98 226,84'],
      ['#6a3fd0', '256,54 298,46 298,56 268,66'],
      [INK, '256,64 278,66 282,82 262,84'],
    ],
  },
  quad: {
    mid: 249.5, ground: 412, pixelsPerMeter: 196,
    parts: [
      [INK, '190,300 320,300 310,338 200,338'],
      [PAINT, '44,302 88,256 168,254 206,284 214,260 290,260 302,238 382,236 418,256 450,308 424,304 400,280 340,280 308,310 200,310 170,284 140,276 96,278 58,308'],
      [INK, '162,236 226,236 226,262 166,262'],
      ['#ffd34d', '82,166 162,166 162,222 82,222'],
      ['#d5281e', '340,210 402,210 402,230 340,230'],
      [INK, '292,200 316,196 326,240 314,242 306,210'],
      ['#2f5fb8', '182,198 228,192 282,240 268,264 234,258 184,240'],
      ['#1f7a3a', '238,248 280,250 268,308 278,330 220,330 230,304'],
      ['#d5281e', '192,196 198,126 236,120 254,158 236,198'],
      [SKIN, '228,152 246,146 256,180 298,194 294,208 238,200'],
      [SKIN, '224,92 248,92 256,112 246,126 226,126'],
      [PAINT, '200,84 238,84 238,96 226,126 206,122 198,106'],
      [BROWN, '196,88 204,74 238,70 264,80 266,90'],
    ],
  },
  moped: {
    mid: 250, ground: 394, pixelsPerMeter: 178,
    parts: [
      [WHITE, '86,204 146,204 146,254 86,254'],
      [PAINT, '94,284 124,272 244,276 246,336 204,346 132,334 100,316'],
      [PAINT, '232,340 298,340 308,214 338,212 344,232 330,262 324,354 236,358'],
      [PAINT, '316,340 322,310 354,296 396,310 416,342 384,322 344,324'],
      [BROWN, '144,254 248,260 246,276 146,272'],
      [INK, '180,236 226,228 286,238 294,262 286,318 300,340 242,340 260,318 256,272 188,260'],
      [INK, '182,242 184,154 226,144 240,190 232,236'],
      [WHITE, '200,146 226,148 254,190 308,212 304,228 244,212'],
      [WHITE, '228,164 262,132 272,142 242,184'],
      [STEEL, '232,120 282,116 282,124 232,128'],
      [WHITE, '240,92 262,92 264,118 238,118'],
      [SKIN, '212,104 232,104 238,122 230,142 212,140'],
      ['#fff1d6', '184,112 192,96 212,90 232,98 236,108 214,112 208,132 188,130'],
    ],
  },
  kick_scooter: {
    mid: 250, ground: 395, pixelsPerMeter: 179,
    parts: [
      [BROWN, '190,230 244,230 244,282 190,282'],
      [PAINT, '138,366 160,342 186,346 202,364 298,364 318,336 292,196 306,192 338,332 356,346 356,358 334,356 302,384 202,382 180,362 160,358'],
      [INK, '278,184 308,186 308,198 278,198'],
      [NAVY, '202,218 244,218 250,284 230,350 206,348 220,288'],
      [NAVY, '232,218 262,216 286,272 272,350 250,350 260,286'],
      [BROWN, '204,344 230,344 244,362 204,362'],
      [BROWN, '248,346 274,346 300,362 248,362'],
      [NAVY, '188,224 204,120 242,108 256,134 260,222'],
      [NAVY, '226,126 246,132 258,176 302,186 298,202 244,198 222,160'],
      ['#ffc629', '222,104 252,104 256,120 224,122'],
      [SKIN, '222,78 256,78 264,94 254,110 226,108'],
      [WHITE, '206,82 214,66 234,58 254,64 264,80'],
      [INK, '226,60 242,60 246,82 224,82'],
    ],
  },
  tricycle: {
    mid: 246.5, ground: 400, pixelsPerMeter: 184,
    parts: [
      ['#f07f2e', '106,104 64,120 110,136'],
      [INK, '104,104 109,104 122,270 116,270'],
      ['#3f9a4a', '126,254 158,254 162,282 124,282'],
      ['#d5281e', '156,262 180,262 180,284 156,284'],
      [STEEL, '122,280 184,280 184,304 122,304'],
      [PAINT, '94,346 116,308 150,296 194,304 204,320 254,332 296,316 316,268 330,270 312,332 254,350 196,336 176,318 128,318'],
      [PAINT, '292,354 302,316 344,298 374,304 346,312 316,328 304,354'],
      [BROWN, '328,238 382,238 376,280 334,280'],
      [STEEL, '292,204 316,200 330,272 316,274 306,216'],
      [INK, '182,244 238,244 234,258 186,258'],
      ['#68737b', '178,216 226,214 286,232 296,260 282,314 260,314 262,268 214,258 180,248'],
      [BROWN, '256,316 284,314 312,338 256,340'],
      ['#ffc629', '182,218 184,144 216,130 234,150 228,220'],
      [WHITE, '204,134 226,138 240,182 282,196 278,212 230,206 204,170'],
      ['#fff6df', '256,190 280,148 292,154 268,198'],
      [SKIN, '196,96 236,96 244,112 232,130 204,128'],
      [WHITE, '182,102 190,82 212,74 236,80 254,100'],
    ],
  },
};

const hex = (paint: number) => `#${paint.toString(16).padStart(6, '0')}`;

/** Drawn at very nearly the cars' scale, so they look as small as they are. */
const UNITS_PER_METER = 21.6;

export function rideSilhouette(modelId: RideModelId): SVGSVGElement {
  const spec = RIDE_CATALOG[modelId];
  const { mid, ground, pixelsPerMeter, parts } = TRACINGS[modelId];
  const floor = 44;
  const middle = 56;
  const scale = UNITS_PER_METER / pixelsPerMeter;
  const r = spec.wheelRadius * UNITS_PER_METER;
  const wheels = [-1, 1].flatMap((side) => {
    const cx = middle + (side * spec.wheelbase * UNITS_PER_METER) / 2;
    return [
      svg('circle', { cx, cy: floor - r, r, fill: INK }),
      svg('circle', { cx, cy: floor - r, r: r * (spec.wheelWidth < 0.15 ? 0.62 : 0.45), fill: WHITE }),
    ];
  });
  return svg(
    'svg',
    { viewBox: '0 0 112 45', class: 'silhouette', 'aria-hidden': 'true' },
    ...wheels,
    svg(
      'g',
      { transform: `translate(${middle} ${floor}) scale(${scale.toFixed(4)}) translate(${-mid} ${-ground})`, stroke: INK, 'stroke-width': 7, 'stroke-linejoin': 'round' },
      ...parts.map(([fill, points]) => svg('polygon', { points, fill: fill === PAINT ? hex(spec.paint) : fill })),
    ),
  );
}

/** Claim-form drawing of a ride: its outline from the side, facing right, with the damage shaded in pen. */
export function rideDiagram(modelId: RideModelId, { zones }: DamageState): SVGSVGElement {
  const { wheelRadius, wheelbase, wheelWidth } = RIDE_CATALOG[modelId];
  const { mid, ground, pixelsPerMeter, parts } = TRACINGS[modelId];
  const width = 300;
  const height = 168;
  const floor = 160;
  const corners = parts.flatMap(([, points]) => points.split(' ').map((point) => point.split(',').map(Number) as [number, number]));
  const top = ground - Math.min(...corners.map(([, y]) => y));
  const scale = Math.min((height - 14) / top, (width - 60) / Math.max(...corners.map(([x]) => 2 * Math.abs(x - mid)), 1));
  const perMeter = scale * pixelsPerMeter;
  const middle = width / 2;
  const x = (px: number) => middle + (px - mid) * scale;
  const y = (px: number) => floor + (px - ground) * scale;
  const left = Math.min(...corners.map(([px]) => x(px)));
  const right = Math.max(...corners.map(([px]) => x(px)));
  const r = wheelRadius * perMeter;
  const hubs = [-1, 1].map((side) => middle + (side * wheelbase * perMeter) / 2);
  const line = { fill: '#fff', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linejoin': 'round' };
  // The machine is the lower half of the picture; the rider sits above it, and is somebody else's form.
  const seat = floor - Math.max(2 * r, 0.95 * perMeter);
  const low = floor - r * 0.9;
  const boxes: readonly (readonly [Box, number])[] = [
    [{ x0: right - (right - left) * 0.26, x1: right, y0: seat, y1: low }, zones.front],
    [{ x0: left, x1: left + (right - left) * 0.26, y0: seat, y1: low }, zones.rear],
    [{ x0: middle - 0.3 * perMeter, x1: middle + 0.3 * perMeter, y0: seat + 0.3 * perMeter, y1: low }, zones.left + zones.right],
    [{ x0: middle - 0.4 * perMeter, x1: middle + 0.5 * perMeter, y0: seat - 0.1 * perMeter, y1: seat + 0.22 * perMeter }, zones.roof],
    ...hubs.map((cx) => [{ x0: cx - r, x1: cx + r, y0: floor - 2 * r, y1: floor }, zones.wheels / 2] as const),
  ];
  return svg(
    'svg',
    { viewBox: `0 0 ${width} ${height}`, class: 'plan', 'aria-hidden': 'true' },
    ...hubs.flatMap((cx) => [
      svg('circle', { ...line, cx, cy: floor - r, r }),
      svg('circle', { ...line, cx, cy: floor - r, r: r * (wheelWidth < 0.15 ? 0.78 : 0.5) }),
    ]),
    ...parts.map(([, points]) =>
      svg('polygon', { ...line, points: points.split(' ').map((point) => point.split(',').map(Number)).map(([px, py]) => `${x(px!).toFixed(1)},${y(py!).toFixed(1)}`).join(' ') }),
    ),
    ...boxes.flatMap(([box, points], i) => penMarks(box, points, i * 2 + 1, 0.8)),
  );
}
