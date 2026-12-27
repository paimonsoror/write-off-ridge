import type { TrackZone } from '../shared/contract.ts';
import type { CourseSpec } from '../track/course-spec.ts';
import { svg } from './dom.ts';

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
    // Foil: bands of light and dark across it, and a ring pressed in.
    svg(
      'defs',
      {},
      svg(
        'linearGradient',
        { id: 'seal-foil', x2: 1, y2: 1 },
        ...(['#ffe9a3', '#f2b52c', '#ffd968', '#e39a1b', '#ffd45c', '#c97f10'] as const).map((color, i) => svg('stop', { offset: i / 5, 'stop-color': color })),
      ),
    ),
    svg('polygon', { points, fill: 'url(#seal-foil)' }),
    svg('circle', { cx: 100, cy: 101.5, r: 77, fill: 'none', stroke: '#fff3c4', 'stroke-width': 2.5 }),
    svg('circle', { cx: 100, cy: 100, r: 77, fill: 'none', stroke: '#8a5206', 'stroke-width': 2.5 }),
  );
}

type SignId = TrackZone['id'] | 'ice' | 'slide' | 'water' | 'duck' | 'gold' | 'sheep' | 'unknown';

/** Stretches with a danger of their own, by name. The rest go by what kind of stretch they are. */
const OWN_SIGNS: Readonly<Record<string, SignId>> = {
  'Black Ice': 'ice',
  'Avalanche Country': 'slide',
  'Puddle Lane': 'water',
  'Duck Crossing': 'duck',
  'The Pot of Gold': 'gold',
  'Standing Water': 'water',
  'Flash Flood': 'water',
  'Counting Sheep': 'sheep',
};

/** Pictograms for the zone warning signs, on a 48-unit square. Lines are drawn 5 units wide. */
const SIGN_SHAPES: Readonly<Record<SignId, string>> = {
  run_in: 'M5 19L43 37V41H5ZM17 9h13v5h5l5 7-3.4 7.4L12.6 17z',
  bumps: 'M4 36v-5h4c3 0 3-12 8-12s5 12 8 12 3-12 8-12 5 12 8 12h4v5z',
  launch_ramps: 'M4 38L27 22v16zM29.5 17.5l-3-4.5 14-4 1 14.500-3.600-3.200-5.600 5-2.500-3z',
  pillar_gauntlet: 'M5 23h11v20H5zM32 5h11v20H32zM14 2l8 11H6z',
  meat_grinder: 'M4 8h40v5l-5 9-5-9-5 9-5-9-5 9-5-9-5 9-5-9zM4 40h40v-5l-5-9-5 9-5-9-5 9-5-9-5 9-5-9-5 9z',
  run_out: 'M9 6h4v36H9zM13 8h7v6h-7zM27 8h7v6h-7zM20 14h7v6h-7zM34 14h7v6h-7zM13 20h7v6h-7zM27 20h7v6h-7zM20 8h21v18H13v-1.500h26.500v-15H20z',
  ice: 'M15 5h18l4 10v11h-5v3h-6v-3h-4v3h-6v-3h-5V15zM16.500 9l-1.800 6h18.600l-1.800-6z',
  slide: 'M4 4l12 8 5 12 10 7 13 13H4zM27 5a5 5 0 1 0 .1 0zM39 14a6 6 0 1 0 .1 0zM28 18a3.500 3.500 0 1 0 .1 0z',
  water: 'M24 3c5 7 7 10 7 13.500a7 7 0 0 1-14 0c0-3.500 2-6.500 7-13.500zM3 33c5.200 0 5.200-5 10.500-5s5.200 5 10.500 5 5.200-5 10.500-5 5.200 5 10.500 5v10H3z',
  duck: 'M3 22C8 27 14 27 20 25 17 20 17 6 28 6c7 0 10 4 10.500 8L46 16l-1 4-7 1c-1 3-2 4-2 6 5 4 4 15-8 15H16C7 42 3 34 3 22zM31 11.500a2 2 0 1 0 .1 0z',
  gold: 'M9 19h30v5h-3c4 8 2 15-4 19H16c-6-4-8-11-4-19H9zM17 9a4 4 0 1 0 .1 0zM25 4a4.500 4.500 0 1 0 .1 0zM32 10a4 4 0 1 0 .1 0z',
  sheep: 'M17 12a6 6 0 0 1 10-3 6 6 0 0 1 10 3 6 6 0 0 1 5 9 6 6 0 0 1-3 9l-1 1v12h-5V33H23v10h-5V31a6 6 0 0 1-4-7l-1 1c-5 1-9 0-9-3 0-4 4-10 8-10zM9 17.500a1.500 1.500 0 1 0 .1 0z',
  unknown: 'M20 8h8l-1.500 21h-5zM20.500 33h7v7h-7z',
};

