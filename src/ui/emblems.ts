import type { TrackZone } from '../shared/contract.ts';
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