const SIGN_LINES: Partial<Record<SignId, string>> = {
  // Skid marks.
  ice: 'M16 31c7 4-5 9 1 14M31 31c7 4-5 9 1 14',
  // Slalom between two pillars.
  pillar_gauntlet: 'M36 45C36 33 24 38 24 28S14 21 14 11',
};

export interface ZoneSign {
  readonly root: SVGSVGElement;
  set(zone: Pick<TrackZone, 'id' | 'name'> | null): void;
}

export function createZoneSign(): ZoneSign {
  const shape = svg('path', { fill: '#000' });
  const line = svg('path', { fill: 'none', stroke: '#000', 'stroke-width': 5 });
  return {
    root: svg('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' }, shape, line),
    set(zone) {
      const id = zone ? (OWN_SIGNS[zone.name] ?? zone.id) : 'unknown';
      shape.setAttribute('d', SIGN_SHAPES[id]);
      line.setAttribute('d', SIGN_LINES[id] ?? '');
    },
  };
}

const CLOUD = 'M13 27a8 8 0 0 1 1-15.900A11 11 0 0 1 35 13a7 7 0 0 1 0 14z';

/** What falls out of the sky, on the same 48-unit square. Lines are drawn 3 units wide. */
const SKIES: Readonly<Record<CourseSpec['sign'], { shape?: string; line: string }>> = {
  sun: { shape: 'M24 15a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', line: 'M24 4v6M24 38v6M4 24h6M38 24h6M10 10l4 4M34 34l4 4M10 38l4-4M34 14l4-4' },
  snow: { line: 'M24 4v40M6.700 14l34.600 20M6.700 34l34.600-20M18 7l6 5l6-5M18 41l6-5l6 5M7 21l7.500-3L13 10M41 27l-7.500 3L35 38M41 21l-7.500-3L35 10M7 27l7.500 3L13 38' },
  drizzle: { shape: CLOUD, line: 'M17 33l-2 6M31 33l-2 6' },
  downpour: { shape: CLOUD, line: 'M12 32l-4 12M20 32l-4 12M28 32l-4 12M36 32l-4 12' },
  // Two lamps coming the other way. Probably lamps.
  fog: { shape: 'M16 17.500a5 5 0 1 0 .1 0zM32 17.500a5 5 0 1 0 .1 0z', line: 'M11 10h26M4 22.500h2M42 22.500h2M5 34h25M37 34h6M13 42h22' },
  wind: { line: 'M4 18h24a6 6 0 1 0-6-6M4 26h33a6 6 0 1 1-6 6M4 34h18a5 5 0 1 1-5 5' },
  storm: { shape: `${CLOUD}M27 29l-9 10h6l-3 8 10-11h-6l4-7z`, line: 'M12 32l-3 9M38 32l-3 9' },
};

export function skySign(sky: CourseSpec['sign']): SVGSVGElement {
  const { shape, line } = SKIES[sky];
  return svg(
    'svg',
    { viewBox: '0 0 48 48', 'aria-hidden': 'true' },
    ...(shape ? [svg('path', { d: shape, fill: 'currentColor' })] : []),
    svg('path', { d: line, fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  );
}
